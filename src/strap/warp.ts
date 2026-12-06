// 원근 보정: 네 모서리를 반듯한 직사각형으로 편다
import { add, len, mul, norm, perp, sub, type Pt } from '../lib/geometry';
import { makeCanvas } from '../lib/image';

const MAX_LONG = 2400;
const MAX_SHORT = 360;

/** 8x8 연립방정식으로 직사각형 → 사각형 호모그래피를 구한다 */
function homography(dst: Pt[], W: number, H: number): number[] {
  const src: Pt[] = [
    { x: 0, y: 0 },
    { x: W, y: 0 },
    { x: W, y: H },
    { x: 0, y: H },
  ];
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  // 가우스 소거
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    const d = A[c][c] || 1e-12;
    for (let k = c; k < 9; k++) A[c][k] /= d;
    for (let r = 0; r < 8; r++)
      if (r !== c) {
        const f = A[r][c];
        for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
      }
  }
  return [...A.map((row) => row[8]), 1];
}

/**
 * quad: 시계 방향 네 모서리 (원본 좌표).
 * 결과 이미지의 가로가 스트랩 길이 방향이 되도록 긴 변을 가로로 놓는다.
 */
export function warpQuad(source: HTMLCanvasElement, quad: Pt[]): HTMLCanvasElement {
  let q = quad;
  const side = (i: number) => len(sub(q[(i + 1) % 4], q[i]));
  // 0→1 변이 긴 변이 되도록 돌린다
  if (side(0) + side(2) < side(1) + side(3)) q = [q[1], q[2], q[3], q[0]];
  const longPx = (len(sub(q[1], q[0])) + len(sub(q[2], q[3]))) / 2;
  const shortPx = (len(sub(q[3], q[0])) + len(sub(q[2], q[1]))) / 2;
  const k = Math.min(1, MAX_LONG / longPx, MAX_SHORT / shortPx);
  const W = Math.max(8, Math.round(longPx * k));
  const H = Math.max(4, Math.round(shortPx * k));
  const m = homography(q, W, H);

  const sample = sampler(source);
  const out = makeCanvas(W, H);
  const octx = out.getContext('2d')!;
  const img = octx.createImageData(W, H);
  const od = img.data;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const X = x + 0.5,
        Y = y + 0.5;
      const z = m[6] * X + m[7] * Y + m[8];
      sample((m[0] * X + m[1] * Y + m[2]) / z - 0.5, (m[3] * X + m[4] * Y + m[5]) / z - 0.5, od, (y * W + x) * 4);
    }
  octx.putImageData(img, 0, 0);
  return out;
}

/** 원본에서 (u, v) 위치 색을 부드럽게 읽어 od[o..o+3]에 쓴다 */
function sampler(source: HTMLCanvasElement) {
  const sw = source.width,
    sh = source.height;
  const sd = source.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, sw, sh).data;
  return (u: number, v: number, od: Uint8ClampedArray, o: number) => {
    const x0 = Math.max(0, Math.min(sw - 2, Math.floor(u)));
    const y0 = Math.max(0, Math.min(sh - 2, Math.floor(v)));
    const fx = Math.max(0, Math.min(1, u - x0)),
      fy = Math.max(0, Math.min(1, v - y0));
    const i00 = (y0 * sw + x0) * 4,
      i10 = i00 + 4,
      i01 = i00 + sw * 4,
      i11 = i01 + 4;
    for (let c = 0; c < 3; c++)
      od[o + c] = (sd[i00 + c] * (1 - fx) + sd[i10 + c] * fx) * (1 - fy) + (sd[i01 + c] * (1 - fx) + sd[i11 + c] * fx) * fy;
    od[o + 3] = 255;
  };
}

/** 따라 그은 곡선(가운데 선)을 따라 폭 width 만큼을 곧은 띠로 편다 */
export function warpPath(source: HTMLCanvasElement, pts: Pt[], width: number): HTMLCanvasElement {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + len(sub(pts[i], pts[i - 1])));
  const L = cum[cum.length - 1];
  const k = Math.min(1, MAX_LONG / L, MAX_SHORT / width);
  const W = Math.max(8, Math.round(L * k));
  const H = Math.max(4, Math.round(width * k));
  // 이음매 없이 방향이 바뀌도록 점마다 앞뒤 평균 방향을 쓴다
  const tan = pts.map((_, i) => norm(sub(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)])));
  const sample = sampler(source);
  const out = makeCanvas(W, H);
  const octx = out.getContext('2d')!;
  const img = octx.createImageData(W, H);
  const od = img.data;
  let seg = 0;
  for (let x = 0; x < W; x++) {
    const s = ((x + 0.5) / W) * L;
    while (seg < pts.length - 2 && cum[seg + 1] < s) seg++;
    const t = Math.max(0, Math.min(1, (s - cum[seg]) / (cum[seg + 1] - cum[seg] || 1)));
    const P = add(pts[seg], mul(sub(pts[seg + 1], pts[seg]), t));
    const n = perp(norm(add(mul(tan[seg], 1 - t), mul(tan[seg + 1], t))));
    for (let y = 0; y < H; y++) {
      const v = ((y + 0.5) / H - 0.5) * width;
      sample(P.x + n.x * v - 0.5, P.y + n.y * v - 0.5, od, (y * W + x) * 4);
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}
