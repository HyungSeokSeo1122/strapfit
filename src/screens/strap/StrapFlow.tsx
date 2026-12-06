// 스트랩 등록: 가져오기 → 반자동 자르기 → 채우기 방식 → 정보 메모
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Guitar } from '../../guitar/types';
import { add, mul, norm, perp, sub, type Pt } from '../../lib/geometry';
import { canvasToBlob, errorCode, loadPhoto } from '../../lib/image';
import { newId } from '../../lib/id';
import { blobToCanvas } from '../../storage/repo';
import type { Outfit } from '../../render/clothes';
import type { Gender } from '../../render/mannequin';
import { borderColor } from '../../strap/detect';
import { STRAP_WIDTHS, type FillMode, type Strap, type StrapWidth } from '../../strap/types';
import { warpPath, warpQuad } from '../../strap/warp';
import type { TracedPath } from '../../strap/segment';
import { t } from '../../strings';
import { SceneCanvas } from '../../ui/SceneCanvas';
import { CropStep } from './CropStep';
import { getFlag } from '../../storage/settings';
import { TipCard, type TipArt } from '../../ui/Art';
import { safeUrl } from '../../lib/url';

type Step = 'import' | 'crop' | 'style' | 'memo';
const STEPS: Step[] = ['import', 'crop', 'style', 'memo'];

interface Props {
  guitar: Guitar | null;
  gender: Gender;
  heightCm: number;
  leftHanded: boolean;
  outfit?: Outfit;
  strapLengthCm: number | null;
  count: number;
  initialFile?: Blob | null;
  /** 고치기: 저장된 스트랩 */
  initial?: Strap | null;
  onCancel: () => void;
  /** 저장까지 끝나면 돌아온다. 실패하면 오류를 던진다 */
  onDone: (s: Strap) => Promise<void>;
  /** 저장하고 같은 사진으로 다음 스트랩을 자른다 (새로 등록할 때만) */
  onSaveMore?: (s: Strap) => Promise<void>;
}

