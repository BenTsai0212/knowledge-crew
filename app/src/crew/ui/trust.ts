// 「員工」與「信任」畫面共用的資料整理（#37 計畫第 1 節）：看得到的「員工 × 工作類型」各自的圓點、層級、
// 驗收次數、最近一次改回逐項看與建議改看重點。只用 store.ts 與 rules.ts，可見範圍由 RLS 決定。
// #205：信任頁的時間軸與說明（#75）照設計規格 v5 拿掉，員工卡的一句目前狀態在 employee-status.ts。
import type { LanguageCode } from "../../client/types";
import type { Database } from "../../db/database";
import { createLevelDecision, getTrustSummary, listAssignments, listEmployees, type StoredEmployee } from "../db/store";
import { demoText } from "../demo/texts";
import { DEMO_PARAMS } from "../trust/demo-params";
import { autoResets, lightPeriods, recentDotEntries, relaxSuggestion, reviewLevel } from "../trust/rules";
import type { SubmittedWork, TrustStats } from "../trust/spot-check";
import type { Correction, Dot, LevelDecision, Review, ReviewLevel, TrustParams } from "../trust/types";

export interface CrewEmployee {
  id: string;
  displayName: string;
  /** 目前語言的說明；沒有時是 null */
  roleNote: string | null;
}

export interface TrustSuggestion {
  /** 依據的驗收次數 */
  count: number;
  /** 依據中最新一筆驗收（同意改看重點時寫入 basis_review_id） */
  basisReviewId: string;
  /** 依據的驗收 id，依時間排序（#125：信任頁列出這幾次） */
  basisReviewIds: string[];
}

export interface TrustRow {
  employee: CrewEmployee;
  workTypeId: string;
  /** 最近 params.dots 次（舊到新） */
  dots: Dot[];
  /** dots 的每一格被事後更正的時間（#164）；沒有更正時是 null */
  dotCorrections: (string | null)[];
  /** dots 的每一格是不是抽查（#205：員工卡的圓點） */
  dotSpots: boolean[];
  level: ReviewLevel;
  /** 看得到的驗收次數 */
  reviewCount: number;
  /** 最近一次因做錯了改回逐項看的時間；沒有時是 null */
  lastReset: string | null;
  /** 最近一次改回全部看的那次做錯了是抽查（#205）；沒有改回時是 false */
  lastResetSpot: boolean;
  /** 只看標記處期間，下一件要驗收的是抽查（#205）：有待驗收的件時看最早交件的那件，沒有時看下一份交件的序號 */
  nextSpot: boolean;
  /** 只給能驗收的身分；沒有建議時是 null */
  suggestion: TrustSuggestion | null;
  /** 抽查的次數與結果（#166，crew ADR 0008 第 9 點）；還沒驗收的抽查只算在 `total` */
  spotChecks: TrustStats["spotChecks"];
  /** 事後更正與「錯在沒標成重點的地方」的次數（#168，crew ADR 0008 第 15 點） */
  misses: Pick<TrustStats, "corrections" | "notInPoints">;
}

export interface Trust {
  /** 能驗收的身分（client/access.json 的 canReview）才有建議改看重點與按鈕 */
  canReview: boolean;
  employees: CrewEmployee[];
  rows: TrustRow[];
}

const EMPTY = (canReview: boolean): Trust => ({ canReview, employees: [], rows: [] });

export function toCrewEmployee(e: StoredEmployee, language: LanguageCode): CrewEmployee {
  return { id: e.id, displayName: e.displayName, roleNote: demoText("roleNote", e.id, language) ?? e.roleNote };
}

