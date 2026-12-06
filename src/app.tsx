import { useEffect, useRef, useState } from 'preact/hooks';
import { registerSW } from 'virtual:pwa-register';
import { APP_NAME, SOURCE_URL } from './config';
import type { Guitar } from './guitar/types';
import { canPromptInstall, isIOS, isStandalone, onInstallChange } from './lib/platform';
import { takeSharedImage } from './lib/shareTarget';
import { DEFAULT_HEIGHT_CM } from './render/mannequin';
import { About } from './screens/About';
import { Fitting } from './screens/Fitting';
import { Library } from './screens/Library';
import { SetupFlow } from './screens/setup/SetupFlow';
import { StrapFlow } from './screens/strap/StrapFlow';
import type { ImportResult } from './storage/backup';
import { askPersist, clearAll } from './storage/db';
import { deleteGuitar, deleteStrap, loadLibrary, saveGuitar, saveStrap } from './storage/repo';
import { clearSettings, DEFAULT_SETTINGS, getFlag, loadSettings, saveSettings, setFlag, type Settings } from './storage/settings';
import { clearStripCache } from './strap/texture';
import type { Strap } from './strap/types';
import { t } from './strings';
import { LangSwitch } from './ui/LangSwitch';
import { AndroidInstallGuide, BackupNudge, IosInstallGuide, StandaloneWelcome, StartInstallAsk } from './ui/Notices';

type Screen = 'home' | 'setup' | 'strap' | 'fitting' | 'library' | 'sample' | 'about';
type Notice = 'ios-install' | 'ios-install-fresh' | 'android-install' | 'start-ask' | 'welcome' | 'backup' | null;

/** 홈 화면 앱이 아닌 상태에서 스트랩이 이만큼 모이면 백업을 권한다 (SPEC 4-8) */
const BACKUP_NUDGE_AT = 3;

const upsert = <T extends { id: string }>(list: T[], item: T) =>
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item];

