// 상세페이지 사진에서 스트랩 한 구간을 쉽게 고른다 (브라우저 안에서만 계산)
// - findStraightPart: 한 번 누른 곳에서 폭·방향을 재고, 곧게 이어지는 구간을 네모로 제안
// - tracePath: 손가락으로 따라 그은 선을 스트랩 가운데로 맞추고 폭을 잰다
import { add, len, mul, norm, perp, sub, type Pt } from '../lib/geometry';
import { analysisData, backgroundMask, orderQuad } from './detect';

const ANALYSIS_PX = 1000;

interface Mask {
  k: number;
  w: number;
  h: number;
  fg: (p: Pt) => boolean;
  rgb: (p: Pt) => [number, number, number];
}

const masks = new WeakMap<HTMLCanvasElement, Map<number, Mask>>();

/** 배경(사진 가장자리와 이어진 같은 색)이 아닌 곳 = 스트랩 쪽 */
function maskOf(src: HTMLCanvasElement, T = 34): Mask {
  let byT = masks.get(src);
  if (!byT) masks.set(src, (byT = new Map()));
  const hit = byT.get(T);
  if (hit) return hit;
  const { k, w, h, data } = analysisData(src, ANALYSIS_PX);
  const bg = backgroundMask(data, w, h, undefined, T);
  const fg = (p: Pt) => {
    const x = Math.round(p.x),
      y = Math.round(p.y);
    return x >= 0 && y >= 0 && x < w && y < h && !bg[y * w + x];
  };
  const rgb = (p: Pt): [number, number, number] => {
    const x = Math.max(0, Math.min(w - 1, Math.round(p.x))),
      y = Math.max(0, Math.min(h - 1, Math.round(p.y)));
    const i = (y * w + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
  const m = { k, w, h, fg, rgb };
  byT.set(T, m);
  return m;
}

/** p에서 u 방향으로 배경을 만날 때까지의 거리 */
function run(m: Mask, p: Pt, u: Pt, max: number): number {
  const step = 0.5;
  for (let t = step; t < max; t += step) if (!m.fg({ x: p.x + u.x * t, y: p.y + u.y * t })) return t - step / 2;
  return max;
}

const dirOf = (deg: number): Pt => ({ x: Math.cos((deg * Math.PI) / 180), y: Math.sin((deg * Math.PI) / 180) });

function nearestFg(m: Mask, p: Pt, r: number): Pt | null {
  if (m.fg(p)) return p;
  let best: Pt | null = null,
    bd = Infinity;
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      const q = { x: p.x + dx, y: p.y + dy };
      const d = dx * dx + dy * dy;
      if (d < bd && m.fg(q)) {
        bd = d;
        best = q;
      }
    }
  return best;
}

/** 최소제곱 직선 y = a + b·x */
function fitLine(xs: number[], ys: number[]) {
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n,
    my = ys.reduce((s, v) => s + v, 0) / n;
  let sxx = 0,
    sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - mx) ** 2;
    sxy += (xs[i] - mx) * (ys[i] - my);
  }
  const b = sxx > 1e-9 ? sxy / sxx : 0;
  return (x: number) => my + b * (x - mx);
}

/**
 * 누른 곳에서 스트랩의 반듯한 구간을 찾아 네 모서리(원본 좌표)를 돌려준다.
 * 스트랩을 가로지르는 가장 짧은 방향 = 폭, 그와 수직 = 길이 방향.
 * 폭이 바뀌거나(접힘·버클·끝) 휘기 시작하는 곳에서 멈춘다.
 */
export function findStraightPart(source: HTMLCanvasElement, tap: Pt): Pt[] | null {
  // 배경과 색이 비슷한 스트랩(연한 민트·크림 등)은 더 엄격하게 배경을 나눠 한 번 더
  for (const T of [34, 16]) {
    const m = maskOf(source, T);
    const p0 = nearestFg(m, mul(tap, m.k), 14);
    if (!p0) continue;
    // 접힌 곳 근처를 누르면 엉뚱한 방향을 잴 수 있어, 누른 곳 둘레 몇 군데도 재 보고 가장 긴 구간을 고른다
    let best: { quad: Pt[]; length: number } | null = null;
    for (const r of [0, 6, 12])
      for (let i = 0; i < (r ? 8 : 1); i++) {
        const a = (i * Math.PI) / 4;
        const p = { x: p0.x + Math.cos(a) * r, y: p0.y + Math.sin(a) * r };
        if (!m.fg(p)) continue;
        const res = straightPart(m, p);
        if (res && (!best || res.length > best.length)) best = res;
      }
    if (best) return orderQuad(best.quad.map((q) => mul(q, 1 / m.k)));
  }
  return null;
}

