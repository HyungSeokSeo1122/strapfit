import { en } from './en';
import { ko, type Strings } from './ko';

// 화면 언어: 한국어 / 영어
export type Lang = 'ko' | 'en';
export const LANGS: { id: Lang; label: string }[] = [
  { id: 'ko', label: '한국어' },
  { id: 'en', label: 'English' },
];
export const LANG_KEY = 'strapfit:lang';

function savedLang(): Lang | null {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return v === 'ko' || v === 'en' ? v : null;
  } catch {
    return null;
  }
}

/** 직접 고른 적이 없으면 폰 언어를 따른다 (한국어가 아니면 영어) */
function phoneLang(): Lang {
  const first = (navigator.languages?.[0] ?? navigator.language ?? '').toLowerCase();
  return first.startsWith('ko') ? 'ko' : 'en';
}

export const lang: Lang = savedLang() ?? phoneLang();
export const t: Strings = lang === 'en' ? en : ko;
document.documentElement.lang = lang;

/** 언어를 바꾸고 화면을 다시 연다 (저장된 기타·스트랩은 그대로) */
export function setLang(l: Lang) {
  try {
    localStorage.setItem(LANG_KEY, l);
  } catch {
    /* 저장하지 못하면 이번에만 바뀐다 */
  }
  location.reload();
}