export function App() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [updateSW, setUpdateSW] = useState<(() => Promise<void>) | null>(null);
  const [screen, setScreen] = useState<Screen>('home');
  const [loaded, setLoaded] = useState<'loading' | 'ok' | 'error'>('loading');
  const [guitars, setGuitars] = useState<Guitar[]>([]);
  const [straps, setStraps] = useState<Strap[]>([]);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [editGuitarId, setEditGuitarId] = useState<string | null>(null);
  const [pinsOnly, setPinsOnly] = useState(false);
  const [editStrapId, setEditStrapId] = useState<string | null>(null);
  const [returnTo, setReturnTo] = useState<Screen>('fitting');
  const [sharedFile, setSharedFile] = useState<Blob | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [aboutFrom, setAboutFrom] = useState<Screen>('home');
  const openAbout = (from: Screen) => {
    setAboutFrom(from);
    setScreen('about');
  };
  // 샘플 체험 (저장하지 않는다)
  const [sample, setSample] = useState<{ guitars: Guitar[]; straps: Strap[] } | null>(null);
  const [sampleSettings, setSampleSettings] = useState<Settings>(settings);
  const saveTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  /** 아직 저장을 기다리는 스트랩 (앱이 가려지면 바로 저장한다) */
  const pendingStraps = useRef(new Map<string, Strap>());
  const [loadFailed, setLoadFailed] = useState(0);
  // Android: 설치 가능 여부는 나중에 알려지므로 바뀔 때마다 다시 그린다
  const [canInstall, setCanInstall] = useState(canPromptInstall());
  useEffect(() => {
    const off = onInstallChange(() => setCanInstall(canPromptInstall()));
    return () => {
      off();
    };
  }, []);

  const set = (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch }));
  useEffect(() => saveSettings(settings), [settings]);

  const reload = async () => {
    const lib = await loadLibrary();
    setGuitars(lib.guitars);
    setStraps(lib.straps);
    setLoadFailed(lib.failed);
    return lib;
  };

  useEffect(() => {
    const update = registerSW({ onNeedRefresh: () => setNeedRefresh(true) });
    setUpdateSW(() => () => update(true));
    reload()
      .then((lib) => {
        setLoaded('ok');
        // iPhone 홈 화면 앱을 처음 열었는데 비어 있으면: Safari 쪽 내용은 그대로 있다고 알리고 옮기는 법을 보여 준다
        if (isIOS() && isStandalone() && lib.guitars.length + lib.straps.length === 0 && !getFlag('standaloneWelcomeShown')) {
          setFlag('standaloneWelcomeShown');
          setNotice('welcome');
        }
      })
      .catch((e) => {
        console.error(e);
        setLoaded('error');
      })
      .finally(() => {
        // Android: 다른 앱에서 "공유 → StrapFit" 으로 들어온 이미지
        takeSharedImage().then((f) => {
          if (f) {
            setSharedFile(f);
            setReturnTo('fitting');
            setScreen('strap');
          }
        });
      });
  }, []);

  const guitar = guitars.find((g) => g.id === settings.guitarId) ?? guitars[0] ?? null;
  const strap = straps.find((s) => s.id === settings.strapId) ?? null;
  const back = (to: Screen) => (to === 'fitting' && !guitar ? 'home' : to);

  // ---------- 저장 ----------

  const onGuitarDone = async (g: Guitar) => {
    const isFirst = guitars.length === 0 && !editGuitarId;
    await saveGuitar(g);
    askPersist();
    setFlag('guitarTipsDone');
    setGuitars((list) => upsert(list, g));
    set({ guitarId: g.id });
    setEditGuitarId(null);
    setScreen(returnTo === 'library' ? 'library' : 'fitting');
    if (isFirst && !getFlag('installGuideShown') && !isStandalone()) {
      if (isIOS()) setNotice('ios-install');
      else if (canPromptInstall()) setNotice('android-install');
      setFlag('installGuideShown');
    }
  };

  const onStrapDone = async (s: Strap) => {
    await saveStrap(s);
    askPersist();
    setFlag('strapTipsDone');
    clearStripCache(s.id);
    const next = upsert(straps, s);
    setStraps(next);
    set({ strapId: s.id });
    setEditStrapId(null);
    setSharedFile(null);
    setScreen(back(returnTo));
    if (next.length >= BACKUP_NUDGE_AT && !isStandalone() && !getFlag('backupNudgeShown')) {
      setNotice('backup');
      setFlag('backupNudgeShown');
    }
  };

  /** 같은 사진에서 하나 더: 저장만 하고 등록 화면에 머문다 */
  const onStrapSaveMore = async (s: Strap) => {
    await saveStrap(s);
    askPersist();
    setFlag('strapTipsDone');
    clearStripCache(s.id);
    setStraps((list) => upsert(list, s));
    set({ strapId: s.id });
  };

  /** 밝기·색감 슬라이더처럼 자주 바뀌는 값은 조금 기다렸다 저장 */
  const onStrapChange = (s: Strap) => {
    setStraps((list) => upsert(list, s));
    const timers = saveTimers.current;
    clearTimeout(timers.get(s.id));
    pendingStraps.current.set(s.id, s);
    timers.set(
      s.id,
      setTimeout(() => {
        timers.delete(s.id);
        pendingStraps.current.delete(s.id);
        saveStrap(s).catch((e) => console.error(e));
      }, 500),
    );
  };

  // 앱을 닫거나 다른 앱으로 넘어가는 순간, 기다리던 저장을 바로 끝낸다
  useEffect(() => {
    const flush = () => {
      saveTimers.current.forEach((x) => clearTimeout(x));
      saveTimers.current.clear();
      pendingStraps.current.forEach((s) => saveStrap(s).catch((e) => console.error(e)));
      pendingStraps.current.clear();
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    const onHide = () => flush();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onHide);
    };
  }, []);

  const onDeleteGuitar = async (id: string) => {
    await deleteGuitar(id);
    setGuitars((list) => list.filter((g) => g.id !== id));
    if (settings.guitarId === id) set({ guitarId: null });
  };

  const onDeleteStrap = async (id: string) => {
    clearTimeout(saveTimers.current.get(id));
    saveTimers.current.delete(id);
    pendingStraps.current.delete(id);
    await deleteStrap(id);
    clearStripCache(id);
    setStraps((list) => list.filter((s) => s.id !== id));
    if (settings.strapId === id) set({ strapId: null });
  };

  const onImported = async (r: ImportResult) => {
    const lib = await reload();
    if (r.settings) {
      const ok = (id: string | null, list: { id: string }[]) => (id && list.some((x) => x.id === id) ? id : null);
      setSettings({ ...r.settings, guitarId: ok(r.settings.guitarId, lib.guitars), strapId: ok(r.settings.strapId, lib.straps) });
    }
  };

  const onDeleteAll = async () => {
    saveTimers.current.forEach((x) => clearTimeout(x));
    saveTimers.current.clear();
    pendingStraps.current.clear();
    await clearAll();
    clearSettings();
    clearStripCache();
    setGuitars([]);
    setStraps([]);
    setSettings(DEFAULT_SETTINGS);
    setLoadFailed(0);
    // 샘플 체험 중에 바꾼 것(화면에만 있던 것)도 처음 상태로
    setSample(null);
    setSampleSettings(DEFAULT_SETTINGS);
    // 저장 effect가 기본값을 다시 써도 괜찮지만, 표시(flag)는 지운 상태로 둔다
  };

  // ---------- 화면 ----------

  const toast = needRefresh && (
    <div class="toast" role="status">
      <span>{t.status.updateAvailable}</span>
      <button class="toast__btn" type="button" onClick={() => updateSW?.()}>
        {t.status.updateNow}
      </button>
    </div>
  );

  const openSetup = (from: Screen, editId: string | null = null, onlyPins = false) => {
    setEditGuitarId(editId);
    setPinsOnly(!!editId && onlyPins);
    setReturnTo(from);
    setScreen('setup');
  };
  /** 내 기타 등록 시작. iPhone Safari에서 아직 아무것도 없으면 먼저 한 번 "홈 화면 앱으로 시작할까요?" */
  const startMine = (from: Screen) => {
    if (isIOS() && !isStandalone() && guitars.length + straps.length === 0 && !getFlag('startInstallAsked')) {
      setFlag('startInstallAsked');
      setReturnTo(from);
      setNotice('start-ask');
      return;
    }
    openSetup(from);
  };
  const openStrap = (from: Screen, editId: string | null = null) => {
    setEditStrapId(editId);
    setReturnTo(from);
    setScreen('strap');
  };

  const fittingView = (v: {
    guitars: Guitar[];
    straps: Strap[];
    guitar: Guitar;
    strap: Strap | null;
    s: Settings;
    set: (p: Partial<Settings>) => void;
    onStrapChange: (x: Strap) => void;
    sampleMode?: boolean;
  }) => (
    <Fitting
      guitar={v.guitar}
      guitars={v.guitars}
      straps={v.straps}
      strap={v.strap}
      strapLengthCm={v.s.strapLengthCm}
      gender={v.s.gender}
      heightCm={v.s.heightCm}
      leftHanded={v.s.leftHanded}
      outfit={v.s.outfit}
      compareMode={v.s.compareMode}
      compareIds={v.s.compareIds}
      shotOptions={{ showInfo: v.s.shotInfo, showAppName: v.s.shotAppName }}
      onShotOptions={(o) => v.set({ shotInfo: o.showInfo, shotAppName: o.showAppName })}
      onOutfit={(o) => v.set({ outfit: o })}
      onCompareMode={(m) => v.set({ compareMode: m })}
      onCompareIds={(ids) => v.set({ compareIds: ids })}
      onSelectGuitar={(id) => v.set({ guitarId: id })}
      onLibrary={() => setScreen('library')}
      onGender={(g) => v.set({ gender: g, heightCm: DEFAULT_HEIGHT_CM[g] })}
      onHeight={(h) => v.set({ heightCm: h })}
      onLeftHanded={(x) => v.set({ leftHanded: x })}
      onSelectStrap={(id) => v.set({ strapId: id })}
      onStrapLength={(cm) => v.set({ strapLengthCm: cm })}
      onStrapChange={v.onStrapChange}
      onAddStrap={() => openStrap('fitting')}
      onHome={() => setScreen('home')}
      onEditPins={!v.sampleMode && v.guitar.src ? () => openSetup('fitting', v.guitar.id, true) : undefined}
      sample={v.sampleMode ? { onTryMine: () => startMine(guitar ? 'fitting' : 'home') } : undefined}
    />
  );

  const startSample = async () => {
    if (!sample) {
      let made: { guitars: Guitar[]; straps: Strap[] };
      try {
        const { makeSamples } = await import('./samples');
        made = await makeSamples();
        if (made.guitars.length === 0) throw new Error('no sample guitar');
      } catch (e) {
        console.error(e);
        alert(t.sample.loadError);
        return;
      }
      setSample(made);
      setSampleSettings({ ...settings, guitarId: made.guitars[0]?.id ?? null, strapId: made.straps[0]?.id ?? null, compareIds: [], strapLengthCm: null, compareMode: 'swipe' });
    }
    setScreen('sample');
  };

  let body;
  if (screen === 'setup')
    body = (
      <SetupFlow
        key={`${editGuitarId ?? 'new'}-${pinsOnly}`}
        pinsOnly={pinsOnly}
        gender={settings.gender}
        heightCm={settings.heightCm}
        leftHanded={settings.leftHanded}
        outfit={settings.outfit}
        initial={editGuitarId ? guitars.find((g) => g.id === editGuitarId) : null}
        onCancel={() => {
          setEditGuitarId(null);
          setScreen(back(returnTo));
        }}
        onDone={onGuitarDone}
      />
    );
  else if (screen === 'strap')
    body = (
      <StrapFlow
        key={editStrapId ?? 'new'}
        guitar={guitar}
        gender={settings.gender}
        heightCm={settings.heightCm}
        leftHanded={settings.leftHanded}
        outfit={settings.outfit}
        strapLengthCm={settings.strapLengthCm}
        count={straps.length}
        initialFile={sharedFile}
        initial={editStrapId ? straps.find((s) => s.id === editStrapId) : null}
        onCancel={() => {
          setSharedFile(null);
          setEditStrapId(null);
          setScreen(back(returnTo));
        }}
        onDone={onStrapDone}
        onSaveMore={editStrapId ? undefined : onStrapSaveMore}
      />
    );
  else if (screen === 'about')
    body = <About onBack={() => setScreen(aboutFrom)} onDeleteAll={onDeleteAll} />;
  else if (screen === 'library')
    body = (
      <Library
        guitars={guitars}
        straps={straps}
        guitarId={guitar?.id ?? null}
        strapId={strap?.id ?? null}
        loadFailed={loadFailed}
        onBack={() => setScreen(guitar ? 'fitting' : 'home')}
        onWearGuitar={(id) => {
          set({ guitarId: id });
          setScreen('fitting');
        }}
        onEditGuitar={(id) => openSetup('library', id)}
        onDeleteGuitar={onDeleteGuitar}
        onAddGuitar={() => openSetup('library')}
        onWearStrap={(id) => {
          set({ strapId: id });
          if (guitar) setScreen('fitting');
        }}
        onEditStrap={(id) => openStrap('library', id)}
        onDeleteStrap={onDeleteStrap}
        onAddStrap={() => openStrap('library')}
        onImported={onImported}
        onAbout={() => openAbout('library')}
      />
    );
  else if (screen === 'fitting' && guitar)
    body = fittingView({ guitars, straps, guitar, strap, s: settings, set, onStrapChange });
  else if (screen === 'sample' && sample) {
    const sg = sample.guitars.find((g) => g.id === sampleSettings.guitarId) ?? sample.guitars[0];
    const ss = sample.straps.find((x) => x.id === sampleSettings.strapId) ?? null;
    body = fittingView({
      guitars: sample.guitars,
      straps: sample.straps,
      guitar: sg,
      strap: ss,
      s: sampleSettings,
      set: (patch) => setSampleSettings((v) => ({ ...v, ...patch })),
      // 샘플에서 바꾼 밝기 등은 메모리에만
      onStrapChange: (x) => setSample((cur) => cur && { ...cur, straps: upsert(cur.straps, x) }),
      sampleMode: true,
    });
  }
  else
    body = (
      <main class="home">
        <div class="home__lang">
          <LangSwitch small />
        </div>
        <header class="home__header">
          <img class="home__logo" src="/pwa-512x512.png" alt="" width={108} height={108} />
          <h1 class="home__title">{APP_NAME}</h1>
          <p class="home__tagline">{t.home.tagline}</p>
        </header>

        <div class="home__actions">
          {loaded === 'loading' ? (
            <p class="muted center">{t.common.loading}</p>
          ) : (
            <>
              {loaded === 'error' && <p class="error center small">{t.library.loadError}</p>}
              {loadFailed > 0 && <p class="error center small">{t.library.loadPartial(loadFailed)}</p>}
              {guitar && (
                <button class="btn btn--primary" type="button" onClick={() => setScreen('fitting')}>
                  {t.home.continueFitting}
                </button>
              )}
              <button class={`btn ${guitar ? '' : 'btn--primary'}`} type="button" onClick={() => startMine('fitting')}>
                {t.home.startWithMine}
              </button>
              <button class="btn" type="button" onClick={startSample}>
                {t.home.trySample}
              </button>
              <button class="link-btn" type="button" onClick={() => setScreen('library')}>
                {guitars.length || straps.length ? t.home.library : t.home.restore}
              </button>
              {/* 홈 화면 앱으로 이미 열었으면 숨긴다. iPhone은 순서 안내, Android는 설치 창 */}
              {!isStandalone() && (isIOS() || canInstall) && (
                <button class="link-btn" type="button" onClick={() => setNotice(isIOS() ? (guitars.length + straps.length ? 'ios-install' : 'ios-install-fresh') : 'android-install')}>
                  {t.install.homeLink}
                </button>
              )}
            </>
          )}
        </div>

        <footer class="home__footer">
          <button class="link-inline" type="button" onClick={() => openAbout('home')}>
            {t.privacy.link}
          </button>
          {SOURCE_URL && (
            <>
              {' · '}
              <a href={SOURCE_URL} target="_blank" rel="noopener">
                {t.home.sourceCode}
              </a>
            </>
          )}
        </footer>
      </main>
    );

  const close = () => setNotice(null);
  return (
    <>
      {body}
      {notice === 'ios-install' && <IosInstallGuide onClose={close} />}
      {notice === 'ios-install-fresh' && <IosInstallGuide onClose={close} hasData={false} />}
      {notice === 'android-install' && <AndroidInstallGuide onClose={close} />}
      {notice === 'start-ask' && (
        <StartInstallAsk
          onHow={() => setNotice('ios-install-fresh')}
          onSkip={() => {
            close();
            openSetup(returnTo);
          }}
        />
      )}
      {notice === 'welcome' && (
        <StandaloneWelcome
          onNew={close}
          onGo={() => {
            close();
            setScreen('library');
          }}
        />
      )}
      {notice === 'backup' && (
        <BackupNudge
          onClose={close}
          onGo={() => {
            close();
            setScreen('library');
          }}
        />
      )}
      {toast}
    </>
  );
}
