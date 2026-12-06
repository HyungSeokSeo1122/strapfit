import type { Pt } from '../lib/geometry';

export type FillMode = 'repeat' | 'stretch';
export const STRAP_WIDTHS = [5, 6, 7.5] as const;
export type StrapWidth = (typeof STRAP_WIDTHS)[number];

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface Strap {
  id: string;
  name: string;
  price: string;
  url: string;
  widthCm: StrapWidth;
  mode: FillMode;
  /** 원근 보정으로 반듯하게 편 스트랩 (가로 = 스트랩 길이 방향) */
  texture: HTMLCanvasElement;
  /** 원본 캡처 이미지(JPEG)와 자른 네 모서리 (나중에 다시 자르기용) */
  source: Blob;
  quad: Pt[];
  /** 따라 긋기로 자른 경우: 가운데 선과 폭 (원본 좌표). 있으면 quad 대신 쓴다 */
  path?: { pts: Pt[]; width: number };
  /** 캡처 이미지 배경색 (조명 자동 보정용) */
  bg: RGB;
  /** 사용자 미세 조정 (-30 ~ 30) */
  brightness: number;
  warmth: number;
  createdAt: number;
}
