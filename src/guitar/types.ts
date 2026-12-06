import type { Pt } from '../lib/geometry';

export type GuitarKind = 'electric' | 'acoustic' | 'bass';
/** 핀 두 개 / 헤드에 묶기 (헤드에 묶기는 어쿠스틱만) */
export type StrapMount = 'pins' | 'headstock';

/** 종류별 평균 전체 길이 (SPEC 4-3) */
export const DEFAULT_LENGTH_CM: Record<GuitarKind, number> = {
  electric: 100,
  acoustic: 104,
  bass: 115,
};

export interface Guitar {
  id: string;
  name: string;
  kind: GuitarKind;
  mount: StrapMount;
  /** 오려낸 기타 (경계 상자로 잘라낸 이미지) */
  cutout: HTMLCanvasElement;
  /** cutout 좌표 기준: 바디 아래 핀 */
  pinBottom: Pt;
  /** cutout 좌표 기준: 위 핀 또는 헤드 묶는 지점 */
  pinTop: Pt;
  /** 실제 전체 길이 (cm) */
  lengthCm: number;
  /** 기타 사진 배경의 평균색 (스트랩 조명 자동 보정용) */
  ambient?: { r: number; g: number; b: number };
  /** cutout 좌표 기준 긴 축 */
  axis: { center: Pt; dir: Pt; minP: number; maxP: number; lengthPx: number };
  /** 다시 고치기용 원본 (메모리를 아끼려고 파일 형태로 둔다) */
  src?: GuitarSource;
  createdAt: number;
}

export interface GuitarSource {
  /** 원본 사진 (JPEG) */
  photo: Blob;
  /** 배경 제거 마스크 (PNG, 흰색 + 투명도) */
  mask: Blob;
  /** 원본 사진 좌표 기준 핀 위치 */
  pins: { bottom: Pt; top: Pt };
}
