// Android: 다른 앱에서 "공유 → StrapFit" 으로 보낸 이미지를 받는다 (서버 없이 이 기기 안에서만 처리)
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || url.pathname !== '/share-target') return;
  event.respondWith(
    (async () => {
      try {
        const form = await event.request.formData();
        const file = form.getAll('image').find((f) => f && typeof f !== 'string');
        if (file) {
          const cache = await caches.open('share-target');
          await cache.put('/shared-image', new Response(file, { headers: { 'content-type': file.type || 'image/png' } }));
        }
      } catch (e) {
        // 받기에 실패해도 앱은 그대로 연다
      }
      return Response.redirect('/?shared=1', 303);
    })(),
  );
});
