// 직접 그린 2D 정면 마네킹 (무채색, 얼굴 디테일 없음)
// 좌표 단위는 cm. x: 오른쪽(보는 사람 기준) +, y: 아래 +, 원점: 두 발 사이 바닥.
import { smoothPath, type Pt } from '../lib/geometry';

export type Gender = 'male' | 'female';

export const DEFAULT_HEIGHT_CM: Record<Gender, number> = { male: 174, female: 161 };
export const HEIGHT_RANGE = { min: 150, max: 195 };

/** 키 대비 비율로 적은 체형 값 */
interface Shape {
  neck: number;
  trap: number;
  shoulderTip: number;
  deltoid: number;
  chest: number;
  waist: number;
  hip: number;
  thigh: number;
  waistY: number;
}

const SHAPES: Record<Gender, Shape> = {
  male: { neck: 0.036, trap: 0.08, shoulderTip: 0.121, deltoid: 0.132, chest: 0.1, waist: 0.084, hip: 0.096, thigh: 0.094, waistY: 0.61 },
  female: { neck: 0.031, trap: 0.07, shoulderTip: 0.106, deltoid: 0.116, chest: 0.094, waist: 0.074, hip: 0.106, thigh: 0.102, waistY: 0.62 },
};

export interface Body {
  H: number;
  gender: Gender;
  s: Shape;
  /** 바닥에서의 높이(비율) → y 좌표 */
  y: (ratio: number) => number;
}

export function makeBody(gender: Gender, heightCm: number): Body {
  return { H: heightCm, gender, s: SHAPES[gender], y: (r) => -r * heightCm };
}

/** 몸의 주요 지점 (side: 오른손잡이 1, 왼손잡이 -1 → 스트랩이 걸리는 어깨 쪽) */
export function landmarks(b: Body, side: 1 | -1) {
  const { H, s, y } = b;
  return {
    /** 스트랩이 지나가는 어깨 위 (승모근 위) */
    shoulderStrap: (b.gender === 'male' ? { x: side * 0.069 * H, y: y(0.846) } : { x: side * 0.064 * H, y: y(0.845) }) as Pt,
    /** 하단 핀 쪽 허리 옆선 (스트랩이 몸 뒤로 넘어가는 곳) */
    waistEdge: { x: -side * s.waist * H, y: y(s.waistY - 0.015) } as Pt,
    waistY: y(s.waistY),
    hipY: y(0.53),
    chestY: y(0.72),
    shoulderY: y(0.81),
  };
}

function mirror(pts: Pt[]): Pt[] {
  return pts.map((p) => ({ x: -p.x, y: p.y }));
}

export function torsoAndLegs(b: Body): Pt[] {
  const { H, s, y } = b;
  const X = (r: number) => r * H;
  // 오른쪽 절반 (위 → 아래 → 가랑이)
  const right: Pt[] = [
    { x: X(s.neck), y: y(0.872) },
    { x: X(s.neck * 1.05), y: y(0.838) },
    { x: X(s.trap), y: y(0.826) },
    { x: X(s.shoulderTip), y: y(0.806) },
    { x: X(s.chest * 1.02), y: y(0.74) },
    { x: X(s.chest * 0.98), y: y(0.69) },
    { x: X(s.waist), y: y(s.waistY) },
    { x: X(s.hip), y: y(0.53) },
    { x: X(s.thigh), y: y(0.475) },
    { x: X(s.thigh * 0.84), y: y(0.4) },
    { x: X(0.058), y: y(0.285) },
    { x: X(0.054), y: y(0.2) },
    { x: X(0.035), y: y(0.05) },
    { x: X(0.046), y: y(0.008) },
    { x: X(0.04), y: y(0) },
    { x: X(0.013), y: y(0) },
    { x: X(0.016), y: y(0.05) },
    { x: X(0.02), y: y(0.2) },
    { x: X(0.021), y: y(0.285) },
    { x: X(0.011), y: y(0.42) },
    { x: X(0.003), y: y(0.468) },
  ];
  const left = mirror(right).reverse();
  return [...right, ...left];
}

export function arm(b: Body, side: 1 | -1): Pt[] {
  const { H, s, y } = b;
  const d = s.deltoid * H;
  const pts: Pt[] = [
    { x: s.shoulderTip * 0.88 * H, y: y(0.818) },
    { x: d, y: y(0.79) },
    { x: d * 1.0, y: y(0.73) },
    { x: d * 0.98, y: y(0.62) },
    { x: d * 0.95, y: y(0.49) },
    { x: d * 0.97, y: y(0.445) },
    { x: d * 0.88, y: y(0.39) },
    { x: d * 0.77, y: y(0.425) },
    { x: d * 0.77, y: y(0.49) },
    { x: d * 0.79, y: y(0.62) },
    { x: s.chest * 1.0 * H, y: y(0.735) },
  ];
  return side === 1 ? pts : mirror(pts);
}

const SKIN = '#b8b3ad';
const SKIN_DARK = '#a29d97';
const LINE = 'rgba(70,66,62,0.35)';

function fillShape(ctx: CanvasRenderingContext2D, pts: Pt[], H: number, fill: string) {
  ctx.beginPath();
  smoothPath(ctx, pts, true);
  const g = ctx.createLinearGradient(-0.15 * H, 0, 0.15 * H, 0);
  g.addColorStop(0, shade(fill, -14));
  g.addColorStop(0.45, shade(fill, 6));
  g.addColorStop(1, shade(fill, -18));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 0.25;
  ctx.strokeStyle = LINE;
  ctx.stroke();
}

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, v + amt));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

/** 몸통·다리·머리 (팔 제외) */
export function drawTorso(ctx: CanvasRenderingContext2D, b: Body) {
  const { H, y } = b;
  fillShape(ctx, torsoAndLegs(b), H, SKIN);
  // 머리
  ctx.beginPath();
  ctx.ellipse(0, y(0.932), 0.047 * H, 0.064 * H, 0, 0, Math.PI * 2);
  const g = ctx.createRadialGradient(-0.015 * H, y(0.95), 0.01 * H, 0, y(0.932), 0.07 * H);
  g.addColorStop(0, shade(SKIN, 10));
  g.addColorStop(1, shade(SKIN, -16));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 0.25;
  ctx.strokeStyle = LINE;
  ctx.stroke();
}

/** 양팔 (기타와 스트랩 일부보다 아래, 몸통보다 위) */
export function drawArms(ctx: CanvasRenderingContext2D, b: Body) {
  fillShape(ctx, arm(b, 1), b.H, SKIN_DARK);
  fillShape(ctx, arm(b, -1), b.H, SKIN_DARK);
}
