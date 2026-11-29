// 員工卡的「守則」區塊（#145，ADR 0007；#205 改為少字版，docs/crew/design/v5/screens/11-employees.html）：
// 標題「守則 N 條」，有新提的時接「・新提的 N 條」；新提的排最前（primary 框＋採用、改寫後採用、不採用），
// 再來是採用中的（書籤＋文字＋「?」＋收回）；都沒有時一句說明。已收回與不採用不列出（紀錄的「守則」事件看得到）。
// 資料整理在 employees.ts（groupGuidelines()），決定的按鈕只給能驗收的身分；寫入在 EmployeesView.tsx（decideGuideline() 後重新讀取）。
// 有新提的守則時區塊帶 data-pending（導覽的「守則」一步以此標出，#151）。
import { useState, type ReactNode } from "react";
import { fill } from "../../client/i18n";
import type { LanguageCode } from "../../client/types";
import { Qmark } from "../../ui/Qmark";
import type { NewGuidelineDecision } from "../db/store";
import { crewStrings, type CrewTexts } from "../i18n";
import { employeeOptionText, withEmployee } from "./components";
import type { EmployeeGuideline, EmployeeGuidelines } from "./employees";
import { shortDate } from "./trust";

type T = CrewTexts<"employees">;
type Decide = (input: NewGuidelineDecision) => void;

interface Props {
  employee: { id: string; displayName: string };
  guidelines: Pick<EmployeeGuidelines, "pending" | "active">;
  canReview: boolean;
  /** 有寫入進行中：決定的按鈕暫時不能按，避免重複寫入 */
  saving: boolean;
  /** 剛才的寫入失敗（例如狀態已改變） */
  failed: boolean;
  language: LanguageCode;
  decide: Decide;
}

export function EmployeeGuidelineSection({ employee, guidelines, canReview, saving, failed, language, decide }: Props) {
  const t = crewStrings("employees", language);
  const { pending, active } = guidelines;
  const item = (g: EmployeeGuideline) => (
    <GuidelineItem key={g.id} g={g} employee={employee.displayName} canReview={canReview} saving={saving} language={language} decide={decide} t={t} />
  );
  return (
    // 區塊名稱帶員工名稱（#153 第 5 點）；看得到的「守則」包含在名稱裡
    <section
      className="crew-employees__guidelines"
      aria-label={fill(t.guidelinesLabel, { employee: employeeOptionText(employee.displayName, language) })}
      data-pending={pending.length > 0 || undefined}
    >
      <h3 className="crew-employees__guidelines-title">
        {active.length > 0 ? fill(t.guidelinesActive, { count: active.length }, language) : t.guidelinesTitle}
        {pending.length > 0 && (
          <>
            {t.guidelinesSeparator}
            <span className="crew-employees__guidelines-new">{fill(t.guidelinesNew, { count: pending.length }, language)}</span>
          </>
        )}
      </h3>
      {failed && (
        <p className="error" role="alert">
          {t.guidelineStale}
        </p>
      )}
      {pending.length + active.length === 0 ? (
        <p className="muted crew-employees__guidelines-empty">{t.guidelinesEmpty}</p>
      ) : (
        <ul className="crew-employees__guideline-list">{[...pending, ...active].map(item)}</ul>
      )}
    </section>
  );
}

interface ItemProps {
  g: EmployeeGuideline;
  employee: string;
  canReview: boolean;
  saving: boolean;
  language: LanguageCode;
  decide: Decide;
  t: T;
}

/** 採用中守則的「?」：何時記下或採用、之後依照 N 次、被標沒做到 N 次（有才列出） */
function guidelineTip(g: EmployeeGuideline, employee: string, t: T, language: LanguageCode): ReactNode {
  const date = (iso: string) => shortDate(iso, language);
  const origin =
    g.proposerKind === "human"
      ? fill(t.guidelineSavedOnReturn, { date: date(g.proposedAt) }, language)
      : g.confirmedAt === null
        ? withEmployee(t.guidelineFromReturn, { date: date(g.returnedAt) }, employee, language)
        : withEmployee(t.guidelineDraftedConfirmed, { proposed: date(g.proposedAt), confirmed: date(g.confirmedAt) }, employee, language);
  return (
    <>
      {origin}
      {g.revised && t.guidelineRevised}
      {t.guidelinesSeparator}
      {fill(t.guidelineFollowed, { count: g.followed }, language)}
      {/* 逐條回饋（#168，ADR 0008 第 14 點）：被標過沒做到時才列出 */}
      {g.notDone > 0 && (
        <>
          {t.guidelinesSeparator}
          <span className="crew-employees__guideline-not-done">{fill(t.guidelineNotDone, { count: g.notDone }, language)}</span>
        </>
      )}
    </>
  );
}

