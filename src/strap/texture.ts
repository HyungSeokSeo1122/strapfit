// 스트랩 무늬를 경로 길이만큼 이어 붙인 띠 이미지를 만든다 (반복 / 늘리기)
import { ctx2d, makeCanvas } from '../lib/image';
import type { RGB, Strap } from './types';

const STRIP_H = 160;
const MAX_STRIP_W = 8192;

const luma = (c: RGB) => 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** 쇼핑몰 사진과 기타 사진의 조명 차이를 줄이는 보정값 (자동 + 사용자 미세 조정) */
export function lightCorrection(strap: Strap, ambient: RGB | undefined) {
  let gain = 1,
    warm = 0;
  if (ambient) {
    const lg = Math.max(1, luma(ambient)),
      ls = Math.max(1, luma(strap.bg));
    // 쇼핑몰 사진은 보통 밝고 하얗다 → 기타 사진 쪽 밝기로 조금만 맞춘다
    gain = clamp(Math.sqrt(lg / ls), 0.82, 1.03);
    const wg = (ambient.r - ambient.b) / lg,
      ws = (strap.bg.r - strap.bg.b) / ls;
    warm = clamp((wg - ws) * 0.25, -0.06, 0.06);
  }
  gain *= 1 + strap.brightness / 100;
  warm += strap.warmth / 300;
  return { gain, warm };
}

function corrected(src: HTMLCanvasElement, gain: number, warm: number) {
  const out = makeCanvas(src.width, src.height);
  const ctx = ctx2d(out);
  ctx.drawImage(src, 0, 0);
  if (Math.abs(gain - 1) < 0.002 && Math.abs(warm) < 0.002) return out;
  const img = ctx.getImageData(0, 0, out.width, out.height);
  const d = img.data;
  const gr = gain * (1 + warm),
    gb = gain * (1 - warm);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = clamp(d[i] * gr, 0, 255);
    d[i + 1] = clamp(d[i + 1] * gain, 0, 255);
    d[i + 2] = clamp(d[i + 2] * gb, 0, 255);
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

/** 접힘·그림자로 생긴 길이 방향 밝기 차이를 고르게 한다 (반복 무늬는 넓게 평균하면 일정하다) */
function flattenShading(tex: HTMLCanvasElement): HTMLCanvasElement {
  const W = tex.width,
    H = tex.height;
  const win = Math.round(H * 1.5);
  if (W < win * 2) return tex;
  const out = makeCanvas(W, H);
  const ctx = ctx2d(out);
  ctx.drawImage(tex, 0, 0);
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  const col = new Float64Array(W);
  for (let x = 0; x < W; x++) {
    let s = 0;
    for (let y = 0; y < H; y++) {
      const i = (y * W + x) * 4;
      s += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    }
    col[x] = s / H;
  }
  const pre = new Float64Array(W + 1);
  for (let x = 0; x < W; x++) pre[x + 1] = pre[x] + col[x];
  const mean = pre[W] / W;
  if (mean < 8) return tex;
  for (let x = 0; x < W; x++) {
    const a = Math.max(0, x - win),
      b = Math.min(W, x + win + 1);
    const local = (pre[b] - pre[a]) / (b - a);
    const f = clamp(mean / Math.max(1, local), 0.75, 1.35);
    if (Math.abs(f - 1) < 0.01) continue;
    for (let y = 0; y < H; y++) {
      const i = (y * W + x) * 4;
      d[i] = clamp(d[i] * f, 0, 255);
      d[i + 1] = clamp(d[i + 1] * f, 0, 255);
      d[i + 2] = clamp(d[i + 2] * f, 0, 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

/** 끝과 처음을 부드럽게 섞어 이음매가 덜 보이는 반복 조각 */
function seamlessTile(tile: HTMLCanvasElement): HTMLCanvasElement {
  const W = tile.width,
    H = tile.height;
  const b = Math.max(2, Math.round(W * 0.14));
  if (W - b < 8) return tile;
  const out = makeCanvas(W - b, H);
  const ctx = ctx2d(out);
  ctx.drawImage(tile, 0, 0, W - b, H, 0, 0, W - b, H);
  // 조각 끝부분을 앞쪽에 겹쳐 그리며 점점 투명하게
  const tail = makeCanvas(b, H);
  const tctx = ctx2d(tail);
  tctx.drawImage(tile, W - b, 0, b, H, 0, 0, b, H);
  tctx.globalCompositeOperation = 'destination-in';
  const g = tctx.createLinearGradient(0, 0, b, 0);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  tctx.fillStyle = g;
  tctx.fillRect(0, 0, b, H);
  ctx.drawImage(tail, 0, 0);
  return out;
}

export interface Strip {
  canvas: HTMLCanvasElement;
  /** 띠 1cm 당 픽셀 */
  pxPerCm: number;
}

const cache = new Map<string, Strip>();
/** 길이와 상관없는 무늬 조각 (밝기 보정 + 반복 조각 만들기는 무거워서 길이가 바뀔 때마다 다시 하지 않는다) */
const tiles = new Map<string, HTMLCanvasElement>();
const texIds = new WeakMap<HTMLCanvasElement, number>();
let nextTexId = 1;
const texId = (c: HTMLCanvasElement) => {
  let id = texIds.get(c);
  if (!id) texIds.set(c, (id = nextTexId++));
  return id;
};

/** totalCm 길이(스트랩 전체 길이)만큼의 띠 이미지 */
export function buildStrip(strap: Strap, totalCm: number, ambient: RGB | undefined): Strip {
  const { gain, warm } = lightCorrection(strap, ambient);
  const key = [strap.id, strap.mode, strap.widthCm, Math.round(totalCm), gain.toFixed(3), warm.toFixed(3), texId(strap.texture)].join('|');
  const hit = cache.get(key);
  if (hit) return hit;

  const tileKey = [strap.id, strap.mode, gain.toFixed(3), warm.toFixed(3), texId(strap.texture)].join('|');
  let tex = tiles.get(tileKey);
  if (!tex) {
    tex = corrected(strap.texture, gain, warm);
    if (strap.mode !== 'stretch') tex = seamlessTile(flattenShading(tex));
    if (tiles.size > 6) tiles.delete(tiles.keys().next().value!);
    tiles.set(tileKey, tex);
  }
  let pxPerCm = STRIP_H / strap.widthCm;
  let W = Math.ceil(totalCm * pxPerCm);
  if (W > MAX_STRIP_W) {
    pxPerCm *= MAX_STRIP_W / W;
    W = MAX_STRIP_W;
  }
  const H = Math.round(strap.widthCm * pxPerCm);
  const canvas = makeCanvas(W, H);
  const ctx = ctx2d(canvas);
  ctx.imageSmoothingQuality = 'high';
  if (strap.mode === 'stretch') {
    ctx.drawImage(tex, 0, 0, W, H);
  } else {
    const tile = tex;
    const tw = Math.max(4, (tile.width * H) / tile.height);
    for (let x = 0; x < W; x += tw) ctx.drawImage(tile, x, 0, tw + 0.5, H);
  }
  const strip = { canvas, pxPerCm };
  if (cache.size > 6) cache.delete(cache.keys().next().value!);
  cache.set(key, strip);
  return strip;
}

export function clearStripCache(strapId?: string) {
  for (const m of [cache, tiles] as Map<string, unknown>[])
    for (const k of [...m.keys()]) if (!strapId || k.startsWith(strapId + '|')) m.delete(k);
}
