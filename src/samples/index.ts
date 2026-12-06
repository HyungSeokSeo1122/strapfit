// 샘플 체험용 기타 1대(무료 사진) + 스트랩 3개(직접 그린 것). 저장하지 않는다.
import { buildCutout, makeGuitar } from '../guitar/build';
import { DEFAULT_LENGTH_CM, type Guitar } from '../guitar/types';
import { ctx2d, loadImage, makeCanvas } from '../lib/image';
import type { RGB, Strap } from '../strap/types';
import { t } from '../strings';
import { leatherTexture, tartanTexture, vintageTexture } from './draw';
// 조건 없는 무료(CC0) 사진. 출처는 같은 폴더의 CREDITS.md 에 적어 둔다.
import electricUrl from './electric.png';

/** 샘플은 같은 조명에서 찍은 것으로 친다 (자동 밝기 보정이 끼어들지 않게) */
const LIGHT: RGB = { r: 236, g: 233, b: 228 };

/** 사진 좌표 기준 스트랩 핀 위치 (위쪽 뿔 끝, 바디 맨 아래). 사진 왼쪽에 8px 여백을 붙여서 x는 원래보다 +8 */
const ELECTRIC_PINS = { top: { x: 74, y: 642 }, bottom: { x: 248, y: 1273 } };

export async function makeSamples(): Promise<{ guitars: Guitar[]; straps: Strap[] }> {
  const guitars: Guitar[] = [];
  const img = await loadImage(electricUrl);
  const canvas = makeCanvas(img.naturalWidth, img.naturalHeight);
  ctx2d(canvas).drawImage(img, 0, 0);
  // 사진이 이미 투명 배경이라 마스크로도 쓴다
  const cut = buildCutout(canvas, canvas);
  if (cut) {
    const g = makeGuitar({
      id: 'sample-electric',
      name: t.sample.electric,
      kind: 'electric',
      mount: 'pins',
      cut,
      pins: ELECTRIC_PINS,
      lengthCm: DEFAULT_LENGTH_CM.electric,
      createdAt: 0,
    });
    guitars.push({ ...g, ambient: LIGHT });
  }

  const strap = (id: string, name: string, texture: HTMLCanvasElement, widthCm: Strap['widthCm'], i: number): Strap => ({
    id,
    name,
    price: '',
    url: '',
    widthCm,
    mode: 'repeat',
    texture,
    source: new Blob(),
    quad: [],
    bg: LIGHT,
    brightness: 0,
    warmth: 0,
    createdAt: i,
  });
  const straps = [
    strap('sample-leather', t.sample.leather, leatherTexture(), 6, 1),
    strap('sample-tartan', t.sample.tartan, tartanTexture(), 5, 2),
    strap('sample-vintage', t.sample.vintage, vintageTexture(), 5, 3),
  ];
  return { guitars, straps };
}
