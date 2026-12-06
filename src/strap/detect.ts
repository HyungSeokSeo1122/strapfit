// 쇼핑몰 캡처에서 스트랩 테두리를 찾아 네 모서리를 제안한다 (브라우저 안에서만 계산)
// 방식: 배경(가장자리와 같은 색)을 채워 나간 뒤, 남은 덩어리의 외곽을 감싸는 사각형을 구한다.
import type { Pt } from '../lib/geometry';
import type { RGB } from './types';

const ANALYSIS_PX = 640;

export interface DetectInput {
  source: HTMLCanvasElement;
  /** 사용자가 누른 점 (원본 좌표) */
  tap?: Pt;
  /** 사용자가 그린 박스 (원본 좌표) */
  box?: { x: number; y: number; w: number; h: number };
}

export function analysisData(src: HTMLCanvasElement, maxPx = ANALYSIS_PX) {
  const k = Math.min(1, maxPx / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * k));
  const h = Math.max(1, Math.round(src.height * k));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, w, h);
  return { k, w, h, data: ctx.getImageData(0, 0, w, h).data };
}

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)] ?? 0;
};

/** 이미지 가장자리(배경) 평균색 */
export function borderColor(src: HTMLCanvasElement): RGB {
  const { w, h, data } = analysisData(src);
  const rs: number[] = [],
    gs: number[] = [],
    bs: number[] = [];
  const push = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    rs.push(data[i]);
    gs.push(data[i + 1]);
    bs.push(data[i + 2]);
  };
  for (let x = 0; x < w; x += 2) {
    push(x, 0);
    push(x, h - 1);
  }
  for (let y = 0; y < h; y += 2) {
    push(0, y);
    push(w - 1, y);
  }
  return { r: median(rs), g: median(gs), b: median(bs) };
}

function convexHull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Pt[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Pt[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** 볼록 외곽을 감싸는 가장 작은 (회전된) 직사각형 */
function minAreaRect(hull: Pt[]): Pt[] {
  let best: Pt[] = [];
  let bestArea = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i],
      b = hull[(i + 1) % hull.length];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l < 1e-6) continue;
    const ux = (b.x - a.x) / l,
      uy = (b.y - a.y) / l;
    let minU = Infinity,
      maxU = -Infinity,
      minV = Infinity,
      maxV = -Infinity;
    for (const p of hull) {
      const u = p.x * ux + p.y * uy;
      const v = -p.x * uy + p.y * ux;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area < bestArea) {
      bestArea = area;
      const at = (u: number, v: number): Pt => ({ x: u * ux - v * uy, y: u * uy + v * ux });
      best = [at(minU, minV), at(maxU, minV), at(maxU, maxV), at(minU, maxV)];
    }
  }
  return best;
}

