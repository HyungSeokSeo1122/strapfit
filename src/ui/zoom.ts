// 피팅 그림 확대·이동·밀기·탭 손동작 (한 칸용 / 여러 칸이 함께 확대되는 묶음용 공용)
import type { Pt } from '../lib/geometry';

/** 화면(css px) 기준 확대: 화면점 = s * 원래점 + t */
export interface Zoom {
  s: number;
  tx: number;
  ty: number;
}
export const IDENTITY: Zoom = { s: 1, tx: 0, ty: 0 };
export const MAX_ZOOM = 8;
const DOUBLE_TAP_MS = 300;

/** 확대한 그림이 칸 밖으로 너무 나가지 않게 */
export function clampZoom(z: Zoom, w: number, h: number): Zoom {
  const s = Math.max(1, Math.min(MAX_ZOOM, z.s));
  if (s <= 1.001) return IDENTITY;
  return { s, tx: Math.max(w - w * s, Math.min(0, z.tx)), ty: Math.max(h - h * s, Math.min(0, z.ty)) };
}

function zoomAt(z: Zoom, p: Pt, s: number): Zoom {
  const cx = (p.x - z.tx) / z.s,
    cy = (p.y - z.ty) / z.s;
  return { s, tx: p.x - cx * s, ty: p.y - cy * s };
}

/** 여러 칸이 같은 확대 상태를 나눠 쓰기 위한 저장소 */
export class ZoomStore {
  z: Zoom = IDENTITY;
  private fns = new Set<() => void>();
  set(z: Zoom) {
    this.z = z;
    this.fns.forEach((f) => f());
  }
  subscribe(f: () => void) {
    this.fns.add(f);
    return () => {
      this.fns.delete(f);
    };
  }
}

export interface GestureOptions {
  getZoom: () => Zoom;
  setZoom: (z: Zoom) => void;
  /** 확대 기준이 되는 칸의 크기 (css px) */
  size: () => { w: number; h: number };
  /** 이벤트 위치 → 칸 기준 좌표. 손동작을 시작한 칸(target)을 기준으로 한다 */
  local: (e: PointerEvent, target: EventTarget | null) => Pt;
  zoomable: () => boolean;
  onSwipe?: (dir: 1 | -1) => void;
  onTap?: (target: EventTarget | null) => void;
}

