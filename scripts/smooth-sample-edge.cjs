// 샘플 기타(electric.png)의 손으로 딴 울퉁불퉁한 외곽선을 매끄럽게 한다 (한 번만 돌리는 정리용)
// 사용: node scripts/smooth-sample-edge.cjs <원본.png> <출력.png> [sigma]
// - 투명도(알파)를 흐리게 한 뒤 다시 또렷하게 → 작은 혹은 깎이고 움푹한 곳은 메워진다
// - 메워진 곳의 색은 주변 색을 번지게 해서 채운다
// - 줄감개(가늘어서 같이 뭉개짐)가 있는 헤드 왼쪽 위는 원래대로 두고, 경계는 서서히 섞는다
const sharp = require(process.env.SHARP || 'sharp');
const [src, out, sg = '8'] = process.argv.slice(2);
const sigma = +sg;

(async () => {
  const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, N = W * H;
  const one = (fn) => { const b = Buffer.alloc(N); for (let p = 0; p < N; p++) b[p] = fn(p); return b; };
  // sharp는 1채널을 3채널로 돌려주므로 첫 채널만 꺼낸다
  const blur = async (buf, s) => sharp(buf, { raw: { width: W, height: H, channels: 1 } }).blur(s).extractChannel(0).raw().toBuffer();

  const A = one((p) => data[p * 4 + 3]);
  const As = await blur(A, sigma);
  // 색 채우기용: 알파를 곱한 색을 흐려서 알파로 나눈다
  const fillS = 4;
  const Af = await blur(A, fillS);
  const Cf = [];
  for (let k = 0; k < 3; k++) Cf.push(await blur(one((p) => Math.round((data[p * 4 + k] * data[p * 4 + 3]) / 255)), fillS));

  // 줄감개: 헤드 왼쪽 비스듬한 가장자리(위 x≈206 → 아래 x≈161) + 줄감개 축 여유 14px까지는 원래대로,
  // 그 바깥 20px에 걸쳐 서서히 매끄러운 쪽으로 (경계에 계단이 안 생기게). 0 = 원래, 1 = 매끄럽게
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const weight = (x, y) => Math.max(clamp01((x - (206 - (y / 190) * 45) - 14) / 20), clamp01((y - 195) / 20));
  const res = Buffer.from(data);
  let changed = 0;
  for (let p = 0; p < N; p++) {
    const x = p % W, y = (p / W) | 0;
    const w = weight(x, y);
    if (w === 0) continue;
    const s = As[p] / 255;
    const a = Math.max(0, Math.min(1, (s - 0.5) * 6 + 0.5));
    const na = Math.round(a * 255 * w + data[p * 4 + 3] * (1 - w));
    if (na === data[p * 4 + 3]) continue;
    changed++;
    if (na > data[p * 4 + 3] && Af[p] > 0) {
      // 새로 채워지는 곳: 주변 색으로. 원래 반투명이던 곳은 원래 색과 섞는다
      const w0 = data[p * 4 + 3] / 255;
      for (let k = 0; k < 3; k++) {
        const c = Math.min(255, (Cf[k][p] * 255) / Af[p]);
        res[p * 4 + k] = Math.round(data[p * 4 + k] * w0 + c * (1 - w0));
      }
    }
    res[p * 4 + 3] = na;
  }
  console.log('changed px', changed);
  await sharp(res, { raw: { width: W, height: H, channels: 4 } }).png({ compressionLevel: 9 }).toFile(out);
})();
