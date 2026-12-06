// 촬영 가이드: 좋은 예 그림 한 장 + 팁 (한 화면)
// 그림은 ChatGPT로 만든 것 (src/samples/CREDITS.md 참고)
import { t } from '../strings';
import goodImg from './assets/guide-good.webp';

export function ShootGuide({ onOk, okLabel }: { onOk: () => void; okLabel: string }) {
  return (
    <div class="guide-shoot">
      <figure class="guide-shoot__good">
        <img src={goodImg} alt="" width={640} height={960} />
        <figcaption class="ok">✓ {t.guide.good}</figcaption>
      </figure>
      <ul class="guide-shoot__tips">
        {t.guide.tips.map((s) => (
          <li>{s}</li>
        ))}
      </ul>
      <button class="btn btn--primary" onClick={onOk}>
        {okLabel}
      </button>
    </div>
  );
}
