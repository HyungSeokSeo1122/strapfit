// 샘플 스트랩 무늬 — 전부 코드로 직접 그린 것 (실제 제품·브랜드·로고 없음)
import { ctx2d, makeCanvas } from '../lib/image';

function rand(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

// ---------- 샘플 스트랩 무늬 ----------

export function leatherTexture(): HTMLCanvasElement {
  const c = makeCanvas(900, 150);
  const g = ctx2d(c);
  g.fillStyle = '#6a3f22';
  g.fillRect(0, 0, c.width, c.height);
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const r = rand(3);
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * 22;
    d[i] += n;
    d[i + 1] += n * 0.8;
    d[i + 2] += n * 0.6;
  }
  g.putImageData(img, 0, 0);
  // 가장자리 어둡게 + 바느질
  const edge = g.createLinearGradient(0, 0, 0, c.height);
  edge.addColorStop(0, 'rgba(0,0,0,0.35)');
  edge.addColorStop(0.12, 'rgba(0,0,0,0)');
  edge.addColorStop(0.88, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(0,0,0,0.35)');
  g.fillStyle = edge;
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#ead7b4';
  g.lineWidth = 3;
  g.setLineDash([10, 8]);
  for (const y of [14, c.height - 14]) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(c.width, y);
    g.stroke();
  }
  return c;
}

export function tartanTexture(): HTMLCanvasElement {
  const c = makeCanvas(300, 150);
  const g = ctx2d(c);
  g.fillStyle = '#1f4a34';
  g.fillRect(0, 0, c.width, c.height);
  const bands: [number, number, string][] = [
    [0, 40, 'rgba(18,28,58,0.75)'],
    [60, 10, 'rgba(190,40,38,0.85)'],
    [96, 34, 'rgba(18,28,58,0.75)'],
    [140, 4, 'rgba(236,206,90,0.9)'],
  ];
  for (const [o, w, col] of bands) {
    g.fillStyle = col;
    for (let x = o; x < c.width; x += 150) g.fillRect(x, 0, w, c.height);
    g.fillRect(0, o, c.width, w);
  }
  g.globalAlpha = 0.1;
  g.strokeStyle = '#000';
  for (let i = -c.height; i < c.width; i += 3) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + c.height, c.height);
    g.stroke();
  }
  return c;
}

export function vintageTexture(): HTMLCanvasElement {
  const c = makeCanvas(240, 120);
  const g = ctx2d(c);
  g.fillStyle = '#efe3c8';
  g.fillRect(0, 0, c.width, c.height);
  // 가장자리 띠
  g.fillStyle = '#b5482a';
  g.fillRect(0, 0, c.width, 12);
  g.fillRect(0, c.height - 12, c.width, 12);
  g.fillStyle = '#2f7a78';
  g.fillRect(0, 12, c.width, 4);
  g.fillRect(0, c.height - 16, c.width, 4);
  // 마름모 + 꽃 무늬
  const cy = c.height / 2;
  for (const cx of [60, 180]) {
    g.beginPath();
    g.moveTo(cx - 46, cy);
    g.lineTo(cx, cy - 36);
    g.lineTo(cx + 46, cy);
    g.lineTo(cx, cy + 36);
    g.closePath();
    g.fillStyle = '#2f7a78';
    g.fill();
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      g.beginPath();
      g.ellipse(cx + Math.cos(a) * 13, cy + Math.sin(a) * 13, 11, 6, a, 0, Math.PI * 2);
      g.fillStyle = '#e39a2e';
      g.fill();
    }
    g.beginPath();
    g.arc(cx, cy, 6, 0, Math.PI * 2);
    g.fillStyle = '#b5482a';
    g.fill();
  }
  // 사이 작은 점
  g.fillStyle = '#b5482a';
  for (const x of [0, 120, 240])
    for (const dy of [-22, 0, 22]) {
      g.beginPath();
      g.arc(x, cy + dy, 4, 0, Math.PI * 2);
      g.fill();
    }
  return c;
}
