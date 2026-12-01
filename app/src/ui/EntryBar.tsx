// 登入頁的頂端列（#334；少字版 knowledge-crew #222，00-signin.html）：登入前沒有左側導覽，改成一條細列（桌機與手機）。
// 左邊是 icon＋「Knowledge Kit」／客戶名稱（手機不顯示）與「虛構資料」，右邊是語言選單（不顯示「語言」字樣，名稱在 aria-label）
import { clientConfig } from "../client/load";
import { strings } from "../client/i18n";
import { ownName } from "./IdentitySheet";
import { ProductIcon } from "./ProductIcon";

// 畫板的 icon 尺寸（32px 以下是簡化版）
const ENTRY_ICON_SIZE = 30;

interface Props {
  language: string;
  onLanguage(language: string): void;
}

export function EntryBar({ language, onLanguage }: Props) {
  const s = strings(language);
  return (
    <header className="entry-bar">
      <h1 className="entry-bar__brand">
        <ProductIcon size={ENTRY_ICON_SIZE} />
        <span className="entry-bar__wordmark">{s.productName}</span>
        <span className="entry-bar__sep" aria-hidden="true">
          /
        </span>
        <span className="entry-bar__client">{clientConfig.client.displayName[language]}</span>
      </h1>
      <span className="badge entry-bar__tag">{s.fictionalData}</span>
      <select className="entry-bar__language" aria-label={s.language} value={language} onChange={(e) => onLanguage(e.target.value)}>
        {clientConfig.client.languages.map((code) => (
          <option key={code} value={code}>
            {ownName(code)}
          </option>
        ))}
      </select>
    </header>
  );
}
