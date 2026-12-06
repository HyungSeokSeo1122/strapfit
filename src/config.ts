// 서비스 이름·주소 같은 전체 설정은 이 파일 한 곳에서만 바꾼다.
// (SPEC: 서비스 이름은 미정, 임시로 StrapFit)

export const APP_NAME = 'StrapFit';
export const APP_SHORT_NAME = 'StrapFit';
export const APP_DESCRIPTION = '사고 싶은 기타 스트랩을 내 기타를 멘 마네킹에 미리 걸어보는 웹앱';

// 배포 주소. 공유 문구 등에 쓰인다. (임시 주소)
export const APP_URL = 'https://strapfit.pages.dev';

// 소스 코드 공개 주소 (AGPL: 배경 제거 도구 라이선스 조건). GitHub 저장소를 만든 뒤 채운다.
export const SOURCE_URL = 'https://github.com/wildcattttt/strapfit';

// 홈 화면 앱 색상
export const THEME_COLOR = '#1c1b1a';
export const BACKGROUND_COLOR = '#1c1b1a';

// 배경 제거 모델 (public/bg/ 에 우리가 직접 올려둔 파일)
export const BG_MODEL = 'isnet_quint8' as const;
export const BG_MODEL_MB = 56;

// 사진을 불러올 때 긴 변 최대 픽셀
export const MAX_PHOTO_PX = 2048;
