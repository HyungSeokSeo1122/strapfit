// 백업 파일 하나로 내보내기 / 불러오기 (합치기: 이미 있는 것은 그대로, 없는 것만 더한다)
// 파일은 사용자가 직접 저장·전달한다. 앱이 어디로 보내지 않는다.
import { t } from '../strings';
import { DEFAULT_LENGTH_CM, type GuitarKind, type StrapMount } from '../guitar/types';
import type { Pt } from '../lib/geometry';
import { isTouchDevice } from '../lib/platform';
import { safeUrl } from '../lib/url';
import { STRAP_WIDTHS, type FillMode, type RGB, type StrapWidth } from '../strap/types';
import { getAll, getKeys, put } from './db';
import { blobToCanvas, type GuitarRecord, type StrapRecord } from './repo';
import { loadSettings, sanitizeSettings, type Settings } from './settings';
import { releaseCanvas } from '../lib/image';

const FORMAT = 'strapfit-backup';
const VERSION = 1;
const MAX_FILE_BYTES = 400 * 1024 * 1024;

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}

function dataUrlToBlob(u: unknown): Blob | null {
  if (typeof u !== 'string') return null;
  const m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(u);
  if (!m) return null;
  try {
    const bin = atob(m[2]);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return new Blob([out], { type: m[1] });
  } catch {
    return null;
  }
}

export async function makeBackup(): Promise<{ blob: Blob; filename: string }> {
  const [guitars, straps] = await Promise.all([getAll<GuitarRecord>('guitars'), getAll<StrapRecord>('straps')]);
  const g = [];
  for (const r of guitars) g.push({ ...r, photo: await blobToDataUrl(r.photo), mask: await blobToDataUrl(r.mask) });
  const s = [];
  for (const r of straps) s.push({ ...r, texture: await blobToDataUrl(r.texture), source: await blobToDataUrl(r.source) });
  const data = { format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), settings: loadSettings(), guitars: g, straps: s };
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const filename = `strapfit-backup-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.json`;
  return { blob: new Blob([JSON.stringify(data)], { type: 'application/json' }), filename };
}

/** 폰은 공유 창(파일에 저장·카톡 나에게 보내기 등), PC는 다운로드 */
export async function deliverFile(blob: Blob, filename: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], filename, { type: blob.type });
  if (isTouchDevice() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
      // 공유가 안 되면 다운로드로
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return 'downloaded';
}

// ---------- 불러오기: 들어온 값을 하나하나 검사한다 ----------

const num = (v: unknown, min: number, max: number) => (typeof v === 'number' && isFinite(v) && v >= min && v <= max ? v : null);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : null);
const pt = (v: unknown): Pt | null => {
  const o = v as { x?: unknown; y?: unknown } | null;
  const x = num(o?.x, -1e5, 1e5),
    y = num(o?.y, -1e5, 1e5);
  return x === null || y === null ? null : { x, y };
};
const rgb = (v: unknown): RGB | null => {
  const o = v as { r?: unknown; g?: unknown; b?: unknown } | null;
  const r = num(o?.r, 0, 255),
    g = num(o?.g, 0, 255),
    b = num(o?.b, 0, 255);
  return r === null || g === null || b === null ? null : { r, g, b };
};
const id = (v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : null);

function parseGuitar(o: Record<string, unknown>): GuitarRecord | null {
  const kinds: GuitarKind[] = ['electric', 'acoustic', 'bass'];
  const kind = kinds.find((k) => k === o.kind);
  const gid = id(o.id);
  const pins = o.pins as { bottom?: unknown; top?: unknown } | null;
  const bottom = pt(pins?.bottom),
    top = pt(pins?.top);
  const photo = dataUrlToBlob(o.photo),
    mask = dataUrlToBlob(o.mask);
  if (!kind || !gid || !bottom || !top || !photo || !mask) return null;
  const mount: StrapMount = kind === 'acoustic' && o.mount === 'headstock' ? 'headstock' : 'pins';
  return {
    v: 1,
    id: gid,
    name: str(o.name, 30) || t.library.fallbackGuitar,
    kind,
    mount,
    lengthCm: Math.round(num(o.lengthCm, 60, 140) ?? DEFAULT_LENGTH_CM[kind]),
    pins: { bottom, top },
    photo,
    mask,
    createdAt: num(o.createdAt, 0, 1e14) ?? Date.now(),
  };
}

