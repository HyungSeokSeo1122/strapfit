// 기타·스트랩을 저장소 형태(레코드)로 바꿔 넣고, 꺼내서 다시 화면용으로 만든다
import { buildCutout, makeGuitar } from '../guitar/build';
import type { Guitar, GuitarKind, StrapMount } from '../guitar/types';
import type { Pt } from '../lib/geometry';
import { canvasToBlob, ctx2d, loadImage, makeCanvas, releaseCanvas } from '../lib/image';
import type { FillMode, RGB, Strap, StrapWidth } from '../strap/types';
import { getAll, put, remove } from './db';

export interface GuitarRecord {
  v: 1;
  id: string;
  name: string;
  kind: GuitarKind;
  mount: StrapMount;
  lengthCm: number;
  pins: { bottom: Pt; top: Pt };
  photo: Blob;
  mask: Blob;
  createdAt: number;
}

export interface StrapRecord {
  v: 1;
  id: string;
  name: string;
  price: string;
  url: string;
  widthCm: StrapWidth;
  mode: FillMode;
  quad: Pt[];
  path?: { pts: Pt[]; width: number };
  bg: RGB;
  brightness: number;
  warmth: number;
  texture: Blob;
  source: Blob;
  createdAt: number;
}

/** 파일(Blob)을 캔버스로 */
export async function blobToCanvas(blob: Blob, w?: number, h?: number): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const c = makeCanvas(w ?? img.naturalWidth, h ?? img.naturalHeight);
    ctx2d(c).drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// 같은 캔버스를 여러 번 저장할 때 다시 압축하지 않도록
const encoded = new WeakMap<HTMLCanvasElement, Promise<Blob>>();
function textureBlob(c: HTMLCanvasElement): Promise<Blob> {
  let p = encoded.get(c);
  if (!p) {
    p = canvasToBlob(c, 'image/jpeg', 0.92);
    encoded.set(c, p);
  }
  return p;
}

// ---------- 기타 ----------

export async function guitarToRecord(g: Guitar): Promise<GuitarRecord> {
  if (!g.src) throw new Error('guitar source missing');
  return {
    v: 1,
    id: g.id,
    name: g.name,
    kind: g.kind,
    mount: g.mount,
    lengthCm: g.lengthCm,
    pins: g.src.pins,
    photo: g.src.photo,
    mask: g.src.mask,
    createdAt: g.createdAt,
  };
}

export async function guitarFromRecord(r: GuitarRecord): Promise<Guitar | null> {
  const photo = await blobToCanvas(r.photo);
  const mask = await blobToCanvas(r.mask, photo.width, photo.height);
  try {
    const cut = buildCutout(photo, mask);
    if (!cut) return null;
    return makeGuitar({
      id: r.id,
      name: r.name,
      kind: r.kind,
      mount: r.mount,
      cut,
      pins: r.pins,
      lengthCm: r.lengthCm,
      createdAt: r.createdAt,
      src: { photo: r.photo, mask: r.mask, pins: r.pins },
    });
  } finally {
    // 큰 원본 캔버스는 바로 돌려준다 (iPhone 메모리)
    releaseCanvas(photo);
    releaseCanvas(mask);
  }
}

export async function saveGuitar(g: Guitar) {
  await put('guitars', await guitarToRecord(g));
}

export const deleteGuitar = (id: string) => remove('guitars', id);

// ---------- 스트랩 ----------

export async function strapToRecord(s: Strap): Promise<StrapRecord> {
  return {
    v: 1,
    id: s.id,
    name: s.name,
    price: s.price,
    url: s.url,
    widthCm: s.widthCm,
    mode: s.mode,
    quad: s.quad,
    ...(s.path ? { path: s.path } : {}),
    bg: s.bg,
    brightness: s.brightness,
    warmth: s.warmth,
    texture: await textureBlob(s.texture),
    source: s.source,
    createdAt: s.createdAt,
  };
}

export async function strapFromRecord(r: StrapRecord): Promise<Strap> {
  const texture = await blobToCanvas(r.texture);
  encoded.set(texture, Promise.resolve(r.texture));
  return {
    id: r.id,
    name: r.name,
    price: r.price,
    url: r.url,
    widthCm: r.widthCm,
    mode: r.mode,
    quad: r.quad,
    ...(r.path ? { path: r.path } : {}),
    bg: r.bg,
    brightness: r.brightness,
    warmth: r.warmth,
    texture,
    source: r.source,
    createdAt: r.createdAt,
  };
}

export async function saveStrap(s: Strap) {
  await put('straps', await strapToRecord(s));
}

export const deleteStrap = (id: string) => remove('straps', id);

// ---------- 전체 불러오기 ----------

export async function loadLibrary(): Promise<{ guitars: Guitar[]; straps: Strap[]; failed: number }> {
  const [gr, sr] = await Promise.all([getAll<GuitarRecord>('guitars'), getAll<StrapRecord>('straps')]);
  gr.sort((a, b) => a.createdAt - b.createdAt);
  sr.sort((a, b) => a.createdAt - b.createdAt);
  const guitars: Guitar[] = [];
  /** 저장은 되어 있는데 열지 못한 개수 */
  let failed = 0;
  // 한 대씩 차례로 (동시에 열면 메모리를 많이 쓴다)
  for (const r of gr) {
    try {
      const g = await guitarFromRecord(r);
      if (g) guitars.push(g);
      else failed++;
    } catch (e) {
      failed++;
      console.error('guitar load failed', r.id, e);
    }
  }
  const straps: Strap[] = [];
  for (const r of sr) {
    try {
      straps.push(await strapFromRecord(r));
    } catch (e) {
      failed++;
      console.error('strap load failed', r.id, e);
    }
  }
  return { guitars, straps, failed };
}
