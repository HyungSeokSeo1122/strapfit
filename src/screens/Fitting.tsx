// 피팅 화면 (메인) + 비교 (스와이프 보기 / 나란히 보기)
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Guitar } from '../guitar/types';
import { PATTERNS, patternSwatchUrl, SOLID_PRESETS, type Outfit } from '../render/clothes';
import { HEIGHT_RANGE, type Gender } from '../render/mannequin';
import { strapLengthRange, type SceneOptions } from '../render/scene';
import type { Strap } from '../strap/types';
import { t } from '../strings';
import type { ShotOptions } from '../lib/snapshot';
import { SceneCanvas } from '../ui/SceneCanvas';
import { ShotSheet } from '../ui/ShotSheet';
import { attachGestures, IDENTITY, ZoomStore } from '../ui/zoom';

interface Props {
  guitar: Guitar;
  guitars: Guitar[];
  straps: Strap[];
  strap: Strap | null;
  strapLengthCm: number | null;
  gender: Gender;
  heightCm: number;
  leftHanded: boolean;
  outfit: Outfit;
  compareMode: 'swipe' | 'grid';
  compareIds: string[];
  shotOptions: ShotOptions;
  onShotOptions: (o: ShotOptions) => void;
  onSelectGuitar: (id: string) => void;
  onLibrary: () => void;
  onGender: (g: Gender) => void;
  onHeight: (h: number) => void;
  onLeftHanded: (v: boolean) => void;
  onSelectStrap: (id: string | null) => void;
  onStrapLength: (cm: number) => void;
  onStrapChange: (s: Strap) => void;
  onOutfit: (o: Outfit) => void;
  onCompareMode: (m: 'swipe' | 'grid') => void;
  onCompareIds: (ids: string[]) => void;
  onAddStrap: () => void;
  onHome: () => void;
  /** 지금 기타의 핀 위치만 고치기 (저장된 내 기타일 때만) */
  onEditPins?: () => void;
  /** 샘플 체험 중이면 */
  sample?: { onTryMine: () => void };
}

/** 나란히 보기 최대 개수: 폰 2개, 태블릿·PC 4개 (SPEC 4-6) */
function useGridMax() {
  const q = '(min-width: 768px)';
  const [wide, setWide] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const f = () => setWide(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return wide ? 4 : 2;
}

const sameOutfit = (a: Outfit, b: Outfit) =>
  a.kind === b.kind && (a.kind === 'solid' ? a.color === (b as typeof a).color : a.pattern === (b as typeof a).pattern);

const IconCamera = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
    <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.2l1.4-2h5.8l1.4 2h2.2A1.5 1.5 0 0 1 20 8.5v9A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5z" />
    <circle cx="12" cy="13" r="3.4" />
  </svg>
);
const IconSingle = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
    <rect x="6" y="3.5" width="12" height="17" rx="2.5" />
  </svg>
);
const IconGrid = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
    <rect x="3" y="3.5" width="8" height="17" rx="2" />
    <rect x="13" y="3.5" width="8" height="17" rx="2" />
  </svg>
);

