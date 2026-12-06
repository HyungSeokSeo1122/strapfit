// 피팅 장면: 마네킹 + 내 기타 + 스트랩
// 좌표 단위는 cm (mannequin.ts와 같음)
import type { Guitar } from '../guitar/types';
import { add, applySim, dot, lerp, mul, norm, perp, polylineLength, quadPoints, sub, type Pt, type Similarity } from '../lib/geometry';
import { buildStrip } from '../strap/texture';
import type { Strap } from '../strap/types';
import { drawShirtBody, drawSleeves, type Outfit } from './clothes';
import { drawArms, drawTorso, HEIGHT_RANGE, landmarks, makeBody, type Body, type Gender } from './mannequin';
import { drawPhotoBody, hasPhotoBody, shoulderLine } from './photoBody';
import { cumulative, drawSolidBand, drawTexturedBand } from './strapMesh';

export interface SceneOptions {
  guitar: Guitar | null;
  strap?: Strap | null;
  /** 스트랩 전체 길이 (cm). 없으면 기본 높이 */
  strapLengthCm?: number | null;
  gender: Gender;
  heightCm: number;
  leftHanded: boolean;
  /** 마네킹 옷 (없으면 옷 없이) */
  outfit?: Outfit | null;
  /** 화면 맞춤: full = 전신과 기타 전체, upper = 머리~허벅지 (좁은 칸용, 기타 넥 끝은 잘린다) */
  framing?: 'full' | 'upper';
}

/** 기타를 메었을 때 넥이 올라가는 각도 */
const NECK_ANGLE_DEG = 24;
const DEFAULT_WIDTH_CM = 5;
/** 길이 슬라이더로 기타가 움직이는 범위 (기본 위치 기준, 아래로 +) */
const DROP_RANGE = { min: -20, max: 35 };

export interface Placement {
  sim: Similarity;
  headDir: Pt;
  pinBottom: Pt;
  pinTop: Pt;
  alongAxis: (t: number) => Pt;
}

/**
 * 위 핀을 반대쪽 혼으로 옮긴 위치 (cutout 좌표).
 * 오른손 기타를 왼손으로(또는 그 반대로) 메면 기타가 위아래로 뒤집혀서 위 핀이 아래쪽 혼에 온다.
 * 지미 헨드릭스처럼 핀을 위로 올라온 혼으로 옮겨 단 것으로 친다.
 * 원래 핀이 자기 혼 끝에서 떨어진 만큼, 반대쪽 혼 끝에서 같은 만큼 떨어진 곳에 둔다.
 */
const altPinCache = new WeakMap<Guitar, Pt | null>();
function flippedTopPin(g: Guitar): Pt | null {
  if (altPinCache.has(g)) return altPinCache.get(g)!;
  let out: Pt | null = null;
  try {
    out = findFlippedTopPin(g);
  } catch (e) {
    console.error(e);
  }
  altPinCache.set(g, out);
  return out;
}

