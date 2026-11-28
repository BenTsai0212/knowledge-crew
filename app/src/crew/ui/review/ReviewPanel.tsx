// 驗收面板的少字版（#195，設計規格 v5；畫面以 docs/crew/design/v5/screens/13a～13c 為準）：
// 標題列（標題＋審查方式徽章＋「?」）→ 一行說明（員工・工作類型・相對期限＋「詳細」）→ 結論 → 請你確認＋系統檢查 → 交件 → 前幾輪 → 決定列。
// 已驗收的工作（#197，13d、13e）：標題列是「已通過」徽章，一行說明寫「{日期} 通過・當時 {審查方式}」，不顯示目前的審查方式、結論與決定列；
// 請你確認與系統檢查是當時的內容；補記錯誤後改為「經過」（Correction.tsx）。
// 說明只放在「?」裡；四項必要功能的入口見 ADR 0009「不能動的規則」。驗收時可以逐條回饋（#168，crew ADR 0008 第 12～14 點）。
// 資料只來自 readReviewPanel()；文字在 client/i18n/crew/review.<語言>.json。寫入行為與 v2 相同（createReview() 後重新讀取）。
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { fill } from "../../../client/i18n";
import type { LanguageCode } from "../../../client/types";
import type { createReview, NewFeedback } from "../../db/store";
import type { ChangesView, ReturnReason, SpotCheck } from "../../trust/types";
import { crewStrings, type CrewTexts } from "../../i18n";
import { DetailsTip } from "../../../ui/DetailsTip";
import { Qmark } from "../../../ui/Qmark";
import { closeDialog } from "../../../ui/dialog-motion";
import { prefersReducedMotion } from "../../../ui/motion";
import { CheckTag, DueTag, EmployeeName, formatDueDate, VerdictLine, withEmployee } from "../components";
import type { ReviewPanel as PanelData, WorkListItem } from "../review";
import { workTypeLabel } from "../labels";
import { formatInZone, shortDate, shortDateTime } from "../../time";
import { assignmentRef, workRef } from "../refs";
import { BodyView, PointList, type ActivePoint } from "./BodyView";
import { decisionQuestion, deliverableName, verdictOf, type Audience } from "./conclusion";
import { CorrectionButton, History, THEN_TEXT, type Correct } from "./Correction";
import { FeedbackTag, FeedbackToggle } from "./FeedbackMarks";
import { feedbackInput, GUIDELINE_RESULTS, NO_MARKS, POINT_RESULTS, storedMarks, toggled, type Marks } from "./feedback";
import type { FollowedGuideline } from "./followed";
import type { LightReason } from "./light";

type Texts = CrewTexts<"review">;
export type Decide = (input: Parameters<typeof createReview>[2]) => Promise<void>;

export const REASON_TEXT = {
  wrong: "reasonWrong",
  different_approach: "reasonDifferentApproach",
  process: "reasonProcess",
} as const satisfies Record<ReturnReason, keyof Texts>;
const REASONS = Object.keys(REASON_TEXT) as ReturnReason[];

export function itemRef(item: WorkListItem, t: Texts, language: LanguageCode): string {
  const assignment = assignmentRef(item, language);
  const work = workRef(item.sourceKind, item.workRef, language);
  return work === null ? assignment : fill(t.itemRef, { assignment, work });
}

interface PanelProps {
  anchor: RefObject<HTMLElement | null>;
  panel: PanelData;
  language: LanguageCode;
  saving: boolean;
  saveFailed: boolean;
  decide: Decide;
  /** 記下事後更正（#164）；沒有時不顯示「通過後發現有錯」 */
  correct?: Correct;
  /** 剛才的「通過」因為沒有上傳權限而沒有收進知識庫（#92 的 `## 決定` 4） */
  noUpload?: boolean;
  /** 剛才的退回已記成守則（#145） */
  savedGuideline?: boolean;
  /** 打開回流文件的原文；沒有時不顯示「打開原文」 */
  onOpenSource?: (passageId: string) => void;
  /** 切到信任頁；沒有時不顯示「看信任紀錄」 */
  onOpenTrust?: () => void;
  /** 切到「員工」並捲到該員工卡（#147：等確認的守則）；沒有時不顯示「到員工頁確認」 */
  onOpenEmployee?: (employeeId: string) => void;
}

