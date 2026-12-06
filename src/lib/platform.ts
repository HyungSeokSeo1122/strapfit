// 기기·실행 환경 판별과 Android 설치 안내 이벤트

/** iPhone·iPad (iPadOS는 Mac처럼 보여서 터치 여부로 구분) */
export const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** 홈 화면 앱(설치된 앱)으로 실행 중인지 */
export const isStandalone = () =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;

export const isTouchDevice = () => matchMedia('(pointer: coarse)').matches;

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// Android Chrome: 설치 가능할 때 오는 이벤트를 붙잡아 두었다가 우리 버튼에서 띄운다
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e as InstallEvent;
  listeners.forEach((f) => f());
});
window.addEventListener('appinstalled', () => {
  deferred = null;
  listeners.forEach((f) => f());
});

export const canPromptInstall = () => deferred !== null;
export function onInstallChange(f: () => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}
export async function promptInstall(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  deferred = null;
  await e.prompt();
  const r = await e.userChoice;
  listeners.forEach((f) => f());
  return r.outcome === 'accepted';
}