const polyArea = (q: Pt[]) => {
  let s = 0;
  for (let i = 0; i < q.length; i++) {
    const a = q[i],
      b = q[(i + 1) % q.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
};

/** 시계 방향, 왼쪽 위에 가까운 점부터 */
export function orderQuad(q: Pt[]): Pt[] {
  const cx = q.reduce((s, p) => s + p.x, 0) / q.length;
  const cy = q.reduce((s, p) => s + p.y, 0) / q.length;
  const sorted = [...q].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  let start = 0;
  let best = Infinity;
  sorted.forEach((p, i) => {
    const d = p.x + p.y;
    if (d < best) {
      best = d;
      start = i;
    }
  });
  return [...sorted.slice(start), ...sorted.slice(0, start)];
}

/** 테두리(또는 박스 테두리)에서 배경 색을 채워 나가 배경 칸을 1로 표시한다 */
export function backgroundMask(data: Uint8ClampedArray, w: number, h: number, box?: { x0: number; y0: number; x1: number; y1: number }, T = 34): Uint8Array {
  const N = w * h;
  const bx0 = box?.x0 ?? 0,
    by0 = box?.y0 ?? 0,
    bx1 = box?.x1 ?? w - 1,
    by1 = box?.y1 ?? h - 1;
  // 1) 배경 색: 박스(또는 이미지) 테두리 색의 중앙값
  const seeds: number[] = [];
  for (let x = bx0; x <= bx1; x++) seeds.push(by0 * w + x, by1 * w + x);
  for (let y = by0; y <= by1; y++) seeds.push(y * w + bx0, y * w + bx1);
  const bg = {
    r: median(seeds.map((i) => data[i * 4])),
    g: median(seeds.map((i) => data[i * 4 + 1])),
    b: median(seeds.map((i) => data[i * 4 + 2])),
  };
  const distBg = (i: number) => Math.hypot(data[i * 4] - bg.r, data[i * 4 + 1] - bg.g, data[i * 4 + 2] - bg.b);
  const distPx = (i: number, j: number) =>
    Math.hypot(data[i * 4] - data[j * 4], data[i * 4 + 1] - data[j * 4 + 1], data[i * 4 + 2] - data[j * 4 + 2]);

  // 2) 테두리에서 배경을 채워 나간다
  const isBg = new Uint8Array(N);
  const inBox = (x: number, y: number) => x >= bx0 && x <= bx1 && y >= by0 && y <= by1;
  if (box) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!inBox(x, y)) isBg[y * w + x] = 1;
  const queue = new Int32Array(N);
  let qh = 0,
    qt = 0;
  for (const s of seeds)
    if (!isBg[s] && distBg(s) < T * 1.6) {
      isBg[s] = 1;
      queue[qt++] = s;
    }
  while (qh < qt) {
    const i = queue[qh++];
    const x = i % w,
      y = (i / w) | 0;
    const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
    for (const j of nb) {
      if (j < 0 || isBg[j]) continue;
      const d = distBg(j);
      if (d < T || (d < T * 2 && distPx(i, j) < 7)) {
        isBg[j] = 1;
        queue[qt++] = j;
      }
    }
  }
  return isBg;
}

export function detectStrapQuad({ source, tap, box }: DetectInput): Pt[] | null {
  const { k, w, h, data } = analysisData(source);
  const N = w * h;
  const bx0 = box ? Math.max(0, Math.floor(box.x * k)) : 0;
  const by0 = box ? Math.max(0, Math.floor(box.y * k)) : 0;
  const bx1 = box ? Math.min(w - 1, Math.ceil((box.x + box.w) * k)) : w - 1;
  const by1 = box ? Math.min(h - 1, Math.ceil((box.y + box.h) * k)) : h - 1;
  if (bx1 - bx0 < 8 || by1 - by0 < 8) return null;

  const isBg = backgroundMask(data, w, h, box ? { x0: bx0, y0: by0, x1: bx1, y1: by1 } : undefined);
  const queue = new Int32Array(N);

  // 3) 누른 곳(또는 박스 안 가장 큰 덩어리)의 전경 덩어리
  const label = new Int32Array(N).fill(-1);
  const grow = (start: number, id: number) => {
    let a = 0,
      b = 0;
    queue[b++] = start;
    label[start] = id;
    while (a < b) {
      const i = queue[a++];
      const x = i % w,
        y = (i / w) | 0;
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const j of nb)
        if (j >= 0 && !isBg[j] && label[j] < 0) {
          label[j] = id;
          queue[b++] = j;
        }
    }
    return b;
  };

  let comp = -1;
  if (tap) {
    const tx = Math.round(tap.x * k),
      ty = Math.round(tap.y * k);
    let bestD = Infinity,
      bestI = -1;
    const R = 18;
    for (let dy = -R; dy <= R; dy++)
      for (let dx = -R; dx <= R; dx++) {
        const x = tx + dx,
          y = ty + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const i = y * w + x;
        if (!isBg[i] && dx * dx + dy * dy < bestD) {
          bestD = dx * dx + dy * dy;
          bestI = i;
        }
      }
    if (bestI < 0) return null;
    grow(bestI, 0);
    comp = 0;
  } else {
    let id = 0,
      bestSize = 0;
    for (let i = 0; i < N; i++)
      if (!isBg[i] && label[i] < 0) {
        const size = grow(i, id);
        if (size > bestSize) {
          bestSize = size;
          comp = id;
        }
        id++;
      }
    if (comp < 0) return null;
  }

  // 4) 덩어리의 외곽 점 → 볼록 외곽 → 최소 사각형
  const edge: Pt[] = [];
  let area = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (label[i] !== comp) continue;
      area++;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || label[i - 1] !== comp || label[i + 1] !== comp || label[i - w] !== comp || label[i + w] !== comp)
        edge.push({ x: x + 0.5, y: y + 0.5 });
    }
  const total = (bx1 - bx0 + 1) * (by1 - by0 + 1);
  if (area < 200 || area > total * 0.92) return null;
  const hull = convexHull(edge);
  if (hull.length < 3) return null;
  const rect = minAreaRect(hull);

  // 사진이 비스듬하면 직사각형 모서리를 실제 외곽 점 쪽으로 당긴다
  const refined = rect.map((c) => {
    let best = hull[0],
      bd = Infinity;
    for (const p of hull) {
      const d = (p.x - c.x) ** 2 + (p.y - c.y) ** 2;
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  });
  const quad = polyArea(refined) > polyArea(rect) * 0.8 ? refined : rect;
  return orderQuad(quad.map((p) => ({ x: p.x / k, y: p.y / k })));
}
