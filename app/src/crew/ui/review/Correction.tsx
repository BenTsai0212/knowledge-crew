// 已驗收的工作（#197，設計規格 v5；畫面以 docs/crew/design/v5/screens/13d、13e 為準）：
// 「通過後發現錯誤？」按鈕與補記錯誤對話框（13e 的 #s=correct），以及補記後的「經過」（13d）。
// 補記錯誤沿用事後更正（#164，crew ADR 0008 第 1～6、15 點）：寫入由 ReviewView 的 correct()（createCorrection()）進行。
import { forwardRef, useEffect, useRef, useState, type ReactNode } from "react";
import { fill } from "../../../client/i18n";
import type { LanguageCode } from "../../../client/types";
import type { createCorrection } from "../../db/store";
import type { CrewTexts } from "../../i18n";
import { closeDialog } from "../../../ui/dialog-motion";
import { prefersReducedMotion } from "../../../ui/motion";
import { SENTENCE_ENDS } from "../../../language/scripts";
import { splitSentences } from "../../../language/text";
import { shortDate } from "../../time";
import type { DecidedWay, EarlierRound, ReviewPanel } from "../review";

type Texts = CrewTexts<"review">;
export type Correct = (input: Parameters<typeof createCorrection>[2]) => Promise<void>;

/** 當時的審查方式（#197）：當時全部看／當時只看標記處／當時抽查 */
export const THEN_TEXT = { item: "thenItem", light: "thenLight", spot: "thenSpot" } as const satisfies Record<DecidedWay, keyof Texts>;

/** 意見的摘要：第一句（斷句依語言模組的 splitSentences()），去掉句尾標點 */
const TRAILING_END = new RegExp(`[${SENTENCE_ENDS.fullwidth}${SENTENCE_ENDS.halfwidth}]+$`);
export const firstClause = (text: string) => (splitSentences(text)[0] ?? "").replace(TRAILING_END, "");

interface ButtonProps {
  reviewId: string;
  saving: boolean;
  saveFailed: boolean;
  correct: Correct;
  /** 送出時呼叫（面板在補記後把焦點移到經過的新一列） */
  onSubmit: () => void;
  t: Texts;
}

/** 「通過後發現錯誤？」按鈕＋補記錯誤對話框；只有能驗收的身分、還沒補記過時顯示（ReviewPanel 判斷） */
export function CorrectionButton({ reviewId, saving, saveFailed, correct, onSubmit, t }: ButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="crew-review__correction crew-review__correction-open">
      <button type="button" className="ui-btn ui-btn--sm" disabled={saving} onClick={() => setOpen(true)}>
        {t.correctionOpen}
      </button>
      <CorrectionDialog open={open} onClose={() => setOpen(false)} {...{ reviewId, saving, saveFailed, correct, onSubmit, t }} />
    </div>
  );
}

interface DialogProps extends ButtonProps {
  open: boolean;
  onClose: () => void;
}

/**
 * 補記錯誤對話框：「發現什麼錯？」（必填）、「錯在沒標記的地方」「記成守則，之後照做」、後果（danger）、取消＋補記（墨色）。
 * 原生 <dialog> 的 showModal()：打開時焦點在文字框、Esc 關閉，關閉後焦點回到按鈕（比照退回對話框，#195）。
 */
