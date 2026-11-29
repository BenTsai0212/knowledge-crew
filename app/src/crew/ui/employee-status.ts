// 員工卡的「一句目前狀態」（#205，設計規格 v5 第 6 節「員工」）：純函式，不讀資料庫、不產生介面文字。
// 依序取第一個符合的：有「只看標記處」的建議等你決定 → 目前只看標記處 → 最近一次改回全部看（做錯了自動改回，或你改回）；
// 都沒有時是 null（不顯示這一列）。「?」裡的依據也在這裡整理（日期是 ISO 字串，畫面再換成 MM/DD 或「今天」）。
import type { LedgerEvent } from "./ledger";
import { suggestionBasis, suggestionHistory, type BasisItem, type HistoryStep } from "./suggestion-history";
import type { TrustRow } from "./trust";

/** 依據的那幾次驗收：次數與第一次、最後一次的時間（看不到時是 null） */
export interface BasisRange {
  count: number;
  from: string | null;
  to: string | null;
}

export type EmployeeStatus =
  /** 1. 有「只看標記處」的建議等你決定（只給能驗收的身分） */
  | { kind: "suggestion"; basis: BasisRange }
  /** 2. 目前只看標記處：同意的時間、下一件是不是抽查；依據與生效的時間（還沒有同意後的驗收時是 null） */
  | { kind: "light"; agreedAt: string | null; nextSpot: boolean; basis: BasisRange | null; effectiveAt: string | null }
  /** 3. 做錯了自動改回全部看：那件工作的標題（看不到時是 null）、那次是不是抽查 */
  | { kind: "reset"; at: string; spot: boolean; title: string | null }
  /** 4. 你改回全部看：原本從哪天開始只看標記處（生效的時間；沒有時是同意的時間） */
  | { kind: "revoke"; at: string; since: string | null };

type Row = Pick<TrustRow, "level" | "suggestion" | "nextSpot" | "lastResetSpot"> & { employee: { id: string }; workTypeId: string };

// lib 是 ES2022（沒有 findLastIndex）
const lastIndex = <T>(items: readonly T[], test: (item: T) => boolean): number => {
  for (let i = items.length - 1; i >= 0; i--) if (test(items[i])) return i;
  return -1;
};

const range = (items: readonly BasisItem[], count = items.length): BasisRange => ({
  count,
  from: items[0]?.at ?? null,
  to: items.at(-1)?.at ?? null,
});

/** 一個「員工 × 工作類型」的目前狀態；events 是帳本的事件（readLedger()，新到舊）。 */
export function employeeStatus(row: Row, events: readonly LedgerEvent[], steps: HistoryStep[] = suggestionHistory(events, row.employee.id, row.workTypeId)): EmployeeStatus | null {
  if (row.suggestion) return { kind: "suggestion", basis: range(suggestionBasis(row.suggestion.basisReviewIds, events), row.suggestion.count) };
  if (row.level === "light") return lightStatus(steps, row.nextSpot);
  const at = lastIndex(steps, (s) => s.kind === "autoReset" || s.kind === "revoke");
  const last = steps[at];
  if (last?.kind === "autoReset") return { kind: "reset", at: last.at, spot: row.lastResetSpot, title: last.assignment?.title ?? null };
  if (last?.kind === "revoke") return { kind: "revoke", at: last.at, since: lightSince(steps.slice(0, at)) };
  return null;
}

function lightStatus(steps: readonly HistoryStep[], nextSpot: boolean): EmployeeStatus {
  const relaxAt = lastIndex(steps, (s) => s.kind === "relax");
  const relax = steps[relaxAt];
  const proposed = steps[lastIndex(steps.slice(0, Math.max(0, relaxAt)), (s) => s.kind === "proposed")];
  const effective = steps.slice(relaxAt + 1).find((s) => s.kind === "effective");
  return {
    kind: "light",
    agreedAt: relax?.at ?? null,
    nextSpot,
    basis: proposed?.kind === "proposed" ? range(proposed.basis) : null,
    effectiveAt: relaxAt >= 0 && effective ? effective.at : null,
  };
}

/** 收回之前最後一段只看標記處的開始：同意後的生效時間，沒有時是同意的時間 */
function lightSince(before: readonly HistoryStep[]): string | null {
  const relaxAt = lastIndex(before, (s) => s.kind === "relax");
  if (relaxAt < 0) return null;
  return before.slice(relaxAt + 1).find((s) => s.kind === "effective")?.at ?? before[relaxAt].at;
}

/** 卡片要不要排前面並加 primary 框（#205）：能驗收的身分有「只看標記處」的建議或新提的守則等著決定 */
export const needsDecision = (canReview: boolean, work: readonly { status: EmployeeStatus | null }[], pendingGuidelines: number): boolean =>
  canReview && (pendingGuidelines > 0 || work.some((w) => w.status?.kind === "suggestion"));