function findFlippedTopPin(g: Guitar): Pt | null {
  const { cutout, axis } = g;
  const c = axis.center;
  let d = axis.dir;
  if (dot(sub(g.pinBottom, c), d) > 0) d = mul(d, -1); // d: 헤드 쪽
  const n = perp(d);
  const rel = sub(g.pinTop, c);
  const aT = dot(rel, d),
    qT = dot(rel, n);
  const sgn = Math.sign(qT);
  // 위 핀이 거의 가운데 줄 위에 있으면 뒤집어도 위치가 같다
  if (Math.abs(qT) < axis.lengthPx * 0.04) return null;
  const minQ = Math.abs(qT) * 0.5;
  // 헤드(줄감개)가 혼으로 잡히지 않게 바디 근처만 본다
  const maxA = aT + axis.lengthPx * 0.15;

  const w = cutout.width,
    h = cutout.height;
  const data = cutout.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  const solid = (x: number, y: number) => {
    const xi = Math.round(x),
      yi = Math.round(y);
    return xi >= 0 && yi >= 0 && xi < w && yi < h && data[(yi * w + xi) * 4 + 3] > 128;
  };
  // 양쪽 혼 끝: 가운데 줄에서 충분히 떨어진 곳 중 헤드 쪽으로 가장 멀리 나간 점
  let tipSame: { a: number; q: number } | null = null;
  let tipOther: { a: number; q: number } | null = null;
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      if (data[(y * w + x) * 4 + 3] <= 128) continue;
      const v = { x: x - c.x, y: y - c.y };
      const a = dot(v, d),
        q = dot(v, n);
      if (a > maxA) continue;
      if (q * sgn > minQ) {
        if (!tipSame || a > tipSame.a) tipSame = { a, q };
      } else if (-q * sgn > minQ) {
        if (!tipOther || a > tipOther.a) tipOther = { a, q };
      }
    }
  }
  if (!tipSame || !tipOther) return null;
  // 같은 거리만큼 반대쪽에 (가로 방향은 거울처럼)
  let a = tipOther.a + (aT - tipSame.a);
  const q = tipOther.q - (qT - tipSame.q);
  const at = (a: number) => add(c, add(mul(d, a), mul(n, q)));
  // 혼 밖으로 나가면 몸통 쪽으로 조금씩 들인다
  for (let i = 0; i < 200 && !solid(at(a).x, at(a).y); i++) a -= 1;
  const p = at(a);
  return solid(p.x, p.y) ? p : null;
}

/**
 * 핀이 기타 바깥(빈 곳)에 찍혔으면 가장 가까운 기타 가장자리 조금 안쪽으로 옮긴다 (cutout 좌표).
 * 손가락으로 찍으면 가장자리에서 살짝 벗어나기 쉽고, 그러면 가죽 탭이 허공에 떠 보인다.
 */
