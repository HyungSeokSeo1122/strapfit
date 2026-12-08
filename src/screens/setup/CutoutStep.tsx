// 배경 자동 제거 + 지우개/복원 브러시
import { useEffect, useRef, useState } from 'preact/hooks';
import { BG_MODEL, BG_MODEL_MB } from '../../config';
import { removeBackgroundMask, type BgProgress } from '../../lib/bgRemoval';
import type { Pt } from '../../lib/geometry';
import { composeCutout, ctx2d, makeCanvas, releaseCanvas } from '../../lib/image';
import { t } from '../../strings';
import { getFlag, setFlag } from '../../storage/settings';
import { drawChecker, PanZoomCanvas, type ToolPhase, type View } from '../../ui/PanZoomCanvas';

interface Props {
  photo: HTMLCanvasElement;
  mask: HTMLCanvasElement | null;
  onMask: (mask: HTMLCanvasElement) => void;
  onNext: () => void;
}

/** ask: 배경 제거 AI를 처음 받기 전에 먼저 물어보는 상태 */
type Status = { kind: 'check' } | { kind: 'ask' } | { kind: 'idle' } | { kind: 'working'; p: BgProgress | null } | { kind: 'error' };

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

/** 서비스 워커가 배경 제거 AI 파일(모델 조각 전부)을 이미 보관하고 있는지 */
async function hasCachedModel(): Promise<boolean> {
  try {
    if (!('caches' in window) || !(await caches.has('bg-model'))) return false;
    const c = await caches.open('bg-model');
    const res = await c.match('/bg/resources.json');
    if (!res) return false;
    const info = (await res.json())[`/models/${BG_MODEL}`] as { chunks?: { name: string }[] } | undefined;
    if (!info?.chunks?.length) return false;
    for (const ch of info.chunks) if (!(await c.match(`/bg/${ch.name}`))) return false;
    return true;
  } catch {
    return false;
  }
}

