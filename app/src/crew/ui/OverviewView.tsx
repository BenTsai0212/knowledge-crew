// 「工作」的「看板」（#134；#202 起照設計規格 v5 的 10-board.html）：一行篩選列（清單｜看板、專案、只看需要注意的；右側專案進度）與四欄。
// 資料整理在 overview.ts，這裡只負責呈現；本畫面只讀。點工作 → 清單選中那一件（還沒交件的沒有交件，改切到「交辦」）。
// 手機（窄螢幕）時看板改成依狀態切換的一欄（分段按鈕），不橫向捲動。不呈現績效：不排名員工、不比較產量。
import { useEffect, useState, type ReactNode } from "react";
import { fill } from "../../client/i18n";
import { clientConfig } from "../../client/load";
import type { LanguageCode } from "../../client/types";
import { crewStrings, type CrewTexts } from "../i18n";
import { WORK_STATUSES, type WorkStatus } from "../work/status";
import { DueTag, EmployeeName, relativeDueText } from "./components";
import { checkLabel } from "./glossary";
import {
  boardColumns,
  cardStatus,
  columnLimit,
  filterItems,
  NO_FILTER,
  readOverview,
  type Overview,
  type OverviewFilter,
  type OverviewItem,
  type ProjectSummary,
} from "./overview";
import type { CrewScreenProps, CrewTarget } from "./sections";
import "./OverviewView.css";

type State = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; data: Overview };
type Texts = CrewTexts<"overview">;

const STATUS_KEY = {
  notSubmitted: "statusNotSubmitted",
  awaiting: "statusAwaiting",
  revising: "statusRevising",
  done: "statusDone",
} as const satisfies Record<WorkStatus, string>;

/** `viewSwitch` 是 WorksView 的「清單｜看板」切換，放在篩選列的最前面（#202） */
export function OverviewView({ db, identity, language, navigate, viewSwitch }: CrewScreenProps & { viewSwitch?: ReactNode }) {
  const t = crewStrings("overview", language);
  const [state, setState] = useState<State>({ kind: "loading" });
  // 篩選、展開與手機的狀態切換只存在元件 state，不寫瀏覽器儲存
  const [filter, setFilter] = useState<OverviewFilter>(NO_FILTER);
  const [expanded, setExpanded] = useState<ReadonlySet<WorkStatus>>(new Set());
  const [mobileStatus, setMobileStatus] = useState<WorkStatus>("awaiting");

  useEffect(() => {
    let current = true;
    setState({ kind: "loading" });
    readOverview(db, identity, language, clientConfig.access).then(
      (data) => current && setState({ kind: "ready", data }),
      () => current && setState({ kind: "failed" }),
    );
    return () => {
      current = false;
    };
  }, [db, identity, language]);

  const items = state.kind === "ready" ? state.data.items : [];
  if (state.kind !== "ready" || items.length === 0) {
    let body: ReactNode;
    if (state.kind === "loading") body = <p className="muted">{t.loading}</p>;
    else if (state.kind === "failed") body = <p className="error" role="alert">{t.loadFailed}</p>;
    else {
      body = (
        <section className="empty-state">
          <p className="empty-state__title">{t.empty}</p>
          <p className="empty-state__reason">{t.emptyReason}</p>
        </section>
      );
    }
    return (
      <div className="crew-overview">
        {viewSwitch && <div className="crew-overview__filters">{viewSwitch}</div>}
        {body}
      </div>
    );
  }

  const { projects } = state.data;
  const columns = boardColumns(filterItems(items, filter));
  const shownCount = WORK_STATUSES.reduce((n, s) => n + columns[s].length, 0);
  const update = (patch: Partial<OverviewFilter>) => setFilter((f) => ({ ...f, ...patch }));
  const open = (item: OverviewItem) => {
    const target: CrewTarget = item.status === "notSubmitted" ? { section: "assignments" } : { section: "works", assignmentId: item.id };
    navigate?.(target);
  };
  const toggle = (s: WorkStatus, showAll: boolean) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (showAll) next.delete(s);
      else next.add(s);
      return next;
    });
  // 欄底的按鈕：待驗收「另 N 件」切到清單、已通過「全部」到「紀錄」；其他欄是「顯示全部」（#202）
  const more = (s: WorkStatus, total: number): ReactNode => {
    if (total <= columnLimit(s)) return null;
    if (s === "awaiting" || s === "done") {
      if (!navigate) return null;
      const target: CrewTarget = s === "awaiting" ? { section: "works" } : { section: "records" };
      return (
        <button type="button" className="ui-btn ui-btn--sm crew-overview__more" onClick={() => navigate(target)}>
          {s === "awaiting" ? fill(t.moreAwaiting, { count: total - columnLimit(s) }, language) : t.allDone}
        </button>
      );
    }
    const showAll = expanded.has(s);
    return (
      <button type="button" className="ui-btn ui-btn--sm crew-overview__more" aria-expanded={showAll} onClick={() => toggle(s, showAll)}>
        {showAll ? t.showLess : fill(t.showAll, { count: total }, language)}
      </button>
    );
  };

  return (
    <div className="crew-overview">
      <div className="crew-overview__filters">
        {viewSwitch}
        <label className="visually-hidden" htmlFor="crew-overview-project">
          {t.filterProject}
        </label>
        <select
          id="crew-overview-project"
          className="crew-overview__select"
          value={filter.projectId ?? ""}
          onChange={(e) => update({ projectId: e.target.value === "" ? null : e.target.value })}
        >
          <option value="">{t.filterAll}</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <label className="crew-overview__check">
          <input type="checkbox" checked={filter.attentionOnly} onChange={(e) => update({ attentionOnly: e.target.checked })} />
          <span>{t.filterAttention}</span>
        </label>
        <span className="crew-overview__spacer" />
        <span className="muted crew-overview__progress-list">
          {projects.map((p) => (
            <ProjectProgress key={p.id} project={p} t={t} language={language} />
          ))}
        </span>
      </div>

      <section className="crew-overview__board" aria-label={t.boardLabel}>
        {/* 手機：依狀態切換的分段按鈕（桌機隱藏，四欄並排） */}
        <div className="crew-overview__picker" role="group" aria-label={t.statusPicker}>
          {WORK_STATUSES.map((s) => (
            <button key={s} type="button" aria-pressed={mobileStatus === s} onClick={() => setMobileStatus(s)}>
              {t[STATUS_KEY[s]]}
              <span className="crew-overview__picker-count">{columns[s].length}</span>
            </button>
          ))}
        </div>
        {shownCount === 0 && (
          <section className="empty-state">
            <p className="empty-state__title">{t.emptyFiltered}</p>
          </section>
        )}
        <div className="crew-overview__columns" hidden={shownCount === 0}>
          {WORK_STATUSES.map((s) => {
            const all = columns[s];
            // 待驗收與已通過不展開（按鈕切到清單或「紀錄」）
            const shown = expanded.has(s) ? all : all.slice(0, columnLimit(s));
            const headingId = `crew-overview-column-${s}`;
            return (
              <section key={s} className="crew-overview__column" data-status={s} data-current={mobileStatus === s || undefined} aria-labelledby={headingId}>
                <h2 id={headingId} className="crew-overview__column-title">
                  {t[STATUS_KEY[s]]}
                  <span className={s === "awaiting" ? "ui-count ui-count--you" : "ui-count"}>{all.length}</span>
                </h2>
                {all.length === 0 ? (
                  <p className="muted crew-overview__column-empty">{t.columnEmpty}</p>
                ) : (
                  <ul className="crew-overview__cards">
                    {shown.map((item) => (
                      <li key={item.id}>
                        <WorkCard item={item} onOpen={() => open(item)} t={t} language={language} />
                      </li>
                    ))}
                  </ul>
                )}
                {more(s, all.length)}
              </section>
            );
          })}
        </div>
      </section>
    </div>
  );
}

