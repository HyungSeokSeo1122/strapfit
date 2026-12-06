// 반자동 자르기: 한 번 누르기 → 반듯한 구간 자동 제안 → 모서리 끌어 수정
// 휘어진 스트랩은 따라 긋기, 못 찾으면 누른 자리에 기본 네모를 놓고 모서리를 끌어 맞춘다
import { useRef, useState } from 'preact/hooks';
import { len, sub, type Pt } from '../../lib/geometry';
import { detectStrapQuad } from '../../strap/detect';
import { findStraightPart, tracePath, type TracedPath } from '../../strap/segment';
import { t } from '../../strings';
import { drawLoupe } from '../../ui/loupe';
import { drawChecker, PanZoomCanvas, type ToolPhase, type View } from '../../ui/PanZoomCanvas';

type Mode = 'find' | 'adjust' | 'trace' | 'traced';

interface Props {
  source: HTMLCanvasElement;
  quad: Pt[] | null;
  onQuad: (q: Pt[] | null) => void;
  path: TracedPath | null;
  onPath: (p: TracedPath | null) => void;
  /** 같은 사진에서 이어서 자를 때 위에 보여 줄 안내 */
  notice?: string;
  onNext: () => void;
}

const ACCENT = '#c8874a';

export function CropStep({ source, quad, onQuad, path, onPath, notice, onNext }: Props) {
  const [mode, setMode] = useState<Mode>(path ? 'traced' : quad ? 'adjust' : 'find');
  const [notFound, setNotFound] = useState(false);
  const [traceFail, setTraceFail] = useState(false);
  const [found, setFound] = useState(false);
  const [version, setVersion] = useState(0);
  const viewRef = useRef<View>({ s: 1, tx: 0, ty: 0 });
  const drag = useRef<
    | { kind: 'box'; start: Pt; startScreen: Pt; cur: Pt }
    | { kind: 'corner'; i: number; cur: Pt }
    | { kind: 'trace'; pts: Pt[]; cur: Pt }
    | null
  >(null);
  const probe = useRef<{ screen: Pt; content: Pt } | null>(null);
  const shade = useRef<HTMLCanvasElement | null>(null);

  // 자동으로 못 찾았을 때 누른 자리에 놓는 기본 네모 (사진 짧은 변의 15% × 40%, 가로로 긴 모양)
  const defaultQuad = (c: Pt): Pt[] => {
    const m = Math.min(source.width, source.height);
    const hw = Math.min(m * 0.2, source.width / 2),
      hh = Math.min(m * 0.075, source.height / 2);
    const x = Math.max(hw, Math.min(source.width - hw, c.x)),
      y = Math.max(hh, Math.min(source.height - hh, c.y));
    return [
      { x: x - hw, y: y - hh },
      { x: x + hw, y: y - hh },
      { x: x + hw, y: y + hh },
      { x: x - hw, y: y + hh },
    ];
  };

  const onTool = (phase: ToolPhase, p: Pt, screen: Pt) => {
    if (phase === 'cancel') {
      drag.current = null;
      probe.current = null;
      setVersion((v) => v + 1);
      return;
    }
    if (phase === 'start') {
      if (mode === 'find') drag.current = { kind: 'box', start: p, startScreen: screen, cur: p };
      else if (mode === 'adjust' && quad) {
        const s = viewRef.current.s;
        let best = -1,
          bd = 36;
        quad.forEach((c, i) => {
          const d = len(sub(c, p)) * s;
          if (d < bd) {
            bd = d;
            best = i;
          }
        });
        // 모서리가 아닌 곳을 누르면 그 자리에서 다시 찾는다
        drag.current = best >= 0 ? { kind: 'corner', i: best, cur: p } : { kind: 'box', start: p, startScreen: screen, cur: p };
      } else if (mode === 'trace' || mode === 'traced') drag.current = { kind: 'trace', pts: [p], cur: p };
    }
    const d = drag.current;
    if (!d) return;
    d.cur = p;
    if (d.kind === 'trace' && phase === 'move') d.pts.push(p);
    probe.current = d.kind === 'box' || phase === 'end' ? null : { screen, content: p };

    if (phase === 'end') {
      if (d.kind === 'box') {
        const moved = len(sub(screen, d.startScreen));
        const box =
          moved < 10
            ? undefined
            : { x: Math.min(d.start.x, p.x), y: Math.min(d.start.y, p.y), w: Math.abs(p.x - d.start.x), h: Math.abs(p.y - d.start.y) };
        // 한 번 누르기: 반듯한 구간 → 안 되면 예전 방식(덩어리 전체)
        const q = box ? detectStrapQuad({ source, box }) : findStraightPart(source, d.start) ?? detectStrapQuad({ source, tap: d.start });
        onQuad(q ?? defaultQuad(box ? { x: box.x + box.w / 2, y: box.y + box.h / 2 } : d.start));
        setNotFound(!q);
        setFound(!!q);
        setMode('adjust');
      } else if (d.kind === 'corner' && quad) {
        const next = quad.slice();
        next[d.i] = p;
        onQuad(next);
      } else if (d.kind === 'trace') {
        const r = d.pts.length >= 2 ? tracePath(source, d.pts) : null;
        onPath(r);
        setTraceFail(!r);
        setMode(r ? 'traced' : 'trace');
      }
      drag.current = null;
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
    ctx.drawImage(source, 0, 0);
    ctx.restore();
    const S = (q: Pt) => ({ x: q.x * view.s + view.tx, y: q.y * view.s + view.ty });

    const d = drag.current;
    let shown = quad;
    if (quad && d?.kind === 'corner') {
      shown = quad.slice();
      shown[d.i] = d.cur;
    }
    if (mode === 'adjust' && shown) {
      // 고른 부분 밖을 어둡게
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, ctx.canvas.width / dpr, ctx.canvas.height / dpr);
      const q = shown.map(S);
      ctx.moveTo(q[0].x, q[0].y);
      for (let i = q.length - 1; i >= 0; i--) ctx.lineTo(q[i].x, q[i].y);
      ctx.closePath();
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fill('evenodd');
      ctx.beginPath();
      ctx.moveTo(q[0].x, q[0].y);
      for (const c of q) ctx.lineTo(c.x, c.y);
      ctx.closePath();
      ctx.lineWidth = 2;
      ctx.strokeStyle = ACCENT;
      ctx.stroke();
      // 고른 구간이 작으면 모서리 표시도 작게 (누르는 범위는 그대로)
      const minSide = Math.min(...q.map((c, i) => len(sub(q[(i + 1) % 4], c))));
      const rad = Math.max(5, Math.min(10, minSide / 4));
      for (const c of q) {
        ctx.beginPath();
        ctx.arc(c.x, c.y, rad, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = ACCENT;
        ctx.stroke();
      }
      ctx.restore();
    }
    if (mode === 'traced' && path && d?.kind !== 'trace') {
      // 고른 띠 밖을 어둡게 (따로 그린 막에서 띠 모양만 뚫는다)
      const W = ctx.canvas.width,
        H = ctx.canvas.height;
      const veil = (shade.current ??= document.createElement('canvas'));
      veil.width = W;
      veil.height = H;
      const g = veil.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(0, 0, W, H);
      const line = (c2: CanvasRenderingContext2D) => {
        c2.beginPath();
        path.pts.map(S).forEach((c, i) => (i ? c2.lineTo(c.x, c.y) : c2.moveTo(c.x, c.y)));
      };
      g.lineJoin = 'round';
      g.lineCap = 'butt';
      line(g);
      g.lineWidth = path.width * view.s + 4;
      g.globalCompositeOperation = 'source-over';
      g.strokeStyle = ACCENT;
      g.stroke();
      g.globalCompositeOperation = 'destination-out';
      g.lineWidth = path.width * view.s;
      g.stroke();
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(veil, 0, 0);
      ctx.restore();
    }
    if (d?.kind === 'trace') {
      ctx.save();
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = ACCENT;
      ctx.beginPath();
      d.pts.map(S).forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
      ctx.stroke();
      ctx.restore();
    }
    if (d?.kind === 'box') {
      const a = S(d.start),
        b = S(d.cur);
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = ACCENT;
      ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      ctx.restore();
    }
    const pr = probe.current;
    if (pr) drawLoupe(ctx, view, dpr, source, pr.screen, pr.content, ACCENT);
  };

  const c = t.strap.crop;
  const prompt =
    mode === 'find'
      ? notice ?? c.find
      : mode === 'adjust'
        ? notFound
          ? c.notFound
          : found
            ? c.found
            : c.adjust
        : mode === 'trace'
          ? traceFail
            ? c.traceFail
            : c.trace
          : c.traced;
  const reset = (m: Mode) => {
    onQuad(null);
    onPath(null);
    setNotFound(false);
    setTraceFail(false);
    setFound(false);
    setMode(m);
  };

  return (
    <div class="step step--editor">
      <h2 class="step__heading">{t.strap.crop.heading}</h2>
      <p class="step__prompt">{prompt}</p>
      <div class="editor">
        <PanZoomCanvas contentW={source.width} contentH={source.height} render={render} onTool={onTool} version={`${version}-${mode}-${quad?.map((q) => q.x).join()}-${path?.pts.length}`} />
      </div>
      <div class="tools">
        <div class="row">
          <button class={`btn btn--small ${mode === 'find' || mode === 'adjust' ? 'is-on' : ''}`} onClick={() => reset('find')}>
            {c.refind}
          </button>
          <button class={`btn btn--small ${mode === 'trace' || mode === 'traced' ? 'is-on' : ''}`} onClick={() => reset('trace')}>
            {c.traceBtn}
          </button>
        </div>
        <button class="btn btn--primary" disabled={!((mode === 'adjust' && quad) || (mode === 'traced' && path))} onClick={onNext}>
          {t.common.next}
        </button>
      </div>
    </div>
  );
}
