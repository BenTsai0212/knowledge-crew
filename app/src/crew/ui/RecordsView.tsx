// 「紀錄」子頁（#191；#210 起照 v5 的 15-records.html）：工具列一行（「看統計｜看事件」、員工選單、事件選單），
// 下方是事件表（LedgerView）或統計表（TrustReport）。模式與篩選只存在元件 state（一開始依 view 與 ledgerFilter）；
// 統計表的數字切回事件並套用篩選。事件只讀一次，兩個表共用（員工選單的選項也來自事件）。
import { useEffect, useRef, useState } from "react";
import { clientConfig } from "../../client/load";
import { crewStrings } from "../i18n";
import { employeeOptionText } from "./components";
import { ledgerEmployees, readLedger, type LedgerEvent, type LedgerEventFilter, type LedgerFilter } from "./ledger";
import { LedgerView } from "./LedgerView";
import type { CrewScreenProps } from "./sections";
import { canReviewOf } from "./today";
import { readTrust } from "./trust";
import { trustReport, type TrustReportRow } from "./trust-report";
import { TrustReport } from "./TrustReport";
import "./RecordsView.css";

const EVENT_FILTERS: { value: LedgerEventFilter; key: "filterAll" | "eventLevel" | "eventReturned" | "eventGuideline" | "eventCorrected" }[] = [
  { value: "all", key: "filterAll" },
  { value: "level", key: "eventLevel" },
  { value: "returned", key: "eventReturned" },
  { value: "guideline", key: "eventGuideline" },
  { value: "corrected", key: "eventCorrected" },
];

type Load<T> = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; value: T };

export function RecordsView(props: CrewScreenProps) {
  const { db, identity, language, ledgerFilter } = props;
  const common = crewStrings("common", language);
  const t = crewStrings("ledger", language);
  const [stats, setStats] = useState(props.view === "stats");
  const [employeeId, setEmployeeId] = useState<string | null>(ledgerFilter?.employeeId ?? null);
  const [event, setEvent] = useState<LedgerEventFilter>(ledgerFilter?.event ?? "all");
  const [state, setState] = useState<Load<LedgerEvent[]>>({ kind: "loading" });
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let current = true;
    setState({ kind: "loading" });
    readLedger(db, identity, language).then(
      (value) => current && setState({ kind: "ready", value }),
      () => current && setState({ kind: "failed" }),
    );
    return () => {
      current = false;
    };
  }, [db, identity, language]);

  if (state.kind === "loading") return <p className="muted">{t.loading}</p>;
  if (state.kind === "failed") return <p className="error" role="alert">{t.loadFailed}</p>;
  const events = state.value;
  // 統計表的數字：切回事件並篩選（點的連結消失，焦點放回切換按鈕）
  const openEvents = (filter: LedgerFilter) => {
    setEmployeeId(filter.employeeId ?? null);
    setEvent(filter.event ?? "all");
    setStats(false);
    toggle.current?.focus();
  };
  return (
    <div className="crew-view crew-records">
      <div className="crew-records__toolbar">
        {/* 一個按鈕，名稱是切過去的那一邊（「看統計」「看事件」） */}
        <button ref={toggle} type="button" className="ui-btn ui-btn--sm" onClick={() => setStats(!stats)}>
          {stats ? common.viewEvents : common.viewStats}
        </button>
        <label className="visually-hidden" htmlFor="crew-records-employee">
          {t.filterEmployee}
        </label>
        <select
          id="crew-records-employee"
          className="crew-records__select"
          value={employeeId ?? ""}
          onChange={(e) => setEmployeeId(e.target.value === "" ? null : e.target.value)}
        >
          <option value="">{t.filterAllEmployees}</option>
          {ledgerEmployees(events).map((e) => (
            <option key={e.id} value={e.id}>
              {employeeOptionText(e.displayName, language)}
            </option>
          ))}
        </select>
        {!stats && (
          <>
            <label className="visually-hidden" htmlFor="crew-records-event">
              {t.filterEvent}
            </label>
            <select id="crew-records-event" className="crew-records__select" value={event} onChange={(e) => setEvent(e.target.value as LedgerEventFilter)}>
              {EVENT_FILTERS.map((f) => (
                <option key={f.value} value={f.value}>
                  {t[f.key]}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
      {stats ? (
        <Stats {...props} events={events} onlyEmployee={employeeId} openEvents={openEvents} />
      ) : (
        // 篩選改變時重新從第一批顯示
        <LedgerView key={`${employeeId ?? ""}/${event}`} {...props} events={events} filter={{ employeeId, event }} />
      )}
    </div>
  );
}

function Stats({
  db,
  identity,
  language,
  events,
  onlyEmployee,
  openEvents,
}: CrewScreenProps & { events: readonly LedgerEvent[]; onlyEmployee: string | null; openEvents: (filter: LedgerFilter) => void }) {
  const t = crewStrings("trust", language);
  const canReview = canReviewOf(clientConfig.access, identity);
  const [state, setState] = useState<Load<TrustReportRow[]>>({ kind: "loading" });
  useEffect(() => {
    let current = true;
    setState({ kind: "loading" });
    readTrust(db, identity, language, canReview).then(
      (trust) => current && setState({ kind: "ready", value: trustReport(trust.rows, events) }),
      () => current && setState({ kind: "failed" }),
    );
    return () => {
      current = false;
    };
  }, [db, identity, language, canReview, events]);
  if (state.kind === "loading") return <p className="muted">{t.loading}</p>;
  if (state.kind === "failed") return <p className="error" role="alert">{t.loadFailed}</p>;
  if (state.value.length === 0) {
    return (
      <section className="empty-state">
        <p className="empty-state__title">{t.empty}</p>
      </section>
    );
  }
  const rows = onlyEmployee === null ? state.value : state.value.filter((r) => r.employee.id === onlyEmployee);
  return <TrustReport rows={rows} language={language} openEvents={openEvents} />;
}
