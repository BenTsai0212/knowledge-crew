// 「交辦」畫面（#38；#76 設計規格 v3 第 6.6 節；#209 改成設計規格 v5 的少字版，畫面照 docs/crew/design/v5/screens/12-assign.html）：
// 交辦表單（必填只有要做什麼、交給誰；到期日、優先、來源收在「選填」；缺欄位時的錯誤摘要）與最近交辦（3 件，全部在「紀錄」）。
// 資料整理與寫入在 assign.ts，這裡只負責呈現；表單與按鈕只給能驗收的身分（RLS 的寫入條件也是 can_review）。寫入後一律重新讀取，畫面與資料庫一致。
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { fill } from "../../client/i18n";
import { clientConfig } from "../../client/load";
import type { LanguageCode } from "../../client/types";
import type { Priority } from "../db/store";
import { DEMO } from "../demo/load";
import { crewStrings, type CrewTexts } from "../i18n";
import {
  initialChoice,
  missingFields,
  opensReview,
  readAssign,
  recentAssignments,
  resolveSource,
  simulateAssignment,
  submitAssignment,
  type AssignData,
  type AssignEmployee,
  type AssignField,
  type AssignItem,
  type AssignStatus,
} from "./assign";
import { EmployeeName } from "./components";
import { workTypeLabel } from "./labels";
import type { CrewScreenProps, CrewTarget } from "./sections";
import { canReviewOf } from "./today";
import "./AssignView.css";

type State = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; data: AssignData };

const STATUS_KEY: Record<AssignStatus, "statusNotSubmitted" | "statusAwaitingReview" | "statusReturned" | "statusAccepted"> = {
  notSubmitted: "statusNotSubmitted",
  awaitingReview: "statusAwaitingReview",
  returned: "statusReturned",
  accepted: "statusAccepted",
};