// 專案進度（#202）：「{專案名} {已通過}/{全部}」＋進度條（role="img"，aria-label 讀出完成件數）
function ProjectProgress({ project: p, t, language }: { project: ProjectSummary; t: Texts; language: LanguageCode }) {
  const percent = p.total === 0 ? 0 : Math.round((p.done / p.total) * 100);
  return (
    <span className="crew-overview__progress-item" data-project={p.id}>
      <strong className="crew-overview__progress-name">{p.label}</strong>
      <span aria-hidden="true">{fill(t.projectProgress, { done: p.done, total: p.total }, language)}</span>
      <span className="crew-overview__progress" role="img" aria-label={fill(t.projectProgressLabel, { project: p.label, done: p.done, total: p.total }, language)}>
        <span className="crew-overview__progress-bar" style={{ width: `${percent}%` }} />
      </span>
    </span>
  );
}

interface WorkCardProps {
  item: OverviewItem;
  onOpen: () => void;
  t: Texts;
  language: LanguageCode;
}

// 卡片（#202）：標題、AI 員工、一個狀態（cardStatus()）
function WorkCard({ item, onOpen, t, language }: WorkCardProps) {
  const status = cardStatus(item);
  return (
    <button type="button" className="crew-overview__work" data-status={item.status} onClick={onOpen}>
      <span className="crew-overview__work-title">{item.title}</span>
      <span className="muted crew-overview__work-meta">
        <EmployeeName name={item.employee.displayName} language={language} />
      </span>
      {status?.kind === "due" && <DueTag due={status.due} language={language} />}
      {status?.kind === "checkFail" && (
        <span className="crew-overview__check-failed">
          {status.due === null
            ? fill(t.cardCheckFail, { check: checkLabel(status.name, language) }, language)
            : fill(
                t.cardCheckFailDue,
                { check: checkLabel(status.name, language), due: status.due.kind === "overdue" ? t.cardOverdueShort : (relativeDueText(status.due, language) ?? "") },
                language,
              )}
        </span>
      )}
    </button>
  );
}
