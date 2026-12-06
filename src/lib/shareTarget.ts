// 공유로 들어온 이미지를 한 번 꺼내고 지운다
export async function takeSharedImage(): Promise<Blob | null> {
  const params = new URLSearchParams(location.search);
  if (!params.has('shared') || !('caches' in window)) return null;
  history.replaceState(null, '', '/');
  try {
    const cache = await caches.open('share-target');
    const res = await cache.match('/shared-image');
    if (!res) return null;
    const blob = await res.blob();
    await cache.delete('/shared-image');
    return blob;
  } catch {
    return null;
  }
}