export function AssignView({ db, identity, language, employeeId, navigate, onChanged }: CrewScreenProps) {
  const t = crewStrings("assign", language);
  const [state, setState] = useState<State>({ kind: "loading" });
  const [version, setVersion] = useState(0);
  // 交辦與模擬交件會改變首頁與側欄的件數（#96）
  const reload = useCallback(() => (setVersion((v) => v + 1), onChanged?.()), [onChanged]);

  // 第一次讀取時才顯示「讀取中」；寫入後的重新讀取保留目前的畫面
  useEffect(() => {
    setState({ kind: "loading" });
  }, [db, identity, language]);

  useEffect(() => {
    let current = true;
    readAssign(db, identity, language, canReviewOf(clientConfig.access, identity)).then(
      (data) => current && setState({ kind: "ready", data }),
      () => current && setState({ kind: "failed" }),
    );
    return () => {
      current = false;
    };
  }, [db, identity, language, version]);

  if (state.kind === "loading") return <p className="muted">{t.loading}</p>;
  if (state.kind === "failed") return <p className="error" role="alert">{t.loadFailed}</p>;
  const { data } = state;
  if (!data.canReview && data.assignments.length === 0) {
    return (
      <section className="empty-state">
        <p className="empty-state__title">{t.empty}</p>
      </section>
    );
  }
  return (
    <div className="crew-assign">
      {data.canReview ? (
        <AssignForm data={data} t={t} language={language} preselect={employeeId} onSubmit={(input) => submitAssignment(db, identity, input).then(reload)} />
      ) : (
        <p className="muted">{t.readOnlyNote}</p>
      )}
      <section className="ui-card ui-card--flush crew-assign__card" aria-labelledby="crew-assign-list">
        <div className="ui-card-head">
          <h2 id="crew-assign-list">{t.listTitle}</h2>
          <span className="crew-assign__spacer" />
          {navigate && (
            <button type="button" className="link crew-assign__all" onClick={() => navigate({ section: "records" })}>
              {t.listAll}
            </button>
          )}
        </div>
        {data.assignments.length === 0 ? (
          <p className="muted crew-assign__empty">{t.listEmpty}</p>
        ) : (
          <ul className="ui-list">
            {recentAssignments(data.assignments).map((a) => (
              <AssignRow
                key={a.id}
                item={a}
                t={t}
                language={language}
                navigate={navigate}
                onSimulate={() => (DEMO ? simulateAssignment(db, identity, a.id, DEMO, language).then(reload) : Promise.reject(new Error("no demo")))}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

interface FormInput {
  sourceId: string;
  title: string;
  workTypeId: string;
  employeeId: string;
  /** 沒有填時是 null（#133） */
  dueAt: string | null;
  priority: Priority;
}

// 優先的選項照 12-assign.html 的順序：一般、高、低
const PRIORITY_KEY = { normal: "priorityNormal", high: "priorityHigh", low: "priorityLow" } as const satisfies Record<Priority, string>;
const PRIORITY_ORDER = Object.keys(PRIORITY_KEY) as Priority[];

// 各欄的 id（錯誤摘要的連結指向這裡）與錯誤文字的鍵
const FIELD_ID: Record<AssignField, string> = { title: "crew-assign-title", employee: "crew-assign-employee" };
const FIELD_LABEL = { title: "fieldTitle", employee: "fieldEmployee" } as const satisfies Record<AssignField, string>;
const FIELD_ERROR = { title: "titleRequired", employee: "employeeRequired" } as const satisfies Record<AssignField, string>;

/** 錯誤的圖示（12-assign.html 的三角形） */
function WarnIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M12 3 2 20h20z" />
      <path d="M12 10v4M12 17.5v.01" />
    </svg>
  );
}

function FieldError({ field, t }: { field: AssignField; t: CrewTexts<"assign"> }) {
  return (
    <p id={`${FIELD_ID[field]}-error`} className="ui-field__error">
      <WarnIcon size={14} />
      {t[FIELD_ERROR[field]]}
    </p>
  );
}

function AssignForm({
  data,
  t,
  language,
  preselect,
  onSubmit,
}: {
  data: AssignData;
  t: CrewTexts<"assign">;
  language: LanguageCode;
  /** 預選的員工（員工卡的「交辦」） */
  preselect: string | undefined;
  onSubmit: (input: FormInput) => Promise<void>;
}) {
  const [initial] = useState(() => initialChoice(data, preselect));
  const [title, setTitle] = useState("");
  // 空字串＝「依員工自動帶入」
  const [sourceId, setSourceId] = useState(initial.sourceId);
  const [employeeId, setEmployeeId] = useState(initial.employeeId);
  // 到期日與優先（#133）：選填，沒填時沒有到期日、一般
  const [dueAt, setDueAt] = useState("");
  const [priority, setPriority] = useState<Priority>("normal");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // 按過「交辦」但缺欄位：顯示錯誤摘要與各欄的錯誤，輸入後該欄的錯誤消失
  const [attempted, setAttempted] = useState(false);
  const summary = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  // 沒有工作類型（沒有交辦紀錄）的員工不能交辦，不列出
  const employees = data.employees.filter((e) => e.workTypeId !== null);
  const employee = employees.find((e) => e.id === employeeId) ?? null;
  const missing = missingFields(title, employee);
  const errors = attempted ? missing : [];
  const hasError = (f: AssignField) => errors.includes(f);

  // 選了員工就帶入他平常的來源（看不到時保留目前的選擇）
  const choose = (e: AssignEmployee) => {
    setEmployeeId(e.id);
    if (e.usualSourceId !== null) setSourceId(e.usualSourceId);
  };

  // 錯誤摘要出現時取得焦點
  useEffect(() => {
    if (attempted) summary.current?.focus();
  }, [attempted]);

  // 點錯誤摘要的連結：聚焦該欄（交給誰是第一張單選卡）
  const focusField = (f: AssignField) => {
    const el = f === "title" ? form.current?.querySelector<HTMLElement>(`#${FIELD_ID.title}`) : form.current?.querySelector<HTMLElement>(`#${FIELD_ID.employee} input`);
    el?.focus();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (missing.length > 0 || employee === null) {
      // 已經顯示摘要時再按一次，焦點也回到摘要
      if (attempted) summary.current?.focus();
      setAttempted(true);
      return;
    }
    const source = resolveSource(data, employee, sourceId);
    if (source === null || employee.workTypeId === null) {
      setFailed(true);
      return;
    }
    setBusy(true);
    setFailed(false);
    onSubmit({ sourceId: source, title, workTypeId: employee.workTypeId, employeeId, dueAt: dueAt === "" ? null : dueAt, priority }).then(
      () => {
        setBusy(false);
        setAttempted(false);
        setTitle("");
        setDueAt("");
        setPriority("normal");
      },
      () => {
        setBusy(false);
        setFailed(true);
      },
    );
  };

  return (
    <form ref={form} className="ui-card crew-assign__card" aria-label={t.formTitle} noValidate onSubmit={submit}>
      {errors.length > 0 && (
        <div ref={summary} className="ui-error-summary" role="alert" tabIndex={-1}>
          <span className="crew-assign__bad">
            <WarnIcon size={18} />
          </span>
          <div>
            <strong>{fill(t.errorSummary, { count: errors.length }, language)}</strong>
            <ul>
              {errors.map((f) => (
                <li key={f}>
                  <a
                    href={`#${FIELD_ID[f]}`}
                    onClick={(e) => {
                      e.preventDefault();
                      focusField(f);
                    }}
                  >
                    {t[FIELD_LABEL[f]]}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className={`ui-field${hasError("title") ? " ui-field--error" : ""}`}>
        <label className="ui-field__label" htmlFor={FIELD_ID.title}>
          {t.fieldTitle}
        </label>
        <input
          id={FIELD_ID.title}
          className="ui-input"
          type="text"
          value={title}
          placeholder={t.fieldTitlePlaceholder}
          aria-invalid={hasError("title") || undefined}
          aria-describedby={hasError("title") ? `${FIELD_ID.title}-error` : undefined}
          onChange={(e) => setTitle(e.target.value)}
        />
        {hasError("title") && <FieldError field="title" t={t} />}
      </div>

      <fieldset
        id={FIELD_ID.employee}
        className={`ui-field crew-assign__employees${hasError("employee") ? " ui-field--error" : ""}`}
        aria-describedby={hasError("employee") ? `${FIELD_ID.employee}-error` : undefined}
      >
        <legend className="ui-field__label">{t.fieldEmployee}</legend>
        <div className="ui-choice-group crew-assign__choices">
          {employees.map((e) => (
            <label key={e.id} className={`ui-choice${e.id === employeeId ? " ui-choice--on" : ""}`}>
              <input type="radio" name="crew-assign-employee" value={e.id} checked={e.id === employeeId} onChange={() => choose(e)} />
              <span className="crew-assign__choice-text">
                <strong>
                  <EmployeeName name={e.displayName} language={language} />
                </strong>
                <span className="ui-field__hint">{workTypeLabel(e.workTypeId!, language)}</span>
              </span>
            </label>
          ))}
        </div>
        {hasError("employee") && <FieldError field="employee" t={t} />}
      </fieldset>

      <details className="ui-disc crew-assign__optional">
        <summary>
          <span className="ui-disc__chev">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </span>
          {t.optionalSummary}
        </summary>
        <div className="crew-assign__optional-body">
          <div className="ui-field">
            <label className="ui-field__label" htmlFor="crew-assign-due">
              {t.fieldDue}
            </label>
            <input id="crew-assign-due" className="ui-input" type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
          </div>
          <div className="ui-field">
            <label className="ui-field__label" htmlFor="crew-assign-priority">
              {t.fieldPriority}
            </label>
            <select id="crew-assign-priority" className="ui-input" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {PRIORITY_ORDER.map((p) => (
                <option key={p} value={p}>
                  {t[PRIORITY_KEY[p]]}
                </option>
              ))}
            </select>
          </div>
          <div className="ui-field">
            <label className="ui-field__label" htmlFor="crew-assign-source">
              {t.fieldSource}
            </label>
            <select id="crew-assign-source" className="ui-input" value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
              <option value="">{t.sourceAuto}</option>
              {data.sources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </details>

      <div className="crew-assign__actions">
        <button type="submit" className="ui-btn ui-btn--primary" disabled={busy}>
          {busy ? t.submitting : t.submit}
        </button>
        <span className="ui-field__hint">{t.demoNote}</span>
        {failed && (
          <p className="error" role="alert">
            {t.writeFailed}
          </p>
        )}
      </div>
    </form>
  );
}

function AssignRow({
  item,
  t,
  language,
  navigate,
  onSimulate,
}: {
  item: AssignItem;
  t: CrewTexts<"assign">;
  language: LanguageCode;
  navigate: ((target: CrewTarget) => void) | undefined;
  onSimulate: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const simulate = () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    onSimulate().then(
      () => setBusy(false),
      () => {
        setBusy(false);
        setFailed(true);
      },
    );
  };
  const body = (
    <span className="ui-row__body">
      <span className="ui-row__title">{item.title}</span>
      <span className="ui-row__meta">
        <EmployeeName name={item.employee.displayName} language={language} />
        <span>{t[STATUS_KEY[item.status]]}</span>
      </span>
      {failed && (
        <span className="error" role="alert">
          {t.writeFailed}
        </span>
      )}
    </span>
  );
  // 待驗收與已通過：點整列打開那件的驗收面板（與首頁「今天的工作」相同，切到「工作」並選取）
  if (navigate && opensReview(item.status)) {
    return (
      <li>
        <button type="button" className="ui-row crew-assign__row" onClick={() => navigate({ section: "works", assignmentId: item.id })}>
          {body}
        </button>
      </li>
    );
  }
  return (
    <li className="ui-row crew-assign__row">
      {body}
      {item.simulate === "available" && (
        <span className="ui-row__trail">
          <button type="button" className="ui-btn ui-btn--sm" disabled={busy} onClick={simulate}>
            {busy ? t.simulating : t.simulate}
          </button>
        </span>
      )}
      {item.simulate === "noReply" && <span className="ui-field__hint crew-assign__no-reply">{t.simulateNoReply}</span>}
    </li>
  );
}
