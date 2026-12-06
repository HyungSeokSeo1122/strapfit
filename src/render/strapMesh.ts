// 스트랩 무늬를 곡선 경로를 따라 사각형 조각(메시)으로 변형해 그린다
import { add, mul, norm, perp, sub, type Pt } from '../lib/geometry';
import type { Strip } from '../strap/texture';

export interface BandPiece {
  /** 경로 점들 (world cm) */
  pts: Pt[];
  /** 각 점의 스트랩 위 위치 (bottom 핀에서부터 cm) */
  s: number[];
}

/** 경로 점들의 누적 거리 */
export function cumulative(pts: Pt[], start = 0, dir: 1 | -1 = 1): number[] {
  const out = [start];
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1] + dir * Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  return out;
}

function edges(pts: Pt[], width: number) {
  const L: Pt[] = [],
    R: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)],
      b = pts[Math.min(pts.length - 1, i + 1)];
    const n = perp(norm(sub(b, a)));
    L.push(add(pts[i], mul(n, width / 2)));
    R.push(sub(pts[i], mul(n, width / 2)));
  }
  return { L, R };
}

/** src 삼각형 → dst 삼각형 아핀 변환으로 그린다 */
function texTri(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement,
  s0: Pt,
  s1: Pt,
  s2: Pt,
  d0: Pt,
  d1: Pt,
  d2: Pt,
  grow: number,
) {
  // 이음새가 보이지 않게 클립을 아주 조금 키운다
  const cx = (d0.x + d1.x + d2.x) / 3,
    cy = (d0.y + d1.y + d2.y) / 3;
  const g = (p: Pt) => {
    const dx = p.x - cx,
      dy = p.y - cy;
    const l = Math.hypot(dx, dy) || 1;
    return { x: p.x + (dx / l) * grow, y: p.y + (dy / l) * grow };
  };
  const e0 = g(d0),
    e1 = g(d1),
    e2 = g(d2);
  const den = (s1.x - s0.x) * (s2.y - s0.y) - (s2.x - s0.x) * (s1.y - s0.y);
  if (Math.abs(den) < 1e-9) return;
  const a = ((d1.x - d0.x) * (s2.y - s0.y) - (d2.x - d0.x) * (s1.y - s0.y)) / den;
  const b = ((d1.y - d0.y) * (s2.y - s0.y) - (d2.y - d0.y) * (s1.y - s0.y)) / den;
  const c = ((d2.x - d0.x) * (s1.x - s0.x) - (d1.x - d0.x) * (s2.x - s0.x)) / den;
  const d = ((d2.y - d0.y) * (s1.x - s0.x) - (d1.y - d0.y) * (s2.x - s0.x)) / den;
  const e = d0.x - a * s0.x - c * s0.y;
  const f = d0.y - b * s0.x - d * s0.y;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(e0.x, e0.y);
  ctx.lineTo(e1.x, e1.y);
  ctx.lineTo(e2.x, e2.y);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  // 필요한 부분만 잘라 그려서 빠르게
  const minX = Math.max(0, Math.floor(Math.min(s0.x, s1.x, s2.x)) - 2);
  const maxX = Math.min(img.width, Math.ceil(Math.max(s0.x, s1.x, s2.x)) + 2);
  if (maxX > minX) ctx.drawImage(img, minX, 0, maxX - minX, img.height, minX, 0, maxX - minX, img.height);
  ctx.restore();
}

/** 무늬 띠 그리기 */
export function drawTexturedBand(ctx: CanvasRenderingContext2D, piece: BandPiece, width: number, strip: Strip, worldPerPx: number) {
  const { pts, s } = piece;
  if (pts.length < 2) return;
  const { L, R } = edges(pts, width);
  const H = strip.canvas.height;
  const W = strip.canvas.width;
  const u = (i: number) => Math.max(0, Math.min(W, s[i] * strip.pxPerCm));

  // 몸에 드리우는 그림자
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(L[0].x, L[0].y);
  for (const p of L) ctx.lineTo(p.x, p.y);
  for (let i = R.length - 1; i >= 0; i--) ctx.lineTo(R[i].x, R[i].y);
  ctx.closePath();
  ctx.shadowColor = 'rgba(0,0,0,0.3)';
  ctx.shadowBlur = 0.9 / worldPerPx;
  ctx.shadowOffsetY = 0.35 / worldPerPx;
  ctx.fillStyle = 'rgba(40,30,25,1)';
  ctx.fill();
  ctx.restore();

  const grow = worldPerPx * 0.6;
  for (let i = 0; i < pts.length - 1; i++) {
    const u0 = u(i),
      u1 = u(i + 1);
    texTri(ctx, strip.canvas, { x: u0, y: 0 }, { x: u1, y: 0 }, { x: u1, y: H }, L[i], L[i + 1], R[i + 1], grow);
    texTri(ctx, strip.canvas, { x: u0, y: 0 }, { x: u1, y: H }, { x: u0, y: H }, L[i], R[i + 1], R[i], grow);
  }

  // 가장자리 살짝 어둡게 (두께감)
  ctx.save();
  ctx.lineWidth = Math.max(0.12, worldPerPx);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  for (const side of [L, R]) {
    ctx.beginPath();
    ctx.moveTo(side[0].x, side[0].y);
    for (const p of side) ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  ctx.restore();
}

/** 무늬가 없을 때(임시) 단색 띠 */
export function drawSolidBand(ctx: CanvasRenderingContext2D, pts: Pt[], width: number) {
  if (pts.length < 2) return;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.strokeStyle = '#4e2e1b';
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.strokeStyle = '#6f4429';
  ctx.lineWidth = width * 0.86;
  ctx.stroke();
  ctx.restore();
}
