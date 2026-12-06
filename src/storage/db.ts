// 이 기기 브라우저 안의 저장소 (IndexedDB). 어디에도 보내지 않는다.
const DB_NAME = 'strapfit';
const DB_VERSION = 1;
export type StoreName = 'guitars' | 'straps';

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('guitars')) db.createObjectStore('guitars', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('straps')) db.createObjectStore('straps', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // 다른 탭에서 버전을 올리면 닫고 다음에 다시 연다
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
  });
}

export async function getAll<T>(store: StoreName): Promise<T[]> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

export async function getKeys(store: StoreName): Promise<string[]> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).getAllKeys();
    req.onsuccess = () => resolve(req.result as string[]);
    req.onerror = () => reject(req.error);
  });
}

export async function put(store: StoreName, value: unknown): Promise<void> {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value);
  return done(tx);
}

export async function remove(store: StoreName, id: string): Promise<void> {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(id);
  return done(tx);
}

/** 저장 공간이 꽉 찼을 때 나는 오류인지 */
export function isQuotaError(e: unknown): boolean {
  const n = (e as { name?: string } | null)?.name;
  return n === 'QuotaExceededError' || n === 'NS_ERROR_DOM_QUOTA_REACHED';
}

/** 브라우저가 저장소를 함부로 지우지 않게 요청 (지원하는 곳만, 실패해도 괜찮다) */
export async function askPersist() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* 무시 */
  }
}

/** 이 앱이 저장한 기타·스트랩을 모두 지운다 */
export async function clearAll(): Promise<void> {
  const db = await open();
  const tx = db.transaction(['guitars', 'straps'], 'readwrite');
  tx.objectStore('guitars').clear();
  tx.objectStore('straps').clear();
  return done(tx);
}
