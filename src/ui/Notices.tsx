// 안내 창: 홈 화면 추가 / 첫 등록 전 물어보기 / 홈 화면 앱 첫 실행 / 백업 권유
import { useEffect, useState } from 'preact/hooks';
import { APP_SHORT_NAME } from '../config';
import { canPromptInstall, onInstallChange, promptInstall } from '../lib/platform';
import { deliverFile, makeBackup } from '../storage/backup';
import { t } from '../strings';

// 직접 그린 단순한 아이콘 (공유 버튼 / 더하기 상자)
const ShareIcon = () => (
  <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" />
    <path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" />
  </svg>
);
const AddIcon = () => (
  <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
    <rect x="4" y="4" width="16" height="16" rx="4" />
    <path d="M12 8.5v7M8.5 12h7" />
  </svg>
);
const AppIcon = () => <img src="/pwa-64x64.png" width="28" height="28" alt="" style={{ borderRadius: '7px' }} />;

/** hasData: 이미 저장한 게 있으면 옮기는 법과 백업 버튼을, 없으면 "홈 화면 아이콘으로 시작하세요"를 보여 준다 */
export function IosInstallGuide({ onClose, hasData = true }: { onClose: () => void; hasData?: boolean }) {
  const [busy, setBusy] = useState(false);
  const backup = async () => {
    setBusy(true);
    try {
      const { blob, filename } = await makeBackup();
      await deliverFile(blob, filename);
    } catch (e) {
      console.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="sheet-backdrop" role="dialog" aria-modal="true" aria-label={t.install.title}>
      <div class="sheet">
        <h2 class="sheet__title">{t.install.title}</h2>
        <p class="muted small">{t.install.why}</p>
        <ol class="guide">
          <li>
            <span class="guide__icon">
              <ShareIcon />
            </span>
            <span>
              {t.install.step1}
              <small class="muted">{t.install.step1Sub}</small>
            </span>
          </li>
          <li>
            <span class="guide__icon">
              <AddIcon />
            </span>
            <span>{t.install.step2}</span>
          </li>
          <li>
            <span class="guide__icon">
              <AppIcon />
            </span>
            <span>{t.install.step3(APP_SHORT_NAME)}</span>
          </li>
        </ol>
        <p class="muted small">{hasData ? t.install.moveNote : t.install.freshNote}</p>
        <div class="row">
          {hasData && (
            <button class="btn btn--small btn--fill" disabled={busy} onClick={backup}>
              {busy ? t.library.exporting : t.library.exportBtn}
            </button>
          )}
          <button class="btn btn--small btn--fill btn--primary" onClick={onClose}>
            {t.common.close}
          </button>
        </div>
      </div>
    </div>
  );
}

export function AndroidInstallGuide({ onClose }: { onClose: () => void }) {
  const [can, setCan] = useState(canPromptInstall());
  useEffect(() => {
    const off = onInstallChange(() => setCan(canPromptInstall()));
    return () => {
      off();
    };
  }, []);
  if (!can) return null;
  return (
    <div class="sheet-backdrop" role="dialog" aria-modal="true" aria-label={t.install.androidBtn}>
      <div class="sheet">
        <h2 class="sheet__title">{t.install.title}</h2>
        <p class="muted small">{t.install.androidWhy}</p>
        <div class="row">
          <button class="btn btn--small btn--fill" onClick={onClose}>
            {t.install.later}
          </button>
          <button
            class="btn btn--small btn--fill btn--primary"
            onClick={async () => {
              await promptInstall().catch(() => false);
              onClose();
            }}
          >
            {t.install.androidBtn}
          </button>
        </div>
      </div>
    </div>
  );
}

export function BackupNudge({ onClose, onGo }: { onClose: () => void; onGo: () => void }) {
  return (
    <div class="sheet-backdrop" role="dialog" aria-modal="true" aria-label={t.backupNudge.title}>
      <div class="sheet">
        <h2 class="sheet__title">{t.backupNudge.title}</h2>
        <p class="muted small">{t.backupNudge.body}</p>
        <div class="row">
          <button class="btn btn--small btn--fill" onClick={onClose}>
            {t.install.later}
          </button>
          <button class="btn btn--small btn--fill btn--primary" onClick={onGo}>
            {t.backupNudge.go}
          </button>
        </div>
      </div>
    </div>
  );
}

/** iPhone Safari에서 첫 등록 직전: 홈 화면 앱으로 시작하길 권한다 (한 번만) */
export function StartInstallAsk({ onHow, onSkip }: { onHow: () => void; onSkip: () => void }) {
  return (
    <div class="sheet-backdrop" role="dialog" aria-modal="true" aria-label={t.install.askTitle}>
      <div class="sheet">
        <h2 class="sheet__title">{t.install.askTitle}</h2>
        <p class="muted small">{t.install.askBody}</p>
        <div class="row">
          <button class="btn btn--small btn--fill" onClick={onSkip}>
            {t.install.askSkip}
          </button>
          <button class="btn btn--small btn--fill btn--primary" onClick={onHow}>
            {t.install.askHow}
          </button>
        </div>
      </div>
    </div>
  );
}

/** iPhone 홈 화면 앱을 처음 열었는데 비어 있을 때: Safari 쪽 내용은 남아 있다고 안심시키고 옮기는 법을 알려 준다 */
export function StandaloneWelcome({ onNew, onGo }: { onNew: () => void; onGo: () => void }) {
  return (
    <div class="sheet-backdrop" role="dialog" aria-modal="true" aria-label={t.install.welcomeTitle}>
      <div class="sheet">
        <h2 class="sheet__title">{t.install.welcomeTitle}</h2>
        <p class="muted small">{t.install.welcomeBody}</p>
        <ol class="steps-plain">
          <li>{t.install.welcomeStep1}</li>
          <li>{t.install.welcomeStep2}</li>
        </ol>
        <div class="row">
          <button class="btn btn--small btn--fill" onClick={onNew}>
            {t.install.welcomeNew}
          </button>
          <button class="btn btn--small btn--fill btn--primary" onClick={onGo}>
            {t.install.welcomeGo}
          </button>
        </div>
      </div>
    </div>
  );
}