export function Fitting(p: Props) {
  const [more, setMore] = useState(false);
  const [shot, setShot] = useState<{ canvas: HTMLCanvasElement; info?: string }[] | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const gridMax = useGridMax();
  const grid = p.compareMode === 'grid';

  const base: SceneOptions = {
    guitar: p.guitar,
    strap: p.strap,
    strapLengthCm: p.strapLengthCm,
    gender: p.gender,
    heightCm: p.heightCm,
    leftHanded: p.leftHanded,
    outfit: p.outfit,
  };
  const range = useMemo(() => strapLengthRange({ ...base, strapLengthCm: null }), [p.guitar, p.gender, p.heightCm, p.leftHanded]);
  const lengthValue = range ? Math.max(range.min, Math.min(range.max, p.strapLengthCm ?? range.def)) : 0;

  // 나란히 보기에 보일 스트랩 (고른 것 중 최근 것부터 최대 개수, 없으면 지금 스트랩부터)
  const gridStraps = useMemo(() => {
    const byId = new Map(p.straps.map((s) => [s.id, s]));
    let ids = p.compareIds.filter((id) => byId.has(id));
    if (ids.length === 0) ids = [...(p.strap ? [p.strap.id] : []), ...p.straps.map((s) => s.id).filter((id) => id !== p.strap?.id)];
    ids = ids.length > gridMax ? (p.compareIds.length ? ids.slice(-gridMax) : ids.slice(0, gridMax)) : ids;
    return ids.map((id) => byId.get(id)!);
  }, [p.straps, p.compareIds, p.strap, gridMax]);

  const toggleCompare = (id: string) => {
    const cur = gridStraps.map((s) => s.id);
    if (cur.includes(id)) {
      if (cur.length > 1) p.onCompareIds(cur.filter((x) => x !== id));
    } else {
      // 최대 개수를 넘으면 가장 오래전에 고른 것이 빠진다
      p.onCompareIds([...cur, id].slice(-gridMax));
    }
  };

  const swipe = (dir: 1 | -1) => {
    const n = p.straps.length;
    if (n < 2 && p.strap) return;
    if (n === 0) return;
    const i = p.strap ? p.straps.findIndex((s) => s.id === p.strap!.id) : -1;
    const next = p.straps[(i + dir + n) % n];
    p.onSelectStrap(next.id);
    setFlash(`${next.name}  ${p.straps.indexOf(next) + 1}/${n}`);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), 1200);
  };
  useEffect(() => () => clearTimeout(flashTimer.current), []);

  const strapInfo = (s: Strap | null) => (s ? [s.name, s.price].filter(Boolean).join(' · ') : undefined);
  /** 지금 보이는 그림(들)을 그대로 담는다 */
  const openShot = () => {
    const canvases = [...(mainRef.current?.querySelectorAll<HTMLCanvasElement>('.scene__canvas') ?? [])];
    if (!canvases.length) return;
    const infos = grid ? gridStraps.map(strapInfo) : [strapInfo(p.strap)];
    setShot(canvases.map((c, i) => ({ canvas: c, info: infos[i] })));
  };

  // 나란히 보기: 모든 칸이 같은 배율·같은 위치로 함께 확대된다
  const zoomStore = useMemo(() => new ZoomStore(), []);
  const gridRef = useRef<HTMLDivElement>(null);
  const cbRef = useRef({ select: p.onSelectStrap, mode: p.onCompareMode });
  cbRef.current = { select: p.onSelectStrap, mode: p.onCompareMode };
  useEffect(() => {
    zoomStore.set(IDENTITY);
  }, [gridMax, p.guitar.id]);
  useEffect(() => {
    const el = gridRef.current;
    if (!grid || !el) return;
    // 손동작을 시작한 칸을 기준으로 좌표를 잰다 (칸 크기는 모두 같다)
    const sceneOf = (t: EventTarget | null) =>
      ((t as Element | null)?.closest?.('.compare__cell')?.querySelector('.scene') as HTMLElement | null) ?? el.querySelector<HTMLElement>('.scene');
    return attachGestures(el, {
      getZoom: () => zoomStore.z,
      setZoom: (z) => zoomStore.set(z),
      size: () => {
        const sc = el.querySelector<HTMLElement>('.scene');
        return { w: sc?.clientWidth ?? 1, h: sc?.clientHeight ?? 1 };
      },
      local: (e, t) => {
        const r = sceneOf(t)?.getBoundingClientRect() ?? el.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
      },
      zoomable: () => true,
      onTap: (t) => {
        const id = ((t as Element | null)?.closest?.('[data-strap-id]') as HTMLElement | null)?.dataset.strapId;
        if (!id) return;
        cbRef.current.select(id);
        cbRef.current.mode('swipe');
      },
    });
  }, [grid]);

  return (
    <main ref={mainRef} class={`fitting ${grid ? 'fitting--grid' : ''}`}>
      <header class="topbar">
        <button class="icon-btn" onClick={p.onHome} aria-label={t.fitting.home}>
          ‹
        </button>
        {p.guitars.length > 1 ? (
          <label class="topbar__title topbar__select">
            <select value={p.guitar.id} onChange={(e) => p.onSelectGuitar((e.target as HTMLSelectElement).value)} aria-label={t.library.guitars}>
              {p.guitars.map((g) => (
                <option value={g.id}>{g.name}</option>
              ))}
            </select>
            <span aria-hidden="true">▾</span>
          </label>
        ) : (
          <span class="topbar__title">{p.guitar.name}</span>
        )}
        <button
          class="icon-btn icon-btn--svg"
          onClick={() => p.onCompareMode(grid ? 'swipe' : 'grid')}
          aria-label={grid ? t.fitting.viewSwipe : t.fitting.viewGrid}
          title={grid ? t.fitting.viewSwipe : t.fitting.viewGrid}
        >
          {grid ? <IconSingle /> : <IconGrid />}
        </button>
        <button class="icon-btn icon-btn--svg" onClick={openShot} aria-label={t.shot.camera} title={t.shot.camera}>
          <IconCamera />
        </button>
        {!p.sample && (
          <button class="btn btn--small" onClick={p.onLibrary}>
            {t.fitting.library}
          </button>
        )}
        <button class={`icon-btn ${more ? 'is-on' : ''}`} onClick={() => setMore(!more)} aria-label={t.fitting.more}>
          ⋯
        </button>
      </header>

      {p.sample && (
        <div class="sample-bar">
          <span class="muted small">{t.sample.banner}</span>
          <button class="btn btn--small btn--primary" onClick={p.sample.onTryMine}>
            {t.sample.tryMine}
          </button>
        </div>
      )}

      {grid ? (
        <div ref={gridRef} class={`compare compare--${gridStraps.length}`}>
          {gridStraps.length < 2 && <p class="muted small center compare__note">{t.fitting.gridNeedMore}</p>}
          {gridStraps.map((s) => (
            <figure class="compare__cell" data-strap-id={s.id}>
              <SceneCanvas
                class="grow"
                opts={{ ...base, strap: s, framing: gridMax === 2 ? 'upper' : 'full' }}
                maxPx={2_500_000}
                store={zoomStore}
                gestures={false}
                zoomable
              />
              <figcaption>
                <b>{s.name}</b>
                {s.price && <span> · {s.price}</span>}
              </figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <div class="stage grow">
          <SceneCanvas class="grow" opts={base} zoomable onSwipe={swipe} resetKey={p.guitar.id} />
          {flash && <div class="flash">{flash}</div>}
        </div>
      )}

      <div class="controls">
        {!grid && p.strap && (p.strap.price || p.strap.url) && (
          <p class="strap-info">
            <b>{p.strap.name}</b>
            {p.strap.price && <span> · {p.strap.price}</span>}
            {p.strap.url && (
              <>
                {' · '}
                <a href={p.strap.url} target="_blank" rel="noopener noreferrer">
                  {t.fitting.buy}
                </a>
              </>
            )}
          </p>
        )}

        {p.straps.length >= 2 && <p class="muted small hint">{grid ? t.fitting.gridHint(gridMax) : t.fitting.swipeHint}</p>}

        <div class="chips">
          {p.straps.map((s) => {
            const on = grid ? gridStraps.some((g) => g.id === s.id) : p.strap?.id === s.id;
            return (
              <button class={`chip ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => (grid ? toggleCompare(s.id) : p.onSelectStrap(s.id))}>
                {s.name}
              </button>
            );
          })}
          {!p.sample && (
            <button class="chip chip--add" onClick={p.onAddStrap}>
              {t.fitting.addStrap}
            </button>
          )}
        </div>

        <div class="swatches" role="radiogroup" aria-label={t.fitting.outfit}>
          {SOLID_PRESETS.map((c) => {
            const o: Outfit = { kind: 'solid', color: c.color };
            const on = sameOutfit(o, p.outfit);
            return (
              <button
                class={`swatch ${on ? 'is-on' : ''}`}
                role="radio"
                aria-checked={on}
                aria-label={t.fitting.colors[c.id]}
                title={t.fitting.colors[c.id]}
                style={{ background: c.color }}
                onClick={() => p.onOutfit(o)}
              />
            );
          })}
          {PATTERNS.map((pt) => {
            const o: Outfit = { kind: 'pattern', pattern: pt };
            const on = sameOutfit(o, p.outfit);
            return (
              <button
                class={`swatch ${on ? 'is-on' : ''}`}
                role="radio"
                aria-checked={on}
                aria-label={t.fitting.patterns[pt]}
                title={t.fitting.patterns[pt]}
                style={{ backgroundImage: `url(${patternSwatchUrl(pt)})`, backgroundSize: '64px' }}
                onClick={() => p.onOutfit(o)}
              />
            );
          })}
          <label
            class={`swatch swatch--custom ${p.outfit.kind === 'solid' && !SOLID_PRESETS.some((c) => c.color === (p.outfit as { color: string }).color) ? 'is-on' : ''}`}
            title={t.fitting.customColor}
            style={p.outfit.kind === 'solid' && !SOLID_PRESETS.some((c) => c.color === (p.outfit as { color: string }).color) ? { background: p.outfit.color } : undefined}
          >
            <input
              type="color"
              aria-label={t.fitting.customColor}
              value={p.outfit.kind === 'solid' ? p.outfit.color : '#888888'}
              onInput={(e) => p.onOutfit({ kind: 'solid', color: (e.target as HTMLInputElement).value.toLowerCase() })}
            />
          </label>
        </div>

        {range && (
          <label class="slider">
            <span class="slider__row">
              <span>{t.fitting.lengthHigh}</span>
              <span>
                {t.fitting.length} <b>{t.common.approxCm(lengthValue)}</b>
              </span>
              <span>{t.fitting.lengthLow}</span>
            </span>
            <input type="range" aria-label={t.fitting.length} min={range.min} max={range.max} value={lengthValue} onInput={(e) => p.onStrapLength(+(e.target as HTMLInputElement).value)} />
          </label>
        )}

        {more && (
          <div class="panel">
            <label class="slider">
              <span>
                {t.fitting.height} <b>{p.heightCm}cm</b>
              </span>
              <input type="range" min={HEIGHT_RANGE.min} max={HEIGHT_RANGE.max} value={p.heightCm} onInput={(e) => p.onHeight(+(e.target as HTMLInputElement).value)} />
            </label>
            {p.onEditPins && (
              <button class="btn btn--small" onClick={p.onEditPins}>
                {t.fitting.editPins}
              </button>
            )}
            {p.strap && !grid && (
              <>
                <p class="muted small">{t.fitting.autoNote}</p>
                <label class="slider">
                  <span>{t.fitting.brightness}</span>
                  <input
                    type="range"
                    min={-30}
                    max={30}
                    value={p.strap.brightness}
                    onInput={(e) => p.onStrapChange({ ...p.strap!, brightness: +(e.target as HTMLInputElement).value })}
                  />
                </label>
                <label class="slider">
                  <span class="slider__row">
                    <span>{t.fitting.cool}</span>
                    <span>{t.fitting.warmth}</span>
                    <span>{t.fitting.warm}</span>
                  </span>
                  <input
                    type="range"
                    min={-30}
                    max={30}
                    value={p.strap.warmth}
                    onInput={(e) => p.onStrapChange({ ...p.strap!, warmth: +(e.target as HTMLInputElement).value })}
                  />
                </label>
              </>
            )}
          </div>
        )}

        <div class="row">
          <div class="seg">
            <button class={`seg__btn ${p.gender === 'male' ? 'is-on' : ''}`} onClick={() => p.onGender('male')}>
              {t.fitting.male}
            </button>
            <button class={`seg__btn ${p.gender === 'female' ? 'is-on' : ''}`} onClick={() => p.onGender('female')}>
              {t.fitting.female}
            </button>
          </div>
          <label class="toggle">
            <input type="checkbox" aria-label={t.fitting.leftHandedA11y} checked={p.leftHanded} onChange={(e) => p.onLeftHanded((e.target as HTMLInputElement).checked)} />
            <span>{t.fitting.leftHanded}</span>
          </label>
        </div>
      </div>
      {shot && <ShotSheet cells={shot} options={p.shotOptions} onOptions={p.onShotOptions} onClose={() => setShot(null)} />}
    </main>
  );
}
