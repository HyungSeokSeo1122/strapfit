// 초록 배경 마네킹 원본 → 투명 배경 몸(webp) + 티셔츠 마스크(webp)
// 사용: node scripts/make-mannequin.mjs <원본.png> <male|female>
import sharp from 'sharp';
const [src, name] = process.argv.slice(2);
const { data, info } = await sharp(src).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height;
const out = Buffer.alloc(W * H * 4), mask = Buffer.alloc(W * H);
const clamp = (v) => Math.max(0, Math.min(1, v));
const alpha = new Float32Array(W * H);
let x0 = W, x1 = 0, y0 = H, y1 = 0;
for (let i = 0; i < W * H; i++) {
  let r = data[i * 3], g = data[i * 3 + 1], b = data[i * 3 + 2];
  const spill = g - Math.max(r, b);
  // 초록이 섞인 만큼 투명하게 (경계는 조금 안쪽으로)
  const a = clamp(1 - (spill - 8) / 190);
  alpha[i] = a < 0.06 ? 0 : clamp((a - 0.06) / 0.9);
  if (alpha[i] > 0 && alpha[i] < 1) { r = Math.min(255, r / Math.max(a, 0.3)); b = Math.min(255, b / Math.max(a, 0.3)); }
  g = Math.min(g, Math.max(r, b));
  if (alpha[i] < 1) g = (r + b) / 2;
  out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; out[i * 4 + 3] = alpha[i] * 255;
  if (alpha[i] > 0.5) { const x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
}
// 티셔츠: 각 원본(1024×1536)에서 잰 소매 끝·밑단·목선 위치로 나눈다 (d = 가운데에서 떨어진 거리)
const SPEC = {
  male: { top: 222, end: 714, arm: 127, low: [520, 145], hem: [419, 210, 19 / 82], cuff: [150, 15], neck: [54, 229, 34], collar: [165, 30], bottom: 692 },
  female: { top: 236, end: 688, arm: 112, low: [560, 134], hem: [396.5, 186, 16 / 70], cuff: [175, 20], neck: [54, 245, 30], collar: [200, 22], bottom: 655 },
}[name];
if (!SPEC) throw new Error('이름은 male 또는 female');
const cx = (x0 + x1) / 2;
for (let y = SPEC.top; y < SPEC.end; y++) for (let x = x0; x <= x1; x++) {
  const i = y * W + x;
  if (!alpha[i]) continue;
  const d = Math.abs(x - cx);
  const lum = (out[i * 4] + out[i * 4 + 1] + out[i * 4 + 2]) / 3;
  let m = 1;
  // 소매 끝 (바깥쪽이 조금 더 짧다)
  if (d > SPEC.arm) {
    const hem = SPEC.hem[0] + (SPEC.hem[1] - d) * SPEC.hem[2];
    if (y > hem + 2) m = y > SPEC.low[0] && d < SPEC.low[1] ? 1 : 0;
    else if (y > hem - 4) m = clamp((lum - SPEC.cuff[0]) / SPEC.cuff[1]);
  }
  // 목
  const e = Math.hypot(d / SPEC.neck[0], Math.max(0, y - SPEC.neck[1]) / SPEC.neck[2]);
  if (e < 0.97) m = 0;
  else if (e < 1.03) m = clamp((lum - SPEC.collar[0]) / SPEC.collar[1]);
  // 밑단
  if (y > SPEC.bottom) m = Math.min(m, clamp((lum - 95) / 30));
  mask[i] = m * 255;
}
const pad = 4, L = x0 - pad, T = y0 - pad, w = x1 - x0 + 1 + pad * 2, h = y1 - y0 + 1 + pad * 2;
const region = { left: L, top: T, width: w, height: h };
// 2배로 키우면서 가장자리를 부드럽게. 바깥쪽 색은 안쪽 색을 번지게 해서 테두리 얼룩을 없앤다
for (let pass = 0; pass < 6; pass++) {
  const prev = Buffer.from(out);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (alpha[i] > 0.97) continue;
    let r = 0, g = 0, b = 0, n = 0, best = alpha[i];
    for (const j of [i - 1, i + 1, i - W, i + W, i - W - 1, i - W + 1, i + W - 1, i + W + 1]) {
      if (alpha[j] <= best + 0.02) continue;
      r += prev[j * 4]; g += prev[j * 4 + 1]; b += prev[j * 4 + 2]; n++;
    }
    if (n) { out[i * 4] = r / n; out[i * 4 + 1] = g / n; out[i * 4 + 2] = b / n; }
  }
}
// 옷 마스크는 몸 밖으로 조금 넘치게 (실제 경계는 몸의 투명도가 정한다)
for (let pass = 0; pass < 3; pass++) {
  const prev = Buffer.from(mask);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (alpha[i] > 0.6) continue;
    mask[i] = Math.max(prev[i], prev[i - 1], prev[i + 1], prev[i - W], prev[i + W]);
  }
}
const K = 2, size = { width: w * K, height: h * K, kernel: 'cubic' };
const rgb = Buffer.alloc(W * H * 3), al = Buffer.alloc(W * H);
for (let i = 0; i < W * H; i++) { for (let j = 0; j < 3; j++) rgb[i * 3 + j] = out[i * 4 + j]; al[i] = alpha[i] * 255; }
const one = (buf, ch) => sharp(buf, { raw: { width: W, height: H, channels: ch } }).extract(region);
const grow = async (buf, blur) => (await sharp(await one(buf, 1).resize(size).png().toBuffer()).blur(blur).extractChannel(0).raw().toBuffer());
const A = (await grow(al, 1.3)).map((v) => clamp((v / 255 - 0.4) / 0.5) * 255);
const MK = (await grow(mask, 1.3)).map((v) => clamp((v / 255 - 0.2) / 0.6) * 255);
const C = await one(rgb, 3).resize(size).removeAlpha().raw().toBuffer();
const body = Buffer.alloc(size.width * size.height * 4), rgba = Buffer.alloc(body.length, 255);
for (let i = 0; i < size.width * size.height; i++) {
  for (let j = 0; j < 3; j++) body[i * 4 + j] = C[i * 3 + j];
  body[i * 4 + 3] = A[i]; rgba[i * 4 + 3] = MK[i];
}
const raw = { raw: { width: size.width, height: size.height, channels: 4 } };
await sharp(body, raw).webp({ quality: 88, alphaQuality: 100 }).toFile(`src/render/assets/${name}.webp`);
await sharp(rgba, raw).webp({ quality: 60, alphaQuality: 100 }).toFile(`src/render/assets/${name}-shirt.webp`);
console.log({ L, T, x0, x1, y0, y1, w, h, pad, cx: cx - L, feet: y1 - T, top: pad });
