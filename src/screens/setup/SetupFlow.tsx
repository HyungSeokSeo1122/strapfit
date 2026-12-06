// 기타 등록: 사진 → 종류 → 배경 제거 → 핀 2곳 → 크기 → 이름
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { buildCutout, makeGuitar } from '../../guitar/build';
import { DEFAULT_LENGTH_CM, type Guitar, type GuitarKind, type StrapMount } from '../../guitar/types';
import type { Pt } from '../../lib/geometry';
import { canvasToBlob, errorCode, loadPhoto, releaseCanvas } from '../../lib/image';
import { blobToCanvas, type GuitarRecord } from '../../storage/repo';
import { getAll } from '../../storage/db';
import type { Outfit } from '../../render/clothes';
import type { Gender } from '../../render/mannequin';
import { t } from '../../strings';
import { SceneCanvas } from '../../ui/SceneCanvas';
import { CutoutStep } from './CutoutStep';
import { getFlag, setFlag } from '../../storage/settings';
import { ArtLock, TipCard, type TipArt } from '../../ui/Art';
import { ShootGuide } from '../../ui/ShootGuide';
import { PinsStep } from './PinsStep';

type Step = 'photo' | 'kind' | 'cutout' | 'pins' | 'size' | 'name';
const STEPS: Step[] = ['photo', 'kind', 'cutout', 'pins', 'size', 'name'];

interface Props {
  gender: Gender;
  heightCm: number;
  leftHanded: boolean;
  outfit?: Outfit;
  /** 고치기: 저장된 기타 */
  initial?: Guitar | null;
  /** 핀 위치만 고치기 (피팅 화면 ⋯ 에서): 핀 화면만 열고 바로 저장 */
  pinsOnly?: boolean;
  onCancel: () => void;
  /** 저장까지 끝나면 돌아온다. 실패하면 오류를 던진다 */
  onDone: (g: Guitar) => Promise<void>;
}

/** 사진 데이터를 메모리 안의 새 사본으로 (못 읽으면 null → 캔버스에서 다시 만든다) */
async function copyBlob(b: Blob | undefined): Promise<Blob | null> {
  if (!b) return null;
  try {
    return new Blob([await b.arrayBuffer()], { type: b.type || 'image/jpeg' });
  } catch {
    return null;
  }
}

