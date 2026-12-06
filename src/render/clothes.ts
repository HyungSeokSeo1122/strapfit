// 마네킹에 입히는 반팔 티셔츠 (단색 8개 / 패턴 2개 / 직접 고른 색)
// 패턴은 모두 코드로 직접 그린 것이다.
import { smoothPath } from '../lib/geometry';
import { ctx2d, makeCanvas } from '../lib/image';
import { arm, torsoAndLegs, type Body } from './mannequin';

export type PatternId = 'flannel' | 'denim';
export type Outfit = { kind: 'solid'; color: string } | { kind: 'pattern'; pattern: PatternId };

/** SPEC 4-5 단색 8개 */
export const SOLID_PRESETS = [
  { id: 'black', color: '#1f1f21' },
  { id: 'white', color: '#f1f0ec' },
  { id: 'heather', color: '#9b9a98' },
  { id: 'navy', color: '#1e2943' },
  { id: 'indigo', color: '#304a6e' },
  { id: 'olive', color: '#646238' },
  { id: 'ecru', color: '#e6dcc6' },
  { id: 'burgundy', color: '#6a1e2b' },
] as const;
export const PATTERNS: PatternId[] = ['flannel', 'denim'];
export const DEFAULT_OUTFIT: Outfit = { kind: 'solid', color: SOLID_PRESETS[0].color };

export const isHexColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

// ---------- 패턴 타일 (직접 그림) ----------

const TILE = 192;
/** 타일 한 장이 실제로 몇 cm 인지 */
const TILE_CM: Record<PatternId, number> = { flannel: 11, denim: 4 };
const tiles = new Map<PatternId, HTMLCanvasElement>();

function rand(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function flannelTile(): HTMLCanvasElement {
  const c = makeCanvas(TILE, TILE);
  const g = ctx2d(c);
  g.fillStyle = '#a32c26';
  g.fillRect(0, 0, TILE, TILE);
  // 굵은 검정 줄 (가로·세로) — 겹치는 곳이 더 진해진다
  const bands: [number, number, string][] = [
    [0, 64, 'rgba(18,14,16,0.72)'],
    [104, 16, 'rgba(18,14,16,0.55)'],
    [140, 6, 'rgba(240,226,200,0.35)'],
    [168, 6, 'rgba(18,14,16,0.6)'],
  ];
  for (const [o, w, col] of bands) {
    g.fillStyle = col;
    g.fillRect(o, 0, w, TILE);
    g.fillRect(0, o, TILE, w);
  }
  // 천의 결 (사선)
  g.globalAlpha = 0.08;
  g.strokeStyle = '#000';
  g.lineWidth = 1;
  for (let i = -TILE; i < TILE * 2; i += 3) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + TILE, TILE);
    g.stroke();
  }
  g.globalAlpha = 1;
  return c;
}

function denimTile(): HTMLCanvasElement {
  const c = makeCanvas(TILE, TILE);
  const g = ctx2d(c);
  g.fillStyle = '#34537e';
  g.fillRect(0, 0, TILE, TILE);
  const r = rand(7);
  // 사선 능직 무늬 + 실 굵기 차이
  for (let i = -TILE; i < TILE * 2; i += 4) {
    g.strokeStyle = `rgba(${r() > 0.5 ? '220,230,245' : '10,20,40'},${0.1 + r() * 0.12})`;
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(i, TILE);
    g.lineTo(i + TILE * 0.5, 0);
    g.stroke();
  }
  // 바랜 점들
  const img = g.getImageData(0, 0, TILE, TILE);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * 26;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  return c;
}

function tileFor(p: PatternId) {
  let t = tiles.get(p);
  if (!t) {
    t = p === 'flannel' ? flannelTile() : denimTile();
    tiles.set(p, t);
  }
  return t;
}

/** 견본 동그라미용 작은 그림 주소 */
export function patternSwatchUrl(p: PatternId): string {
  return tileFor(p).toDataURL('image/png');
}

export function fillStyleFor(ctx: CanvasRenderingContext2D, o: Outfit): string | CanvasPattern {
  if (o.kind === 'solid') return o.color;
  const pat = ctx.createPattern(tileFor(o.pattern), 'repeat');
  if (!pat) return '#555';
  const k = TILE_CM[o.pattern] / TILE;
  pat.setTransform(new DOMMatrix([k, 0, 0, k, 0, 0]));
  return pat;
}

