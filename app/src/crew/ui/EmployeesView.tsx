// 「員工」畫面（#37；#83 改為員工卡；#205 改為少字版，設計規格 v5 第 6 節、docs/crew/design/v5/screens/11-employees.html）：
// 圖例一行＋「?」；每位員工一張卡：職務圖示、AI 標記＋名字、工作類型；審查方式（兩格，只是狀態顯示）、最近 10 次的圓點、
// 一句目前狀態＋最多一個按鈕（「?」裡是依據）、守則（EmployeeGuidelines.tsx）、底部的「紀錄」「交辦」。
// 有事等你決定的卡（建議或新提的守則）排前面並加 primary 框。資料整理在 employees.ts 與 employee-status.ts，這裡只負責呈現；
// 按鈕只給能驗收的身分。寫入（同意建議、收回、守則的決定）後重新讀取；從其他畫面點進來時捲到並聚焦該員工卡。
// #191 的審查方式時間軸（TrustView.tsx 的 TrustRowCard）暫時仍在卡內，#205 的第 2 個 PR 拿掉。
import { useEffect, useRef, useState, type ReactNode } from "react";
import { fill } from "../../client/i18n";
import { clientConfig } from "../../client/load";
import type { LanguageCode } from "../../client/types";
import { Qmark } from "../../ui/Qmark";
import { decideGuideline, type NewGuidelineDecision } from "../db/store";
import { crewStrings, type CrewTexts } from "../i18n";
import { DEMO_PARAMS } from "../trust/demo-params";
import type { ReviewLevel } from "../trust/types";
import { DotMark, DotRow, EmployeeName } from "./components";
import { EmployeeGuidelineSection } from "./EmployeeGuidelines";
import { needsDecision, type BasisRange, type EmployeeStatus } from "./employee-status";
import { readEmployees, type EmployeeSummary, type EmployeeWorkType } from "./employees";
import { workTypeLabel } from "./labels";
import { deliverableOf, type Deliverable } from "./review/conclusion";
import type { CrewScreenProps } from "./sections";
import { canReviewOf } from "./today";
import { agreeRelax, isSameDay, revokeRelax, shortDate } from "./trust";
import { TrustRowCard, useTrust } from "./TrustView";
import "./EmployeesView.css";

type State = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; employees: EmployeeSummary[] };
type T = CrewTexts<"employees">;

