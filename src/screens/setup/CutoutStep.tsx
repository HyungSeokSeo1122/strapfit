// 배경 자동 제거 + 지우개/복원 브러시
import { useEffect, useRef, useState } from 'preact/hooks';
import { BG_MODEL_MB } from '../../config';
import { removeBackgroundMask, type BgProgress } from '../../lib/bgRemoval';
import type { Pt } from '../../lib/geometry';
import { composeCutout, ctx2d, makeCanvas, releaseCanvas } from '../../lib/image';
import { t } from '../../strings';
import { drawChecker, PanZoomCanvas, type ToolPhase, type View } from '../../ui/PanZoomCanvas';

interface Props {
  photo: HTMLCanvasElement;
  mask: HTMLCanvasElement | null;
  onMask: (mask: HTMLCanvasElement) => void;
  onNext: () => void;
}

type Status = { kind: 'idle' } | { kind: 'working'; p: BgProgress | null } | { kind: 'error' };

const UNDO_LIMIT = 4;
const ACCENT = '#f5c26b';

/** 지워진 곳에 덮을 빨간 빗금 무늬 */
function stripePattern(ctx: CanvasRenderingContext2D) {
  const t = makeCanvas(16, 16);
  const g = ctx2d(t);
  g.fillStyle = 'rgba(20, 8, 8, 0.55)';
  g.fillRect(0, 0, 16, 16);
  g.strokeStyle = 'rgba(255, 96, 80, 0.55)';
  g.lineWidth = 3;
  g.beginPath();
  for (const o of [-16, 0, 16]) {
    g.moveTo(o, 16);
    g.lineTo(o + 16, 0);
  }
  g.stroke();
  return ctx.createPattern(t, 'repeat')!;
}