export function attachGestures(el: HTMLElement, o: GestureOptions): () => void {
  const pointers = new Map<number, Pt>();
  let start: { p: Pt; t: number; zoom: Zoom; target: EventTarget | null } | null = null;
  let pinch: { d: number; mid: Pt; zoom: Zoom } | null = null;
  let moved = false;
  let multi = false;
  let lastTap: { t: number; p: Pt } | null = null;
  let tapTimer: ReturnType<typeof setTimeout> | undefined;

  const clamp = (z: Zoom) => {
    const { w, h } = o.size();
    return clampZoom(z, w, h);
  };
  const two = () => {
    const [a, b] = [...pointers.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };

  const down = (e: PointerEvent) => {
    el.setPointerCapture?.(e.pointerId);
    const target = pointers.size === 0 ? e.target : start?.target ?? e.target;
    const p = o.local(e, target);
    pointers.set(e.pointerId, p);
    if (pointers.size === 1) {
      start = { p, t: performance.now(), zoom: { ...o.getZoom() }, target };
      moved = false;
      multi = false;
    } else if (pointers.size === 2 && o.zoomable()) {
      multi = true;
      pinch = { ...two(), zoom: { ...o.getZoom() } };
    }
  };
  const move = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId) || !start) return;
    const p = o.local(e, start.target);
    pointers.set(e.pointerId, p);
    if (Math.hypot(p.x - start.p.x, p.y - start.p.y) > 8) moved = true;
    if (pinch && pointers.size >= 2) {
      const now = two();
      const z0 = pinch.zoom;
      const s = Math.max(1, Math.min(MAX_ZOOM, (z0.s * now.d) / (pinch.d || 1)));
      const z = zoomAt(z0, pinch.mid, s);
      o.setZoom(clamp({ s, tx: z.tx + (now.mid.x - pinch.mid.x), ty: z.ty + (now.mid.y - pinch.mid.y) }));
    } else if (!multi && o.zoomable() && start.zoom.s > 1) {
      // 확대 중: 한 손가락으로 이동
      o.setZoom(clamp({ ...start.zoom, tx: start.zoom.tx + p.x - start.p.x, ty: start.zoom.ty + p.y - start.p.y }));
    }
  };
  const up = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId) || !start) return;
    const st = start;
    const p = o.local(e, st.target);
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size > 0) return;
    start = null;
    if (e.type === 'pointercancel' || multi) return;
    const dx = p.x - st.p.x,
      dy = p.y - st.p.y;
    // 옆으로 밀기 (확대하지 않았을 때만)
    if (o.onSwipe && st.zoom.s <= 1 && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4 && performance.now() - st.t < 900) {
      o.onSwipe(dx < 0 ? 1 : -1);
      lastTap = null;
      return;
    }
    if (moved) return;
    const now = performance.now();
    if (o.zoomable()) {
      // 두 번 탭: 확대 ↔ 원래대로
      if (lastTap && now - lastTap.t < DOUBLE_TAP_MS && Math.hypot(p.x - lastTap.p.x, p.y - lastTap.p.y) < 30) {
        lastTap = null;
        clearTimeout(tapTimer);
        o.setZoom(o.getZoom().s > 1 ? IDENTITY : clamp(zoomAt(IDENTITY, p, 2.5)));
        return;
      }
      lastTap = { t: now, p };
      // 두 번 탭인지 기다렸다가 한 번 탭으로 처리
      if (o.onTap) {
        const target = st.target;
        clearTimeout(tapTimer);
        tapTimer = setTimeout(() => o.onTap?.(target), DOUBLE_TAP_MS);
      }
    } else {
      o.onTap?.(st.target);
    }
  };
  const wheel = (e: WheelEvent) => {
    if (!o.zoomable()) return;
    e.preventDefault();
    const p = o.local(e as unknown as PointerEvent, e.target);
    const z = o.getZoom();
    o.setZoom(clamp(zoomAt(z, p, Math.max(1, Math.min(MAX_ZOOM, z.s * Math.exp(-e.deltaY * 0.0015))))));
  };

  const unblock = blockBrowserZoom(el);

  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', wheel, { passive: false });
  return () => {
    unblock();
    clearTimeout(tapTimer);
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    el.removeEventListener('wheel', wheel);
  };
}

/**
 * iPhone(Safari·카톡 등 앱 안 브라우저): 이 요소 위에서는 브라우저가 페이지 전체를
 * 확대하지 않게 막는다 (두 번 탭 확대, 두 손가락 확대). 앱의 확대만 동작한다.
 */
export function blockBrowserZoom(el: HTMLElement): () => void {
  let lastTouchEnd = 0;
  const multi = (e: TouchEvent) => {
    if (e.touches.length > 1) e.preventDefault();
  };
  const touchEnd = (e: TouchEvent) => {
    const now = performance.now();
    if (now - lastTouchEnd < 400) e.preventDefault();
    lastTouchEnd = now;
  };
  const gesture = (e: Event) => e.preventDefault();
  el.addEventListener('touchstart', multi, { passive: false });
  el.addEventListener('touchmove', multi, { passive: false });
  el.addEventListener('touchend', touchEnd, { passive: false });
  el.addEventListener('gesturestart', gesture);
  el.addEventListener('gesturechange', gesture);
  return () => {
    el.removeEventListener('touchstart', multi);
    el.removeEventListener('touchmove', multi);
    el.removeEventListener('touchend', touchEnd);
    el.removeEventListener('gesturestart', gesture);
    el.removeEventListener('gesturechange', gesture);
  };
}
