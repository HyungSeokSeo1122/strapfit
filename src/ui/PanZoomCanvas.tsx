// 한 손가락: 도구(칠하기·점 찍기), 두 손가락: 확대·이동 하는 캔버스
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { Pt } from '../lib/geometry';
import { blockBrowserZoom } from './zoom';
import { releaseCanvas } from '../lib/image';

export interface View {
  /** 내용 1px → 화면 css px */
  s: number;
  tx: number;
  ty: number;
}

export type ToolPhase = 'start' | 'move' | 'end' | 'cancel';

interface Props {
  contentW: number;
  contentH: number;
  /** 처음 맞출 영역 (내용 좌표). 없으면 전체 */
  fitRect?: { x: number; y: number; w: number; h: number };
  render: (ctx: CanvasRenderingContext2D, view: View, dpr: number) => void;
  onTool?: (phase: ToolPhase, p: Pt, screen: Pt) => void;
  /** 바뀌면 다시 그린다 */
  version: unknown;
  class?: string;
}

const MAX_CANVAS_PX = 4_000_000;

export const toContent = (v: View, sx: number, sy: number): Pt => ({ x: (sx - v.tx) / v.s, y: (sy - v.ty) / v.s });

export function PanZoomCanvas({ contentW, contentH, fitRect, render, onTool, version, class: cls }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ s: 1, tx: 0, ty: 0 });
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  // 사용자가 직접 확대·이동하기 전까지는 화면 크기가 바뀌면 다시 맞춘다
  const userMoved = useRef(false);
  const renderRef = useRef(render);
  renderRef.current = render;
  const toolRef = useRef(onTool);
  toolRef.current = onTool;

  const draw = () => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const { dpr } = size.current;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderRef.current(ctx, view.current, dpr);
  };
  const raf = useRef(0);
  const schedule = () => {
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      draw();
    });
  };

  const fit = () => {
    const { w, h } = size.current;
    const r = fitRect ?? { x: 0, y: 0, w: contentW, h: contentH };
    const s = Math.min(w / r.w, h / r.h) * 0.92;
    view.current = { s, tx: w / 2 - (r.x + r.w / 2) * s, ty: h / 2 - (r.y + r.h / 2) * s };
  };

  useLayoutEffect(() => {
    const wrap = wrapRef.current!;
    const c = canvasRef.current!;
    const ro = new ResizeObserver(() => {
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      let dpr = window.devicePixelRatio || 1;
      if (w * h * dpr * dpr > MAX_CANVAS_PX) dpr = Math.sqrt(MAX_CANVAS_PX / (w * h));
      size.current = { w, h, dpr };
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      if (!userMoved.current && w > 0 && h > 0) fit();
      draw();
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  useEffect(() => () => releaseCanvas(canvasRef.current), []);
  useEffect(() => {
    schedule();
  }, [version]);

  // 포인터 처리
  useEffect(() => {
    const c = canvasRef.current!;
    const pointers = new Map<number, Pt>();
    let toolActive = false;
    let pinch: { d: number; mid: Pt; view: View } | null = null;

    const local = (e: PointerEvent): Pt => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const pinchState = () => {
      const [a, b] = [...pointers.values()];
      return { d: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    };

    const down = (e: PointerEvent) => {
      c.setPointerCapture(e.pointerId);
      const p = local(e);
      pointers.set(e.pointerId, p);
      if (pointers.size === 1) {
        toolActive = true;
        toolRef.current?.('start', toContent(view.current, p.x, p.y), p);
      } else if (pointers.size === 2) {
        if (toolActive) {
          toolActive = false;
          toolRef.current?.('cancel', { x: 0, y: 0 }, p);
        }
        pinch = { ...pinchState(), view: { ...view.current } };
        userMoved.current = true;
      }
      schedule();
    };
    const move = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      const p = local(e);
      pointers.set(e.pointerId, p);
      if (pinch && pointers.size >= 2) {
        const now = pinchState();
        const k = now.d / (pinch.d || 1);
        const v0 = pinch.view;
        const s = Math.max(0.05, Math.min(v0.s * k, 40));
        // 두 손가락 가운데 점이 같은 내용을 가리키도록
        const cx = (pinch.mid.x - v0.tx) / v0.s;
        const cy = (pinch.mid.y - v0.ty) / v0.s;
        view.current = { s, tx: now.mid.x - cx * s, ty: now.mid.y - cy * s };
      } else if (toolActive) {
        toolRef.current?.('move', toContent(view.current, p.x, p.y), p);
      }
      schedule();
    };
    const up = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      const p = local(e);
      pointers.delete(e.pointerId);
      if (toolActive && pointers.size === 0) {
        toolActive = false;
        toolRef.current?.('end', toContent(view.current, p.x, p.y), p);
      }
      if (pointers.size < 2) pinch = null;
      schedule();
    };
    const wheel = (e: WheelEvent) => {
      // PC: 휠로 확대
      e.preventDefault();
      userMoved.current = true;
      const r = c.getBoundingClientRect();
      const mx = e.clientX - r.left,
        my = e.clientY - r.top;
      const v = view.current;
      const k = Math.exp(-e.deltaY * 0.0015);
      const s = Math.max(0.05, Math.min(v.s * k, 40));
      const cx = (mx - v.tx) / v.s,
        cy = (my - v.ty) / v.s;
      view.current = { s, tx: mx - cx * s, ty: my - cy * s };
      schedule();
    };

    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', wheel, { passive: false });
    const unblock = blockBrowserZoom(c);
    return () => {
      unblock();
      c.removeEventListener('pointerdown', down);
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('pointercancel', up);
      c.removeEventListener('wheel', wheel);
    };
  }, []);

  return (
    <div ref={wrapRef} class={`pz ${cls ?? ''}`}>
      <canvas ref={canvasRef} class="pz__canvas" />
    </div>
  );
}

/** 투명한 곳을 보여주는 체크무늬 */
export function drawChecker(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const size = 12;
  ctx.fillStyle = '#3a3734';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#2e2c2a';
  for (let y = 0; y < h; y += size)
    for (let x = (y / size) % 2 ? size : 0; x < w; x += size * 2) ctx.fillRect(x, y, size, size);
}