export function ReviewPanel({ anchor, panel, language, saving, saveFailed, decide, correct, noUpload = false, savedGuideline = false, onOpenSource, onOpenTrust, onOpenEmployee }: PanelProps) {
  const t = crewStrings("review", language);
  const { item, focus, current, earlier, body, deliverable } = panel;
  // 選中的重點只存在元件 state；換一筆工作時（key 改變）重設
  const [active, setActive] = useState<ActivePoint>(null);
  // 「這次逐項看」（#166，crew ADR 0008 第 10 點）：只存在元件 state，不寫入資料；換一筆工作時（key 改變）回到預設
  const [fullOnce, setFullOnce] = useState(false);
  const changes: ChangesView = fullOnce && focus.changes.mode === "summary" ? { mode: "items", items: [...panel.changeItems] } : focus.changes;
  // 逐條回饋（#168）：選中的標記只存在元件 state，按「通過」或送出退回時一起寫入；換一筆工作時（key 改變）重設
  const [marks, setMarks] = useState<Marks>(NO_MARKS);
  // 「逐條標記」（#195，13a 的 #f=mark）：按下後才出現切換按鈕，再按收起；已標的保留在 marks，照樣隨驗收送出
  const [marking, setMarking] = useState(false);
  const shown = panel.feedback && storedMarks(panel.feedback);
  const pointAside = (n: number, text: string) =>
    panel.canDecide ? (
      marking && <FeedbackToggle item={text} results={POINT_RESULTS} selected={marks.points.get(n)} disabled={saving} onSelect={(r) => setMarks({ ...marks, points: toggled(marks.points, n, r) })} t={t} />
    ) : (
      <FeedbackTag result={shown?.points.get(n)} t={t} />
    );
  const guidelineAside = (g: FollowedGuideline) =>
    panel.canDecide ? (
      marking && <FeedbackToggle item={g.text} results={GUIDELINE_RESULTS} selected={marks.guidelines.get(g.id)} disabled={saving} onSelect={(r) => setMarks({ ...marks, guidelines: toggled(marks.guidelines, g.id, r) })} t={t} />
    ) : (
      <FeedbackTag result={shown?.guidelines.get(g.id)} t={t} />
    );
  const bodyRef = useRef<HTMLDivElement>(null);
  const toggle = (n: number) => {
    const next = active === n ? null : n;
    setActive(next);
    if (next !== null) revealPoint(bodyRef.current, next);
  };
  const audience: Audience = panel.canDecide ? "decide" : item.verdict !== null ? "decided" : "view";
  const decided = panel.decided;
  // 補記錯誤（#197）：送出後、讀回補記時把焦點移到經過的新一列（換一筆工作時 key 改變，不會帶過去）
  const correctionRow = useRef<HTMLLIElement>(null);
  const correcting = useRef(false);
  useEffect(() => {
    if (!correcting.current || panel.correction === null) return;
    correcting.current = false;
    correctionRow.current?.focus();
  }, [panel.correction]);
  const verdict = verdictOf(focus.checks, { deliverable, body, audience, language });
  const name = deliverableName(deliverable, language);
  const employee = item.employee.displayName;
  const workType = workTypeLabel(item.workTypeId, language);
  const canMarkEach = panel.canDecide && (focus.points.length > 0 || panel.guidelines.length > 0);
  // 「這次全部看」（#166）只在變更收成一行（只看標記處）時有作用
  const way =
    !focus.spotCheck && focus.level === "light" && panel.light
      ? { reason: panel.light, fullOnce: focus.changes.mode === "summary" ? { on: fullOnce, set: setFullOnce } : undefined }
      : null;
  return (
    <article ref={anchor} className="crew-review__panel" aria-labelledby="crew-review-title">
      <header className="crew-review__head">
        <div className="crew-review__title-row">
          <h2 id="crew-review-title" tabIndex={-1}>
            {item.title}
          </h2>
          {decided ? (
            <span className={`ui-badge ui-badge--${item.verdict === "accepted" ? "ok" : "bad"}`} data-verdict={item.verdict ?? undefined}>
              {item.verdict === "accepted" ? t.verdictAccepted : t.verdictReturned}
            </span>
          ) : focus.spotCheck ? (
            <SpotBadge spot={focus.spotCheck} employee={employee} language={language} t={t} />
          ) : way ? (
            <LightWay
              reason={way.reason}
              every={panel.spotEvery}
              employee={employee}
              language={language}
              fullOnce={way.fullOnce}
              onOpenEmployee={onOpenEmployee && (() => onOpenEmployee(item.employee.id))}
              t={t}
            />
          ) : (
            <>
              <span className="ui-badge ui-badge--item" data-level="item">
                {t.levelItem}
              </span>
              <Qmark label={t.itemTipLabel} align="right">
                {withEmployee(t.itemTip, {}, employee, language)}
              </Qmark>
            </>
          )}
        </div>
        <p className="muted crew-review__line">
          <EmployeeName name={employee} language={language} />
          {t.lineSeparator}
          {workType}
          {decided ? (
            <>
              {t.lineSeparator}
              {fill(item.verdict === "accepted" ? t.decidedAccepted : t.decidedReturned, { date: shortDate(decided.at, language) })}
              {t.lineSeparator}
              {t[THEN_TEXT[decided.way]]}
              <KnowledgeLink passage={panel.knowledgePassage} onOpenSource={onOpenSource} separator={t.lineSeparator} t={t} />
            </>
          ) : (
            <>
              {item.due.kind !== "none" && (
                <>
                  {t.lineSeparator}
                  <DueTag due={item.due} language={language} />
                </>
              )}{" "}
              <DetailsTip items={detailItems(item, current, t, language)} language={language} />
            </>
          )}
        </p>
        {panel.returned && (
          <p>
            <ReturnedReason reason={panel.returned.reason} notInPoints={panel.returned.notInPoints} t={t} />
          </p>
        )}
        {/* 「通過後發現錯誤？」（#197）：能驗收的身分、這一輪是通過、還沒補記過 */}
        {panel.correction === null && panel.canCorrect && panel.reviewId !== null && correct && (
          <CorrectionButton
            reviewId={panel.reviewId}
            saving={saving}
            saveFailed={saveFailed}
            correct={correct}
            onSubmit={() => (correcting.current = true)}
            t={t}
          />
        )}
        {savedGuideline && (
          <p className="crew-review__notice" role="status">
            {t.guidelineSaved}
          </p>
        )}
        {noUpload && (
          <p className="crew-review__notice" role="note">
            {t.knowledgeNoUpload}
          </p>
        )}
        {!decided && verdict && <VerdictLine tone={verdict.tone} text={verdict.text} />}
      </header>

      {decided && panel.correction !== null ? (
        <History
          ref={correctionRow}
          earlier={earlier}
          round={current.round}
          decided={decided}
          correction={panel.correction}
          reasonText={(r) => t[REASON_TEXT[r]]}
          language={language}
          t={t}
        />
      ) : (
      <section className="crew-review__pane" aria-label={decided ? t.paneThenLabel : t.paneLabel}>
        <div className="crew-review__confirm">
          <div className="crew-review__confirm-head">
            <h3 id="crew-review-points-title">{withEmployee(t.pointsBy, { count: focus.points.length }, employee, language)}</h3>
            {canMarkEach && (
              <button type="button" className="ui-btn ui-btn--sm crew-review__mark-each" aria-pressed={marking} onClick={() => setMarking(!marking)}>
                {marking ? t.markDone : t.markStart}
              </button>
            )}
          </div>
          {focus.noPoints ? (
            <p className="crew-review__notice" role="note">
              {t.noPoints}
            </p>
          ) : (
            <PointList points={focus.points} body={body} language={language} active={active} onToggle={toggle} aside={pointAside} />
          )}
          <FollowedRows
            guidelines={panel.guidelines}
            pending={panel.pendingGuidelines}
            employee={employee}
            language={language}
            onOpenEmployee={onOpenEmployee && (() => onOpenEmployee(item.employee.id))}
            aside={guidelineAside}
            t={t}
          />
        </div>
        <div className="crew-review__system">
          <h3 id="crew-review-checks-title">{t.checks}</h3>
          {focus.checks.length === 0 ? (
            <p className="muted">{t.checksEmpty}</p>
          ) : (
            <ul className="crew-review__checks" aria-labelledby="crew-review-checks-title">
              {focus.checks.map((c) => (
                <li key={c.name}>
                  <CheckTag name={c.name} status={c.status} language={language} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
      )}

      <div ref={bodyRef}>
        <BodyView
          name={name}
          heading={panel.correction !== null ? fill(t.passedVersion, { name }) : undefined}
          body={body}
          raw={focus.body.text}
          changes={changes}
          changeItems={panel.changeItems}
          language={language}
          active={active}
          deliverable={deliverable}
          reference={deliverable === "code" ? itemRef(item, t, language) : null}
        />
      </div>

      {earlier.length > 0 && panel.correction === null && (
        <section className="card crew-review__section">
          <h3>{t.earlier}</h3>
          {earlier.map((w) => (
            <details key={w.round} className="crew-review__details">
              <summary>{earlierRound(w.round, workRef(item.sourceKind, w.externalRef, language), t)}</summary>
              <p>{w.summary}</p>
              <p className="muted">{fill(t.submittedAt, { date: formatDate(w.submittedAt, language) })}</p>
              {w.review === null ? (
                <p className="muted">{t.earlierPending}</p>
              ) : (
                <p>
                  <span className="badge" data-verdict={w.review.verdict}>
                    {w.review.verdict === "accepted" ? t.verdictAccepted : t.verdictReturned}
                  </span>{" "}
                  {w.review.reason && <ReturnedReason reason={w.review.reason} notInPoints={w.review.notInPoints} t={t} />}
                  {w.review.note && <span className="muted crew-review__note">{w.review.note}</span>}
                </p>
              )}
              {w.review && w.review.feedback.length > 0 && (
                <ul className="crew-review__feedback-list">
                  {w.review.feedback.map((f, i) => (
                    <li key={i}>
                      <span>{f.text}</span> <FeedbackTag result={f.result} t={t} />
                    </li>
                  ))}
                </ul>
              )}
            </details>
          ))}
        </section>
      )}

      {panel.canDecide ? (
        <DecisionBar
          question={decisionQuestion(deliverable, language)}
          workId={current.id}
          employee={employee}
          language={language}
          feedback={feedbackInput(marks)}
          saving={saving}
          decide={decide}
          t={t}
        />
      ) : (
        audience === "view" && <p className="muted crew-review__view-only">{t.viewOnlyNote}</p>
      )}
      {saveFailed && (
        <p className="error" role="alert">
          {t.saveFailed}
        </p>
      )}
    </article>
  );
}

/** 「詳細」的項目（#193）：來源與編號、交件時間、輪次、優先（一般不列）、到期日 */
function detailItems(item: WorkListItem, current: PanelData["current"], t: Texts, language: LanguageCode): string[] {
  const priority = item.priority === "high" ? t.detailsPriorityHigh : item.priority === "low" ? t.detailsPriorityLow : "";
  return [
    itemRef(item, t, language),
    fill(t.detailsSubmitted, { date: formatTime(current.submittedAt, language) }),
    fill(t.detailsRound, { round: current.round }),
    priority,
    item.dueAt === null ? "" : fill(t.detailsDue, { date: formatDueDate(item.dueAt, language) }),
  ];
}

/** 抽查（#166，ADR 0009「不能動的規則」）：虛線框徽章「抽查：這次全部看」＋「?」；沒有關閉或收起的按鈕 */
function SpotBadge({ spot, employee, language, t }: { spot: SpotCheck; employee: string; language: LanguageCode; t: Texts }) {
  return (
    <>
      <span className="ui-badge ui-badge--spot crew-review__spot" data-level="spot">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <rect x="4" y="4" width="16" height="16" rx="3" />
          <circle cx="9" cy="9" r="1.3" />
          <circle cx="15" cy="15" r="1.3" />
          <circle cx="15" cy="9" r="1.3" />
          <circle cx="9" cy="15" r="1.3" />
        </svg>
        {t.spotTag}
      </span>
      <Qmark label={t.spotTipLabel} align="right">
        {withEmployee(t.spotTip, { every: spot.every, ordinal: spot.ordinal }, employee, language)}
      </Qmark>
    </>
  );
}

interface LightWayProps {
  reason: LightReason;
  every: number;
  employee: string;
  language: LanguageCode;
  /** 「這次全部看」（#166：只影響這次怎麼看，不記錄）；沒有時兩格只是標示 */
  fullOnce?: { on: boolean; set: (on: boolean) => void };
  onOpenEmployee?: () => void;
  t: Texts;
}

/** 只看標記處：「只看標記處｜這次全部看」兩格（ui-way）＋「?」（依據與規則，連到員工頁的審查方式） */
function LightWay({ reason, every, employee, language, fullOnce, onOpenEmployee, t }: LightWayProps) {
  const full = fullOnce?.on ?? false;
  const option = (on: boolean, text: string, kind: "mark" | "all") => {
    const className = `ui-way__opt${on ? ` ui-way__opt--${kind}` : ""}`;
    return fullOnce ? (
      <button type="button" className={className} aria-pressed={on} onClick={() => fullOnce.set(kind === "all")}>
        {text}
      </button>
    ) : (
      <span className={className}>{text}</span>
    );
  };
  return (
    <>
      <span className="ui-way" role="group" aria-label={t.wayLabel} data-level="light">
        {option(!full, t.levelLight, "mark")}
        {option(full, t.fullOnce, "all")}
      </span>
      <Qmark label={t.lightTipLabel} align="right">
        {withEmployee(t.lightTip, { count: reason.recent, date: shortDate(reason.relaxedAt, language), every }, employee, language)}
        {onOpenEmployee && (
          <>
            <br />
            <button type="button" className="link" onClick={onOpenEmployee}>
              {withEmployee(t.openEmployeeWay, {}, employee, language)}
            </button>
          </>
        )}
      </Qmark>
    </>
  );
}

interface FollowedProps {
  guidelines: FollowedGuideline[];
  pending: number;
  employee: string;
  language: LanguageCode;
  onOpenEmployee?: () => void;
  /** 每條守則旁的逐條回饋（#168：切換按鈕或唯讀標籤） */
  aside?: (g: FollowedGuideline) => ReactNode;
  t: Texts;
}

/**
 * 這次依照的守則（#147，crew ADR 0007 決定 5）：「請你確認」最後一列「照守則：…」＋「?」（全文、何時記下、有沒有做到由你判斷）。
 * 下方是等確認的守則（只有能驗收的身分，pending > 0）；兩者都沒有時不顯示。
 */
function FollowedRows({ guidelines, pending, employee, language, onOpenEmployee, aside, t }: FollowedProps) {
  if (guidelines.length === 0 && pending === 0) return null;
  return (
    <>
      {guidelines.length > 0 && (
        <ul className="crew-review__followed-list">
          {guidelines.map((g) => {
            const extra = aside?.(g);
            const origin = fill(g.proposerKind === "human" ? t.followedSavedOnReturn : t.followedConfirmed, { date: shortDate(g.since, language) }, language);
            return (
              <li key={g.id} className="crew-review__followed-row">
                <svg className="crew-review__followed-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true" focusable="false">
                  <path d="M6 3h12v18l-6-4-6 4z" />
                </svg>
                <span className="crew-review__followed-text">{fill(t.guidelineRow, { text: g.text })}</span>
                <Qmark label={t.guidelineTipLabel} align="right">
                  {g.text}
                  <br />
                  {origin}
                  {g.retiredLater && t.followedRetiredLater}
                  {t.clauseSeparator}
                  {t.guidelineJudge}
                </Qmark>
                {extra}
              </li>
            );
          })}
        </ul>
      )}
      {pending > 0 && (
        <div className="crew-review__followed-pending" role="note">
          <p>{withEmployee(t.pendingGuidelines, { count: pending }, employee, language)}</p>
          {onOpenEmployee && (
            <button type="button" className="secondary" onClick={onOpenEmployee}>
              {t.pendingGuidelinesOpen}
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** 退回原因；勾了「這個錯沒有被標成重點」時接在後面（#168） */
function ReturnedReason({ reason, notInPoints, t }: { reason: ReturnReason; notInPoints: boolean; t: Texts }) {
  return (
    <>
      {" "}
      <span>{t[REASON_TEXT[reason]]}</span>
      {notInPoints && <span className="badge crew-review__not-in-points">{t.notInPointsShown}</span>}
    </>
  );
}

/** 已收進知識庫（#92）：一行說明的最後一項（#197，13d）；能打開原文時是連結。沒有回流時不顯示 */
function KnowledgeLink({ passage, onOpenSource, separator, t }: { passage: string | null; onOpenSource?: (passageId: string) => void; separator: string; t: Texts }) {
  if (passage === null) return null;
  return (
    <>
      {separator}
      {onOpenSource ? (
        <button type="button" className="link crew-review__knowledge" onClick={() => onOpenSource(passage)}>
          {t.knowledgeFlowed}
        </button>
      ) : (
        <span className="crew-review__knowledge">{t.knowledgeFlowed}</span>
      )}
    </>
  );
}

interface DecisionProps {
  question: string;
  workId: string;
  /** 員工名（退回對話框的後果與「給 ○○ 的意見」） */
  employee: string;
  language: LanguageCode;
  /** 逐條回饋（#168）；沒有標記時是 undefined */
  feedback?: NewFeedback;
  saving: boolean;
  decide: Decide;
  t: Texts;
}

/**
 * 決定列：問句＋退回（次要）＋通過（主要）。桌機 sticky 在面板底部，手機固定在底部分頁列之上（ReviewView.css）。
 * 按「退回」打開退回對話框（#195，13a 的 #s=return）。
 */
function DecisionBar({ question, workId, employee, language, feedback, saving, decide, t }: DecisionProps) {
  const [returning, setReturning] = useState(false);
  const withFeedback = feedback ? { feedback } : {};
  return (
    <section className="card crew-review__decision">
      <div className="crew-review__decision-row">
        <p className="crew-review__question">{question}</p>
        <div className="crew-review__buttons">
          <button type="button" className="secondary" disabled={saving} onClick={() => setReturning(true)}>
            {t.return}
          </button>
          <button type="button" disabled={saving} onClick={() => decide({ workId, verdict: "accepted", ...withFeedback })}>
            {saving ? t.saving : t.accept}
          </button>
        </div>
      </div>
      <ReturnDialog
        open={returning}
        onClose={() => setReturning(false)}
        workId={workId}
        employee={employee}
        language={language}
        feedback={feedback}
        saving={saving}
        decide={decide}
        t={t}
      />
    </section>
  );
}

interface ReturnDialogProps extends Omit<DecisionProps, "question"> {
  open: boolean;
  onClose: () => void;
}

/**
 * 退回對話框（#195，13a 的 #s=return）：「為什麼退回？」三選一（預設不選），選項下直接寫後果；
 * 「給 ○○ 的意見」；「記成守則，之後照做」（#145：流程上的小問題時停用並說明）；「錯在沒標記的地方」（#168：只在做錯了時出現）；取消＋退回（墨色）。
 * 原生 <dialog> 的 showModal()：焦點移入、Esc 關閉，關閉後焦點回到「退回」按鈕。表單內容在關閉後保留，換一筆工作時（key 改變）重設。
 */
function ReturnDialog({ open, onClose, workId, employee, language, feedback, saving, decide, t }: ReturnDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  // 焦點（#153 第 1 點，WCAG 2.4.3）：打開時移到第一個原因；關閉時原生 <dialog> 把焦點還給「退回」按鈕
  const firstReason = useRef<HTMLInputElement>(null);
  const [reason, setReason] = useState<ReturnReason | null>(null);
  const [note, setNote] = useState("");
  // 記成守則（#145，ADR 0007 決定 2）：「流程上的小問題」不能成為守則；意見是空的時按「退回」才顯示錯誤（不用停用的按鈕）
  const [asGuideline, setAsGuideline] = useState(false);
  const [guidelineError, setGuidelineError] = useState(false);
  // 「錯在沒標記的地方」（#168，ADR 0008 第 15 點）：只在原因是「做錯了」時出現；換成其他原因時取消勾選
  const [notInPoints, setNotInPoints] = useState(false);
  useEffect(() => {
    const d = dialog.current;
    if (d === null) return;
    if (open && !d.open) {
      d.showModal?.();
      firstReason.current?.focus();
    }
    if (!open && d.open) closeDialog(d, prefersReducedMotion());
  }, [open]);
  const trimmed = note.trim();
  const guidelineAllowed = reason !== "process";
  const confirmReturn = () => {
    if (reason === null) return;
    const save = guidelineAllowed && asGuideline;
    if (save && trimmed === "") {
      setGuidelineError(true);
      return;
    }
    void decide({
      workId,
      verdict: "returned",
      reason,
      ...(trimmed === "" ? {} : { note: trimmed }),
      ...(save ? { saveAsGuideline: true } : {}),
      ...(reason === "wrong" && notInPoints ? { notInPoints: true } : {}),
      ...(feedback ? { feedback } : {}),
    });
  };
  return (
    <dialog
      ref={dialog}
      className="dialog ui-dialog crew-review__return"
      aria-labelledby="crew-review-return-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => open && onClose()}
    >
      <div className="crew-review__return-head">
        <h2 id="crew-review-return-title">{t.returnTitle}</h2>
        <button type="button" className="ui-btn ui-btn--ghost ui-btn--icon" aria-label={t.closeDialog} onClick={onClose}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" focusable="false">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <fieldset className="crew-review__reasons" disabled={saving}>
        <legend className="visually-hidden">{t.returnReason}</legend>
        {REASONS.map((r, i) => (
          <label key={r} className={`ui-choice${reason === r ? " ui-choice--on" : ""}`} data-reason={r}>
            <input
              ref={i === 0 ? firstReason : undefined}
              type="radio"
              name="crew-review-reason"
              checked={reason === r}
              aria-labelledby={`crew-review-reason-${r}`}
              aria-describedby={`crew-review-impact-${r}`}
              onChange={() => {
                setReason(r);
                if (r !== "wrong") setNotInPoints(false);
              }}
            />
            <span>
              <strong id={`crew-review-reason-${r}`}>{t[REASON_TEXT[r]]}</strong>
              <br />
              <span id={`crew-review-impact-${r}`} className="crew-review__impact" data-impact={r === "wrong" ? "trust" : "none"}>
                {r === "wrong" ? withEmployee(t.impactTrust, {}, employee, language) : t.impactNone}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <label className="ui-field">
        <span className="ui-field__label">{withEmployee(t.returnNote, {}, employee, language)}</span>
        <textarea
          className="ui-textarea"
          value={note}
          placeholder={t.notePlaceholder}
          disabled={saving}
          aria-invalid={guidelineError || undefined}
          aria-describedby={guidelineError ? "crew-review-guideline-error" : undefined}
          onChange={(e) => {
            setNote(e.target.value);
            setGuidelineError(false);
          }}
        />
      </label>
      <div className="crew-review__return-checks">
        <label className="crew-review__guideline-check">
          <input
            type="checkbox"
            checked={guidelineAllowed && asGuideline}
            disabled={saving || !guidelineAllowed}
            aria-describedby={guidelineAllowed ? undefined : "crew-review-guideline-hint"}
            onChange={(e) => {
              setAsGuideline(e.target.checked);
              setGuidelineError(false);
            }}
          />
          <span>{t.returnAsGuideline}</span>
        </label>
        {!guidelineAllowed && (
          <p id="crew-review-guideline-hint" className="muted crew-review__guideline-hint">
            {t.guidelineProcessHint}
          </p>
        )}
        {reason === "wrong" && (
          <label className="crew-review__guideline-check">
            <input type="checkbox" checked={notInPoints} disabled={saving} onChange={(e) => setNotInPoints(e.target.checked)} />
            <span>{t.correctionNotInPoints}</span>
          </label>
        )}
      </div>
      {guidelineError && (
        <p id="crew-review-guideline-error" className="error" role="alert">
          {t.guidelineNeedsNote}
        </p>
      )}
      <div className="ui-dialog__foot">
        <button type="button" className="ui-btn" onClick={onClose}>
          {t.cancel}
        </button>
        <button
          type="button"
          className="ui-btn ui-btn--ink"
          disabled={reason === null || saving}
          aria-describedby={reason === null ? "crew-review-confirm-hint" : undefined}
          onClick={confirmReturn}
        >
          {saving ? t.saving : t.confirmReturn}
        </button>
      </div>
      {/* 還沒選原因時「退回」是停用的，提示原因（#153 第 1 點） */}
      {reason === null && (
        <p id="crew-review-confirm-hint" className="muted crew-review__confirm-hint">
          {t.confirmReturnHint}
        </p>
      )}
    </dialog>
  );
}

/** 把第 n 個重點在內容中的第一個位置捲進畫面；位置在收起的 details 裡時先展開 */
function revealPoint(root: HTMLElement | null, n: number) {
  const target = root?.querySelector<HTMLElement>(`[data-point~="${n}"]`);
  if (!target) return;
  const details = target.closest("details");
  if (details) details.open = true;
  target.scrollIntoView?.({ block: "nearest" });
}

// 交件日與交件時間以展示公司的時區顯示（#153 第 8 點）
const formatDate = (iso: string, language: LanguageCode) => formatInZone(iso, language, { dateStyle: "medium" });
/** 交件時間「MM/DD HH:mm」 */
const formatTime = shortDateTime;

const earlierRound = (round: number, work: string | null, t: Texts) =>
  work === null ? fill(t.earlierRoundNoRef, { round }) : fill(t.earlierRound, { round, work });
