// 首頁「等你決定」的資料整理（#34 計畫第 5 節；#217 起待驗收改用工作清單的 readWorkList()，本檔只讀建議與守則）。只用 store.ts 與 rules.ts，
// 可見範圍由 RLS 決定。資料庫的文字以 demoText() 換成目前語言，找不到時用資料庫的原文。
import type { AccessFile, LanguageCode } from "../../client/types";
import type { Database } from "../../db/database";
import { getTrustInputs, listAssignments, listEmployees, listGuidelines, type StoredEmployee } from "../db/store";
import { demoText } from "../demo/texts";
import { DEMO_PARAMS } from "../trust/demo-params";
import { relaxSuggestion } from "../trust/rules";
import type { TrustParams } from "../trust/types";
import { proposedText } from "./guideline-text";

export interface TodayEmployee {
  id: string;
  displayName: string;
  /** 目前語言的說明；沒有時是 null */
  roleNote: string | null;
}

export interface TodaySuggestion {
  employee: TodayEmployee;
  workTypeId: string;
  /** 依據的驗收次數 */
  count: number;
}

/** 等確認的守則（#145：員工提出、還沒有決定；決定在員工頁做） */
export interface TodayGuideline {
  id: string;
  employee: TodayEmployee;
  workTypeId: string;
  /** 提出時的文字（目前語言；首頁只顯示開頭，#217） */
  text: string;
}

/** 首頁的「等你決定」（#217）：只有能驗收的身分（client/access.json 的 canReview）才有 */
export interface TodayDecisions {
  suggestions: TodaySuggestion[];
  /** 等確認的守則，依提出時間 */
  guidelines: TodayGuideline[];
}

/** 與 knowledge-kit 判斷待審頁籤相同：依 client/access.json 的角色。 */
export function canReviewOf(access: Pick<AccessFile, "roles">, identity: string | null): boolean {
  return access.roles.find((r) => r.id === identity)?.canReview ?? false;
}

const EMPTY = (): TodayDecisions => ({ suggestions: [], guidelines: [] });

/** 等你決定：審查方式的建議（只看標記處）與等確認的守則。不能驗收的身分與沒有身分時是空的（只有能驗收的身分能決定） */
export async function readDecisions(
  db: Database,
  identity: string | null,
  language: LanguageCode,
  canReview: boolean,
  params: Pick<TrustParams, "window" | "min"> = DEMO_PARAMS,
): Promise<TodayDecisions> {
  // 沒有身分時比照 guest：不讀取（#34 的 `## 決定` 補充 3）
  if (identity === null || !canReview) return EMPTY();
  const [assignments, employees, guidelines] = await Promise.all([listAssignments(db, identity), listEmployees(db, identity), listGuidelines(db, identity)]);
  const byId = new Map(employees.map((e) => [e.id, e]));
  const employee = (id: string): TodayEmployee => toEmployee(byId.get(id) ?? { id, displayName: id, roleNote: null }, language);
  const out = EMPTY();
  // listAssignments() 是新到舊；建議依交辦時間舊到新出現的「員工 × 工作類型」
  const pairs = new Map<string, { employeeId: string; workTypeId: string }>();
  for (const a of [...assignments].reverse()) pairs.set(`${a.employeeId}\u0000${a.workTypeId}`, { employeeId: a.employeeId, workTypeId: a.workTypeId });
  for (const { employeeId, workTypeId } of pairs.values()) {
    const { reviews, decisions, corrections } = await getTrustInputs(db, identity, employeeId, workTypeId);
    const suggestion = relaxSuggestion(reviews, decisions, params, corrections);
    if (suggestion) out.suggestions.push({ employee: employee(employeeId), workTypeId, count: suggestion.basis.length });
  }
  out.guidelines = guidelines
    .filter((g) => g.status === "pending")
    .map((g) => ({ id: g.id, employee: employee(g.employeeId), workTypeId: g.workTypeId, text: proposedText(g, language) }));
  return out;
}

function toEmployee(e: StoredEmployee, language: LanguageCode): TodayEmployee {
  return { id: e.id, displayName: e.displayName, roleNote: demoText("roleNote", e.id, language) ?? e.roleNote };
}
