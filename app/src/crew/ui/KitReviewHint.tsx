// 待審的接入點（#222 PR 3，`docs/crew/design/v5/screens/06-kit-review.html`）：清單下方一行說明 AI 員工的交件在哪裡驗收。
// knowledge-kit 的 ReviewPage 只留 `footer` 一個位置；有 AI 員工頁時才傳入（沒有 AI 員工的客戶沒有 crew 的翻譯檔）。
import type { LanguageCode } from "../../client/types";
import { crewStrings } from "../i18n";
import "./KitReviewHint.css";

export function KitReviewHint({ language }: { language: LanguageCode }) {
  return <p className="crew-kit-review-hint">{crewStrings("knowledge", language).kitReviewHint}</p>;
}
