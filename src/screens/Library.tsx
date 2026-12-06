// 보관함: 기타·스트랩 목록(고치기·삭제)과 백업
import { useRef, useState } from 'preact/hooks';
import type { Guitar } from '../guitar/types';
import { ctx2d, makeCanvas } from '../lib/image';
import { BackupFormatError, deliverFile, importBackup, makeBackup, type ImportResult } from '../storage/backup';
import type { Strap } from '../strap/types';
import { isIOS, isStandalone } from '../lib/platform';
import { t } from '../strings';

interface Props {
  guitars: Guitar[];
  straps: Strap[];
  guitarId: string | null;
  strapId: string | null;
  /** 저장은 되어 있는데 열지 못한 개수 */
  loadFailed: number;
  onBack: () => void;
  onWearGuitar: (id: string) => void;
  onEditGuitar: (id: string) => void;
  onDeleteGuitar: (id: string) => Promise<void>;
  onAddGuitar: () => void;
  onWearStrap: (id: string) => void;
  onEditStrap: (id: string) => void;
  onDeleteStrap: (id: string) => Promise<void>;
  onAddStrap: () => void;
  onImported: (r: ImportResult) => Promise<void>;
  onAbout: () => void;
}

// 목록용 작은 그림 (한 번 만든 것은 다시 쓴다)
const thumbs = new WeakMap<HTMLCanvasElement, string>();
function thumb(c: HTMLCanvasElement, max: number) {
  let u = thumbs.get(c);
  if (!u) {
    const k = Math.min(1, max / Math.max(c.width, c.height));
    const s = makeCanvas(c.width * k, c.height * k);
    const ctx = ctx2d(s);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(c, 0, 0, s.width, s.height);
    u = s.toDataURL('image/png');
    thumbs.set(c, u);
  }
  return u;
}

type Msg = { kind: 'info' | 'error'; text: string } | null;

export function Library(p: Props) {
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const del = async (kind: 'guitar' | 'strap', id: string, name: string) => {
    const q = kind === 'guitar' ? t.library.confirmDeleteGuitar(name) : t.library.confirmDeleteStrap(name);
    if (!confirm(q)) return;
    try {
      await (kind === 'guitar' ? p.onDeleteGuitar(id) : p.onDeleteStrap(id));
    } catch (e) {
      console.error(e);
      setMsg({ kind: 'error', text: t.library.deleteError });
    }
  };

  const doExport = async () => {
    setBusy('export');
    setMsg(null);
    try {
      const { blob, filename } = await makeBackup();
      const r = await deliverFile(blob, filename);
      if (r !== 'cancelled') setMsg({ kind: 'info', text: t.library.exported });
    } catch (e) {
      console.error(e);
      setMsg({ kind: 'error', text: t.library.exportError });
    } finally {
      setBusy(null);
    }
  };

  const doImport = async (file: File | undefined) => {
    if (!file) return;
    setBusy('import');
    setMsg(null);
    try {
      const r = await importBackup(file);
      await p.onImported(r);
      const parts = [r.guitars + r.straps > 0 ? t.library.imported(r.guitars, r.straps) : t.library.importedNothing];
      if (r.existing && r.guitars + r.straps > 0) parts.push(t.library.importedExisting(r.existing));
      if (r.broken) parts.push(t.library.importedBroken(r.broken));
      setMsg({ kind: 'info', text: parts.join(' · ') });
    } catch (e) {
      console.error(e);
      setMsg({ kind: 'error', text: e instanceof BackupFormatError ? t.library.importError : t.library.saveError });
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <main class="setup library">
      <header class="topbar">
        <button class="icon-btn" onClick={p.onBack} aria-label={t.common.back}>
          ‹
        </button>
        <span class="topbar__title">{t.library.title}</span>
      </header>

      <div class="library__body">
        {p.loadFailed > 0 && <p class="error small">{t.library.loadPartial(p.loadFailed)}</p>}
        <section>
          <h2 class="library__heading">{t.library.guitars}</h2>
          <ul class="cards">
            {p.guitars.map((g) => (
              <li class={`card ${g.id === p.guitarId ? 'is-on' : ''}`}>
                <button class="card__main" onClick={() => p.onWearGuitar(g.id)}>
                  <img class="card__thumb" src={thumb(g.cutout, 160)} alt="" />
                  <span class="card__text">
                    <b>{g.name}</b>
                    <small>
                      {t.setup.kind[g.kind]} · {g.lengthCm}
                      {t.common.cm}
                      {g.id === p.guitarId ? ` · ${t.library.current}` : ''}
                    </small>
                  </span>
                </button>
                <div class="card__actions">
                  <button class="btn btn--small" onClick={() => p.onEditGuitar(g.id)}>
                    {t.common.edit}
                  </button>
                  <button class="btn btn--small btn--danger" onClick={() => del('guitar', g.id, g.name)}>
                    {t.common.delete}
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <button class="btn btn--small btn--wide" onClick={p.onAddGuitar}>
            {t.library.addGuitar}
          </button>
        </section>

        <section>
          <h2 class="library__heading">{t.library.straps}</h2>
          {p.straps.length === 0 && <p class="muted small">{t.library.noStraps}</p>}
          <ul class="cards">
            {p.straps.map((s) => (
              <li class={`card ${s.id === p.strapId ? 'is-on' : ''}`}>
                <button class="card__main" onClick={() => p.onWearStrap(s.id)}>
                  <img class="card__thumb card__thumb--strap" src={thumb(s.texture, 240)} alt="" />
                  <span class="card__text">
                    <b>{s.name}</b>
                    <small>
                      {[s.price, `${s.widthCm}${t.common.cm}`, s.mode === 'repeat' ? t.strap.style.repeat : t.strap.style.stretch].filter(Boolean).join(' · ')}
                    </small>
                  </span>
                </button>
                <div class="card__actions">
                  <button class="btn btn--small" onClick={() => p.onEditStrap(s.id)}>
                    {t.common.edit}
                  </button>
                  <button class="btn btn--small btn--danger" onClick={() => del('strap', s.id, s.name)}>
                    {t.common.delete}
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <button class="btn btn--small btn--wide" onClick={p.onAddStrap}>
            {t.library.addStrap}
          </button>
        </section>

        <section class="panel">
          <h2 class="library__heading">{t.library.backup}</h2>
          <p class="muted small">{t.library.backupHint}</p>
          {/* iPhone Safari: 홈 화면 앱과 저장 공간이 따로라는 걸 저장한 게 있을 때 알려 준다 */}
          {isIOS() && !isStandalone() && p.guitars.length + p.straps.length > 0 && <p class="small notice-line">{t.install.safariOnly}</p>}
          <div class="row">
            <button class="btn btn--small btn--fill" disabled={!!busy || (p.guitars.length === 0 && p.straps.length === 0)} onClick={doExport}>
              {busy === 'export' ? t.library.exporting : t.library.exportBtn}
            </button>
            <button class="btn btn--small btn--fill" disabled={!!busy} onClick={() => fileRef.current?.click()}>
              {busy === 'import' ? t.library.importing : t.library.importBtn}
            </button>
          </div>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => doImport((e.target as HTMLInputElement).files?.[0])} />
          {msg && <p class={msg.kind === 'error' ? 'error small' : 'small'}>{msg.text}</p>}
        </section>

        <p class="muted small center">
          {t.library.privacy}
          <br />
          <button class="link-inline" onClick={p.onAbout}>
            {t.privacy.link}
          </button>
        </p>
      </div>
    </main>
  );
}
