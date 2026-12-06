// 지금 보이는 피팅(또는 나란히 보기) 화면을 이미지 한 장으로 만든다
// 모두 이 기기 안에서 만든다. 어디에도 보내지 않는다.
import { APP_NAME, BACKGROUND_COLOR } from '../config';
import { ctx2d, makeCanvas } from './image';

export interface ShotCell {
  canvas: HTMLCanvasElement;
  /** 스트랩 이름 · 가격 (없으면 표시 안 함) */
  info?: string;
}

export interface ShotOptions {
  showInfo: boolean;
  showAppName: boolean;
}

const MAX_W = 2160;
const SINGLE_W = 1440;

export function composeShot(cells: ShotCell[], o: ShotOptions): HTMLCanvasElement {
  const n = Math.max(1, cells.length);
  const W = n === 1 ? SINGLE_W : MAX_W;
  const pad = Math.round(W * 0.02);
  const cellW = (W - pad * (n + 1)) / n;
  const aspect = Math.max(...cells.map((c) => c.canvas.height / Math.max(1, c.canvas.width)));
  const cellH = Math.round(cellW * aspect);
  const font = Math.round(Math.max(26, Math.min(64, cellW * 0.058)));
  const hasInfo = o.showInfo && cells.some((c) => c.info);
  const infoH = hasInfo ? Math.round(font * 2.2) : 0;
  const H = pad * 2 + cellH + infoH;

  const out = makeCanvas(W, H);
  const ctx = ctx2d(out);
  ctx.fillStyle = BACKGROUND_COLOR;
  ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingQuality = 'high';

  cells.forEach((c, i) => {
    const x = pad + i * (cellW + pad);
    // 칸 비율이 조금 달라도 가운데 맞춤
    const k = Math.min(cellW / c.canvas.width, cellH / c.canvas.height);
    const dw = c.canvas.width * k,
      dh = c.canvas.height * k;
    ctx.drawImage(c.canvas, x + (cellW - dw) / 2, pad + (cellH - dh) / 2, dw, dh);
    if (hasInfo && c.info) {
      ctx.fillStyle = 'rgba(244,239,232,0.85)';
      ctx.font = `500 ${font}px -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(fit(ctx, c.info, cellW * 0.95), x + cellW / 2, pad + cellH + infoH / 2, cellW);
    }
  });

  if (o.showAppName) {
    // 구석에 작고 반투명하게
    const f = Math.round(Math.max(24, W * 0.022));
    ctx.font = `700 ${f}px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.38)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(APP_NAME, W - pad * 1.2, pad + cellH - pad * 0.4);
  }
  return out;
}

/** 칸보다 긴 글자는 … 으로 줄인다 */
function fit(ctx: CanvasRenderingContext2D, s: string, max: number) {
  if (ctx.measureText(s).width <= max) return s;
  let t = s;
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}

export function shotFilename() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `strapfit-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.jpg`;
}
