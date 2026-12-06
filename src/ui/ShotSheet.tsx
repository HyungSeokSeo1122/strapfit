// 이미지 저장 · 공유 창 (카메라 아이콘에서 열린다)
import { useEffect, useMemo, useState } from 'preact/hooks';
import { APP_NAME, APP_URL } from '../config';
import { canvasToBlob, ctx2d, makeCanvas, releaseCanvas } from '../lib/image';
import { isIOS } from '../lib/platform';
import { composeShot, shotFilename, type ShotCell, type ShotOptions } from '../lib/snapshot';
import { t } from '../strings';

interface Props {
  cells: ShotCell[];
  options: ShotOptions;
  onOptions: (o: ShotOptions) => void;
  onClose: () => void;
}

/** 열린 순간의 화면을 복사해 둔다 (뒤에서 다시 그려져도 바뀌지 않게) */
function freeze(cells: ShotCell[]): ShotCell[] {
  return cells.map((c) => {
    const k = makeCanvas(c.canvas.width, c.canvas.height);
    ctx2d(k).drawImage(c.canvas, 0, 0);
    return { canvas: k, info: c.info };
  });
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

async function copyText(s: string) {
  try {
    await navigator.clipboard.writeText(s);
    return true;
  } catch {
    // http 주소 등에서는 예전 방식으로
    const ta = document.createElement('textarea');
    ta.value = s;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function ShotSheet({ cells, options, onOptions, onClose }: Props) {
  const frozen = useMemo(() => freeze(cells), []);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => () => frozen.forEach((c) => releaseCanvas(c.canvas)), []);

  useEffect(() => {
    let alive = true;
    const shot = composeShot(frozen, options);
    canvasToBlob(shot, 'image/jpeg', 0.92)
      .then((b) => {
        releaseCanvas(shot);
        if (!alive) return;
        setBlob(b);
        setUrl(URL.createObjectURL(b));
      })
      .catch((e) => console.error(e));
    return () => {
      alive = false;
    };
  }, [options.showInfo, options.showAppName]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  const file = () => (blob ? new File([blob], shotFilename(), { type: 'image/jpeg' }) : null);
  const canShareFile = (f: File) => {
    try {
      return !!navigator.canShare?.({ files: [f] });
    } catch {
      return false;
    }
  };

  const save = async () => {
    const f = file();
    if (!f) return;
    setMsg(null);
    if (isIOS()) {
      // iPhone은 공유 창의 "이미지 저장"으로 사진 앱에 들어간다
      if (canShareFile(f)) {
        setBusy(true);
        try {
          await navigator.share({ files: [f] });
        } catch (e) {
          if ((e as Error).name !== 'AbortError') setMsg(t.shot.longPress);
        } finally {
          setBusy(false);
        }
      } else setMsg(t.shot.longPress);
      return;
    }
    download(f, f.name);
    setMsg(t.shot.saved);
  };

  const share = async () => {
    const f = file();
    if (!f) return;
    setMsg(null);
    const text = t.shot.shareText(APP_NAME, APP_URL);
    if (canShareFile(f)) {
      setBusy(true);
      try {
        await navigator.share({ files: [f], text });
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setMsg(t.shot.shareFailed);
      } finally {
        setBusy(false);
      }
      return;
    }
    // 공유 창이 없는 환경(주로 PC): 이미지 내려받기 + 앱 주소 복사
    download(f, f.name);
    const copied = await copyText(APP_URL);
    setMsg(copied ? t.shot.fallbackDone : t.shot.saved);
  };

  return (
    <div class="sheet-backdrop" role="dialog" aria-modal="true" aria-label={t.shot.title} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="sheet sheet--shot">
        <div class="row">
          <h2 class="sheet__title">{t.shot.title}</h2>
          <button class="icon-btn" onClick={onClose} aria-label={t.common.close}>
            ×
          </button>
        </div>
        <div class="shot-preview">{url ? <img src={url} alt={t.shot.previewAlt} /> : <p class="muted small">{t.common.loading}</p>}</div>
        <label class="toggle">
          <input type="checkbox" checked={options.showInfo} onChange={(e) => onOptions({ ...options, showInfo: (e.target as HTMLInputElement).checked })} />
          <span>{t.shot.showInfo}</span>
        </label>
        <label class="toggle">
          <input type="checkbox" checked={options.showAppName} onChange={(e) => onOptions({ ...options, showAppName: (e.target as HTMLInputElement).checked })} />
          <span>{t.shot.showAppName}</span>
        </label>
        <div class="row">
          <button class="btn btn--small btn--fill" disabled={!blob || busy} onClick={save}>
            {t.shot.save}
          </button>
          <button class="btn btn--small btn--fill btn--primary" disabled={!blob || busy} onClick={share}>
            {t.shot.share}
          </button>
        </div>
        {msg && <p class="small">{msg}</p>}
      </div>
    </div>
  );
}
