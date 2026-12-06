import { principalAxis } from '../lib/geometry';
import { alphaBounds, composeCutout, ctx2d, makeCanvas } from '../lib/image';
import type { Pt } from '../lib/geometry';
import { newId } from '../lib/id';
import type { Guitar, GuitarKind, GuitarSource, StrapMount } from './types';

/** 오려낸 영역만 잘라서 기타 데이터를 만든다 */
export function buildCutout(photo: HTMLCanvasElement, mask: HTMLCanvasElement) {
  const b = alphaBounds(mask);
  if (!b) return null;
  const pad = 4;
  const x = Math.max(0, b.x - pad),
    y = Math.max(0, b.y - pad);
  const w = Math.min(photo.width - x, b.w + pad * 2),
    h = Math.min(photo.height - y, b.h + pad * 2);
  const full = composeCutout(photo, mask);
  const cutout = makeCanvas(w, h);
  ctx2d(cutout).drawImage(full, x, y, w, h, 0, 0, w, h);
  full.width = 0;
  const axis = principalAxis(cutout);
  if (!axis) return null;
  return { cutout, offset: { x, y }, bounds: b, axis, ambient: ambientColor(photo, mask) };
}

/** 기타를 뺀 배경 부분의 평균색 */
function ambientColor(photo: HTMLCanvasElement, mask: HTMLCanvasElement) {
  const w = photo.width,
    h = photo.height;
  const p = photo.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  const m = mask.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  let r = 0,
    g = 0,
    b = 0,
    n = 0;
  for (let i = 0; i < w * h; i += 7) {
    if (m[i * 4 + 3] > 16) continue;
    r += p[i * 4];
    g += p[i * 4 + 1];
    b += p[i * 4 + 2];
    n++;
  }
  return n ? { r: r / n, g: g / n, b: b / n } : undefined;
}

export function makeGuitar(args: {
  name: string;
  kind: GuitarKind;
  mount: StrapMount;
  cut: NonNullable<ReturnType<typeof buildCutout>>;
  pins: { bottom: Pt; top: Pt };
  lengthCm: number;
  id?: string;
  src?: GuitarSource;
  createdAt?: number;
}): Guitar {
  const { cut } = args;
  const shift = (p: Pt) => ({ x: p.x - cut.offset.x, y: p.y - cut.offset.y });
  return {
    id: args.id ?? newId(),
    name: args.name,
    kind: args.kind,
    mount: args.mount,
    cutout: cut.cutout,
    pinBottom: shift(args.pins.bottom),
    pinTop: shift(args.pins.top),
    lengthCm: args.lengthCm,
    axis: cut.axis,
    ambient: cut.ambient,
    src: args.src,
    createdAt: args.createdAt ?? Date.now(),
  };
}
