// 로고의 검은 기타 몸통만 골라 색을 바꾼다 (광택은 밝기로 살림)
// 원본: scripts/logo-source.png (ChatGPT로 만든 검은 기타 로고, 1024px)
// 지금 로고: node scripts/recolor-logo.cjs scripts/logo-source.png <출력폴더> red=3,0.38,0.72
//   → 나온 red.png를 public/icon.png로 복사하고 npm run icons
// 사용: node scripts/recolor-logo.cjs <원본.png> <출력폴더> 이름=색상(도),명도(0~1),채도(0~1) ...
const sharp = require(process.env.SHARP || 'sharp');
const [src, outDir, ...cols] = process.argv.slice(2);

(async () => {
  const { data, info } = await sharp(src).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  const lum = (i) => (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
  const sat = (i) => {
    const mx = Math.max(data[i], data[i + 1], data[i + 2]), mn = Math.min(data[i], data[i + 1], data[i + 2]);
    return (mx - mn) / 255;
  };
  const ok = (p) => { const i = p * 3; return lum(i) < 0.86 && sat(i) < 0.14; };
  // 몸통 안쪽 한 점에서 번져 나가며 고른다 (스트랩 위 검은 와셔는 갈색에 둘러싸여 안 닿음)
  const mask = new Uint8Array(W * H);
  const seed = Math.round(H * 0.8) * W + Math.round(W * 0.24);
  const st = [seed]; mask[seed] = 1;
  while (st.length) {
    const p = st.pop(), x = p % W, y = (p / W) | 0;
    for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1])
      if (q >= 0 && !mask[q] && ok(q)) { mask[q] = 1; st.push(q); }
  }
  // 가장자리 반투명 픽셀까지 한 칸 넓힌다
  const grow = mask.slice();
  for (let p = 0; p < W * H; p++) if (!mask[p]) {
    const x = p % W, y = (p / W) | 0;
    if ((x > 0 && mask[p - 1]) || (x < W - 1 && mask[p + 1]) || (y > 0 && mask[p - W]) || (y < H - 1 && mask[p + W])) grow[p] = 2;
  }
  let n = 0; for (const m of mask) n += m; console.log('body px', n, (n / W / H * 100).toFixed(1) + '%');

  // 원래 밝기(L) → 새 색의 명도/채도. 색상(hue)은 그대로 두고 밝기만 바꿔 광택이 탁해지지 않게 한다
  const lerpPts = (pts, x) => {
    if (x <= pts[0][0]) return pts[0][1];
    for (let k = 1; k < pts.length; k++) if (x <= pts[k][0]) {
      const [x0, y0] = pts[k - 1], [x1, y1] = pts[k];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
    return pts[pts.length - 1][1];
  };
  const hsl2rgb = (h, s, l) => {
    const a = s * Math.min(l, 1 - l);
    const f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return [f(0), f(8), f(4)].map((v) => Math.round(v * 255));
  };
  for (const c of cols) {
    const [name, hue, light, satu] = c.split(/[=,]/);
    const H0 = +hue, L0 = +light, S0 = +satu;
    // 0.045 아래(검정 바탕의 압축 잡티)는 한 색으로 평평하게: 잡티가 얼룩으로 커지지 않게
    const LP = [[0.05, L0], [0.13, L0 + 0.08], [0.55, L0 + 0.3], [0.62, L0 + 0.35], [0.86, 0.92]];
    const SP = [[0.05, S0], [0.13, S0], [0.55, S0 * 0.9], [0.86, S0 * 0.5]];
    const out = Buffer.from(data);
    for (let p = 0; p < W * H; p++) {
      if (!grow[p]) continue;
      const i = p * 3, L = lum(i);
      const rgb = hsl2rgb(H0, lerpPts(SP, L), Math.min(0.95, lerpPts(LP, L)));
      for (let k = 0; k < 3; k++) out[i + k] = grow[p] === 2 ? Math.round((rgb[k] + data[i + k]) / 2) : rgb[k];
    }
    await sharp(out, { raw: { width: W, height: H, channels: 3 } }).png().toFile(`${outDir}/${name}.png`);
  }
  console.log('done');
})();
