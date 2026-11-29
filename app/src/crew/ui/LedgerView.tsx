// 「紀錄」的事件表（#40、#77；#210 起照 v5 的 15-records.html）：日期、事件、員工、工作四欄，依時間新到舊，
// 審查方式改變與補記錯誤的列是灰底；手機時每列一張（ui-tbl）。事件與篩選由 RecordsView 給；資料整理在 ledger.ts，本畫面只讀。
import { useMemo, useState, type ReactNode } from "react";
import { clientConfig } from "../../client/load";
import { crewStrings, type CrewTexts } from "../i18n";
import { CREW_TIME_ZONE } from "../time";
import type { ReturnReason } from "../trust/types";
import { EmployeeName } from "./components";
import {
  actorName,
  filterLedger,
  isLevelChange,
  LEDGER_PAGE_SIZE,
  ledgerEmployees,
  ledgerTone,
  type LedgerEvent,
  type LedgerFilter,
  type LedgerKind,
} from "./ledger";
import type { CrewScreenProps } from "./sections";

type T = CrewTexts<"ledger">;

const REASON_KEYS: Record<ReturnReason, "reasonWrong" | "reasonDifferentApproach" | "reasonProcess"> = {
  wrong: "reasonWrong",
  different_approach: "reasonDifferentApproach",
  process: "reasonProcess",
};

const GUIDELINE_TEXT = {
  guidelineProposed: "kindGuidelineProposed",
  guidelineSaved: "kindGuidelineSaved",
  guidelineConfirmed: "kindGuidelineConfirmed",
  guidelineEdited: "kindGuidelineEdited",
  guidelineRejected: "kindGuidelineRejected",
  guidelineRetired: "kindGuidelineRetired",
} as const satisfies Partial<Record<LedgerKind, keyof T>>;

// 設計稿的圖示：守則是書籤、補記錯誤是旗子；只是裝飾，螢幕閱讀器讀文字
const ICON = { bookmark: "M6 3h12v18l-6-4-6 4z", flag: "M5 21V4M5 4h11l-2 4 2 4H5" };

