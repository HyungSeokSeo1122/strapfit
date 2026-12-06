// 피팅 장면을 고해상도로 그리는 캔버스
// zoomable: 두 손가락 확대·이동, 확대 중 한 손가락 이동, 두 번 탭으로 확대/원래대로, PC 휠 확대
// onSwipe: 확대하지 않은 상태에서 옆으로 밀기 / onTap: 한 번 탭
// store: 여러 칸이 확대 상태를 함께 쓴다 (손동작은 바깥 묶음이 처리하면 gestures={false})
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { fitCamera, renderScene, type SceneOptions } from '../render/scene';
import { onBodyReady } from '../render/photoBody';
import { releaseCanvas } from '../lib/image';
import { attachGestures, clampZoom, IDENTITY, type Zoom, type ZoomStore } from './zoom';

const MAX_CANVAS_PX = 6_000_000;

interface Props {
  opts: SceneOptions;
  class?: string;
  zoomable?: boolean;
  onSwipe?: (dir: 1 | -1) => void;
  onTap?: () => void;
  /** 여러 개를 동시에 그릴 때 메모리를 아끼려고 해상도 상한을 낮춘다 */
  maxPx?: number;
  /** 바뀌면 확대를 원래대로 */
  resetKey?: unknown;
  store?: ZoomStore;
  gestures?: boolean;
}

export function SceneCanvas({ opts, class: cls, zoomable, onSwipe, onTap, maxPx = MAX_CANVAS_PX, resetKey, store, gestures = true }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const own = useRef<Zoom>(IDENTITY);
  const size = useRef({ w: 0, h: 0, k: 1 });
  const cb = useRef({ onSwipe, onTap, zoomable });
  cb.current = { onSwipe, onTap, zoomable };

  const getZoom = () => (store ? store.z : own.current);
  const setZoom = (z: Zoom) => {
    if (store) store.set(z);
    else {
      own.current = z;
      schedule();
    }
  };

  const draw = () => {
    const c = canvasRef.current;
    if (!c || !c.width) return;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    const base = fitCamera(optsRef.current, c.width, c.height);
    const { s, tx, ty } = getZoom();
    const k = size.current.k;
    renderScene(ctx, optsRef.current, { scale: base.scale * s, ox: base.ox * s + tx * k, oy: base.oy * s + ty * k });
  };
  const raf = useRef(0);
  const schedule = () => {
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      draw();
    });
  };

  useLayoutEffect(() => {
    const wrap = wrapRef.current!;
    const c = canvasRef.current!;
    const ro = new ResizeObserver(() => {
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      if (!w || !h) return;
      // 확대해도 깨지지 않게 화면 해상도보다 높게 그린다
      let k = Math.max(2, (window.devicePixelRatio || 1) * 1.5);
      if (w * h * k * k > maxPx) k = Math.sqrt(maxPx / (w * h));
      size.current = { w, h, k };
      c.width = Math.round(w * k);
      c.height = Math.round(h * k);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      if (!store) own.current = clampZoom(own.current, w, h);
      draw();
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  useEffect(() => onBodyReady(schedule), []);
  useEffect(() => () => {
    cancelAnimationFrame(raf.current);
    releaseCanvas(canvasRef.current);
  }, []);
  useEffect(() => store?.subscribe(schedule), [store]);

  useEffect(schedule, [opts.guitar, opts.strap, opts.strapLengthCm, opts.gender, opts.heightCm, opts.leftHanded, opts.outfit, opts.framing]);

  useEffect(() => {
    if (store) return;
    own.current = IDENTITY;
    schedule();
  }, [resetKey]);

  useEffect(() => {
    if (!gestures) return;
    const c = canvasRef.current!;
    return attachGestures(c, {
      getZoom,
      setZoom,
      size: () => size.current,
      local: (e) => {
        const r = c.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
      },
      zoomable: () => !!cb.current.zoomable,
      onSwipe: (d) => cb.current.onSwipe?.(d),
      onTap: () => cb.current.onTap?.(),
    });
  }, [gestures]);

  return (
    <div ref={wrapRef} class={`scene ${zoomable || onSwipe || onTap ? 'scene--touch' : ''} ${cls ?? ''}`}>
      <canvas ref={canvasRef} class="scene__canvas" />
    </div>
  );
}