export function CutoutStep({ photo, mask, onMask, onNext }: Props) {
  const [status, setStatus] = useState<Status>(mask ? { kind: 'idle' } : { kind: 'working', p: null });
  const [tool, setTool] = useState<'erase' | 'restore'>('erase');
  const [brush, setBrush] = useState(22); // 화면 기준 반지름(px)
  const [version, setVersion] = useState(0);
  const [canUndo, setCanUndo] = useState(false);
  const [resultOnly, setResultOnly] = useState(false);
  const cutout = useRef<HTMLCanvasElement | null>(null);
  /** 지워진 곳만 빗금이 남는 덮개 */
  const veil = useRef<HTMLCanvasElement | null>(null);
  /** 남긴 부분의 테두리 선 (칠하기를 끝낼 때마다 다시 만든다) */
  const edge = useRef<HTMLCanvasElement | null>(null);
  const undo = useRef<ImageData[]>([]);
  const last = useRef<Pt | null>(null);
  const cursor = useRef<Pt | null>(null);
  const viewRef = useRef<View>({ s: 1, tx: 0, ty: 0 });

  const refreshCutout = (m: HTMLCanvasElement, rect?: { x: number; y: number; w: number; h: number }) => {
    if (!cutout.current) cutout.current = makeCanvas(photo.width, photo.height);
    composeCutout(photo, m, cutout.current, rect);
    // 빗금 덮개: 해당 영역을 빗금으로 채운 뒤 남긴 부분(마스크)만큼 뚫는다
    if (!veil.current) veil.current = makeCanvas(photo.width, photo.height);
    const v = ctx2d(veil.current);
    const r = rect ?? { x: 0, y: 0, w: photo.width, h: photo.height };
    v.save();
    v.beginPath();
    v.rect(r.x, r.y, r.w, r.h);
    v.clip();
    v.clearRect(r.x, r.y, r.w, r.h);
    v.globalCompositeOperation = 'source-over';
    v.fillStyle = stripePattern(v);
    v.fillRect(r.x, r.y, r.w, r.h);
    v.globalCompositeOperation = 'destination-out';
    v.drawImage(m, 0, 0);
    v.restore();
    if (!rect) refreshEdge(m);
  };

  /** 마스크를 사방으로 조금씩 밀어 그린 뒤 원래 마스크를 빼면 테두리만 남는다 */
  const refreshEdge = (m: HTMLCanvasElement) => {
    if (!edge.current) edge.current = makeCanvas(photo.width, photo.height);
    const e = ctx2d(edge.current);
    const k = Math.max(2, Math.round(Math.max(photo.width, photo.height) / 320));
    e.save();
    e.clearRect(0, 0, photo.width, photo.height);
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      e.drawImage(m, Math.cos(ang) * k, Math.sin(ang) * k);
    }
    e.globalCompositeOperation = 'source-in';
    e.fillStyle = ACCENT;
    e.fillRect(0, 0, photo.width, photo.height);
    e.globalCompositeOperation = 'destination-out';
    e.drawImage(m, 0, 0);
    e.restore();
  };

  const runAuto = async () => {
    setStatus({ kind: 'working', p: null });
    // 안내 문구가 먼저 그려지도록 한 프레임 쉰다
    await new Promise((r) => setTimeout(r, 60));
    try {
      const m = await removeBackgroundMask(photo, (p) => setStatus({ kind: 'working', p }));
      refreshCutout(m);
      onMask(m);
      setStatus({ kind: 'idle' });
      setVersion((v) => v + 1);
    } catch (e) {
      console.error(e);
      setStatus({ kind: 'error' });
    }
  };

  const manualStart = () => {
    // 자동이 안 되면 사진 전체에서 시작해 지우개로 지운다
    const m = makeCanvas(photo.width, photo.height);
    const c = ctx2d(m);
    c.fillStyle = '#fff';
    c.fillRect(0, 0, m.width, m.height);
    refreshCutout(m);
    onMask(m);
    setStatus({ kind: 'idle' });
    setVersion((v) => v + 1);
  };

  useEffect(
    () => () => {
      [cutout, veil, edge].forEach((r) => releaseCanvas(r.current));
      undo.current = [];
    },
    [],
  );

  useEffect(() => {
    if (mask) {
      refreshCutout(mask);
      setVersion((v) => v + 1);
    } else runAuto();
  }, []);

  const paint = (from: Pt, to: Pt) => {
    if (!mask) return;
    const r = brush / viewRef.current.s;
    const c = ctx2d(mask);
    c.save();
    c.globalCompositeOperation = tool === 'erase' ? 'destination-out' : 'source-over';
    c.strokeStyle = '#fff';
    c.fillStyle = '#fff';
    c.lineCap = 'round';
    c.lineWidth = r * 2;
    c.beginPath();
    c.moveTo(from.x, from.y);
    c.lineTo(to.x, to.y);
    c.stroke();
    c.restore();
    const x = Math.floor(Math.min(from.x, to.x) - r - 2);
    const y = Math.floor(Math.min(from.y, to.y) - r - 2);
    const w = Math.ceil(Math.abs(to.x - from.x) + r * 2 + 4);
    const h = Math.ceil(Math.abs(to.y - from.y) + r * 2 + 4);
    refreshCutout(mask, { x, y, w, h });
  };

  const onTool = (phase: ToolPhase, p: Pt, screen: Pt) => {
    if (!mask || status.kind !== 'idle') return;
    if (phase === 'start') {
      const snap = mask.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, mask.width, mask.height);
      undo.current.push(snap);
      if (undo.current.length > UNDO_LIMIT) undo.current.shift();
      setCanUndo(true);
      last.current = p;
      paint(p, p);
    } else if (phase === 'move' && last.current) {
      paint(last.current, p);
      last.current = p;
    } else if (phase === 'cancel') {
      // 두 손가락 확대를 시작했다면 방금 칠한 것을 되돌린다
      const snap = undo.current.pop();
      if (snap) {
        ctx2d(mask).putImageData(snap, 0, 0);
        refreshCutout(mask);
      }
      setCanUndo(undo.current.length > 0);
      last.current = null;
    } else {
      last.current = null;
      refreshEdge(mask);
    }
    cursor.current = phase === 'end' || phase === 'cancel' ? null : screen;
    setVersion((v) => v + 1);
  };

  const doUndo = () => {
    const snap = undo.current.pop();
    if (snap && mask) {
      ctx2d(mask).putImageData(snap, 0, 0);
      refreshCutout(mask);
      setVersion((v) => v + 1);
    }
    setCanUndo(undo.current.length > 0);
  };

  const render = (ctx: CanvasRenderingContext2D, view: View) => {
    viewRef.current = view;
    const w = ctx.canvas.width,
      h = ctx.canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawChecker(ctx, w, h);
    ctx.restore();
    ctx.save();
    ctx.transform(view.s, 0, 0, view.s, view.tx, view.ty);
    const ready = cutout.current && status.kind === 'idle';
    if (resultOnly && ready) {
      // 결과만 보기: 남긴 부분만 (남은 배경이 바로 눈에 띈다)
      ctx.drawImage(cutout.current!, 0, 0);
    } else {
      // 원래 사진 위에, 지워진 곳은 빨간 빗금으로 덮고 남긴 곳은 테두리를 그린다
      ctx.drawImage(photo, 0, 0);
      if (ready && veil.current) ctx.drawImage(veil.current, 0, 0);
      if (ready && edge.current && !last.current) ctx.drawImage(edge.current, 0, 0);
    }
    ctx.restore();
    const cur = cursor.current;
    if (cur) {
      ctx.beginPath();
      ctx.arc(cur.x, cur.y, brush, 0, Math.PI * 2);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = tool === 'erase' ? '#ff7b6b' : '#7be08a';
      ctx.stroke();
    }
  };

  const working = status.kind === 'working';
  const p = working ? status.p : null;

  return (
    <div class="step step--editor">
      <h2 class="step__heading">{t.setup.cutout.heading}</h2>
      <div class="editor">
        <PanZoomCanvas contentW={photo.width} contentH={photo.height} render={render} onTool={onTool} version={`${version}-${status.kind}-${tool}-${brush}-${resultOnly}`} />
        {working && (
          <div class="overlay">
            {p?.phase === 'compute' ? (
              <p>{t.setup.cutout.working}</p>
            ) : (
              <>
                <p>{t.setup.cutout.preparing(BG_MODEL_MB)}</p>
                <div class="progress">
                  <div class="progress__bar" style={{ width: `${Math.round((p?.phase === 'download' ? p.ratio : 0) * 100)}%` }} />
                </div>
                <p class="muted small">{t.setup.cutout.preparingOnce}</p>
              </>
            )}
          </div>
        )}
        {status.kind === 'error' && (
          <div class="overlay">
            <p>{t.setup.cutout.error}</p>
            <div class="row">
              <button class="btn btn--small" onClick={runAuto}>
                {t.common.retry}
              </button>
              <button class="btn btn--small" onClick={manualStart}>
                {t.setup.cutout.skipAuto}
              </button>
            </div>
          </div>
        )}
      </div>
      {status.kind === 'idle' && (
        <div class="tools">
          <p class="muted small center">{resultOnly ? t.setup.cutout.resultHint : t.setup.cutout.hint}</p>
          <div class="row">
            <div class="seg">
              <button class={`seg__btn ${tool === 'erase' ? 'is-on' : ''}`} onClick={() => setTool('erase')}>
                {t.setup.cutout.erase}
              </button>
              <button class={`seg__btn ${tool === 'restore' ? 'is-on' : ''}`} onClick={() => setTool('restore')}>
                {t.setup.cutout.restore}
              </button>
            </div>
            <div class="row">
              <button class={`btn btn--small ${resultOnly ? 'is-on' : ''}`} onClick={() => setResultOnly((v) => !v)}>
                {t.setup.cutout.resultOnly}
              </button>
              <button class="btn btn--small" disabled={!canUndo} onClick={doUndo}>
                {t.setup.cutout.undo}
              </button>
            </div>
          </div>
          <label class="slider">
            <span>{t.setup.cutout.brushSize}</span>
            <input type="range" min={6} max={60} value={brush} onInput={(e) => setBrush(+(e.target as HTMLInputElement).value)} />
          </label>
          <button class="btn btn--primary" onClick={onNext}>
            {t.common.next}
          </button>
        </div>
      )}
    </div>
  );
}