const snapCache = new WeakMap<Guitar, Map<string, Pt>>();
function snapInside(g: Guitar, p: Pt): Pt {
  let m = snapCache.get(g);
  if (!m) snapCache.set(g, (m = new Map()));
  const key = `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  const hit = m.get(key);
  if (hit) return hit;
  const c = g.cutout;
  const w = c.width,
    h = c.height;
  const data = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] > 200;
  // 기타 긴 축을 따라 자른 단면의 폭 (넥·헤드처럼 가는 곳에는 핀이 없으니 그쪽으로 끌어가지 않는다)
  const { center, dir: ad, minP, lengthPx: L } = g.axis;
  const widthAt = new Float32Array(Math.ceil(L) + 2);
  for (let y = 0; y < h; y += 2)
    for (let x = 0; x < w; x += 2)
      if (solid(x, y)) {
        const i = Math.round((x - center.x) * ad.x + (y - center.y) * ad.y - minP);
        if (i >= 0 && i < widthAt.length) widthAt[i] += 4;
      }
  // 단면 폭을 조금 부드럽게 (한 칸짜리 들쭉날쭉 없애기)
  const thick = (x: number, y: number) => {
    const i = Math.round((x - center.x) * ad.x + (y - center.y) * ad.y - minP);
    let sum = 0,
      n = 0;
    for (let k = i - 4; k <= i + 4; k++)
      if (k >= 0 && k < widthAt.length) {
        sum += widthAt[k];
        n++;
      }
    return n > 0 && sum / n > L * 0.12;
  };
  let out = p;
  const px = Math.round(p.x),
    py = Math.round(p.y);
  if (!solid(px, py)) {
    const R = Math.round(L * 0.05);
    let best: Pt | null = null,
      bd = Infinity;
    for (let y = py - R; y <= py + R; y++)
      for (let x = px - R; x <= px + R; x++) {
        const d = (x - px) ** 2 + (y - py) ** 2;
        if (d < bd && d <= R * R && solid(x, y) && thick(x, y)) {
          bd = d;
          best = { x, y };
        }
      }
    if (best) {
      // 가장자리에서 조금 더 안쪽 (핀이 기타 테두리 위에 박히게)
      const dir = norm(sub(best, p));
      const inset = Math.max(2, L * 0.006);
      const q = add(best, mul(dir, inset));
      out = solid(Math.round(q.x), Math.round(q.y)) ? q : best;
    }
  }
  m.set(key, out);
  return out;
}

/** 기타 사진을 뒤집지 않고 회전·크기·위치만 바꿔 마네킹에 건다. drop: 기본 위치보다 아래로 (cm) */
export function placeGuitar(g: Guitar, body: Body, side: 1 | -1, drop = 0): Placement {
  const { axis } = g;
  let dir = axis.dir;
  let minP = axis.minP;
  let maxP = axis.maxP;
  if (dot(sub(g.pinBottom, axis.center), dir) > 0) {
    dir = mul(dir, -1);
    [minP, maxP] = [-maxP, -minP];
  }
  const scale = g.lengthCm / axis.lengthPx;
  const a = (NECK_ANGLE_DEG * Math.PI) / 180;
  const target = { x: side * Math.cos(a), y: -Math.sin(a) };
  const angle = Math.atan2(target.y, target.x) - Math.atan2(dir.y, dir.x);
  const localAt = (t: number) => add(axis.center, mul(dir, minP + (maxP - minP) * t));
  const base: Similarity = { scale, angle, tx: 0, ty: 0 };
  const bodyRef = applySim(base, localAt(0.24));
  const want = { x: -side * 0.03 * body.H, y: body.y(0.555) + drop };
  const sim: Similarity = { scale, angle, tx: want.x - bodyRef.x, ty: want.y - bodyRef.y };
  let pinTop = applySim(sim, g.mount === 'pins' ? snapInside(g, g.pinTop) : g.pinTop);
  if (g.mount === 'pins') {
    // 위 핀이 넥 아래쪽으로 갔으면 (기타가 뒤집힌 경우) 위로 올라온 혼으로 옮긴다
    let up = perp(target);
    if (up.y > 0) up = mul(up, -1);
    if (dot(sub(pinTop, applySim(sim, axis.center)), up) < 0) {
      const alt = flippedTopPin(g);
      if (alt) pinTop = applySim(sim, alt);
    }
  }
  return {
    sim,
    headDir: target,
    pinBottom: applySim(sim, snapInside(g, g.pinBottom)),
    pinTop,
    alongAxis: (t) => applySim(sim, localAt(t)),
  };
}

/** 기타 위치와 스트랩 경로 */
function rig(opts: SceneOptions, g: Guitar, drop: number) {
  const body = makeBody(opts.gender, opts.heightCm);
  const side: 1 | -1 = opts.leftHanded ? -1 : 1;
  const lm = landmarks(body, side);
  const pl = placeGuitar(g, body, side, drop);

  const pB = pl.pinBottom;
  const S = lm.shoulderStrap;
  // 이미지 마네킹은 어깨선에서 잘라 내므로 조금 더 길게 그린다
  const over = hasPhotoBody() ? { x: S.x - side * 0.4, y: S.y - 4 } : { x: S.x + side * 0.6, y: S.y - 0.9 };
  let front: Pt[];
  let headStrapStart: Pt | null = null;
  if (g.mount === 'headstock') {
    const tie = pl.pinTop;
    headStrapStart = add(sub(tie, mul(pl.headDir, 5)), { x: 0, y: 3.2 });
    const sag = add(lerp(headStrapStart, S, 0.45), { x: 0, y: 2.5 });
    front = [...quadPoints(headStrapStart, sag, S, 32), over];
  } else {
    const pT = pl.pinTop;
    const mid = lerp(pT, S, 0.5);
    front = [...quadPoints(pT, { x: mid.x - side * 1.5, y: mid.y + 1 }, S), over];
  }
  // 아래 핀 → 등을 비스듬히 가로질러 반대쪽 어깨로. 몸통보다 먼저 그려서
  // 몸 옆선에서 저절로 가려지게 한다 (끝점은 항상 몸통 안쪽에 둔다)
  const T = lerp(pB, S, 0.62);
  const back = quadPoints(pB, add(lerp(pB, T, 0.5), { x: -side * 1, y: 1 }), T);
  // 그 뒤로 등에 가려진 채 어깨 너머까지 가는 길이
  const hiddenLen = Math.hypot(S.x - T.x, S.y - T.y) * 1.1 + 8;
  const total = polylineLength(back) + hiddenLen + polylineLength(front);
  return { body, side, lm, pl, back, front, headStrapStart, total };
}

/** 스트랩 길이 슬라이더 범위와 기본값 */
export function strapLengthRange(opts: SceneOptions) {
  if (!opts.guitar) return null;
  const at = (d: number) => rig(opts, opts.guitar!, d).total;
  return { min: Math.ceil(at(DROP_RANGE.min)), max: Math.floor(at(DROP_RANGE.max)), def: Math.round(at(0)) };
}

/** 원하는 스트랩 길이가 되도록 기타 높이를 찾는다 */
function solveDrop(opts: SceneOptions, g: Guitar): number {
  const L = opts.strapLengthCm;
  if (!L) return 0;
  let lo = DROP_RANGE.min,
    hi = DROP_RANGE.max;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    if (rig(opts, g, mid).total < L) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** 탭이 좁아지는 구간에서는 띠가 옆으로 삐져나오므로, 핀에서 이만큼은 띠를 그리지 않는다 (cm) */
const TAB_COVER_CM = 4.6;

/** 경로의 앞쪽 dist 만큼을 잘라낸다 (pts[0]에서부터 잰 거리) */
function trimStart(pts: Pt[], s: number[], dist: number): { pts: Pt[]; s: number[] } {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (acc + seg >= dist) {
      const t = seg > 0 ? (dist - acc) / seg : 0;
      return {
        pts: [lerp(pts[i - 1], pts[i], t), ...pts.slice(i)],
        s: [s[i - 1] + (s[i] - s[i - 1]) * t, ...s.slice(i)],
      };
    }
    acc += seg;
  }
  return { pts: [], s: [] };
}

/** 스트랩 끝 가죽 탭의 테두리 (inset 만큼 안쪽으로 줄인 모양 = 박음질 선) */
function tabPath(ctx: CanvasRenderingContext2D, at: Pt, d: Pt, n: Pt, hw: number, rt: number, len: number) {
  const P = (along: number, across: number) => add(add(at, mul(d, along)), mul(n, across));
  const k = 0.55;
  const taper = Math.min(len * 0.6, rt + 2.2);
  ctx.beginPath();
  let q = P(len, hw);
  ctx.moveTo(q.x, q.y);
  q = P(taper, hw);
  ctx.lineTo(q.x, q.y);
  // 넓은 쪽 → 핀을 감싸는 둥근 끝
  let c1 = P(taper * 0.45, hw),
    c2 = P(rt * 0.6, rt);
  q = P(0, rt);
  ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, q.x, q.y);
  c1 = P(-rt * k, rt);
  c2 = P(-rt, rt * k);
  q = P(-rt, 0);
  ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, q.x, q.y);
  c1 = P(-rt, -rt * k);
  c2 = P(-rt * k, -rt);
  q = P(0, -rt);
  ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, q.x, q.y);
  c1 = P(rt * 0.6, -rt);
  c2 = P(taper * 0.45, -hw);
  q = P(taper, -hw);
  ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, q.x, q.y);
  q = P(len, -hw);
  ctx.lineTo(q.x, q.y);
  ctx.closePath();
}

/** 기타 사진의 불투명한 곳인지 (장면 좌표 p) */
const alphaCache = new WeakMap<HTMLCanvasElement, Uint8ClampedArray>();
function insideGuitar(g: Guitar, sim: Similarity, p: Pt): boolean {
  const c = g.cutout;
  let data = alphaCache.get(c);
  if (!data) {
    data = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
    alphaCache.set(c, data);
  }
  // 장면 → 사진 좌표 (회전·크기를 거꾸로)
  const dx = p.x - sim.tx,
    dy = p.y - sim.ty;
  const cs = Math.cos(-sim.angle) / sim.scale,
    sn = Math.sin(-sim.angle) / sim.scale;
  const x = Math.round(cs * dx - sn * dy),
    y = Math.round(sn * dx + cs * dy);
  return x >= 0 && y >= 0 && x < c.width && y < c.height && data[(y * c.width + x) * 4 + 3] > 128;
}

/** 핀에서 스트랩 쪽으로 뻗는 가죽 탭이 대부분 기타 몸통 위를 지나는지 → 그렇다면 실제로는 기타 뒤에 가려진다 */
function tabBehindGuitar(g: Guitar, sim: Similarity, at: Pt, toward: Pt): boolean {
  const d = norm(sub(toward, at));
  let n = 0,
    inside = 0;
  for (let t = 2; t <= 6.2; t += 0.4) {
    n++;
    if (insideGuitar(g, sim, add(at, mul(d, t)))) inside++;
  }
  return inside / n > 0.35;
}

/** 핀에 걸린 스트랩 끝 가죽 탭(검정) + 핀. capOnly: 핀 둘레만 (나머지는 기타 뒤에 가려진 경우) */
function drawStrapEnd(ctx: CanvasRenderingContext2D, at: Pt, toward: Pt, width: number, worldPerPx: number, capOnly = false) {
  const d = norm(sub(toward, at));
  const n = perp(d);
  const hw = width * 0.5 + 0.12;
  const rt = Math.min(1.75, width * 0.36);
  const len = 6.2;
  ctx.save();
  if (capOnly) {
    ctx.beginPath();
    ctx.arc(at.x, at.y, rt + 0.05, 0, Math.PI * 2);
    ctx.clip();
  }
  // 가죽 면 (폭 방향으로 살짝 밝기 차이를 줘서 두께감)
  const a = add(at, mul(n, hw)),
    b = sub(at, mul(n, hw));
  const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
  grad.addColorStop(0, '#2f2d2b');
  grad.addColorStop(0.45, '#1c1b1a');
  grad.addColorStop(1, '#121111');
  ctx.save();
  if (!capOnly) {
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 0.7 / worldPerPx;
    ctx.shadowOffsetY = 0.3 / worldPerPx;
  }
  tabPath(ctx, at, d, n, hw, rt, len);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = Math.max(0.1, worldPerPx);
  ctx.strokeStyle = 'rgba(255,255,255,0.13)';
  ctx.stroke();
  // 박음질
  tabPath(ctx, at, d, n, hw - 0.42, rt - 0.42, len - 0.45);
  ctx.setLineDash([0.34, 0.28]);
  ctx.lineWidth = 0.11;
  ctx.strokeStyle = 'rgba(214,206,192,0.6)';
  ctx.stroke();
  ctx.setLineDash([]);
  // 핀 구멍에서 이어지는 칼집
  const slit = add(at, mul(d, 1.5));
  ctx.beginPath();
  ctx.moveTo(at.x, at.y);
  ctx.lineTo(slit.x, slit.y);
  ctx.lineWidth = 0.16;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.stroke();
  // 핀
  const pin = ctx.createRadialGradient(at.x - 0.2, at.y - 0.25, 0.05, at.x, at.y, 0.75);
  pin.addColorStop(0, '#f4f1ea');
  pin.addColorStop(0.6, '#b9b4ab');
  pin.addColorStop(1, '#77726b');
  ctx.beginPath();
  ctx.arc(at.x, at.y, 0.72, 0, Math.PI * 2);
  ctx.fillStyle = pin;
  ctx.fill();
  ctx.lineWidth = 0.08;
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(at.x, at.y, 0.26, 0, Math.PI * 2);
  ctx.fillStyle = '#6f6a63';
  ctx.fill();
  ctx.restore();
}

/** 헤드에 묶는 끈 */
function drawHeadLace(ctx: CanvasRenderingContext2D, at: Pt, headDir: Pt, strapStart: Pt) {
  const n = perp(headDir);
  ctx.save();
  ctx.strokeStyle = '#ece6da';
  ctx.lineWidth = 0.45;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.ellipse(at.x, at.y, 0.9, 2.6, Math.atan2(n.y, n.x) - Math.PI / 2, 0, Math.PI * 2);
  ctx.stroke();
  const bottom = add(at, mul(n, 2.2 * (n.y > 0 ? 1 : -1)));
  for (const off of [-0.6, 0.6]) {
    ctx.beginPath();
    ctx.moveTo(bottom.x + off * headDir.x, bottom.y + off * headDir.y);
    ctx.lineTo(strapStart.x + off, strapStart.y);
    ctx.stroke();
  }
  ctx.restore();
}

export interface Camera {
  scale: number;
  ox: number;
  oy: number;
}

/** 장면 전체가 화면에 들어오도록 카메라를 정한다 (스트랩 길이가 바뀌어도 화면이 흔들리지 않게 기본 위치 기준) */
export function fitCamera(opts: SceneOptions, w: number, h: number, pad = 0.04): Camera {
  const body = makeBody(opts.gender, opts.heightCm);
  const side: 1 | -1 = opts.leftHanded ? -1 : 1;
  if (opts.framing === 'upper') {
    // 어깨·팔 폭과 아래 핀까지 들어오게, 세로는 머리 위 ~ 허벅지 중간
    let half = 0.15 * body.H;
    if (opts.guitar) {
      const pl = placeGuitar(opts.guitar, body, side);
      half = Math.max(half, Math.abs(pl.pinBottom.x) + 4);
    }
    half *= 1 + pad;
    const top = body.y(1.005),
      bottom = body.y(0.38);
    const scale = Math.min(w / (2 * half), h / ((bottom - top) * (1 + pad)));
    return { scale, ox: w / 2, oy: h / 2 - ((top + bottom) / 2) * scale };
  }
  // 키를 바꿔도 화면 배율은 그대로 둔다: 가장 큰 키 기준으로 맞추고 발 위치를 고정
  // (그래야 키를 바꾸면 마네킹이 커지고 작아지며, 기타 크기는 그대로 보인다)
  let minX = 0,
    maxX = 0;
  let minY = 0;
  const maxY = 1;
  for (const hcm of [HEIGHT_RANGE.min, HEIGHT_RANGE.max, opts.heightCm]) {
    const b = makeBody(opts.gender, hcm);
    minX = Math.min(minX, -0.2 * b.H);
    maxX = Math.max(maxX, 0.2 * b.H);
    minY = Math.min(minY, b.y(1.01));
    if (opts.guitar) {
      const pl = placeGuitar(opts.guitar, b, side);
      const { cutout } = opts.guitar;
      for (const c of [
        { x: 0, y: 0 },
        { x: cutout.width, y: 0 },
        { x: 0, y: cutout.height },
        { x: cutout.width, y: cutout.height },
      ]) {
        const p = applySim(pl.sim, c);
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
      }
    }
  }
  const half = Math.max(-minX, maxX) * (1 + pad);
  const sw = w / (2 * half);
  const sh = h / ((maxY - minY) * (1 + pad * 2));
  const scale = Math.min(sw, sh);
  return { scale, ox: w / 2, oy: h / 2 - ((minY + maxY) / 2) * scale };
}

/** 몸통 + 옷 / 팔 + 소매 */
function drawBody(ctx: CanvasRenderingContext2D, body: Body, outfit: Outfit | null | undefined) {
  if (hasPhotoBody()) return drawPhotoBody(ctx, body, outfit);
  drawTorso(ctx, body);
  if (outfit) drawShirtBody(ctx, body, outfit);
}
function drawArmsDressed(ctx: CanvasRenderingContext2D, body: Body, outfit: Outfit | null | undefined) {
  if (hasPhotoBody()) return; // 몸 이미지에 이미 들어 있다
  drawArms(ctx, body);
  if (outfit) drawSleeves(ctx, body, outfit);
}

export function renderScene(ctx: CanvasRenderingContext2D, opts: SceneOptions, cam: Camera) {
  ctx.save();
  ctx.setTransform(cam.scale, 0, 0, cam.scale, cam.ox, cam.oy);
  ctx.imageSmoothingQuality = 'high';
  const worldPerPx = 1 / cam.scale;

  const g = opts.guitar;
  if (!g) {
    const body = makeBody(opts.gender, opts.heightCm);
    drawBody(ctx, body, opts.outfit);
    drawArmsDressed(ctx, body, opts.outfit);
    ctx.restore();
    return;
  }

  const r = rig(opts, g, solveDrop(opts, g));
  const strap = opts.strap ?? null;
  const W = strap?.widthCm ?? DEFAULT_WIDTH_CM;
  const L = r.total;
  const strip = strap ? buildStrip(strap, L, g.ambient) : null;

  // 스트랩 위 위치: 아래 핀 0 → 몸 뒤 → 어깨 → 위 핀 L
  const sB = cumulative(r.back);
  const sF = cumulative(r.front, L, -1);

  const band = (pts: Pt[], s: number[]) => {
    if (strip) drawTexturedBand(ctx, { pts, s }, W, strip, worldPerPx);
    else drawSolidBand(ctx, pts, W);
  };

  // 1. 아래 핀에서 등 뒤로 넘어가는 스트랩 (몸통이 위에 그려지며 옆선에서 가려진다)
  const backCut = trimStart(r.back, sB, TAB_COVER_CM);
  band(backCut.pts, backCut.s);
  // 2. 마네킹 몸통·머리
  drawBody(ctx, r.body, opts.outfit);
  // 3. 팔
  drawArmsDressed(ctx, r.body, opts.outfit);
  // 4. 위 핀(또는 헤드) → 가슴 앞 → 어깨 위
  const frontCut = g.mount === 'headstock' ? { pts: r.front, s: sF } : trimStart(r.front, sF, TAB_COVER_CM);
  ctx.save();
  if (g.mount === 'pins' && hasPhotoBody()) {
    // 어깨 윗선에서 등 뒤로 넘어가게 자른다
    const line = shoulderLine(r.body, r.side);
    ctx.beginPath();
    ctx.moveTo(-r.side * 1000, line[0].y);
    for (const p of line) ctx.lineTo(p.x, p.y);
    ctx.lineTo(r.side * 1000, line[line.length - 1].y);
    ctx.lineTo(r.side * 1000, 1000);
    ctx.lineTo(-r.side * 1000, 1000);
    ctx.closePath();
    ctx.clip();
  }
  band(frontCut.pts, frontCut.s);
  ctx.restore();
  // 5. 아래쪽 가죽 탭 (기타 뒤로 돌아 들어가므로 기타보다 먼저)
  const backToward = backCut.pts[0] ?? r.lm.shoulderStrap;
  drawStrapEnd(ctx, r.pl.pinBottom, backToward, W, worldPerPx);
  // 위 핀이 넥 아래쪽에 있으면(왼손으로 뒤집어 멘 기타 등) 탭이 기타를 가로지르므로 핀과 탭을 모두 기타 뒤에 그린다
  const topToward = frontCut.pts[0] ?? r.lm.shoulderStrap;
  const topBehind = g.mount === 'pins' && tabBehindGuitar(g, r.pl.sim, r.pl.pinTop, topToward);
  if (topBehind) drawStrapEnd(ctx, r.pl.pinTop, topToward, W, worldPerPx);

  // 6. 기타
  const { sim } = r.pl;
  ctx.save();
  const c = Math.cos(sim.angle) * sim.scale;
  const s = Math.sin(sim.angle) * sim.scale;
  ctx.transform(c, s, -s, c, sim.tx, sim.ty);
  ctx.shadowColor = 'rgba(0,0,0,0.28)';
  ctx.shadowBlur = 1.4 * cam.scale;
  ctx.shadowOffsetY = 0.5 * cam.scale;
  ctx.drawImage(g.cutout, 0, 0);
  ctx.restore();

  // 7. 핀에 걸린 스트랩 끝이 보이게
  drawStrapEnd(ctx, r.pl.pinBottom, backToward, W, worldPerPx, true);
  if (g.mount === 'headstock' && r.headStrapStart) {
    drawHeadLace(ctx, r.pl.pinTop, r.pl.headDir, r.headStrapStart);
  } else {
    // 기타 뒤로 넘어가는 경우(넥 아래쪽 핀)는 핀까지 기타 뒤에 숨긴다 (앞에서 보이지 않는 넥힐·뒷면 핀)
    if (!topBehind) drawStrapEnd(ctx, r.pl.pinTop, topToward, W, worldPerPx);
  }
  ctx.restore();
}