function straightPart(m: Mask, p0: Pt): { quad: Pt[]; length: number } | null {
  const max = Math.max(m.w, m.h);

  // 1) 폭 방향: 지나는 길이가 가장 짧은 각도
  const chord = (p: Pt, deg: number) => {
    const u = dirOf(deg);
    const a = run(m, p, u, max),
      b = run(m, p, mul(u, -1), max);
    return { a, b, c: a + b };
  };
  let best = { deg: 0, a: 0, b: 0, c: Infinity };
  for (let deg = 0; deg < 180; deg += 3) {
    const r = chord(p0, deg);
    if (r.c < best.c) best = { deg, ...r };
  }
  // 가운데로 옮겨 한 번 더 정밀하게
  let center = add(p0, mul(dirOf(best.deg), (best.a - best.b) / 2));
  const coarse = best.deg;
  best.c = Infinity;
  for (let deg = coarse - 4; deg <= coarse + 4; deg += 0.5) {
    const r = chord(center, deg);
    if (r.c < best.c) best = { deg, ...r };
  }
  const W = best.c;
  if (W < 5 || W > max * 0.6) return null;
  const uw = dirOf(best.deg);
  center = add(center, mul(uw, (best.a - best.b) / 2));
  const d = perp(uw);

  /** 폭 방향으로 가로지른 줄의 평균 색 */
  const rowColor = (q: Pt, hi: number, lo: number) => {
    const c = [0, 0, 0];
    const n = 9;
    for (let j = 0; j < n; j++) {
      const e = lo + ((hi - lo) * (j + 0.5)) / n;
      const v = m.rgb(add(q, mul(uw, e)));
      for (let ch = 0; ch < 3; ch++) c[ch] += v[ch] / n;
    }
    return c;
  };
  const cdist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  // 2) 길이 방향으로 양쪽을 걸으며 폭과 가운데를 잰다
  const step = Math.max(1, W * 0.08);
  const tolW = W * 0.12 + 1.5;
  const samples: { s: number; hi: number; lo: number }[] = [{ s: 0, hi: W / 2, lo: -W / 2 }];
  for (const sign of [1, -1]) {
    let o = 0,
      bad = 0;
    // 처음 색에서 크게 달라지면 (가죽 탭, 버클 등) 멈춘다
    const rows = [rowColor(center, W / 2, -W / 2)];
    let recent = rows[0];
    for (let s = sign * step; Math.abs(s) < max; s += sign * step) {
      const q = add(add(center, mul(d, s)), mul(uw, o));
      if (!m.fg(q)) break;
      const a = run(m, q, uw, W * 2),
        b = run(m, q, mul(uw, -1), W * 2);
      const no = o + (a - b) / 2;
      // 처음 잰 가운데 선에서 벗어나면 휘거나 다른 구간(접힌 곳)으로 넘어간 것
      if (Math.abs(a + b - W) > tolW || Math.abs(no) > W * 0.1 + 1.5) {
        if (++bad >= 2) break;
        continue;
      }
      const col = rowColor(q, a, -b);
      recent = recent.map((v, ch) => v * 0.5 + col[ch] * 0.5);
      // 무늬가 있으면 줄마다 색이 원래 달라지므로, 지금까지 흩어진 정도에 맞춰 기준을 늘린다
      const ref = [0, 1, 2].map((ch) => rows.reduce((t, x) => t + x[ch], 0) / rows.length);
      const spread = rows.reduce((t, x) => t + cdist(x, ref), 0) / rows.length;
      if (rows.length >= 3 && cdist(recent, ref) > Math.max(26, spread * 2.5)) break;
      rows.push(col);
      bad = 0;
      o = no;
      samples.push({ s, hi: o + (a + b) / 2, lo: o - (a + b) / 2 });
    }
  }
  if (samples.length < 3) return null;

  // 3) 양쪽 테두리를 직선으로 맞추고, 끝(접힘 근처)은 조금 잘라낸다
  const ss = samples.map((x) => x.s);
  const hi = fitLine(ss, samples.map((x) => x.hi));
  const lo = fitLine(ss, samples.map((x) => x.lo));
  let s0 = Math.min(...ss),
    s1 = Math.max(...ss);
  const trim = Math.min(W * 0.15, (s1 - s0) * 0.1);
  s0 += trim;
  s1 -= trim;
  const inset = W * 0.03 + 0.7;
  const at = (s: number, e: number) => add(add(center, mul(d, s)), mul(uw, e));
  const quad = [at(s0, hi(s0) - inset), at(s1, hi(s1) - inset), at(s1, lo(s1) + inset), at(s0, lo(s0) + inset)];
  return { quad, length: s1 - s0 };
}

