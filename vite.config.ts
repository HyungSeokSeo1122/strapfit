import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';
import {
  APP_NAME,
  APP_SHORT_NAME,
  APP_DESCRIPTION,
  THEME_COLOR,
  BACKGROUND_COLOR,
} from './src/config.ts';

export default defineConfig({
  // 같은 와이파이의 폰에서 맥 이름 주소(○○.local)로 열 수 있게 (개발 서버 전용)
  server: { allowedHosts: ['.local'] },
  plugins: [
    preact(),
    {
      // index.html의 앱 이름도 config.ts 값으로 맞춘다
      name: 'app-name-in-html',
      transformIndexHtml: (html) =>
        html
          .replace(/<title>.*?<\/title>/, `<title>${APP_NAME}</title>`)
          .replace(
            /(name="apple-mobile-web-app-title" content=")[^"]*/,
            `$1${APP_SHORT_NAME}`,
          ),
    },
    {
      // 배경 제거 실행 파일은 public/bg/ 의 것을 쓰므로, 번들에 딸려 들어온 큰 wasm은 뺀다
      name: 'drop-bundled-ort-wasm',
      generateBundle(_, bundle) {
        for (const key of Object.keys(bundle)) if (key.endsWith('.wasm')) delete bundle[key];
      },
    },
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: APP_NAME,
        short_name: APP_SHORT_NAME,
        description: APP_DESCRIPTION,
        lang: 'ko',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        // Android: 다른 앱의 "공유" 메뉴에 이 앱이 나타난다 (설치한 경우)
        share_target: {
          action: '/share-target',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: { files: [{ name: 'image', accept: ['image/*'] }] },
        },
        theme_color: THEME_COLOR,
        background_color: BACKGROUND_COLOR,
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webp,ico,webmanifest}'],
        // 배경 제거 모델(약 56MB)은 미리 받지 않고, 처음 쓸 때 받아서 보관한다
        // icon.png는 아이콘을 만드는 원본(약 0.9MB)이라 미리 받지 않는다
        globIgnores: ['bg/**', '**/ort*.js', '**/*.wasm', 'icon.png'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        importScripts: ['share-target.js'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/bg/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'bg-model',
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/assets/'),
            handler: 'CacheFirst',
            options: { cacheName: 'lazy-assets', cacheableResponse: { statuses: [200] } },
          },
        ],
      },
    }),
  ],
});
