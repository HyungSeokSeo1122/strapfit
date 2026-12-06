export interface Pt {
  x: number;
  y: number;
}

export const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
export const len = (a: Pt) => Math.hypot(a.x, a.y);
export const norm = (a: Pt): Pt => {
  const l = len(a) || 1;
  return { x: a.x / l, y: a.y / l };
};
export const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const perp = (a: Pt): Pt => ({ x: -a.y, y: a.x });

/** 2D 회전·확대·이동 (점 p를 world로) */
export interface Similarity {
  scale: number;
  angle: number;
  tx: number;
  ty: number;
}

export function applySim(s: Similarity, p: Pt): Pt {
  const c = Math.cos(s.angle) * s.scale;
  const n = Math.sin(s.angle) * s.scale;
  return { x: c * p.x - n * p.y + s.tx, y: n * p.x + c * p.y + s.ty };
}

/** 마스크 픽셀로 기타의 긴 축(주성분)을 구한다 */
export function principalAxis(mask: HTMLCanvasElement, step = 2) {
  const { width: w, height: h } = mask;
  const data = mask.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  let n = 0,
    sx = 0,
    sy = 0;
  for (let y = 0; y < h; y += step)
    for (let x = 0; x < w; x += step)
      if (data[(y * w + x) * 4 + 3] > 128) {
        n++;
        sx += x;
        sy += y;
      }
  if (n < 10) return null;
  const mx = sx / n,
    my = sy / n;
  let cxx = 0,
    cxy = 0,
    cyy = 0;
  for (let y = 0; y < h; y += step)
    for (let x = 0; x < w; x += step)
      if (data[(y * w + x) * 4 + 3] > 128) {
        const dx = x - mx,
          dy = y - my;
        cxx += dx * dx;
        cxy += dx * dy;
        cyy += dy * dy;
      }
  // 2x2 대칭 행렬의 가장 큰 고유벡터
  const theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  const dir = { x: Math.cos(theta), y: Math.sin(theta) };
  let minP = Infinity,
    maxP = -Infinity;
  for (let y = 0; y < h; y += step)
    for (let x = 0; x < w; x += step)
      if (data[(y * w + x) * 4 + 3] > 128) {
        const p = (x - mx) * dir.x + (y - my) * dir.y;
        if (p < minP) minP = p;
        if (p > maxP) maxP = p;
      }
  return { center: { x: mx, y: my }, dir, minP, maxP, lengthPx: maxP - minP + step };
}

/** Catmull-Rom 곡선으로 점들을 부드럽게 잇는다 */
export function smoothPath(ctx: CanvasRenderingContext2D | Path2D, pts: Pt[], closed: boolean) {
  const n = pts.length;
  if (n < 2) return;
  const get = (i: number) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  ctx.moveTo(pts[0].x, pts[0].y);
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = get(i - 1),
      p1 = get(i),
      p2 = get(i + 1),
      p3 = get(i + 2);
    ctx.bezierCurveTo(
      p1.x + (p2.x - p0.x) / 6,
      p1.y + (p2.y - p0.y) / 6,
      p2.x - (p3.x - p1.x) / 6,
      p2.y - (p3.y - p1.y) / 6,
      p2.x,
      p2.y,
    );
  }
  if (closed) ctx.closePath();
}

/** 2차 베지어 곡선 위의 점들 */
export function quadPoints(a: Pt, c: Pt, b: Pt, steps = 24): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push({ x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y });
  }
  return out;
}

export function polylineLength(pts: Pt[]) {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += len(sub(pts[i], pts[i - 1]));
  return s;
}