function CorrectionDialog({ open, onClose, reviewId, saving, saveFailed, correct, onSubmit, t }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [note, setNote] = useState("");
  const [notInPoints, setNotInPoints] = useState(false);
  const [asGuideline, setAsGuideline] = useState(false);
  const [needsNote, setNeedsNote] = useState(false);
  useEffect(() => {
    const d = dialog.current;
    if (d === null) return;
    if (open && !d.open) {
      d.showModal?.();
      input.current?.focus();
    }
    if (!open && d.open) closeDialog(d, prefersReducedMotion());
  }, [open]);
  const trimmed = note.trim();
  // 必填：是空的時按「補記」才顯示錯誤（不用停用的按鈕，比照退回的守則）
  const submit = () => {
    if (trimmed === "") {
      setNeedsNote(true);
      input.current?.focus();
      return;
    }
    onSubmit();
    void correct({ reviewId, note: trimmed, ...(notInPoints ? { notInPoints: true } : {}), ...(asGuideline ? { saveAsGuideline: true } : {}) });
  };
  return (
    <dialog
      ref={dialog}
      className="dialog ui-dialog crew-review__return"
      aria-labelledby="crew-review-correction-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => open && onClose()}
    >
      <div className="crew-review__return-head">
        <h2 id="crew-review-correction-title">{t.correctionTitle}</h2>
        <button type="button" className="ui-btn ui-btn--ghost ui-btn--icon" aria-label={t.closeDialog} onClick={onClose}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" focusable="false">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <label className={`ui-field${needsNote ? " ui-field--error" : ""}`}>
        <span className="ui-field__label">{t.correctionNote}</span>
        <textarea
          ref={input}
          className="ui-textarea"
          value={note}
          placeholder={t.correctionPlaceholder}
          disabled={saving}
          required
          aria-invalid={needsNote || undefined}
          aria-describedby={needsNote ? "crew-review-correction-error" : undefined}
          onChange={(e) => {
            setNote(e.target.value);
            setNeedsNote(false);
          }}
        />
      </label>
      {needsNote && (
        <p id="crew-review-correction-error" className="error" role="alert">
          {t.correctionNeedsNote}
        </p>
      )}
      <div className="crew-review__return-checks">
        <label className="crew-review__guideline-check">
          <input type="checkbox" checked={notInPoints} disabled={saving} onChange={(e) => setNotInPoints(e.target.checked)} />
          <span>{t.correctionNotInPoints}</span>
        </label>
        <label className="crew-review__guideline-check">
          <input type="checkbox" checked={asGuideline} disabled={saving} onChange={(e) => setAsGuideline(e.target.checked)} />
          <span>{t.returnAsGuideline}</span>
        </label>
      </div>
      <p className="crew-review__correction-consequence" role="note">
        <CrossIcon />
        <span>{t.correctionConsequence}</span>
      </p>
      {saveFailed && (
        <p className="error" role="alert">
          {t.saveFailed}
        </p>
      )}
      <div className="ui-dialog__foot">
        <button type="button" className="ui-btn" onClick={onClose}>
          {t.cancel}
        </button>
        <button type="button" className="ui-btn ui-btn--ink" disabled={saving} onClick={submit}>
          {saving ? t.saving : t.correctionSubmit}
        </button>
      </div>
    </dialog>
  );
}

interface HistoryProps {
  earlier: readonly EarlierRound[];
  round: number;
  decided: NonNullable<ReviewPanel["decided"]>;
  correction: NonNullable<ReviewPanel["correction"]>;
  reasonText: (reason: NonNullable<NonNullable<EarlierRound["review"]>["reason"]>) => string;
  language: LanguageCode;
  t: Texts;
}

/**
 * 經過（13d）：每一列＝等寬日期＋一句話，依時間排列。退回「退回：{原因}・{意見摘要}」、通過「第 n 次交件通過・當時 {審查方式}」、
 * 補記錯誤「補記錯誤：{發現的錯}」＋小字「錯在沒標記的地方・算一次做錯了・不能撤回」。補記那一列可以接收焦點（補記後移過去）。
 */
export const History = forwardRef<HTMLLIElement, HistoryProps>(function History({ earlier, round, decided, correction, reasonText, language, t }, correctionRow) {
  const sep = t.lineSeparator;
  type Row = { at: string; ok: boolean; text: ReactNode };
  const rows: Row[] = earlier.flatMap((w): Row[] => {
    if (w.review === null) return [];
    const { verdict, reason, note, decidedAt } = w.review;
    if (verdict === "accepted" || reason === null) return [{ at: decidedAt, ok: true, text: fill(t.historyAccepted, { round: w.round, way: t.verdictAccepted }) }];
    const summary = note === null ? "" : firstClause(note);
    return [{ at: decidedAt, ok: false, text: fill(t.historyReturned, { reason: reasonText(reason) }) + (summary === "" ? "" : sep + summary) }];
  });
  rows.push({ at: decided.at, ok: true, text: fill(t.historyAccepted, { round, way: t[THEN_TEXT[decided.way]] }) });
  rows.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const note = correction.note === null ? "" : firstClause(correction.note);
  return (
    <ol className="crew-review__history" aria-label={t.historyLabel}>
      {rows.map((r, i) => (
        <li key={i} className="crew-review__history-row" data-tone={r.ok ? "ok" : "bad"}>
          {r.ok ? <CheckIcon /> : <CrossIcon />}
          <span>
            <time dateTime={r.at}>{shortDate(r.at, language)}</time>
            {r.text}
          </span>
        </li>
      ))}
      <li ref={correctionRow} tabIndex={-1} className="crew-review__history-row crew-review__correction" data-tone="bad">
        <CrossIcon />
        <span>
          <time dateTime={correction.correctedAt}>{shortDate(correction.correctedAt, language)}</time>
          <strong>{t.correctionTitle}</strong>
          {note !== "" && fill(t.historyNote, { note })}
          <br />
          <small className="crew-review__history-counted">
            {correction.notInPoints && (
              <>
                {t.correctionNotInPoints}
                {sep}
              </>
            )}
            {t.historyCounted}
          </small>
        </span>
      </li>
    </ol>
  );
});

const CheckIcon = () => (
  <svg className="crew-review__history-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M5 12l5 5 9-10" />
  </svg>
);

const CrossIcon = () => (
  <svg className="crew-review__history-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