export function SetupFlow({ gender, heightCm, leftHanded, outfit, initial, pinsOnly = false, onCancel, onDone }: Props) {
  const editing = !!initial;
  const onlyPins = editing && pinsOnly;
  const [step, setStep] = useState<Step>(onlyPins ? 'pins' : editing ? 'kind' : 'photo');
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null);
  const [photoState, setPhotoState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [kind, setKind] = useState<GuitarKind | null>(null);
  const [mount, setMount] = useState<StrapMount>('pins');
  const [mask, setMask] = useState<HTMLCanvasElement | null>(null);
  const [cutVersion, setCutVersion] = useState(0);
  const [pins, setPins] = useState<{ bottom: Pt | null; top: Pt | null }>({ bottom: null, top: null });
  const [lengthCm, setLengthCm] = useState(100);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState<'idle' | 'saving' | 'error'>('idle');
  const [errCode, setErrCode] = useState('');
  const [loadingInitial, setLoadingInitial] = useState(editing);
  const fileRef = useRef<HTMLInputElement>(null);
  /** 고치기: 실제로 열어 본(읽을 수 있는) 원본 사진 데이터 */
  const okPhoto = useRef<Blob | null>(null);
  // 촬영 가이드: 업로드 직전 한 번, 이후엔 "촬영 팁" 버튼으로
  const [guide, setGuide] = useState(() => !getFlag('shootGuideShown'));
  // 단계별 한 줄 안내: 첫 기타 등록을 마칠 때까지만
  const [tips] = useState(() => !getFlag('guitarTipsDone'));
  const TIP: Partial<Record<Step, [TipArt, string]>> = {
    kind: ['kind', t.tips.kind],
    cutout: ['eraser', t.tips.cutout],
    pins: ['pins', t.tips.pins],
    size: ['ruler', t.tips.size],
  };
  const tip = tips && !onlyPins ? TIP[step] : undefined;

  // 고치기: 원본 사진·마스크·핀·크기·이름을 다시 펼친다
  useEffect(() => {
    if (!initial?.src) return;
    let alive = true;
    (async () => {
      let src = initial.src!;
      let ph: HTMLCanvasElement;
      try {
        ph = await blobToCanvas(src.photo);
      } catch (e) {
        // 들고 있던 사진 데이터가 못 쓰게 됐으면 저장소에서 다시 꺼낸다
        console.warn(e);
        const rec = (await getAll<GuitarRecord>('guitars')).find((r) => r.id === initial.id);
        if (!rec) throw e;
        src = { photo: rec.photo, mask: rec.mask, pins: rec.pins };
        ph = await blobToCanvas(src.photo);
      }
      okPhoto.current = src.photo;
      const mk = await blobToCanvas(src.mask, ph.width, ph.height);
      if (!alive) return;
      setPhoto(ph);
      setMask(mk);
      setKind(initial.kind);
      setMount(initial.mount);
      setPins({ ...src.pins });
      setLengthCm(initial.lengthCm);
      setName(initial.name);
      setLoadingInitial(false);
    })().catch((e) => {
      console.error(e);
      onCancel();
    });
    return () => {
      alive = false;
    };
  }, []);

  const first = editing ? 1 : 0;
  const idx = STEPS.indexOf(step);
  const go = (s: Step) => setStep(s);
  const back = () => (onlyPins || idx <= first ? onCancel() : setStep(STEPS[idx - 1]));

  const save = async () => {
    if (!preview || !photo || !mask || !kind || !pins.bottom || !pins.top) return;
    setSaving('saving');
    try {
      const src = {
        // iPhone: 저장소에서 꺼낸 사진 데이터는 같은 기록을 덮어쓰면 읽을 수 없게 된다 → 메모리 안의 새 사본으로 저장
        photo: (await copyBlob(okPhoto.current ?? undefined)) ?? (await canvasToBlob(photo, 'image/jpeg', 0.9)),
        mask: await canvasToBlob(mask, 'image/png'),
        pins: { bottom: pins.bottom, top: pins.top },
      };
      await onDone({
        ...preview,
        id: initial?.id ?? preview.id,
        createdAt: initial?.createdAt ?? preview.createdAt,
        name: name.trim() || t.setup.name.defaultName[kind],
        src,
      });
    } catch (e) {
      console.error(e);
      setErrCode(errorCode(e));
      setSaving('error');
    }
  };

  // 배경 제거가 끝난 뒤의 잘라낸 기타 (핀·크기 단계에서 사용)
  const needCut = step === 'pins' || step === 'size' || step === 'name';
  const cut = useMemo(() => (photo && mask && needCut ? buildCutout(photo, mask) : null), [photo, mask, cutVersion, needCut]);
  const prevCut = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (prevCut.current && prevCut.current !== cut?.cutout) releaseCanvas(prevCut.current);
    prevCut.current = cut?.cutout ?? null;
  }, [cut]);

  const preview = useMemo(() => {
    if (!cut || !kind || !pins.bottom || !pins.top) return null;
    return makeGuitar({ name, kind, mount, cut, pins: { bottom: pins.bottom, top: pins.top }, lengthCm });
  }, [cut, kind, mount, pins, lengthCm]);

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    setPhotoState('loading');
    try {
      const c = await loadPhoto(file);
      setPhoto(c);
      setMask(null);
      setPins({ bottom: null, top: null });
      setPhotoState('idle');
      go('kind');
    } catch (e) {
      console.error(e);
      setPhotoState('error');
    }
  };

  const chooseKind = (k: GuitarKind) => {
    if (k !== kind) setLengthCm(DEFAULT_LENGTH_CM[k]);
    setKind(k);
    if (k !== 'acoustic') {
      setMount('pins');
      go('cutout');
    }
  };

  const def = kind ? DEFAULT_LENGTH_CM[kind] : 100;

  return (
    <main class="setup">
      <header class="topbar">
        <button class="icon-btn" onClick={back} aria-label={t.common.back}>
          ‹
        </button>
        <span class="topbar__title">{onlyPins ? t.setup.pinsEditTitle : editing ? t.setup.editTitle : t.setup.title}</span>
        {!onlyPins && <span class="topbar__meta">{t.setup.stepOf(idx + 1 - first, STEPS.length - first)}</span>}
      </header>

      {loadingInitial && <p class="muted center">{t.common.loading}</p>}
      {tip && <TipCard art={tip[0]} text={tip[1]} />}

      {step === 'photo' && (
        <div class="step">
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => pickFile((e.target as HTMLInputElement).files?.[0])} />
          {guide ? (
            <>
              <h2 class="step__heading">{t.guide.title}</h2>
              <ShootGuide
                okLabel={t.guide.ok}
                onOk={() => {
                  setFlag('shootGuideShown');
                  setGuide(false);
                  fileRef.current?.click();
                }}
              />
            </>
          ) : (
            <>
              <h2 class="step__heading">{t.setup.photo.heading}</h2>
              <p class="muted">{t.setup.photo.hint}</p>
              <button class="btn btn--primary" disabled={photoState === 'loading'} onClick={() => fileRef.current?.click()}>
                {photoState === 'loading' ? t.setup.photo.loading : t.setup.photo.pick}
              </button>
              <button class="link-btn" onClick={() => setGuide(true)}>
                {t.guide.reopen}
              </button>
              {photoState === 'error' && <p class="error">{t.setup.photo.error}</p>}
            </>
          )}
          <p class="privacy-line">
            <ArtLock />
            <span>{t.privacy.upload}</span>
          </p>
        </div>
      )}

      {step === 'kind' && !loadingInitial && (
        <div class="step">
          <h2 class="step__heading">{t.setup.kind.heading}</h2>
          <div class="choices">
            {(['electric', 'acoustic', 'bass'] as GuitarKind[]).map((k) => (
              <button class={`choice ${kind === k ? 'is-on' : ''}`} onClick={() => chooseKind(k)}>
                {t.setup.kind[k]}
              </button>
            ))}
          </div>
          {kind === 'acoustic' && (
            <>
              <h3 class="step__sub">{t.setup.kind.mountHeading}</h3>
              <div class="choices">
                <button
                  class="choice choice--tall"
                  onClick={() => {
                    setMount('pins');
                    go('cutout');
                  }}
                >
                  {t.setup.kind.mountPins}
                  <small>{t.setup.kind.mountPinsHint}</small>
                </button>
                <button
                  class="choice choice--tall"
                  onClick={() => {
                    setMount('headstock');
                    setPins((p) => ({ ...p, top: null }));
                    go('cutout');
                  }}
                >
                  {t.setup.kind.mountHeadstock}
                  <small>{t.setup.kind.mountHeadstockHint}</small>
                </button>
              </div>
            </>
          )}
          {editing && kind && (
            <button class="btn btn--primary" onClick={() => go('cutout')}>
              {t.common.next}
            </button>
          )}
        </div>
      )}

      {step === 'cutout' && photo && (
        <CutoutStep
          photo={photo}
          mask={mask}
          onMask={(m) => {
            setMask(m);
            setCutVersion((v) => v + 1);
          }}
          onNext={() => {
            setCutVersion((v) => v + 1);
            go('pins');
          }}
        />
      )}

      {step === 'pins' && cut && (
        <PinsStep
          cutout={cut.cutout}
          bounds={{ x: 0, y: 0, w: cut.cutout.width, h: cut.cutout.height }}
          mount={mount}
          pins={{
            bottom: pins.bottom && { x: pins.bottom.x - cut.offset.x, y: pins.bottom.y - cut.offset.y },
            top: pins.top && { x: pins.top.x - cut.offset.x, y: pins.top.y - cut.offset.y },
          }}
          onPins={(p) =>
            setPins({
              bottom: p.bottom && { x: p.bottom.x + cut.offset.x, y: p.bottom.y + cut.offset.y },
              top: p.top && { x: p.top.x + cut.offset.x, y: p.top.y + cut.offset.y },
            })
          }
          onNext={onlyPins ? save : () => go('size')}
          nextLabel={onlyPins ? (saving === 'saving' ? t.common.saving : t.setup.name.saveEdit) : undefined}
          busy={saving === 'saving'}
          error={onlyPins && saving === 'error' ? `${t.library.saveError} (${errCode})` : null}
        />
      )}

      {step === 'size' && preview && (
        <div class="step step--editor">
          <h2 class="step__heading">{t.setup.size.heading}</h2>
          <p class="muted small">{t.setup.size.hint}</p>
          <SceneCanvas class="grow" opts={{ guitar: preview, gender, heightCm, leftHanded, outfit }} />
          <div class="tools">
            <label class="slider">
              <span>
                {t.setup.size.length} <b>{lengthCm}{t.common.cm}</b>
              </span>
              <input type="range" min={def - 15} max={def + 15} step={1} value={lengthCm} onInput={(e) => setLengthCm(+(e.target as HTMLInputElement).value)} />
            </label>
            <label class="field">
              <span class="muted small">{t.setup.size.inputLabel}</span>
              <input
                type="number"
                inputMode="decimal"
                min={60}
                max={140}
                placeholder={String(def)}
                onChange={(e) => {
                  const v = parseFloat((e.target as HTMLInputElement).value);
                  if (v >= 60 && v <= 140) setLengthCm(Math.round(v));
                }}
              />
            </label>
            <button class="btn btn--primary" onClick={() => go('name')}>
              {t.common.next}
            </button>
          </div>
        </div>
      )}

      {step === 'name' && preview && kind && (
        <div class="step">
          <h2 class="step__heading">{t.setup.name.heading}</h2>
          <input class="text-input" type="text" maxLength={30} value={name} placeholder={t.setup.name.defaultName[kind]} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
          <button class="btn btn--primary" disabled={saving === 'saving'} onClick={save}>
            {saving === 'saving' ? t.common.saving : editing ? t.setup.name.saveEdit : t.setup.name.save}
          </button>
          {saving === 'error' && (
            <p class="error">
              {t.library.saveError} <small class="muted">({errCode})</small>
            </p>
          )}
        </div>
      )}
    </main>
  );
}