export function EmployeesView({ db, identity, language, navigate, employeeId, onChanged }: CrewScreenProps) {
  const t = crewStrings("employees", language);
  const canReview = canReviewOf(clientConfig.access, identity);
  const [state, setState] = useState<State>({ kind: "loading" });
  // 寫入守則的決定（#145）：寫入中、寫入失敗的員工卡；寫入後（成功或失敗）以 version 重新讀取，不閃讀取中
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const scrollPending = useRef(employeeId !== undefined);
  // 審查方式（#191）：寫入後員工卡的審查方式與狀態也重新讀取
  const trust = useTrust({ db, identity, language }, () => (onChanged?.(), setVersion((v) => v + 1)));

  useEffect(() => {
    let current = true;
    if (version === 0) setState({ kind: "loading" });
    readEmployees(db, identity, language, canReview).then(
      (employees) => current && setState({ kind: "ready", employees }),
      () => current && setState({ kind: "failed" }),
    );
    return () => {
      current = false;
    };
  }, [db, identity, language, canReview, version]);

  // 從首頁、驗收面板或最近的變化點進來（#145、#191、#205）：員工與審查方式都讀取完成後把該員工卡捲進畫面並聚焦
  useEffect(() => {
    if (state.kind !== "ready" || trust.state.kind === "loading" || !scrollPending.current) return;
    scrollPending.current = false;
    const card = document.getElementById(`crew-employee-${employeeId}`)?.closest("section");
    card?.scrollIntoView?.({ block: "start" });
    card?.focus({ preventScroll: true });
  }, [state, trust.state, employeeId]);

  const decide = async (employee: string, input: NewGuidelineDecision) => {
    setSaving(true);
    setFailed(null);
    try {
      await decideGuideline(db, identity, input);
      onChanged?.();
    } catch {
      setFailed(employee);
    }
    setVersion((v) => v + 1);
    setSaving(false);
  };

  if (state.kind === "loading") return <p className="muted">{t.loading}</p>;
  if (state.kind === "failed") return <p className="error" role="alert">{t.loadFailed}</p>;
  if (state.employees.length === 0) {
    return (
      <section className="empty-state">
        <p className="empty-state__title">{t.empty}</p>
      </section>
    );
  }
  const now = new Date();
  const ready = trust.state.kind === "ready" ? trust.state : null;
  // 有事等你決定的卡排前面，其餘照原本的順序
  const cards = state.employees.map((e) => ({ e, decide: needsDecision(canReview, e.workTypes, e.guidelines.pending.length) }));
  const ordered = [...cards.filter((c) => c.decide), ...cards.filter((c) => !c.decide)];
  return (
    <div className="crew-employees">
      <Legend t={t} language={language} />
      {trust.state.kind === "failed" && (
        <p className="error" role="alert">
          {crewStrings("trust", language).loadFailed}
        </p>
      )}
      <div className="crew-employees__grid">
        {ordered.map(({ e, decide: needs }) => {
          const main = e.workTypes[0] ?? null;
          return (
            <section key={e.id} className="card crew-employees__card" data-decide={needs || undefined} aria-labelledby={`crew-employee-${e.id}`} tabIndex={-1}>
              <div className="crew-employees__top">
                <RoleIcon deliverable={main && deliverableOf(main.workTypeId)} />
                <div className="crew-employees__identity">
                  <h2 id={`crew-employee-${e.id}`}>
                    <EmployeeName name={e.displayName} language={language} />
                  </h2>
                  {main && <p className="muted crew-employees__work-type">{e.workTypes.map((w) => workTypeLabel(w.workTypeId, language)).join(t.dotsSeparator)}</p>}
                </div>
              </div>
              {e.workTypes.length === 0 && <p className="muted">{t.noWorkTypes}</p>}
              {e.workTypes.map((w) => {
                const row = { employee: { id: e.id }, workTypeId: w.workTypeId };
                const key = `${e.id}/${w.workTypeId}`;
                return (
                  <WorkBlock
                    key={w.workTypeId}
                    work={w}
                    heading={e.workTypes.length > 1}
                    canReview={canReview}
                    busy={trust.saving !== null || saving}
                    saving={trust.saving === key}
                    failed={trust.failed === key}
                    onAgree={() => w.suggestion && void trust.write(row, () => agreeRelax(db, identity, { ...row, suggestion: w.suggestion! }))}
                    onRevoke={() => void trust.write(row, () => revokeRelax(db, identity, row))}
                    {...{ t, language, now }}
                  />
                );
              })}
              <EmployeeGuidelineSection
                employee={e}
                guidelines={e.guidelines}
                canReview={canReview}
                saving={saving}
                failed={failed === e.id}
                language={language}
                decide={(input) => void decide(e.id, input)}
                openReturn={navigate && ((assignmentId) => navigate({ section: "works", assignmentId }))}
              />
              {ready &&
                ready.trust.rows
                  .filter((row) => row.employee.id === e.id)
                  .map((row) => <TrustRowCard key={row.workTypeId} row={row} trust={ready.trust} events={ready.events} {...{ language, navigate }} />)}
              <div className="crew-employees__links">
                <button type="button" className="link" onClick={() => navigate?.({ section: "records", ledgerFilter: { employeeId: e.id } })}>
                  {t.linkRecords}
                </button>
                {canReview && main && (
                  <button type="button" className="link" onClick={() => navigate?.({ section: "assignments", employeeId: e.id })}>
                    {t.linkAssign}
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** 圖例一行（#205）：通過、做錯了、退回（其他原因）、抽查，最後是「?」（審查方式怎麼變） */
function Legend({ t, language }: { t: T; language: LanguageCode }) {
  return (
    <div className="crew-employees__legend" role="group" aria-label={t.legendLabel}>
      <span><DotMark dot="ok" />{t.legendOk}</span>
      <span><DotMark dot="wrong" />{t.legendWrong}</span>
      <span><DotMark dot="neutral" />{t.legendNeutral}</span>
      <span><DotMark dot="ok" spot />{t.legendSpot}</span>
      <Qmark label={t.legendTipLabel}>{fill(t.legendTip, { window: DEMO_PARAMS.window, every: DEMO_PARAMS.spotEvery }, language)}</Qmark>
    </div>
  );
}

interface WorkProps {
  work: EmployeeWorkType;
  heading: boolean;
  canReview: boolean;
  /** 有寫入進行中：按鈕暫時不能按 */
  busy: boolean;
  /** 這個組合正在寫入 */
  saving: boolean;
  failed: boolean;
  onAgree: () => void;
  onRevoke: () => void;
  t: T;
  language: LanguageCode;
  now: Date;
}

/** 一類工作的審查方式、最近 10 次與一句目前狀態（demo 的每位員工只有一類；多類時每類一段，加上工作類型的標題） */
function WorkBlock({ work, heading, canReview, busy, saving, failed, onAgree, onRevoke, t, language, now }: WorkProps) {
  return (
    <div className="crew-employees__work">
      {heading && <h3>{workTypeLabel(work.workTypeId, language)}</h3>}
      <div className="crew-employees__fact">
        <span className="crew-employees__label">{t.wayLabel}</span>
        <Way level={work.level} t={t} />
      </div>
      <div className="crew-employees__fact">
        <span className="crew-employees__label">{fill(t.fieldRecent, { count: work.dots.length || DEMO_PARAMS.dots }, language)}</span>
        {work.dots.length === 0 ? (
          <span className="muted">{t.noDots}</span>
        ) : (
          <DotRow dots={work.dots} corrected={work.dotCorrections} spots={work.dotSpots} language={language} />
        )}
      </div>
      {work.status && <StatusLine status={work.status} {...{ canReview, busy, saving, onAgree, onRevoke, t, language, now }} />}
      {failed && (
        <p className="error" role="alert">
          {crewStrings("trust", language).saveFailed}
        </p>
      )}
    </div>
  );
}

/** 審查方式（ui-way）：兩格，目前的一格填色；只是狀態顯示，不能點（設計規格 v5 第 5 節）。不是目前的一格不給螢幕閱讀器 */
function Way({ level, t }: { level: ReviewLevel; t: T }) {
  const opt = (kind: "all" | "mark", on: boolean, text: string) => (
    <span className={`ui-way__opt${on ? ` ui-way__opt--${kind}` : ""}`} aria-hidden={!on || undefined}>
      {text}
    </span>
  );
  return (
    <span className="ui-way" data-level={level}>
      {opt("all", level === "item", t.levelItem)}
      {opt("mark", level === "light", t.levelLight)}
    </span>
  );
}

type StatusProps = Omit<WorkProps, "work" | "heading" | "failed"> & { status: EmployeeStatus };

/** 一句目前狀態＋「?」（依據）＋最多一個按鈕（#205）；有建議時整列是 primary 框 */
function StatusLine({ status, canReview, busy, saving, onAgree, onRevoke, t, language, now }: StatusProps) {
  const tt = crewStrings("trust", language);
  const date = (iso: string | null) => (iso === null ? t.tipUnknown : isSameDay(iso, now) ? tt.today : shortDate(iso, language));
  const basis = (b: BasisRange) => fill(t.tipBasis, { count: b.count, from: date(b.from), to: date(b.to) }, language);
  const button = (primary: boolean, text: string, onClick: () => void) => (
    <button type="button" className={`ui-btn ui-btn--sm${primary ? " ui-btn--primary" : ""}`} disabled={busy} onClick={onClick}>
      {saving ? tt.saving : text}
    </button>
  );
  let text: string;
  let tip: string | null;
  let action: ReactNode = null;
  switch (status.kind) {
    case "suggestion":
      text = fill(t.statusSuggestion, { count: status.basis.count }, language);
      tip = basis(status.basis);
      if (canReview) action = button(true, tt.agreeRelax, onAgree);
      break;
    case "light": {
      text = (status.agreedAt === null ? "" : fill(t.statusLight, { date: date(status.agreedAt) })) + (status.nextSpot ? t.statusNextSpot : "");
      const agreed =
        status.agreedAt === null
          ? null
          : status.effectiveAt === null
            ? fill(t.tipAgreedPending, { agreed: date(status.agreedAt) })
            : fill(t.tipAgreed, { agreed: date(status.agreedAt), effective: date(status.effectiveAt) });
      tip = [status.basis && basis(status.basis), agreed].filter((part): part is string => part !== null).join(t.tipSeparator) || null;
      if (canReview) action = button(false, tt.revoke, onRevoke);
      break;
    }
    case "reset":
      text = fill(status.spot ? t.statusResetSpot : t.statusReset, { date: date(status.at) });
      tip = status.title ?? t.tipUnknown;
      break;
    case "revoke":
      text = fill(t.statusRevoke, { date: date(status.at) });
      tip = status.since === null ? null : fill(t.tipRevoke, { date: date(status.since) });
      break;
  }
  return (
    <div className="crew-employees__status" data-kind={status.kind}>
      <div className="crew-employees__status-text">
        {text && <span className="crew-employees__sentence">{text}</span>}
        {tip && <Qmark label={t.statusTipLabel}>{tip}</Qmark>}
      </div>
      {action}
    </div>
  );
}

// 職務圖示（設計規格 v3 第 4 節）：依工作類型的交件種類。客服＝信封、內容＝喇叭、文件＝書、開發＝程式符號，其他是通用的公事包
const ROLE_ICON: Record<Deliverable | "other", string[]> = {
  reply: ["M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z", "M3 7l9 6 9-6"],
  post: ["M4 10v4h3l6 4V6L7 10H4z", "M16 9.5a3.5 3.5 0 0 1 0 5", "M18.5 7a7 7 0 0 1 0 10"],
  kb: ["M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4z", "M5 17a3 3 0 0 1 3-3h10", "M9 8h5"],
  code: ["M8 8l-4 4 4 4", "M16 8l4 4-4 4", "M13.5 5l-3 14"],
  other: ["M4 8h16v11H4z", "M9 8V5h6v3", "M4 13h16"],
};

function RoleIcon({ deliverable }: { deliverable: Deliverable | null }) {
  return (
    <span className="crew-employees__icon" aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" focusable="false">
        {ROLE_ICON[deliverable ?? "other"].map((d) => (
          <path key={d} d={d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        ))}
      </svg>
    </span>
  );
}
