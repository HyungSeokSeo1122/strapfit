// 이미지 마네킹. 티셔츠 부분만 옷 색·패턴으로 다시 칠한다.
// 출처는 assets/CREDITS.md. 좌표 단위는 cm (mannequin.ts와 같음)
import type { Pt } from '../lib/geometry';
import { ctx2d, loadImage, makeCanvas } from '../lib/image';
import femaleUrl from './assets/female.webp';
import femaleShirtUrl from './assets/female-shirt.webp';
import maleUrl from './assets/male.webp';
import maleShirtUrl from './assets/male-shirt.webp';
import { fillStyleFor, luminance, type Outfit } from './clothes';
import type { Body, Gender } from './mannequin';

/** 파일은 아래 좌표의 2배 크기 */
const RES = 2;

interface Spec {
  /** 이미지에서 잰 값 (px): 가운데 x, 발바닥 y, 키 */
  cx: number;
  feet: number;
  height: number;
  /** 옷 패턴 크기를 정하는 기준 키 (cm) */
  cm: number;
  /** 어깨 윗선 (px, 목 → 어깨 끝). 스트랩이 여기서 등 뒤로 넘어간다 */
  shoulder: [number, number][];
}
const SPECS: Record<Gender, Spec> = {
  male: {
    cx: 232, feet: 1426, height: 1423, cm: 174,
    shoulder: [[250, 196], [288, 200], [300, 207], [340, 227], [380, 243], [405, 262]],
  },
  female: {
    cx: 229.5, feet: 1439, height: 1435, cm: 161,
    shoulder: [[248, 196], [279, 204], [297, 215], [319, 225], [350, 235], [371, 245], [386, 265]],
  },
};

type State = 'loading' | 'ready' | 'error';
let state: State = 'loading';
let images: Record<Gender, { img: HTMLImageElement; mask: HTMLImageElement }>;
const waiting = new Set<() => void>();

Promise.all([maleUrl, maleShirtUrl, femaleUrl, femaleShirtUrl].map((u) => loadImage(u)))
  .then(([m, ms, f, fs]) => {
    images = { male: { img: m, mask: ms }, female: { img: f, mask: fs } };
    state = 'ready';
  })
  .catch((e) => {
    console.error(e);
    state = 'error';
  })
  .finally(() => {
    waiting.forEach((f) => f());
    waiting.clear();
  });

/** 이미지가 준비되면 한 번 불러 준다 */
export function onBodyReady(f: () => void): () => void {
  if (state !== 'loading') return () => {};
  waiting.add(f);
  return () => waiting.delete(f);
}

export const hasPhotoBody = () => state !== 'error';

/** 어깨 윗선 (cm, side 쪽) */
export function shoulderLine(b: Body, side: 1 | -1): Pt[] {
  const M = SPECS[b.gender];
  const k = b.H / M.height;
  return M.shoulder.map(([x, y]) => ({ x: side * (x - M.cx) * k, y: (y - M.feet) * k - 0.35 }));
}

/** 옷을 다시 칠하는 높이 (밑단 아래까지) */
const SHIRT_H = 700;
const shirts = new Map<string, HTMLCanvasElement>();
const MAX_SHIRTS = 4;

/** 흰 티셔츠의 주름을 살려 옷 색을 입힌 상반신 그림 */
function shirtFor(gender: Gender, o: Outfit): HTMLCanvasElement {
  const key = `${gender}:${o.kind === 'solid' ? o.color : o.pattern}`;
  const hit = shirts.get(key);
  if (hit) return hit;
  const M = SPECS[gender];
  const { img, mask: shirtMask } = images[gender];
  const w = img.naturalWidth,
    h = SHIRT_H * RES;
  const src = makeCanvas(w, h);
  const sg = ctx2d(src);
  sg.drawImage(img, 0, 0);
  const light = sg.getImageData(0, 0, w, h).data;
  sg.clearRect(0, 0, w, h);
  sg.drawImage(shirtMask, 0, 0);
  const mask = sg.getImageData(0, 0, w, h).data;

  const c = makeCanvas(w, h);
  const g = ctx2d(c);
  g.save();
  const pxPerCm = (M.height * RES) / M.cm;
  g.scale(pxPerCm, pxPerCm);
  g.fillStyle = fillStyleFor(g, o);
  g.fillRect(0, 0, w / pxPerCm, h / pxPerCm);
  g.restore();
  const out = g.getImageData(0, 0, w, h);
  const d = out.data;
  // 어두운 옷은 곱하기만 하면 주름이 사라지므로 밝은 결을 조금 더한다
  const lift = 34 * (1 - luminance(o));
  for (let i = 0; i < d.length; i += 4) {
    const k = mask[i + 3] / 255;
    const s = Math.min(1.04, (light[i] + light[i + 1] + light[i + 2]) / 3 / 236);
    const m = Math.pow(s, 1.7);
    const add = lift * Math.max(0, s - 0.6);
    for (let j = 0; j < 3; j++) d[i + j] = light[i + j] * (1 - k) + (d[i + j] * m + add) * k;
    d[i + 3] = light[i + 3];
  }
  g.putImageData(out, 0, 0);
  if (shirts.size >= MAX_SHIRTS) shirts.delete(shirts.keys().next().value!);
  shirts.set(key, c);
  return c;
}

/** 몸 전체를 그린다 (아직 불러오는 중이면 비워 둔다) */
export function drawPhotoBody(ctx: CanvasRenderingContext2D, b: Body, outfit: Outfit | null | undefined) {
  if (state !== 'ready') return;
  const M = SPECS[b.gender];
  const { img } = images[b.gender];
  const k = b.H / M.height;
  const w = img.naturalWidth / RES,
    h = img.naturalHeight / RES;
  ctx.save();
  ctx.transform(k, 0, 0, k, -M.cx * k, -M.feet * k);
  if (outfit) {
    // 위쪽은 옷을 입힌 그림, 아래쪽은 원래 그림 (이음새가 안 보이게 1px 겹친다)
    const y = SHIRT_H - 1;
    ctx.drawImage(img, 0, y * RES, w * RES, (h - y) * RES, 0, y, w, h - y);
    ctx.drawImage(shirtFor(b.gender, outfit), 0, 0, w, SHIRT_H);
  } else ctx.drawImage(img, 0, 0, w, h);
  ctx.restore();
}