/** 점들을 같은 간격으로 다시 찍는다 */
function resample(pts: Pt[], spacing: number): Pt[] {
  if (pts.length < 2) return pts.slice();
  const out = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i];
    const l = len(sub(b, a));
    let t = spacing - carry;
    while (t <= l) {
      out.push(add(a, mul(sub(b, a), t / l)));
      t += spacing;
    }
    carry = l - (t - spacing);
  }
  const last = pts[pts.length - 1];
  if (len(sub(last, out[out.length - 1])) > spacing * 0.3) out.push(last);
  return out;
}

/** 이동 평균 (양 끝은 그대로 둔다) */
function smooth<T extends number | Pt>(vals: T[], r: number): T[] {
  if (r < 1) return vals.slice();
  return vals.map((_, i) => {
    const a = Math.max(0, i - r),
      b = Math.min(vals.length - 1, i + r);
    const k = Math.min(i - a, b - i);
    const lo = i - k,
      hi = i + k;
    if (typeof vals[i] === 'number') {
      let s = 0;
      for (let j = lo; j <= hi; j++) s += vals[j] as number;
      return (s / (hi - lo + 1)) as T;
    }
    let x = 0,
      y = 0;
    for (let j = lo; j <= hi; j++) {
      x += (vals[j] as Pt).x;
      y += (vals[j] as Pt).y;
    }
    return { x: x / (hi - lo + 1), y: y / (hi - lo + 1) } as T;
  });
}

const normals = (pts: Pt[]) => pts.map((_, i) => perp(norm(sub(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)]))));

export interface TracedPath {
  /** 스트랩 가운데 선 (원본 좌표) */
  pts: Pt[];
  /** 스트랩 폭 (원본 px) */
  width: number;
}

/** 손가락으로 따라 그은 선 → 스트랩 가운데 선과 폭 */
export function tracePath(source: HTMLCanvasElement, raw: Pt[]): TracedPath | null {
  const m = maskOf(source);
  const SP = 2;
  let pts = smooth(resample(raw.map((p) => mul(p, m.k)), SP), 4);
  if (pts.length < 6) return null;
  const max = Math.max(m.w, m.h) * 0.4;

  // 1) 선 위 곳곳에서 수직으로 폭을 잰다
  let ns = normals(pts);
  const meas = pts.map((p, i) => {
    if (!m.fg(p)) return null;
    const a = run(m, p, ns[i], max),
      b = run(m, p, mul(ns[i], -1), max);
    return { a, b };
  });
  const widths = meas.filter((x) => x).map((x) => x!.a + x!.b).sort((x, y) => x - y);
  if (widths.length < 4) return null;
  const W = widths[Math.floor(widths.length / 2)];
  if (W < 4) return null;

  // 2) 스트랩 밖으로 나간 양 끝은 버린다
  const ok = meas.map((x) => !!x && Math.abs(x.a + x.b - W) < W * 0.3);
  const first = ok.indexOf(true),
    last = ok.lastIndexOf(true);
  if (first < 0 || last - first < 3) return null;
  pts = pts.slice(first, last + 1);
  ns = ns.slice(first, last + 1);
  const okIn = ok.slice(first, last + 1);
  const measIn = meas.slice(first, last + 1);

  // 3) 손가락이 한쪽으로 치우친 만큼 가운데로 옮긴다 (못 잰 곳은 이웃 값으로)
  let offs: number[] = measIn.map((x, i) => (okIn[i] && x ? (x.a - x.b) / 2 : NaN));
  for (let i = 0; i < offs.length; i++)
    if (Number.isNaN(offs[i])) {
      let l = i - 1,
        r = i + 1;
      while (l >= 0 && Number.isNaN(offs[l])) l--;
      while (r < offs.length && Number.isNaN(offs[r])) r++;
      offs[i] = l >= 0 && r < offs.length ? (offs[l] + offs[r]) / 2 : l >= 0 ? offs[l] : r < offs.length ? offs[r] : 0;
    }
  offs = smooth(offs, Math.max(2, Math.round(W / SP / 2)));
  const centered = smooth(resample(pts.map((p, i) => add(p, mul(ns[i], offs[i]))), SP), 3);
  if (centered.length < 3) return null;
  return { pts: centered.map((p) => mul(p, 1 / m.k)), width: (W * 0.94) / m.k };
}
