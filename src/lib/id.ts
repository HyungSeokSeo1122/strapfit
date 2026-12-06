/** 겹치지 않는 아이디 (http 개발 주소에서는 randomUUID가 없을 수 있다) */
export function newId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  const r = new Uint8Array(16);
  crypto.getRandomValues(r);
  return [...r].map((b) => b.toString(16).padStart(2, '0')).join('');
}
