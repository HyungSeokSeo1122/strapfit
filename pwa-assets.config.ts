import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

// public/icon.png(ChatGPT로 만든 로고 일러스트, src/samples/CREDITS.md 참고) 하나로 홈 화면용 아이콘(PNG)들을 만든다: npm run icons
export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    // 그림이 가장자리까지 차 있어서 여백 없이 꽉 채운다 (핀은 가운데 안전 영역 안)
    transparent: { ...minimal2023Preset.transparent, padding: 0 },
    maskable: { ...minimal2023Preset.maskable, padding: 0, resizeOptions: { background: '#ffffff' } },
    apple: { ...minimal2023Preset.apple, padding: 0, resizeOptions: { background: '#ffffff' } },
  },
  images: ['public/icon.png'],
});