function BookmarkIcon() {
  return (
    <svg className="crew-employees__guideline-icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M6 3h12v18l-6-4-6 4z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function GuidelineItem({ g, employee, canReview, saving, language, decide, t }: ItemProps) {
  // 改寫後採用與收回的確認只存在元件 state
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(g.proposedText);
  const [emptyError, setEmptyError] = useState(false);
  const [retiring, setRetiring] = useState(false);
  const errorId = `crew-guideline-edit-error-${g.id}`;
  const confirmEdit = () => {
    const trimmed = text.trim();
    if (trimmed === "") {
      setEmptyError(true);
      return;
    }
    // 沒有改動時就是一般的採用
    decide(trimmed === g.proposedText ? { guidelineId: g.id, decision: "confirm" } : { guidelineId: g.id, decision: "confirm", revisedText: trimmed });
  };
  const button = (kind: "primary" | "default" | "ghost", label: string, onClick: () => void, disabled = saving) => (
    <button type="button" className={`ui-btn ui-btn--sm${kind === "default" ? "" : ` ui-btn--${kind}`}`} disabled={disabled} onClick={onClick}>
      {label}
    </button>
  );
  if (g.status === "pending") {
    return (
      <li className="crew-employees__guideline" data-status="pending">
        <p className="crew-employees__guideline-text">
          <BookmarkIcon />
          <span>{g.text}</span>
        </p>
        {canReview && !editing && (
          <div className="crew-employees__guideline-actions">
            {button("primary", t.guidelineConfirm, () => decide({ guidelineId: g.id, decision: "confirm" }))}
            {button("default", t.guidelineEditConfirm, () => setEditing(true))}
            {button("ghost", t.guidelineDecline, () => decide({ guidelineId: g.id, decision: "reject" }))}
          </div>
        )}
        {canReview && editing && (
          <div className="crew-employees__guideline-form">
            <label>
              {t.guidelineEditLabel}
              <textarea
                value={text}
                aria-invalid={emptyError || undefined}
                aria-describedby={emptyError ? errorId : undefined}
                onChange={(e) => {
                  setText(e.target.value);
                  setEmptyError(false);
                }}
              />
            </label>
            {emptyError && (
              <p id={errorId} className="error" role="alert">
                {t.guidelineEditEmpty}
              </p>
            )}
            <div className="crew-employees__guideline-actions">
              {button("primary", t.guidelineConfirm, confirmEdit)}
              {button(
                "ghost",
                t.guidelineCancel,
                () => {
                  setEditing(false);
                  setText(g.proposedText);
                  setEmptyError(false);
                },
                false,
              )}
            </div>
          </div>
        )}
      </li>
    );
  }
  return (
    <li className="crew-employees__guideline" data-status={g.status}>
      <div className="crew-employees__guideline-row">
        <BookmarkIcon />
        <span className="crew-employees__guideline-text">{g.text}</span>
        <Qmark label={t.guidelineTipLabel}>
          {guidelineTip(g, employee, t, language)}
        </Qmark>
        {canReview && !retiring && button("ghost", t.guidelineRetire, () => setRetiring(true))}
      </div>
      {canReview && retiring && (
        <div className="crew-employees__guideline-form" role="group" aria-label={t.guidelineRetire}>
          <p>{t.guidelineRetireAsk}</p>
          <div className="crew-employees__guideline-actions">
            {button("primary", t.guidelineRetire, () => decide({ guidelineId: g.id, decision: "revoke" }))}
            {button("ghost", t.guidelineCancel, () => setRetiring(false), false)}
          </div>
        </div>
      )}
    </li>
  );
}