export function StrapFlow(p: Props) {
  const ini = p.initial ?? null;
  const editing = !!ini;
  const [step, setStep] = useState<Step>(editing ? 'crop' : 'import');
  const [source, setSource] = useState<HTMLCanvasElement | null>(null);
  const [loadState, setLoadState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [dropping, setDropping] = useState(false);
  const [quad, setQuad] = useState<Pt[] | null>(ini ? ini.quad : null);
  const [path, setPath] = useState<TracedPath | null>(ini?.path ?? null);
  /** 같은 사진에서 이어서 자른 개수와 방금 저장한 이름 */
  /** 처음 열 때의 스트랩 개수 (이어서 저장하면 p.count가 늘어나므로 고정해 둔다) */
  const [baseCount] = useState(p.count);
  const [more, setMore] = useState<{ n: number; last: string } | null>(null);
  const [texture, setTexture] = useState<HTMLCanvasElement | null>(ini ? ini.texture : null);
  const [mode, setMode] = useState<FillMode>(ini?.mode ?? 'repeat');
  const [widthCm, setWidthCm] = useState<StrapWidth>(ini?.widthCm ?? 5);
  const [name, setName] = useState(ini?.name ?? '');
  const [price, setPrice] = useState(ini?.price ?? '');
  const [url, setUrl] = useState(ini?.url ?? '');
  const [saving, setSaving] = useState<'idle' | 'saving' | 'error'>('idle');
  const [errCode, setErrCode] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  // 단계별 한 줄 안내: 첫 스트랩 등록을 마칠 때까지만
  const [tips] = useState(() => !getFlag('strapTipsDone'));
  const TIP: Record<Step, [TipArt, string]> = {
    import: ['screenshot', t.tips.import],
    crop: ['tap', t.tips.crop],
    style: ['repeat', t.tips.style],
    memo: ['tag', t.tips.memo],
  };
  const tip = tips ? TIP[step] : undefined;
  const idRef = useRef(ini?.id ?? newId());
  /** 원본 캡처를 저장용 파일로 (고치기에서는 그대로 쓴다) */
  const sourceBlob = useRef<Blob | null>(ini?.source ?? null);

  useEffect(() => {
    if (!ini) return;
    blobToCanvas(ini.source)
      .then(setSource)
      .catch((e) => {
        console.error(e);
        p.onCancel();
      });
  }, []);

  const first = editing ? 1 : 0;
  const idx = STEPS.indexOf(step);
  const back = () => (idx <= first ? p.onCancel() : setStep(STEPS[idx - 1]));

  const open = async (file: Blob | null | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    setLoadState('loading');
    try {
      const c = await loadPhoto(file, 2400);
      setSource(c);
      sourceBlob.current = null;
      setQuad(null);
      setPath(null);
      setLoadState('idle');
      setStep('crop');
    } catch (e) {
      console.error(e);
      setLoadState('error');
    }
  };

  useEffect(() => {
    if (p.initialFile) open(p.initialFile);
  }, [p.initialFile]);

  // PC: 붙여넣기
  useEffect(() => {
    if (step !== 'import') return;
    const onPaste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
      if (f) {
        e.preventDefault();
        open(f);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [step]);

  const bg = useMemo(() => (source ? borderColor(source) : { r: 255, g: 255, b: 255 }), [source]);

  const strap: Strap | null = useMemo(
    () =>
      texture && source && quad
        ? {
            id: idRef.current,
            name: name.trim() || t.strap.memo.defaultName(baseCount + 1 + (more?.n ?? 0)),
            price: price.trim(),
            url: safeUrl(url),
            widthCm,
            mode,
            texture,
            source: sourceBlob.current ?? new Blob(),
            quad,
            ...(path ? { path } : {}),
            bg: ini?.bg ?? bg,
            brightness: ini?.brightness ?? 0,
            warmth: ini?.warmth ?? 0,
            createdAt: ini?.createdAt ?? Date.now(),
          }
        : null,
    [texture, source, quad, path, name, price, url, widthCm, mode, bg, more],
  );

  const save = async (again = false) => {
    if (!strap || !source) return;
    setSaving('saving');
    try {
      if (!sourceBlob.current) sourceBlob.current = await canvasToBlob(source, 'image/jpeg', 0.9);
      const s = { ...strap, source: sourceBlob.current };
      if (again && p.onSaveMore) {
        // 같은 사진으로 다음 스트랩: 자르기부터 다시 (폭은 그대로 둔다)
        await p.onSaveMore(s);
        idRef.current = newId();
        setQuad(null);
        setPath(null);
        setTexture(null);
        setMode('repeat');
        setName('');
        setPrice('');
        setUrl('');
        setMore({ n: (more?.n ?? 0) + 1, last: s.name });
        setSaving('idle');
        setStep('crop');
        return;
      }
      await p.onDone(s);
    } catch (e) {
      console.error(e);
      setErrCode(errorCode(e));
      setSaving('error');
    }
  };

  const preview = strap && p.guitar && (
    <SceneCanvas
      class="grow"
      opts={{ guitar: p.guitar, strap, strapLengthCm: p.strapLengthCm, gender: p.gender, heightCm: p.heightCm, leftHanded: p.leftHanded, outfit: p.outfit }}
    />
  );

  return (
    <main class="setup">
      <header class="topbar">
        <button class="icon-btn" onClick={back} aria-label={t.common.back}>
          ‹
        </button>
        <span class="topbar__title">{editing ? t.strap.editTitle : t.strap.title}</span>
        <span class="topbar__meta">{t.setup.stepOf(idx + 1 - first, STEPS.length - first)}</span>
      </header>
      {tip && <TipCard art={tip[0]} text={tip[1]} />}

      {step === 'import' && (
        <div
          class={`step dropzone ${dropping ? 'is-over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDropping(true);
          }}
          onDragLeave={() => setDropping(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDropping(false);
            open([...(e.dataTransfer?.files ?? [])].find((f) => f.type.startsWith('image/')));
          }}
        >
          <h2 class="step__heading">{t.strap.import.heading}</h2>
          <p class="muted">{t.strap.import.guide}</p>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => open((e.target as HTMLInputElement).files?.[0])} />
          <button class="btn btn--primary" disabled={loadState === 'loading'} onClick={() => fileRef.current?.click()}>
            {loadState === 'loading' ? t.setup.photo.loading : t.strap.import.pick}
          </button>
          <p class="muted small pc-only">{dropping ? t.strap.import.drop : t.strap.import.pcHint}</p>
          {loadState === 'error' && <p class="error">{t.strap.import.error}</p>}
        </div>
      )}

      {step === 'crop' && source && (
        <CropStep
          source={source}
          key={more?.n ?? 0}
          quad={quad}
          onQuad={setQuad}
          path={path}
          onPath={setPath}
          notice={more ? t.strap.crop.again(more.last) : undefined}
          onNext={() => {
            if (path) {
              setTexture(warpPath(source, path.pts, path.width));
              // 다른 곳에서도 쓰이도록 대략의 네 모서리를 남겨 둔다
              const a = path.pts[0],
                b = path.pts[path.pts.length - 1];
              const n = perp(norm(sub(b, a)));
              const h = path.width / 2;
              setQuad([add(a, mul(n, -h)), add(b, mul(n, -h)), add(b, mul(n, h)), add(a, mul(n, h))]);
            } else if (quad) setTexture(warpQuad(source, quad));
            else return;
            setStep('style');
          }}
        />
      )}

      {step === 'style' && (
        <div class="step step--editor">
          <h2 class="step__heading">{t.strap.style.heading}</h2>
          {preview || (texture && <img class="strap-preview" src={texture.toDataURL()} alt="" />)}
          <div class="tools">
            <div class="choices">
              <button class={`choice choice--tall ${mode === 'repeat' ? 'is-on' : ''}`} onClick={() => setMode('repeat')}>
                {t.strap.style.repeat}
                <small>{t.strap.style.repeatHint}</small>
              </button>
              <button class={`choice choice--tall ${mode === 'stretch' ? 'is-on' : ''}`} onClick={() => setMode('stretch')}>
                {t.strap.style.stretch}
                <small>{t.strap.style.stretchHint}</small>
              </button>
            </div>
            <button class="btn btn--primary" onClick={() => setStep('memo')}>
              {t.common.next}
            </button>
          </div>
        </div>
      )}

      {step === 'memo' && strap && (
        <div class="step step--editor">
          <h2 class="step__heading">{t.strap.memo.heading}</h2>
          {preview && <div class="memo-preview">{preview}</div>}
          <div class="tools">
            <div class="row">
              <span class="muted small">{t.strap.memo.width}</span>
              <div class="seg">
                {STRAP_WIDTHS.map((w) => (
                  <button class={`seg__btn ${widthCm === w ? 'is-on' : ''}`} onClick={() => setWidthCm(w)}>
                    {w}cm
                  </button>
                ))}
              </div>
            </div>
            <input class="text-input" type="text" maxLength={40} value={name} placeholder={`${t.strap.memo.name} · ${t.strap.memo.namePlaceholder}`} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
            <input class="text-input" type="text" maxLength={30} value={price} placeholder={`${t.strap.memo.price} · ${t.strap.memo.pricePlaceholder}`} onInput={(e) => setPrice((e.target as HTMLInputElement).value)} />
            <input class="text-input" type="url" inputMode="url" maxLength={500} value={url} placeholder={`${t.strap.memo.url} · ${t.strap.memo.urlPlaceholder}`} onInput={(e) => setUrl((e.target as HTMLInputElement).value)} />
            <button class="btn btn--primary" disabled={saving === 'saving'} onClick={() => save()}>
              {saving === 'saving' ? t.common.saving : editing ? t.strap.memo.saveEdit : t.strap.memo.save}
            </button>
            {!editing && p.onSaveMore && (
              <button class="btn" disabled={saving === 'saving'} onClick={() => save(true)}>
                {t.strap.memo.saveMore}
              </button>
            )}
            {saving === 'error' && (
              <p class="error">
                {t.library.saveError} <small class="muted">({errCode})</small>
              </p>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
