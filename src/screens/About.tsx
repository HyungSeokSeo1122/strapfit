// 개인정보·저장 안내 페이지 (무엇이 어디에 저장되는지, 어떻게 지우는지)
import { useState } from 'preact/hooks';
import { BG_MODEL_MB, SOURCE_URL } from '../config';
import { t } from '../strings';
import { LangSwitch } from '../ui/LangSwitch';

interface Props {
  onBack: () => void;
  onDeleteAll: () => Promise<void>;
}

export function About({ onBack, onDeleteAll }: Props) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const del = async () => {
    if (!confirm(t.about.confirmDeleteAll)) return;
    setState('busy');
    try {
      await onDeleteAll();
      setState('done');
    } catch (e) {
      console.error(e);
      setState('error');
    }
  };
  return (
    <main class="setup library">
      <header class="topbar">
        <button class="icon-btn" onClick={onBack} aria-label={t.common.back}>
          ‹
        </button>
        <span class="topbar__title">{t.about.title}</span>
      </header>
      <div class="library__body about">
        <section>
          <h2 class="library__heading">{t.about.langTitle}</h2>
          <LangSwitch />
        </section>
        <section>
          <h2 class="library__heading">{t.about.storedTitle}</h2>
          <ul>
            {t.about.stored.map((s) => (
              <li>{s.replace('{mb}', String(BG_MODEL_MB))}</li>
            ))}
          </ul>
        </section>
        <section>
          <h2 class="library__heading">{t.about.deleteTitle}</h2>
          <ul>
            {t.about.delete.map((s) => (
              <li>{s}</li>
            ))}
          </ul>
          <button class="btn btn--small btn--wide btn--danger" disabled={state === 'busy'} onClick={del}>
            {state === 'busy' ? t.common.loading : t.about.deleteAll}
          </button>
          {state === 'done' && <p class="small">{t.about.deleted}</p>}
          {state === 'error' && <p class="error small">{t.library.deleteError}</p>}
        </section>
        {SOURCE_URL && (
          <p class="small center">
            <a href={SOURCE_URL} target="_blank" rel="noopener">
              {t.about.source}
            </a>
          </p>
        )}
      </div>
    </main>
  );
}
