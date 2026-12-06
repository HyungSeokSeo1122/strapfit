import { MAX_PHOTO_PX } from '../config';

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext('2d', { willReadFrequently: false });
  if (!ctx) throw new Error('canvas 2d unavailable');
  return ctx;
}

/** iOS Safari에서 큰 캔버스 메모리를 빨리 돌려주도록 비운다 */
export function releaseCanvas(c: HTMLCanvasElement | null | undefined) {
  if (!c) return;
  c.width = 0;
  c.height = 0;
}

/** 이미지 주소를 불러온다 (decode()가 멈추는 환경이 있어 onload를 쓴다) */
export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image load failed'));
    img.src = url;
  });
}

/**
 * 사진 파일을 열어 긴 변이 MAX_PHOTO_PX 이하가 되도록 줄인다.
 * <img>로 그리면 브라우저가 EXIF 회전을 알아서 바로잡는다 (iOS 13.4+, Chrome 81+).
 */
export async function loadPhoto(file: Blob, maxPx = MAX_PHOTO_PX): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const scale = Math.min(1, maxPx / Math.max(w, h));
    const c = makeCanvas(w * scale, h * scale);
    const ctx = ctx2d(c);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function canvasToBlob(c: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), type, quality),
  );
}

/** 사진 × 마스크(알파) = 오려낸 기타 */
export function composeCutout(
  photo: HTMLCanvasElement,
  mask: HTMLCanvasElement,
  target?: HTMLCanvasElement,
  rect?: { x: number; y: number; w: number; h: number },
): HTMLCanvasElement {
  const out = target ?? makeCanvas(photo.width, photo.height);
  const ctx = ctx2d(out);
  const r = rect ?? { x: 0, y: 0, w: photo.width, h: photo.height };
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(photo, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask, 0, 0);
  ctx.restore();
  return out;
}

/** 마스크에서 기타가 있는 영역(경계 상자) */
export function alphaBounds(mask: HTMLCanvasElement, threshold = 24) {
  const { width: w, height: h } = mask;
  const data = mask.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  let minX = w,
    minY = h,
    maxX = -1,
    maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] > threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}