export function CutoutStep({ photo, mask, onMask, onNext }: Props) {
  // 이미 한 번 받아 둔 기기면 묻지 않고 바로 시작
  const [status, setStatus] = useState<Status>(mask ? { kind: 'idle' } : getFlag('bgModelReady') ? { kind: 'working', p: null } : { kind: 'check' });
  const [more, setMore] = useState(false);
  const [tool, setTool] = useState<'erase' | 'restore'>('erase');
  const [brush, setBrush] = useState(22); // 화면 기준 반지름(px)
  /** 가장자리 부드럽기 0(딱 잘림)~100(가운데부터 서서히) */
  const [soft, setSoft] = useState(0);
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
  /** 한 번 칠하는 동안: 칠하기 전 마스크 알파와, 이번 획이 닿은 세기(겹쳐도 진해지지 않게 최댓값만 남긴다) */
  const stroke = useRef<{ base: Uint8ClampedArray; hit: Uint8Array } | null>(null);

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
      setFlag('bgModelReady');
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
    } else if (status.kind === 'working') runAuto();
    else if (status.kind === 'check')
      // 이 기능이 생기기 전에 이미 받아 둔 기기: 보관된 파일이 있으면 묻지 않는다
      hasCachedModel().then((yes) => {
        if (yes) {
          setFlag('bgModelReady');
          runAuto();
        } else setStatus({ kind: 'ask' });
      });
  }, []);

  const paint = (from: Pt, to: Pt) => {
    const st = stroke.current;
    if (!mask || !st) return;
    const W = mask.width,
      H = mask.height;
    const r = brush / viewRef.current.s;
    // 가장자리에서 세기가 0→1로 올라가는 폭 (최소 1px은 남겨 계단이 안 보이게)
    const fade = Math.max(1, r * (soft / 100));
    const x0 = Math.max(0, Math.floor(Math.min(from.x, to.x) - r - 1));
    const y0 = Math.max(0, Math.floor(Math.min(from.y, to.y) - r - 1));
    const x1 = Math.min(W, Math.ceil(Math.max(from.x, to.x) + r + 1));
    const y1 = Math.min(H, Math.ceil(Math.max(from.y, to.y) + r + 1));
    if (x1 <= x0 || y1 <= y0) return;
    const w = x1 - x0,
      h = y1 - y0;
    const c = ctx2d(mask);
    const img = c.getImageData(x0, y0, w, h);
    const d = img.data;
    const dx = to.x - from.x,
      dy = to.y - from.y;
    const ll = dx * dx + dy * dy;
    const erase = tool === 'erase';
    for (let y = 0; y < h; y++) {
      const py = y0 + y + 0.5;
      for (let x = 0; x < w; x++) {
        const px = x0 + x + 0.5;
        // 이번 선분까지의 거리
        let tt = ll > 0 ? ((px - from.x) * dx + (py - from.y) * dy) / ll : 0;
        tt = tt < 0 ? 0 : tt > 1 ? 1 : tt;
        const ex = px - (from.x + dx * tt),
          ey = py - (from.y + dy * tt);
        const dist = Math.sqrt(ex * ex + ey * ey);
        if (dist >= r) continue;
        let v = (r - dist) / fade;
        if (v > 1) v = 1;
        v = v * v * (3 - 2 * v); // 부드러운 곡선
        const gi = (y0 + y) * W + x0 + x;
        const hv = Math.round(v * 255);
        if (hv <= st.hit[gi]) continue;
        st.hit[gi] = hv;
        const b = st.base[gi];
        const a = erase ? (b * (255 - hv)) / 255 : b + ((255 - b) * hv) / 255;
        const o = (y * w + x) * 4;
        d[o] = d[o + 1] = d[o + 2] = 255;
        d[o + 3] = a;
      }
    }
    c.putImageData(img, x0, y0);
    refreshCutout(mask, { x: x0, y: y0, w, h });
  };

  const onTool = (phase: ToolPhase, p: Pt, screen: Pt) => {
    if (!mask || status.kind !== 'idle') return;
    if (phase === 'start') {
      const snap = mask.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, mask.width, mask.height);
      undo.current.push(snap);
      if (undo.current.length > UNDO_LIMIT) undo.current.shift();
      setCanUndo(true);
      const base = new Uint8ClampedArray(mask.width * mask.height);
      for (let i = 0; i < base.length; i++) base[i] = snap.data[i * 4 + 3];
      stroke.current = { base, hit: new Uint8Array(base.length) };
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
      stroke.current = null;
    } else {
      last.current = null;
      stroke.current = null;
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
      // 부드러운 브러시면 꽉 차게 칠해지는 안쪽 원을 점선으로
      const inner = brush * (1 - soft / 100);
      if (soft > 0 && inner > 2) {
        ctx.beginPath();
        ctx.arc(cur.x, cur.y, inner, 0, Math.PI * 2);
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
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
        {status.kind === 'ask' && (
          <div class="overlay">
            <div class="ask-card">
              <h3 class="sheet__title">{t.setup.cutout.askTitle}</h3>
              <p class="muted small">{t.setup.cutout.askBody(BG_MODEL_MB)}</p>
              <ul class="ask-card__points">
                {t.setup.cutout.askPoints.map((x) => (
                  <li>✓ {x}</li>
                ))}
              </ul>
              <button class="link-btn small" type="button" onClick={() => setMore(true)}>
                {t.setup.cutout.askMore}
              </button>
              <button class="btn btn--primary" onClick={runAuto}>
                {t.setup.cutout.askAuto}
              </button>
              <button class="btn btn--small" onClick={manualStart}>
                {t.setup.cutout.askManual}
              </button>
            </div>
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
          <label class="slider">
            <span>{t.setup.cutout.brushSoft}</span>
            <input type="range" min={0} max={100} step={5} value={soft} onInput={(e) => setSoft(+(e.target as HTMLInputElement).value)} />
          </label>
          <button class="btn btn--primary" onClick={onNext}>
            {t.common.next}
          </button>
        </div>
      )}
      {more && (
        <div class="sheet-backdrop" role="dialog" aria-modal="true" aria-label={t.about.title} onClick={(e) => e.target === e.currentTarget && setMore(false)}>
          <div class="sheet">
            <h3 class="sheet__title">{t.about.storedTitle}</h3>
            <ul class="ask-card__more">
              {t.about.stored.map((x) => (
                <li>{x.replace('{mb}', String(BG_MODEL_MB))}</li>
              ))}
            </ul>
            <button class="btn btn--primary" onClick={() => setMore(false)}>
              {t.common.close}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
