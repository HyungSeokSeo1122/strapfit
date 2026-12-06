// 한국어 / English 고르기 (누르면 앱이 그 언어로 다시 열린다)
import { lang, LANGS, setLang, t } from '../strings';

export function LangSwitch({ small }: { small?: boolean }) {
  return (
    <div class={`seg ${small ? 'seg--small' : ''}`} role="group" aria-label={t.about.langTitle}>
      {LANGS.map((l) => (
        <button
          type="button"
          class={`seg__btn ${l.id === lang ? 'is-on' : ''}`}
          lang={l.id}
          aria-pressed={l.id === lang}
          onClick={() => l.id !== lang && setLang(l.id)}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}