function parseStrap(o: Record<string, unknown>): StrapRecord | null {
  const sid = id(o.id);
  const quad = Array.isArray(o.quad) && o.quad.length === 4 ? o.quad.map(pt) : null;
  const texture = dataUrlToBlob(o.texture),
    source = dataUrlToBlob(o.source);
  const bg = rgb(o.bg);
  if (!sid || !quad || quad.some((q) => !q) || !texture || !source || !bg) return null;
  const pp = o.path as { pts?: unknown; width?: unknown } | null;
  const pathPts = pp && Array.isArray(pp.pts) && pp.pts.length >= 2 && pp.pts.length <= 5000 ? pp.pts.map(pt) : null;
  const pathW = num(pp?.width, 1, 10000);
  const path = pathPts && !pathPts.some((q) => !q) && pathW ? { pts: pathPts as Pt[], width: pathW } : undefined;
  const widthCm = (STRAP_WIDTHS as readonly number[]).includes(o.widthCm as number) ? (o.widthCm as StrapWidth) : 5;
  const mode: FillMode = o.mode === 'stretch' ? 'stretch' : 'repeat';
  return {
    v: 1,
    id: sid,
    name: str(o.name, 40) || t.library.fallbackStrap,
    price: str(o.price, 30) ?? '',
    url: safeUrl(str(o.url, 500) ?? ''),
    widthCm,
    mode,
    quad: quad as Pt[],
    ...(path ? { path } : {}),
    bg,
    brightness: Math.round(num(o.brightness, -30, 30) ?? 0),
    warmth: Math.round(num(o.warmth, -30, 30) ?? 0),
    texture,
    source,
    createdAt: num(o.createdAt, 0, 1e14) ?? Date.now(),
  };
}

/** 그림 파일이 정말 열리는지 확인 */
async function decodes(...blobs: Blob[]) {
  try {
    for (const b of blobs) releaseCanvas(await blobToCanvas(b));
    return true;
  } catch {
    return false;
  }
}

export interface ImportResult {
  guitars: number;
  straps: number;
  /** 이미 있어서 건너뛴 것 */
  existing: number;
  /** 망가져서 못 읽은 것 */
  broken: number;
  /** 이 기기에 아무것도 없었으면 백업의 설정도 쓴다 */
  settings: Settings | null;
}

export class BackupFormatError extends Error {}

export async function importBackup(file: File): Promise<ImportResult> {
  if (file.size > MAX_FILE_BYTES) throw new BackupFormatError('too large');
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new BackupFormatError('not json');
  }
  if (!data || data.format !== FORMAT || typeof data.version !== 'number' || data.version > VERSION) {
    throw new BackupFormatError('not a backup');
  }
  const [gKeys, sKeys] = await Promise.all([getKeys('guitars'), getKeys('straps')]);
  const wasEmpty = gKeys.length === 0 && sKeys.length === 0;
  const have = new Set([...gKeys, ...sKeys]);
  const res: ImportResult = { guitars: 0, straps: 0, existing: 0, broken: 0, settings: null };

  for (const o of Array.isArray(data.guitars) ? data.guitars : []) {
    const r = o && typeof o === 'object' ? parseGuitar(o as Record<string, unknown>) : null;
    if (!r) res.broken++;
    else if (have.has(r.id)) res.existing++;
    else if (!(await decodes(r.photo, r.mask))) res.broken++;
    else {
      await put('guitars', r);
      res.guitars++;
    }
  }
  for (const o of Array.isArray(data.straps) ? data.straps : []) {
    const r = o && typeof o === 'object' ? parseStrap(o as Record<string, unknown>) : null;
    if (!r) res.broken++;
    else if (have.has(r.id)) res.existing++;
    else if (!(await decodes(r.texture, r.source))) res.broken++;
    else {
      await put('straps', r);
      res.straps++;
    }
  }
  if (wasEmpty && data.settings && typeof data.settings === 'object') {
    res.settings = sanitizeSettings(data.settings as Record<string, unknown>);
  }
  return res;
}