/** 밝은 옷일수록 그림자를 약하게 */
export function luminance(o: Outfit) {
  if (o.kind === 'pattern') return 0.3;
  const n = parseInt(o.color.slice(1), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

/** 입체감: 양옆은 어둡게, 가운데는 살짝 밝게 */
function shade(ctx: CanvasRenderingContext2D, H: number, o: Outfit, x0: number, x1: number, y0: number, y1: number) {
  const dark = 0.18 + (1 - luminance(o)) * 0.1;
  const g = ctx.createLinearGradient(-0.15 * H, 0, 0.15 * H, 0);
  g.addColorStop(0, `rgba(0,0,0,${dark + 0.08})`);
  g.addColorStop(0.45, 'rgba(255,255,255,0.05)');
  g.addColorStop(1, `rgba(0,0,0,${dark + 0.12})`);
  ctx.fillStyle = g;
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
}

const edgeColor = (o: Outfit) => (luminance(o) > 0.6 ? 'rgba(0,0,0,0.22)' : 'rgba(0,0,0,0.4)');

/** 몸통 부분 (몸통 위, 팔 아래) */
export function drawShirtBody(ctx: CanvasRenderingContext2D, b: Body, o: Outfit) {
  const { H, s, y } = b;
  const X = (r: number) => r * H;
  const hemY = y(0.485);
  const nx = X(s.neck * 1.22);
  const neckTop = y(0.846);
  const neckLow = y(0.824);
  ctx.save();
  ctx.beginPath();
  smoothPath(ctx, torsoAndLegs(b), true);
  ctx.clip();
  // 옷이 덮는 영역: 둥근 목선 아래 ~ 밑단
  ctx.beginPath();
  ctx.moveTo(-H, hemY);
  ctx.lineTo(H, hemY);
  ctx.lineTo(H, y(0.95));
  ctx.lineTo(nx, y(0.95));
  ctx.lineTo(nx, neckTop);
  ctx.quadraticCurveTo(0, neckLow - (neckTop - neckLow) * 0.9, -nx, neckTop);
  ctx.lineTo(-nx, y(0.95));
  ctx.lineTo(-H, y(0.95));
  ctx.closePath();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = fillStyleFor(ctx, o);
  ctx.fillRect(-H, y(0.95), 2 * H, hemY - y(0.95));
  shade(ctx, H, o, -H, H, y(0.95), hemY);
  // 가랑이 쪽 밑단이 너무 각지지 않게 살짝 그림자
  ctx.restore();
  // 목 둘레 립 + 밑단 선
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = edgeColor(o);
  ctx.beginPath();
  ctx.moveTo(nx, neckTop);
  ctx.quadraticCurveTo(0, neckLow - (neckTop - neckLow) * 0.9, -nx, neckTop);
  ctx.stroke();
  ctx.lineWidth = 0.35;
  ctx.beginPath();
  ctx.moveTo(-H, hemY - 0.15);
  ctx.lineTo(H, hemY - 0.15);
  ctx.stroke();
  ctx.restore();
}

/** 반팔 소매 (팔 위) */
export function drawSleeves(ctx: CanvasRenderingContext2D, b: Body, o: Outfit) {
  const { H, y } = b;
  for (const side of [1, -1] as const) {
    ctx.save();
    ctx.beginPath();
    smoothPath(ctx, arm(b, side), true);
    ctx.clip();
    // 소매 끝: 바깥쪽이 조금 더 길게 비스듬히
    const inner = side * 0.09 * H,
      outer = side * 0.16 * H;
    const endIn = y(0.708),
      endOut = y(0.718);
    ctx.beginPath();
    ctx.moveTo(inner, y(0.9));
    ctx.lineTo(outer, y(0.9));
    ctx.lineTo(outer, endOut);
    ctx.lineTo(inner, endIn);
    ctx.closePath();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = fillStyleFor(ctx, o);
    ctx.fillRect(-H, y(0.9), 2 * H, endOut - y(0.9) + 1);
    shade(ctx, H, o, -H, H, y(0.9), endOut + 1);
    ctx.restore();
    ctx.lineWidth = 0.4;
    ctx.strokeStyle = edgeColor(o);
    ctx.beginPath();
    ctx.moveTo(inner, endIn);
    ctx.lineTo(outer, endOut);
    ctx.stroke();
    ctx.restore();
  }
}
