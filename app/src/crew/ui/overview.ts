// 「工作」的「看板」的資料整理（#134；#202 起照設計規格 v5 的 10-board.html：專案進度、篩選與四欄）。
// 讀取一律經 db.withIdentity()，可見範圍由 RLS 決定；狀態與需注意的標記由 work/status.ts 推算。不呈現績效：不排名員工、不比較產量。
import type { AccessFile, LanguageCode } from "../../client/types";
import type { Database } from "../../db/database";
import type { Priority } from "../db/store";
import { DEMO } from "../demo/load";
import { demoText } from "../demo/texts";
import type { Verdict } from "../trust/types";
import { crewToday, shownRelativeDue, type RelativeDue } from "../work/due";
import { attentionFlags, needsAttention, stayDays, WORK_STATUSES, workStatus, type AttentionFlags, type WorkStatus } from "../work/status";
import { sortAwaiting } from "./review";

/** 還沒交件、退回等重交一開始顯示的件數；超過時加「顯示全部」 */
export const COLUMN_LIMIT = 5;
/** 待驗收一開始顯示的件數（#202）；超過時加「另 N 件」切到清單 */
export const AWAITING_LIMIT = 3;
/** 已通過一開始顯示的件數（最近通過的，#202）；超過時加「全部」到「紀錄」 */
export const DONE_LIMIT = 2;

export interface OverviewItem {
  id: string;
  title: string;
  employee: { id: string; displayName: string };
  projectId: string;
  status: WorkStatus;
  dueAt: string | null;
  priority: Priority;
  /** 畫面標示的相對期限（shownRelativeDue()；已通過的不顯示） */
  due: RelativeDue;
  flags: AttentionFlags;
  /** 在目前狀態停留的天數；已通過是 null（排序用） */
  stayDays: number | null;
  /** 待驗收且最新一輪有系統檢查沒通過：第一個沒通過的（依名稱）；其他是 null（#202） */
  check: { status: "fail"; name: string } | null;
  /** 通過的時間（ISO）；其他狀態是 null */
  doneAt: string | null;
}

/** 篩選列右側的專案進度（#202）：已通過／全部 */
export interface ProjectSummary {
  id: string;
  label: string;
  total: number;
  done: number;
}

export interface Overview {
  projects: ProjectSummary[];
  items: OverviewItem[];
}

export const EMPTY_OVERVIEW: Overview = { projects: [], items: [] };

export interface OverviewFilter {
  projectId: string | null;
  attentionOnly: boolean;
}

export const NO_FILTER: OverviewFilter = { projectId: null, attentionOnly: false };

export interface OverviewRow {
  id: string;
  title: string;
  employeeId: string;
  employeeName: string;
  projectId: string;
  assignedAt: string;
  dueAt: string | null;
  priority: Priority;
  latestRound: number | null;
  latestSubmittedAt: string | null;
  latestVerdict: Verdict | null;
  latestDecidedAt: string | null;
  /** 最新一輪第一個沒通過的系統檢查（依名稱）；沒有時是 null */
  failedCheck: string | null;
}

/** 資料列 → 看板的工作（純函式；today 是 YYYY-MM-DD） */
export function toOverviewItem(row: OverviewRow, today: string): OverviewItem {
  const status = workStatus(row);
  const done = status === "done";
  return {
    id: row.id,
    title: row.title,
    employee: { id: row.employeeId, displayName: row.employeeName },
    projectId: row.projectId,
    status,
    dueAt: row.dueAt,
    priority: row.priority,
    due: shownRelativeDue(row.dueAt, today, done),
    flags: attentionFlags(row, today),
    stayDays: done ? null : stayDays(row, today),
    check: status === "awaiting" && row.failedCheck !== null ? { status: "fail", name: row.failedCheck } : null,
    doneAt: done ? row.latestDecidedAt : null,
  };
}

/** 專案進度（純函式）：每個看得到的專案一組，依 access.json 的順序；沒有工作的專案是 0／0。 */
export function summarizeProjects(projects: readonly { id: string; label: string }[], items: readonly OverviewItem[]): ProjectSummary[] {
  return projects.map((p) => {
    const mine = items.filter((i) => i.projectId === p.id);
    return { ...p, total: mine.length, done: mine.filter((i) => i.status === "done").length };
  });
}

export function filterItems(items: readonly OverviewItem[], f: OverviewFilter): OverviewItem[] {
  return items.filter((i) => (f.projectId === null || i.projectId === f.projectId) && (!f.attentionOnly || needsAttention(i.flags)));
}

const DUE_NONE = "9999-12-31";
const byId = (a: OverviewItem, b: OverviewItem) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** 還沒交件、退回等重交：逾期 → 優先順序高 → 到期日近（沒有到期日排後面）→ 停留久 → id */
export function compareActive(a: OverviewItem, b: OverviewItem): number {
  return (
    Number(b.flags.overdue) - Number(a.flags.overdue) ||
    Number(b.priority === "high") - Number(a.priority === "high") ||
    (a.dueAt ?? DUE_NONE).localeCompare(b.dueAt ?? DUE_NONE) ||
    (b.stayDays ?? 0) - (a.stayDays ?? 0) ||
    byId(a, b)
  );
}

