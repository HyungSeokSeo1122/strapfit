// 간단한 설정값과 "한 번만 보여주기" 표시 (localStorage)
import { DEFAULT_OUTFIT, isHexColor, PATTERNS, type Outfit } from '../render/clothes';
import { DEFAULT_HEIGHT_CM, HEIGHT_RANGE, type Gender } from '../render/mannequin';
import { LANG_KEY } from '../strings';

const KEY = 'strapfit:settings';
const FLAGS = 'strapfit:flags';

export interface Settings {
  gender: Gender;
  heightCm: number;
  leftHanded: boolean;
  strapLengthCm: number | null;
  guitarId: string | null;
  strapId: string | null;
  outfit: Outfit;
  /** 비교 방식: 스와이프 / 나란히 (마지막 선택을 기억) */
  compareMode: 'swipe' | 'grid';
  /** 나란히 보기에 고른 스트랩 (고른 순서) */
  compareIds: string[];
  /** 이미지 저장 옵션 */
  shotInfo: boolean;
  shotAppName: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  gender: 'male',
  heightCm: DEFAULT_HEIGHT_CM.male,
  leftHanded: false,
  strapLengthCm: null,
  guitarId: null,
  strapId: null,
  outfit: DEFAULT_OUTFIT,
  compareMode: 'swipe',
  compareIds: [],
  shotInfo: true,
  shotAppName: true,
};

function sanitizeOutfit(v: unknown): Outfit {
  const o = v as { kind?: unknown; color?: unknown; pattern?: unknown } | null;
  if (o?.kind === 'solid' && isHexColor(o.color)) return { kind: 'solid', color: o.color.toLowerCase() };
  const pattern = PATTERNS.find((p) => p === o?.pattern);
  if (o?.kind === 'pattern' && pattern) return { kind: 'pattern', pattern };
  return DEFAULT_OUTFIT;
}

function read(key: string): Record<string, unknown> {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

function write(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* 사생활 보호 모드 등에서는 저장하지 못해도 앱은 계속 동작 */
  }
}

/** 이상한 값이 들어와도 안전한 설정으로 고친다 (백업 파일에서 올 수도 있다) */
export function sanitizeSettings(v: Record<string, unknown>): Settings {
  const d = DEFAULT_SETTINGS;
  const gender: Gender = v.gender === 'female' ? 'female' : 'male';
  const h = typeof v.heightCm === 'number' && isFinite(v.heightCm) ? Math.round(v.heightCm) : DEFAULT_HEIGHT_CM[gender];
  const len = typeof v.strapLengthCm === 'number' && isFinite(v.strapLengthCm) && v.strapLengthCm > 0 && v.strapLengthCm < 400 ? v.strapLengthCm : null;
  const id = (x: unknown) => (typeof x === 'string' && x.length < 100 ? x : null);
  return {
    gender,
    heightCm: Math.max(HEIGHT_RANGE.min, Math.min(HEIGHT_RANGE.max, h)),
    leftHanded: v.leftHanded === true,
    strapLengthCm: len ?? d.strapLengthCm,
    guitarId: id(v.guitarId),
    strapId: id(v.strapId),
    outfit: sanitizeOutfit(v.outfit),
    compareMode: v.compareMode === 'grid' ? 'grid' : 'swipe',
    shotInfo: v.shotInfo !== false,
    shotAppName: v.shotAppName !== false,
    compareIds: Array.isArray(v.compareIds) ? (v.compareIds.map(id).filter(Boolean) as string[]).slice(0, 8) : [],
  };
}

export const loadSettings = (): Settings => sanitizeSettings(read(KEY));
export const saveSettings = (s: Settings) => write(KEY, s);

export type Flag =
  | 'installGuideShown'
  | 'backupNudgeShown'
  | 'shootGuideShown'
  | 'guitarTipsDone'
  | 'strapTipsDone'
  /** iPhone Safari: 첫 등록 전에 "홈 화면 앱으로 시작할까요?"를 물었음 */
  | 'startInstallAsked'
  /** iPhone 홈 화면 앱: 비어 있을 때 "Safari에서 쓰던 기타가 있나요?"를 보여 줌 */
  | 'standaloneWelcomeShown'
  /** 배경 제거 AI를 한 번 받아 씀 (다음부터는 묻지 않고 바로 시작) */
  | 'bgModelReady';

export function getFlag(f: Flag): boolean {
  return read(FLAGS)[f] === true;
}
export function setFlag(f: Flag) {
  write(FLAGS, { ...read(FLAGS), [f]: true });
}

/** 설정과 "한 번만 보여주기" 표시를 모두 지운다 */
export function clearSettings() {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(FLAGS);
    localStorage.removeItem(LANG_KEY);
  } catch {
    /* 무시 */
  }
}
