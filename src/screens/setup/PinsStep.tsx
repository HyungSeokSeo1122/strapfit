// 스트랩 거는 위치 2곳 탭 (누르고 있으면 확대 돋보기)
// 순서 상관없이 두 곳을 찍으면, 바디 쪽(기타 긴 축에서 넓은 쪽)에 가까운 점을 '아래', 다른 점을 '위'로 정한다
import { useMemo, useRef, useState } from 'preact/hooks';
import type { StrapMount } from '../../guitar/types';
import { len, principalAxis, sub, type Pt } from '../../lib/geometry';
import { t } from '../../strings';
import { drawLoupe } from '../../ui/loupe';
import { drawChecker, PanZoomCanvas, type ToolPhase, type View } from '../../ui/PanZoomCanvas';

interface Props {
  cutout: HTMLCanvasElement;
  bounds: { x: number; y: number; w: number; h: number };
  mount: StrapMount;
  pins: { bottom: Pt | null; top: Pt | null };
  onPins: (p: { bottom: Pt | null; top: Pt | null }) => void;
  onNext: () => void;
  /** 다음 버튼 글자 (핀만 고칠 때는 "저장") */
  nextLabel?: string;
  busy?: boolean;
  error?: string | null;
}

/** 기타 긴 축 위에서 바디 쪽 방향(바디 끝을 향하는 단위 벡터)과 중심. 못 구하면 null */
function bodyDirection(cutout: HTMLCanvasElement) {
  const ax = principalAxis(cutout);
  if (!ax) return null;
  const { width: w, height: h } = cutout;
  const data = cutout.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  // 양 끝 25% 구간의 면적을 비교: 넓은 쪽이 바디, 좁은 쪽이 헤드
  const band = (ax.maxP - ax.minP) * 0.25;
  let low = 0,
    high = 0;
  for (let y = 0; y < h; y += 2)
    for (let x = 0; x < w; x += 2)
      if (data[(y * w + x) * 4 + 3] > 128) {
        const p = (x - ax.center.x) * ax.dir.x + (y - ax.center.y) * ax.dir.y;
        if (p < ax.minP + band) low++;
        else if (p > ax.maxP - band) high++;
      }
  const k = high >= low ? 1 : -1;
  return { center: ax.center, dir: { x: ax.dir.x * k, y: ax.dir.y * k } };
}

export function PinsStep({ cutout, bounds, mount, pins, onPins, onNext, nextLabel, busy, error }: Props) {
  const [version, setVersion] = useState(0);
  const probe = useRef<{ screen: Pt; content: Pt } | null>(null);
  const dragging = useRef<'bottom' | 'top' | null>(null);
  const viewRef = useRef<View>({ s: 1, tx: 0, ty: 0 });
  const body = useMemo(() => bodyDirection(cutout), [cutout]);
  const both = !!pins.bottom && !!pins.top;

  /** 두 점이 다 있으면 바디 쪽에 가까운 점을 아래로 정렬 */
  const sorted = (p: { bottom: Pt | null; top: Pt | null }) => {
    if (!p.bottom || !p.top || !body) return p;
    const proj = (q: Pt) => (q.x - body.center.x) * body.dir.x + (q.y - body.center.y) * body.dir.y;
    return proj(p.bottom) >= proj(p.top) ? p : { bottom: p.top, top: p.bottom };
  };

  const onTool = (phase: ToolPhase, p: Pt, screen: Pt) => {
    if (phase === 'start') {
      // 이미 찍은 점 근처를 누르면 그 점을 옮기고, 아니면 아직 안 찍은 점을 찍는다
      const s = viewRef.current.s;
      const near = (q: Pt | null) => !!q && len(sub(q, p)) * s < 32;
      dragging.current = near(pins.top) ? 'top' : near(pins.bottom) ? 'bottom' : !pins.bottom ? 'bottom' : !pins.top ? 'top' : null;
    }
    const target = dragging.current;
    if (phase === 'cancel' || !target) {
      probe.current = null;
      dragging.current = null;
    } else if (phase === 'end') {
      probe.current = null;
      dragging.current = null;
      onPins(sorted({ ...pins, [target]: p }));
    } else {
      probe.current = { screen, content: p };
    }
    setVersion((v) => v + 1);
  };

  const render = (ctx: CanvasRenderingContext2D, view: View, dpr: number) => {
    viewRef.current = view;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawChecker(ctx, ctx.canvas.width, ctx.canvas.height);
    ctx.restore();
    ctx.save();
    ctx.transform(view.s, 0, 0, view.s, view.tx, view.ty);
    ctx.drawImage(cutout, 0, 0);
    ctx.restore();

    const drag = dragging.current;
    const pr = probe.current;
    const shown = {
      bottom: drag === 'bottom' && pr ? pr.content : pins.bottom,
      top: drag === 'top' && pr ? pr.content : pins.top,
    };
    // 두 점을 다 찍기 전에는 아래/위를 모르니 이름 없이 흰 점으로
    const marker = (q: Pt | null, label: string, color: string) => {
      if (!both) {
        label = '';
        color = '#888';
      }
      if (!q) return;
      const x = q.x * view.s + view.tx,
        y = q.y * view.s + view.ty;
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      if (!label) return;
      ctx.font = '600 12px -apple-system, sans-serif';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.strokeText(label, x + 14, y + 4);
      ctx.fillStyle = '#fff';
      ctx.fillText(label, x + 14, y + 4);
    };
    marker(shown.bottom, t.setup.pins.labelBottom, '#e0703f');
    marker(shown.top, mount === 'headstock' ? t.setup.pins.labelHead : t.setup.pins.labelTop, '#3f8fe0');

    // 돋보기
    if (pr) drawLoupe(ctx, view, dpr, cutout, pr.screen, pr.content, !both ? '#888' : drag === 'top' ? '#3f8fe0' : '#e0703f');
  };

  const prompt = !pins.bottom
    ? mount === 'headstock'
      ? t.setup.pins.firstHead
      : t.setup.pins.first
    : !pins.top
      ? t.setup.pins.second
      : t.setup.pins.adjust;

  return (
    <div class="step step--editor">
      <h2 class="step__heading">{t.setup.pins.heading}</h2>
      <p class="step__prompt">{prompt}</p>
      <div class="editor">
        <PanZoomCanvas
          contentW={cutout.width}
          contentH={cutout.height}
          fitRect={bounds}
          render={render}
          onTool={onTool}
          version={`${version}-${pins.bottom?.x}-${pins.top?.x}`}
        />
      </div>
      <div class="tools">
        <div class="row">
          <button class="btn btn--small" disabled={!pins.bottom} onClick={() => onPins({ bottom: null, top: null })}>
            {t.setup.pins.reset}
          </button>
          <button class="btn btn--primary btn--fill" disabled={!pins.bottom || !pins.top || busy} onClick={onNext}>
            {nextLabel ?? t.common.next}
          </button>
        </div>
        {error && <p class="error">{error}</p>}
      </div>
    </div>
  );
}
