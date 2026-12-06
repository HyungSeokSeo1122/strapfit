// 손가락 위에 띄우는 확대 돋보기
import type { Pt } from '../lib/geometry';
import type { View } from './PanZoomCanvas';

const R = 56;
const ZOOM = 3;
const OFFSET = 96;

export function drawLoupe(
  ctx: CanvasRenderingContext2D,
  view: View,
  dpr: number,
  source: CanvasImageSource,
  screen: Pt,
  content: Pt,
  color: string,
) {
  const cx = screen.x;
  const cy = Math.max(R + 8, screen.y - OFFSET);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#2e2c2a';
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  const z = view.s * ZOOM;
  ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * (cx - content.x * z), dpr * (cy - content.y * z));
  ctx.drawImage(source, 0, 0);
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 10, cy);
  ctx.lineTo(cx + 10, cy);
  ctx.moveTo(cx, cy - 10);
  ctx.lineTo(cx, cy + 10);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.restore();
}