function Icon({ path }: { path: string }) {
  return (
    <svg className="crew-records__icon" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={path} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 審查方式改變與補記錯誤的列是灰底（設計稿的 hl） */
const highlighted = (kind: LedgerKind): boolean => isLevelChange(kind) || kind === "corrected";

/** 事件的寫法（設計稿）：抽查的交件與驗收接「・」＋虛線徽章；人做的審查方式改變接「・你」（或那個身分的名稱）。 */
function eventText(e: LedgerEvent, t: T, actor: string | null): ReactNode {
  const spot = e.spot && (
    <>
      {t.separator}
      <span className="ui-badge ui-badge--spot">{t.spot}</span>
    </>
  );
  switch (e.kind) {
    case "assigned":
      return t.kindAssigned;
    case "submitted":
      return <>{t.kindSubmitted}{spot}</>;
    case "accepted":
      return <>{t.kindAccepted}{spot}</>;
    case "returned":
      // 做錯了整段 danger 粗體；其他原因只有「退回」是 danger。退回一定有原因（crew.reviews 的 CHECK）
      return e.reason === "wrong" || e.reason === null ? (
        <>
          <strong className="crew-records__bad">
            {t.kindReturned}
            {e.reason && `${t.separator}${t.reasonWrong}`}
          </strong>
          {spot}
        </>
      ) : (
        <>
          <span className="crew-records__bad">{t.kindReturned}</span>
          {t.separator}
          {t[REASON_KEYS[e.reason]]}
          {spot}
        </>
      );
    case "proposed":
      return t.kindProposed;
    case "relax":
    case "revoke":
      return (
        <>
          <strong>{e.kind === "relax" ? t.kindRelax : t.kindRevoke}</strong>
          {actor !== null && `${t.separator}${actor}`}
        </>
      );
    case "autoReset":
      // 由補記錯誤觸發的改回（#164）另用一句
      return <strong>{e.byCorrection ? t.kindAutoResetCorrection : t.kindAutoReset}</strong>;
    case "corrected":
      return (
        <strong className="crew-records__bad">
          <Icon path={ICON.flag} /> {t.kindCorrected}
        </strong>
      );
    default:
      return (
        <>
          <Icon path={ICON.bookmark} /> {t[GUIDELINE_TEXT[e.kind]]}
        </>
      );
  }
}

export function LedgerView({ identity, language, navigate, events, filter }: CrewScreenProps & { events: readonly LedgerEvent[]; filter: LedgerFilter }) {
  const t = crewStrings("ledger", language);
  const [limit, setLimit] = useState(LEDGER_PAGE_SIZE);
  const employees = useMemo(() => ledgerEmployees(events), [events]);
  const day = useMemo(() => new Intl.DateTimeFormat(language, { month: "2-digit", day: "2-digit", timeZone: CREW_TIME_ZONE }), [language]);
  const full = useMemo(() => new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short", timeZone: CREW_TIME_ZONE }), [language]);

  if (events.length === 0) {
    return (
      <section className="empty-state">
        <p className="empty-state__title">{t.empty}</p>
      </section>
    );
  }
  const filtered = filterLedger(events, filter);
  if (filtered.length === 0) {
    return (
      <section className="empty-state">
        <p className="empty-state__title">{t.emptyFiltered}</p>
      </section>
    );
  }
  const shown = filtered.slice(0, limit);
  // 人做的審查方式改變：目前的身分寫「你」，其他身分寫名稱（client/access.json）
  const actorOf = (e: LedgerEvent): string | null =>
    e.actor === identity ? t.actorYou : actorName(clientConfig.access, employees, e.actor, language);
  const workCell = (e: LedgerEvent): ReactNode => {
    // 審查方式改變不屬於某一件工作（設計稿寫 —）
    if (!e.assignment || isLevelChange(e.kind)) return t.noAssignment;
    const { id, title } = e.assignment;
    // 工作名稱打開那一件（#202：已通過不在看板上時也從這裡打開）；守則的事件是它的來源交辦
    return navigate ? (
      <button type="button" className="link" onClick={() => navigate({ section: "works", assignmentId: id })}>
        {title}
      </button>
    ) : (
      title
    );
  };
  return (
    <section className="ui-card ui-card--flush crew-records__card">
      <table className="ui-tbl crew-records__table" aria-label={t.listLabel}>
        <thead>
          <tr>
            <th scope="col" className="crew-records__date-col">
              {t.columnDate}
            </th>
            <th scope="col">{t.columnEvent}</th>
            <th scope="col">{t.columnEmployee}</th>
            <th scope="col">{t.columnWork}</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((e) => (
            <tr
              key={e.id}
              className={highlighted(e.kind) ? "crew-records__hl" : undefined}
              data-kind={e.kind}
              data-tone={ledgerTone(e) ?? undefined}
            >
              <td className="crew-records__date" data-label={t.columnDate}>
                <time dateTime={e.at} title={full.format(new Date(e.at))}>
                  {day.format(new Date(e.at))}
                </time>
              </td>
              <td data-label={t.columnEvent}>
                <span className="crew-records__event">{eventText(e, t, e.kind === "relax" || e.kind === "revoke" ? actorOf(e) : null)}</span>
              </td>
              <td data-label={t.columnEmployee}>
                <EmployeeName name={e.employee.displayName} language={language} />
              </td>
              <td data-label={t.columnWork}>{workCell(e)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {filtered.length > shown.length && (
        <div className="crew-records__more">
          <button type="button" className="ui-btn" onClick={() => setLimit((n) => n + LEDGER_PAGE_SIZE)}>
            {t.loadMore}
          </button>
        </div>
      )}
    </section>
  );
}