/** 已通過：最近通過的在前（一開始只顯示最近幾件） */
export const compareDone = (a: OverviewItem, b: OverviewItem): number => (b.doneAt ?? "").localeCompare(a.doneAt ?? "") || byId(a, b);

/**
 * 看板：四欄，各自排序。待驗收與清單同一個順序（sortAwaiting()，「有問題的排在前面」，#202），
 * 看板的前幾件就是清單的前幾件；items 是交辦時間舊到新（readOverview() 的順序）。
 */
export function boardColumns(items: readonly OverviewItem[]): Record<WorkStatus, OverviewItem[]> {
  const of = (s: WorkStatus) => items.filter((i) => i.status === s);
  return Object.fromEntries(
    WORK_STATUSES.map((s) => [s, s === "awaiting" ? sortAwaiting(of(s)) : of(s).sort(s === "done" ? compareDone : compareActive)]),
  ) as Record<WorkStatus, OverviewItem[]>;
}

export const columnLimit = (status: WorkStatus) => (status === "done" ? DONE_LIMIT : status === "awaiting" ? AWAITING_LIMIT : COLUMN_LIMIT);

/** 卡片的狀態（#202，一個）：還沒交件是相對期限；待驗收是系統檢查沒通過（同時有逾期、今天或明天到期時接在後面）或相對期限（2 天以上不顯示）；其他沒有 */
export type CardStatus = { kind: "due"; due: RelativeDue } | { kind: "checkFail"; name: string; due: RelativeDue | null } | null;

const urgent = (due: RelativeDue) => due.kind === "overdue" || due.kind === "today" || due.kind === "tomorrow";

export function cardStatus(item: Pick<OverviewItem, "status" | "due" | "check">): CardStatus {
  if (item.status === "notSubmitted") return item.due.kind === "none" ? null : { kind: "due", due: item.due };
  if (item.status !== "awaiting") return null;
  if (item.check !== null) return { kind: "checkFail", name: item.check.name, due: urgent(item.due) ? item.due : null };
  return urgent(item.due) ? { kind: "due", due: item.due } : null;
}

// ---- 讀取 ----

interface Row extends Omit<OverviewRow, "assignedAt" | "latestSubmittedAt" | "latestDecidedAt"> {
  assignedAt: Date | string;
  latestSubmittedAt: Date | string | null;
  latestDecidedAt: Date | string | null;
}

const iso = (value: Date | string | null): string | null => (value === null ? null : new Date(value).toISOString());

const ITEMS_SQL = `SELECT a.id, a.title, a.employee_id AS "employeeId", e.display_name AS "employeeName",
    s.project_id AS "projectId", a.assigned_at AS "assignedAt", to_char(a.due_at, 'YYYY-MM-DD') AS "dueAt", a.priority,
    lw.round AS "latestRound", lw.submitted_at AS "latestSubmittedAt", rv.verdict AS "latestVerdict", rv.decided_at AS "latestDecidedAt",
    (
      SELECT min(c.name) FROM (
        SELECT DISTINCT ON (name) name, status FROM crew.work_checks WHERE work_id = lw.id ORDER BY name, checked_at DESC, id DESC
      ) c WHERE c.status = 'fail'
    ) AS "failedCheck"
  FROM crew.assignments a
  JOIN crew.sources s ON s.id = a.source_id
  JOIN crew.employees e ON e.id = a.employee_id
  LEFT JOIN LATERAL (
    SELECT w.id, w.round, w.submitted_at FROM crew.works w WHERE w.assignment_id = a.id ORDER BY w.round DESC LIMIT 1
  ) lw ON true
  LEFT JOIN crew.reviews rv ON rv.work_id = lw.id
  ORDER BY a.assigned_at, a.id`;

/**
 * 看板：目前身分看得到的專案與工作。沒有身分時比照 guest（不讀取）。專案是看得到工作來源的專案。
 * `today` 預設是 demo 的 today（沒有時是目前的日期），與到期日相同（#133）。
 */
export async function readOverview(
  db: Database,
  identity: string | null,
  language: LanguageCode,
  access: Pick<AccessFile, "projects">,
  today: string = crewToday(DEMO),
): Promise<Overview> {
  if (identity === null) return EMPTY_OVERVIEW;
  const { rows, projectIds } = await db.withIdentity(identity, async (tx) => ({
    rows: (await tx.query<Row>(ITEMS_SQL)).rows,
    projectIds: new Set((await tx.query<{ projectId: string }>(`SELECT DISTINCT project_id AS "projectId" FROM crew.sources`)).rows.map((r) => r.projectId)),
  }));
  const items = rows.map((r) =>
    toOverviewItem(
      {
        ...r,
        title: demoText("title", r.id, language) ?? r.title,
        assignedAt: iso(r.assignedAt)!,
        latestSubmittedAt: iso(r.latestSubmittedAt),
        latestDecidedAt: iso(r.latestDecidedAt),
      },
      today,
    ),
  );
  const projects = access.projects.filter((p) => projectIds.has(p.id)).map((p) => ({ id: p.id, label: p.label[language] ?? p.id }));
  return { projects: summarizeProjects(projects, items), items };
}