export async function readTrust(
  db: Database,
  identity: string | null,
  language: LanguageCode,
  canReview: boolean,
  params: TrustParams = DEMO_PARAMS,
): Promise<Trust> {
  // 沒有身分時比照 guest：不讀取，不拋錯
  if (identity === null) return EMPTY(false);
  const [assignments, stored] = await Promise.all([listAssignments(db, identity), listEmployees(db, identity)]);
  const employees = stored.map((e) => toCrewEmployee(e, language));
  const byId = new Map(employees.map((e) => [e.id, e]));
  // 組合來自看得到的交辦；排序依員工（資料庫順序）再依工作類型 id
  const order = new Map(employees.map((e, i) => [e.id, i]));
  const pairs = new Map<string, { employeeId: string; workTypeId: string }>();
  for (const a of assignments) pairs.set(`${a.employeeId}\u0000${a.workTypeId}`, { employeeId: a.employeeId, workTypeId: a.workTypeId });
  const sorted = [...pairs.values()].sort(
    (a, b) =>
      (order.get(a.employeeId) ?? Infinity) - (order.get(b.employeeId) ?? Infinity) ||
      a.employeeId.localeCompare(b.employeeId) ||
      a.workTypeId.localeCompare(b.workTypeId),
  );
  const rows: TrustRow[] = [];
  for (const { employeeId, workTypeId } of sorted) {
    const { inputs, spotChecks, stats } = await getTrustSummary(db, identity, employeeId, workTypeId, params);
    const { reviews, decisions, corrections } = inputs;
    // 被抽查的交件的驗收 id（#166）：圓點的那一格加上抽查記號
    const spotReviews = new Set(inputs.works.filter((w) => w.reviewId !== null && spotChecks.has(w.id)).map((w) => w.reviewId!));
    // 建議只給能驗收的身分（只有他們能同意改看重點），與首頁的今天的工作一致
    const suggestion = canReview ? relaxSuggestion(reviews, decisions, params, corrections) : null;
    const level = reviewLevel(reviews, decisions, corrections);
    const entries = recentDotEntries(reviews, corrections, params.dots);
    const lastReset = autoResets(reviews, decisions, corrections).at(-1) ?? null;
    rows.push({
      employee: byId.get(employeeId) ?? { id: employeeId, displayName: employeeId, roleNote: null },
      workTypeId,
      dots: entries.map((e) => e.dot),
      dotCorrections: entries.map((e) => e.correction?.correctedAt ?? null),
      level,
      reviewCount: reviews.length,
      dotSpots: entries.map((e) => spotReviews.has(e.review.id)),
      lastReset: lastReset?.at ?? null,
      lastResetSpot: lastReset !== null && spotReviews.has(lastReset.review.id),
      nextSpot: level === "light" && nextIsSpot(inputs, spotChecks, params),
      suggestion: suggestion
        ? { count: suggestion.basis.length, basisReviewId: suggestion.basis.at(-1)!.id, basisReviewIds: suggestion.basis.map((r) => r.id) }
        : null,
      spotChecks: stats.spotChecks,
      misses: { corrections: stats.corrections, notInPoints: stats.notInPoints },
    });
  }
  return { canReview, employees, rows };
}

/** 已驗收的抽查次數（#166：報表的抽查欄只算這些；還沒驗收的不算） */
export const decidedSpotChecks = (spot: TrustStats["spotChecks"]): number => spot.accepted + spot.wrong + spot.other;

const time = (iso: string): number => Date.parse(iso);

/**
 * 目前的只看標記處期間（結束是 null 的那段），下一件要驗收的是不是抽查（#205）：
 * 期間內有待驗收的交件時，看最早交件的那件是否被抽查；沒有時，看下一份交件的序號是否為 spotEvery 的倍數（spot-check.ts 的數法）。
 */
export function nextIsSpot(
  inputs: { works: readonly SubmittedWork[]; reviews: readonly Review[]; decisions: readonly LevelDecision[]; corrections: readonly Correction[] },
  spot: ReadonlyMap<string, unknown>,
  params: Pick<TrustParams, "spotEvery">,
): boolean {
  const period = lightPeriods(inputs.reviews, inputs.decisions, inputs.corrections).find((p) => p.end === null);
  if (!period || !Number.isInteger(params.spotEvery) || params.spotEvery <= 0) return false;
  const inPeriod = inputs.works
    .filter((w) => time(w.submittedAt) >= time(period.start))
    .sort((a, b) => time(a.submittedAt) - time(b.submittedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const waiting = inPeriod.find((w) => w.reviewId === null);
  return waiting ? spot.has(waiting.id) : (inPeriod.length + 1) % params.spotEvery === 0;
}

// 日期與「今天」以展示公司的時區判斷（#153 第 8 點）；實作在 crew/time.ts。
export { isSameDay, shortDate } from "../time";

type RowKey = Pick<TrustRow, "workTypeId"> & { employee: Pick<CrewEmployee, "id"> };

/** 同意改看重點：以建議依據中最新一筆驗收寫入 relax。權限由 RLS 把關，不能驗收的身分由資料庫拋錯。 */
export function agreeRelax(db: Database, identity: string | null, row: RowKey & { suggestion: TrustSuggestion }) {
  return createLevelDecision(db, identity, {
    employeeId: row.employee.id,
    workTypeId: row.workTypeId,
    decision: "relax",
    basisReviewId: row.suggestion.basisReviewId,
  });
}

/** 收回看重點：寫入 revoke。權限同上。 */
export function revokeRelax(db: Database, identity: string | null, row: RowKey) {
  return createLevelDecision(db, identity, { employeeId: row.employee.id, workTypeId: row.workTypeId, decision: "revoke" });
}
