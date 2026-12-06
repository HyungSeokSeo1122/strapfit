// 배경 제거 (IMG.LY @imgly/background-removal, AGPL-3.0)
// 모든 계산은 이 기기의 브라우저 안에서 한다. 사진은 어디에도 보내지 않는다.
// 모델 파일은 우리 사이트의 /bg/ 에서 처음 한 번만 받고, 서비스 워커가 보관한다.
// 다른 도구로 바꿀 때는 이 파일만 교체하면 된다.
import { BG_MODEL } from '../config';
import { canvasToBlob, ctx2d, loadImage, makeCanvas } from './image';

export type BgProgress = { phase: 'download'; ratio: number } | { phase: 'compute' };

/** 사진에서 기타만 남긴 알파 마스크(흰색 + 투명도) 캔버스를 돌려준다 */
export async function removeBackgroundMask(
  photo: HTMLCanvasElement,
  onProgress: (p: BgProgress) => void,
): Promise<HTMLCanvasElement> {
  const { removeBackground } = await import('@imgly/background-removal');
  const input = await canvasToBlob(photo, 'image/jpeg', 0.92);
  const totals = new Map<string, [number, number]>();
  let computing = false;

  const blob = await removeBackground(input, {
    publicPath: new URL('/bg/', location.origin).href,
    model: BG_MODEL,
    device: 'cpu',
    output: { format: 'image/png' },
    progress: (key, current, total) => {
      if (key.startsWith('fetch:')) {
        totals.set(key, [current, total]);
        let c = 0,
          t = 0;
        for (const [a, b] of totals.values()) {
          c += a;
          t += b;
        }
        onProgress({ phase: 'download', ratio: t ? c / t : 0 });
      } else if (!computing && key.startsWith('compute:')) {
        computing = true;
        onProgress({ phase: 'compute' });
      }
    },
  });

  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const mask = makeCanvas(photo.width, photo.height);
    const ctx = ctx2d(mask);
    // 결과 이미지의 투명도만 쓰고, 색은 흰색으로 채운다
    ctx.drawImage(img, 0, 0, mask.width, mask.height);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, mask.width, mask.height);
    return mask;
  } finally {
    URL.revokeObjectURL(url);
  }
}
