// 안내용 작은 그림 (모두 직접 그린 단순한 그림). 촬영 가이드 그림은 ShootGuide.tsx
const S = { fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;

export const ArtLock = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" {...S} aria-hidden="true">
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);

// ---------- 단계별 안내 그림 (48 x 48) ----------

export type TipArt = 'kind' | 'eraser' | 'pins' | 'ruler' | 'screenshot' | 'tap' | 'repeat' | 'tag';

export function TipPicture({ art }: { art: TipArt }) {
  return (
    <svg viewBox="0 0 48 48" width="44" height="44" {...S} aria-hidden="true">
      {art === 'kind' && (
        <>
          <path d="M10 40c-4 0-6-3-6-6 0-2 1-3 2-4-1-1-1-2-1-3 0-3 2-5 5-5s5 2 5 5c0 1 0 2-1 3 1 1 2 2 2 4 0 3-2 6-6 6z" />
          <path d="M10 22V8" />
          <path d="M34 40c-6 0-9-3-9-7 0-2 1-4 3-5-1-1-1-2-1-3 0-3 3-6 7-6s7 3 7 6c0 1 0 2-1 3 2 1 3 3 3 5 0 4-3 7-9 7z" />
          <path d="M34 19V6" />
        </>
      )}
      {art === 'eraser' && (
        <>
          <path d="M8 34 26 16l10 10-12 12H14z" />
          <path d="M20 22l10 10" />
          <path d="M24 38h16" />
        </>
      )}
      {art === 'pins' && (
        <>
          <path d="M18 44c-7 0-11-4-11-9 0-3 2-5 4-6-1-1-1-3-1-4 0-4 3-7 8-7s8 3 8 7c0 1 0 3-1 4 2 1 4 3 4 6 0 5-4 9-11 9z" />
          <path d="M18 18V4" />
          <circle cx="18" cy="44" r="2.5" fill="currentColor" />
          <circle cx="27" cy="22" r="2.5" fill="currentColor" />
          <path d="M34 10l8-4M36 30l8 4" />
        </>
      )}
      {art === 'ruler' && (
        <>
          <rect x="4" y="18" width="40" height="12" rx="2" />
          <path d="M10 18v5M16 18v3M22 18v5M28 18v3M34 18v5M40 18v3" />
        </>
      )}
      {art === 'screenshot' && (
        <>
          <rect x="12" y="4" width="24" height="40" rx="4" />
          <path d="M16 14h16v14H16z" />
          <path d="M18 24l6-6 4 4" />
          <path d="M18 34h12" />
        </>
      )}
      {art === 'tap' && (
        <>
          <rect x="4" y="16" width="40" height="10" rx="2" />
          <path d="M24 26v14" />
          <path d="M20 34l4 6 4-6" />
          <circle cx="24" cy="21" r="2" fill="currentColor" />
        </>
      )}
      {art === 'repeat' && (
        <>
          <rect x="4" y="18" width="12" height="12" rx="2" />
          <rect x="18" y="18" width="12" height="12" rx="2" />
          <rect x="32" y="18" width="12" height="12" rx="2" />
          <path d="M8 24h4M22 24h4M36 24h4" />
        </>
      )}
      {art === 'tag' && (
        <>
          <path d="M6 24 24 6h16v16L22 40z" />
          <circle cx="33" cy="13" r="3" />
        </>
      )}
    </svg>
  );
}

/** 처음 등록할 때만 보이는 한 줄 안내 + 그림 */
export function TipCard({ art, text }: { art: TipArt; text: string }) {
  return (
    <div class="tip">
      <span class="tip__art">
        <TipPicture art={art} />
      </span>
      <span>{text}</span>
    </div>
  );
}
