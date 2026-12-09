# StrapFit (임시 이름)

사고 싶은 기타 스트랩을, 내 기타를 멘 마네킹에 미리 걸어보는 웹앱입니다.

- 주소: https://strapfit.pages.dev
- 가입 없음 · 사진 전송 없음: 모든 이미지 처리는 사용자 브라우저 안에서만 합니다.

## 라이선스

이 프로젝트는 [GNU AGPL v3](LICENSE.md)로 공개합니다.
배경 제거에 [IMG.LY background-removal](https://github.com/imgly/background-removal-js) (AGPL-3.0)을 사용합니다.

## 직접 실행하기

```bash
npm install
node scripts/fetch-bg-model.mjs   # 배경 제거 모델 파일 받기 (약 56MB)
npm run dev
```

## iOS 앱 (SwiftUI)

웹앱을 SwiftUI로 다시 만든 네이티브 iOS 앱이 [`ios/`](ios/README.md)에 있습니다. 빌드 방법은 [ios/README.md](ios/README.md)를 보세요.
