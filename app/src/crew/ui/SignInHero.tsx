// 登入頁左側的標語（#222，設計規格 v5 的 00-signin.html）：一句標語、一行說明與三點怎麼運作（編號圓點）。
// 只有有 AI 員工的客戶顯示（App.tsx 以 hasCrewDemo 判斷）；沒有 AI 員工的客戶不顯示標語，只留登入卡片。
import type { LanguageCode } from "../../client/types";
import { crewStrings } from "../i18n";
import "./SignInHero.css";

export function SignInHero({ language }: { language: LanguageCode }) {
  const t = crewStrings("common", language);
  return (
    <section className="crew-signin" aria-labelledby="crew-signin-title">
      <h2 id="crew-signin-title" className="crew-signin__title">
        {t.signInTitle}
      </h2>
      <p className="crew-signin__lead">{t.signInLead}</p>
      <ul className="crew-signin__points" aria-label={t.signInPointsLabel}>
        {[t.signInPoint1, t.signInPoint2, t.signInPoint3].map((point, i) => (
          <li key={i}>
            <span className="crew-signin__n" aria-hidden="true">
              {i + 1}
            </span>
            {point}
          </li>
        ))}
      </ul>
    </section>
  );
}
