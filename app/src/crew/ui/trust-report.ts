// 「紀錄」的統計表（#121；#210 起照 v5 的 15-records.html 只留 7 欄）：每個看得到的「員工 × 工作類型」一列，
// 驗收次數、第一次就通過的比例、三種退回原因各幾次、目前審查方式、抽查與補記錯誤。
// 計數一律由紀錄的事件（ledger.ts）算出，與事件表一致；目前審查方式、抽查與補記錯誤沿用 readTrust() 的結果（rules.ts、spot-check.ts）。
import type { ReturnReason, ReviewLevel } from "../trust/types";
import { decidedSpotChecks, type CrewEmployee, type TrustRow } from "./trust";
import type { LedgerEvent } from "./ledger";

export interface TrustReportRow {
  employee: CrewEmployee;
  workTypeId: string;
  /** 驗收次數（全部紀錄：通過＋退回） */
  reviews: number;
  /** 第一次就通過：第 1 輪已驗收的交辦中，第 1 輪就通過的件數 */
  firstPass: { passed: number; total: number };
  /** 三種退回原因各幾次 */
  returns: Record<ReturnReason, number>;
  level: ReviewLevel;
  /** 已驗收的抽查次數與其中做錯了的次數（#166）；沒有已驗收的抽查時是 null。抽查不記在帳本，取自 readTrust() 的列 */
  spot: { count: number; wrong: number } | null;
  /** 補記錯誤（事後更正）的次數（#210）。取自 readTrust() 的列 */
  corrections: number;
  /** 錯在沒標成重點的地方的次數（#168；退回＋事後更正）。不記在帳本，取自 readTrust() 的列 */
  notInPoints: number;
}

/**
 * 依 readTrust() 的列（看得到的組合與順序、目前審查方式）與紀錄的事件整理統計。
 * events 依時間新到舊（mergeLedger() 的順序）；只算同一員工 × 同一工作類型的事件。
 */
export function trustReport(rows: readonly TrustRow[], events: readonly LedgerEvent[]): TrustReportRow[] {
  return rows.map((row) => {
    const mine = events.filter((e) => e.employee.id === row.employee.id && e.workTypeId === row.workTypeId);
    const returns: Record<ReturnReason, number> = { wrong: 0, different_approach: 0, process: 0 };
    const firstRound = new Map<string, boolean>();
    let reviews = 0;
    for (const e of mine) {
      if (e.kind !== "accepted" && e.kind !== "returned") continue;
      reviews += 1;
      if (e.kind === "returned" && e.reason !== null) returns[e.reason] += 1;
      if (e.round === 1 && e.assignment) firstRound.set(e.assignment.id, e.kind === "accepted");
    }
    const passed = [...firstRound.values()].filter(Boolean).length;
    const spot = decidedSpotChecks(row.spotChecks);
    return {
      employee: row.employee,
      workTypeId: row.workTypeId,
      reviews,
      firstPass: { passed, total: firstRound.size },
      returns,
      level: row.level,
      spot: spot === 0 ? null : { count: spot, wrong: row.spotChecks.wrong },
      corrections: row.misses.corrections,
      notInPoints: row.misses.notInPoints,
    };
  });
}

/** 第一次就通過的比例（0～100 的整數）；沒有第 1 輪的驗收時是 null。 */
export const firstPassPercent = ({ passed, total }: TrustReportRow["firstPass"]): number | null =>
  total === 0 ? null : Math.round((passed / total) * 100);
