// 登入頁的面板（#287，docs/design.md「日常工具」的「登入」）：帳號登入（主要，展示）與「只用邀請碼」，在同一個面板內切換（#334）。
// 少字版（knowledge-crew #222，設計規格 v5 的 00-signin.html）：標題「登入」、展示帳號的單選卡（身分名稱粗體、帳號小字等寬）、邀請碼、「登入」與下方的文字按鈕；
// 沒有密碼欄與說明段落。帳號只是展示：不用 <form>，帳號不送出、不保存，瀏覽器不會當成登入表單
// （單選鈕的 name 只用來把同一組歸在一起，讓方向鍵能在卡片間移動）。
// 展示模式（?mode=presentation）只顯示邀請碼（#287 決定 2）。fork 時把帳號登入換成客戶的身分驗證（docs/client-config.md「登入（展示）」）
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { clientConfig } from "../client/load";
import { errorMessage, strings } from "../client/i18n";
import { AccessCodeForm } from "./AccessCodeForm";
import { onlineDemo } from "./online-demo";
import { accountAccessCode, demoAccount, needsAccessCode, offersAccountSignIn } from "./sign-in";

// 被拒的邀請碼（invalid_access_code）與當時用的登入方式：回到同一條路並顯示原因（#246）
export interface Rejected {
  code: string;
  via: "account" | "code";
}

interface Props {
  language: string;
  // 帳號欄預設選的角色（目前的身分）
  identity: string;
  rejected: Rejected | null;
  presentation: boolean;
  onAccount(role: string, accessCode: string): void;
  onCode(accessCode: string): void;
  // 手機（#355，畫板 K-Mobile）：語意模型的下載進度列，放在「登入」（或「開始使用」）上方；其他寬度在面板下方另外顯示
  progress?: ReactNode;
  // 不需要邀請碼的部署（knowledge-crew 的 crew-only，#84）：帳號登入不顯示邀請碼欄，「只用邀請碼」換成以 label 直接進入（code 是登入用的固定值）
  direct?: { label: string; code: string };
}

export function SignInPanel({ language, identity, rejected, presentation, onAccount, onCode, progress, direct }: Props) {
  const s = strings(language);
  const [withCode, setWithCode] = useState(!offersAccountSignIn(presentation) || rejected?.via === "code");
  const [role, setRole] = useState(identity);
  const [code, setCode] = useState(rejected?.via === "account" ? rejected.code : "");
  const ids = { title: useId(), account: useId(), group: useId(), error: useId() };
  const needsCode = needsAccessCode(onlineDemo.publicAccessCode, direct?.code);
  const accessCode = accountAccessCode(onlineDemo.publicAccessCode, code, direct?.code);
  const invalid = rejected?.via === "account";

  // 「只用邀請碼」與「返回帳號登入」切換後，焦點移到新的標題（第一次顯示時不搶焦點）
  const title = useRef<HTMLHeadingElement>(null);
  const switched = useRef(false);
  useEffect(() => {
    if (switched.current) title.current?.focus();
  }, [withCode]);
  const switchTo = (next: boolean) => {
    switched.current = true;
    setWithCode(next);
  };

  if (withCode) {
    return (
      <>
        <AccessCodeForm language={language} rejected={rejected?.via === "code" ? rejected.code : null} onSubmit={onCode} titleRef={title} progress={progress} />
        {offersAccountSignIn(presentation) && (
          <button type="button" className="link sign-in__back" onClick={() => switchTo(false)}>
            <span aria-hidden="true">← </span>
            {s.signInBack}
          </button>
        )}
      </>
    );
  }

  const submit = () => accessCode !== null && onAccount(role, accessCode);
  // 不用 <form>：Enter 鍵在欄位中直接登入
  const onKeyDown = (e: KeyboardEvent) => e.key === "Enter" && e.target instanceof HTMLInputElement && submit();
  return (
    <section className="card access-code sign-in" aria-labelledby={ids.title} onKeyDown={onKeyDown}>
      <h2 id={ids.title} ref={title} tabIndex={-1}>
        {s.signInTitle}
      </h2>
      {/* 帳號：各角色的展示帳號（access.json 的順序），原生單選鈕，Tab 進入、方向鍵切換 */}
      <span id={ids.account} className="sign-in__label">
        {s.signInAccount}
      </span>
      <div className="account-cards" role="radiogroup" aria-labelledby={ids.account}>
        {clientConfig.access.roles.map((r) => (
          <label key={r.id} className="account-card">
            <input type="radio" name={ids.group} value={r.id} checked={role === r.id} onChange={() => setRole(r.id)} />
            <span className="account-card__text">
              <strong className="account-card__role">{r.label[language]}</strong>
              <span className="account-card__account">{demoAccount(r.id)}</span>
            </span>
          </label>
        ))}
      </div>
      {/* 沒有公開碼的部署：/api/ask 仍以邀請碼把關，帳號登入也要輸入（#287） */}
      {needsCode && (
        <label>
          <span className="sign-in__label">{s.accessCodeLabel}</span>
          <input
            type="password"
            className="entry-code"
            autoComplete="off"
            value={code}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? ids.error : undefined}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
      )}
      {invalid && (
        <div className="access-code__error">
          <p id={ids.error} className="error">
            {errorMessage(language, "invalid_access_code")}
          </p>
        </div>
      )}
      {progress}
      <button type="button" className="entry-primary" disabled={accessCode === null} onClick={submit}>
        {s.signInSubmit}
      </button>
      <button type="button" className="secondary sign-in__alt" onClick={() => (direct ? onCode(direct.code) : switchTo(true))}>
        {direct ? direct.label : s.signInWithCode}
      </button>
    </section>
  );
}
