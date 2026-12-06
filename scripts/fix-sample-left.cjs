// 샘플 기타(electric.png)의 바디 왼쪽 가장 넓은 부분이 사진 왼쪽 끝에 걸려 세로로 잘린 것을 둥글게 되살린다 (한 번만 돌리는 정리용)
// 사용: node scripts/fix-sample-left.cjs <입력.png> <출력.png>
// - 왼쪽에 PAD px 여백을 붙인다 (그래서 src/samples/index.ts 의 스트랩 핀 x 좌표도 PAD 만큼 민다)
// - 잘린 구간(원래 y 1087~1149) 위아래 끝의 외곽선 위치·기울기를 이어 주는 3차 곡선으로 잘린 부분을 채운다
// - 새로 채우는 색은 같은 가로줄에서 외곽선보다 8px 안쪽 색(세로 5px 평균)
const sharp = require(process.env.SHARP || 'sharp');
const [src, out] = process.argv.slice(2);
const PAD = 8, FILL0 = 1066, FILL1 = 1172;

(async () => {
  const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W0 = info.width, H = info.height, W = W0 + PAD;
  const res = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) data.copy(res, (y * W + PAD) * 4, y * W0 * 4, (y + 1) * W0 * 4);
  const a = (x, y) => res[(y * W + x) * 4 + 3];
  const leftEdge = (y) => { // 알파 128 지점 (반 픽셀 보간)
    for (let x = 0; x < W - 1; x++) if (a(x + 1, y) > 128) {
      const a0 = a(x, y), a1 = a(x + 1, y);
      return x + (128 - a0) / Math.max(1, a1 - a0);
    }
    return -1;
  };
  // 잘린 구간 위(FILL0)·아래(FILL1)에서 외곽선의 위치와 기울기를 재고, 그 둘을 매끄럽게 잇는 3차 곡선(에르미트)으로 채운다
  const slope = (y) => (leftEdge(y + 6) - leftEdge(y - 6)) / 12;
  const x0 = leftEdge(FILL0), x1 = leftEdge(FILL1), L = FILL1 - FILL0;
  const m0 = slope(FILL0) * L, m1 = slope(FILL1) * L;
  const curve = (y) => {
    const t = (y - FILL0) / L, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * x0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * x1 + (t3 - t2) * m1;
  };
  console.log('ends', { x0: x0.toFixed(2), x1: x1.toFixed(2), s0: slope(FILL0).toFixed(3), s1: slope(FILL1).toFixed(3) });
  let minX = 1e9; for (let y = FILL0; y <= FILL1; y++) minX = Math.min(minX, curve(y));
  console.log('fit min x', minX.toFixed(2), 'at pad', PAD);
  if (minX < 1) throw new Error('increase PAD');

  for (let y = FILL0; y <= FILL1; y++) {
    const cx = curve(y);
    const ex = leftEdge(y);
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const na = Math.max(0, Math.min(1, x + 0.5 - cx)); // 곡선 오른쪽이 불투명
      const orig = res[i + 3] / 255;
      if (na <= orig + 0.01) continue;
      // 색: 같은 줄에서 외곽선보다 8px 안쪽, 세로 5px 평균
      const sx = Math.round(Math.max(ex, PAD) + 8);
      const col = [0, 0, 0];
      let n = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const j = ((y + dy) * W + sx) * 4;
        if (res[j + 3] < 250) continue;
        for (let ch = 0; ch < 3; ch++) col[ch] += res[j + ch];
        n++;
      }
      if (n) for (let ch = 0; ch < 3; ch++) res[i + ch] = Math.round(res[i + ch] * orig + (col[ch] / n) * (1 - orig));
      res[i + 3] = Math.round(na * 255);
    }
  }
  await sharp(res, { raw: { width: W, height: H, channels: 4 } }).png({ compressionLevel: 9 }).toFile(out);
})();
