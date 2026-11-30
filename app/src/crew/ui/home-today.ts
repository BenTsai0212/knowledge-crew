// 首頁的 crew 區塊（#217，設計規格 v5 第 3 節「首頁」，畫面以 docs/crew/design/v5/screens/01-home.html 為準）：
// 頁首的一行、「今天的工作」（前 5 件待驗收）與「等你決定」。只是資料整理，不另寫查詢：待驗收與工作清單同一份（readWorkList()，
// 順序是 sortAwaiting()，#202），建議與守則是 readDecisions()；可見範圍由 RLS 決定。文字在 client/i18n/crew/home.<語言>.json。
import { fill } from "../../client/i18n";
import type { LanguageCode } from "../../client/types";
import type { Database } from "../../db/database";
import { crewStrings } from "../i18n";
import { readWorkList, rowStatus, type RowStatus, type WorkListItem } from "./review";
import type { CrewTarget } from "./sections";
import { readDecisions, type TodayGuideline, type TodaySuggestion } from "./today";

/** 「今天的工作」最多列出的件數（規格第 3 節） */
export const HOME_TODAY_LIMIT = 5;

export interface HomeToday {
  canReview: boolean;
  /** 全部待驗收（工作清單的順序：有問題的在前）；首頁只列前 HOME_TODAY_LIMIT 件 */
  awaiting: WorkListItem[];
  /** 等你決定：只看標記處的建議（只有能驗收的身分） */
  decide: TodaySuggestion[];
  /** 等你決定：等確認的守則（#145，只有能驗收的身分） */
  guidelines: TodayGuideline[];
}

export async function readHomeToday(db: Database, identity: string, language: LanguageCode, canReview: boolean): Promise<HomeToday> {
  const [list, decisions] = await Promise.all([readWorkList(db, identity, language), readDecisions(db, identity, language, canReview)]);
  return { canReview, awaiting: list.awaiting, decide: decisions.suggestions, guidelines: decisions.guidelines };
}

/** 側欄「AI 員工」的待驗收件數（與「待審」分開）：只給能驗收的身分，其他身分是 null（不顯示） */
export const awaitingCount = (h: HomeToday): number | null => (h.canReview ? h.awaiting.length : null);

/** 頁首的一行：只給能驗收的身分（其他身分是 null，不顯示）；都是 0 時是「今天沒有要你處理的事」 */
export function homeSummary(h: HomeToday, language: LanguageCode): string | null {
  if (!h.canReview) return null;
  const t = crewStrings("home", language);
  const decide = h.decide.length + h.guidelines.length;
  return h.awaiting.length + decide === 0 ? t.summaryNone : fill(t.summary, { awaiting: h.awaiting.length, decide }, language);
}

/**
 * 一列的狀態（最多兩個）：系統檢查沒通過、期限（逾期、今天、明天到期）；都沒有時是抽查。
 * 與工作清單的 rowStatus() 相同，只是不寫「檢查中」（首頁只標出沒通過的）。
 */
export const homeRowStatus = (item: Pick<WorkListItem, "check" | "due" | "spotCheck">): RowStatus[] =>
  rowStatus({ ...item, check: item.check?.status === "fail" ? item.check : null });

/** 守則的小字：開頭幾個字（中文 12 字，翻譯檔的 guidelineNoteChars），超過時加省略號；以空白分詞的語言不切在字中間 */
export function guidelineNote(text: string, language: LanguageCode): string {
  const t = crewStrings("home", language);
  const max = Number(t.guidelineNoteChars);
  const chars = [...text];
  if (chars.length <= max) return text;
  let head = chars.slice(0, max).join("");
  if (!/\s/.test(chars[max]) && /\s/.test(head)) head = head.slice(0, head.search(/\s\S*$/));
  return `${head.trimEnd()}${t.ellipsis}`;
}

/** 待驗收的一列：打開那件的驗收面板 */
export const workTarget = (a: Pick<WorkListItem, "id">): CrewTarget => ({ section: "works", assignmentId: a.id });
/** 「等你決定」：切到「員工」並捲到那位員工（#191） */
export const decideTarget = (d: Pick<TodaySuggestion | TodayGuideline, "employee">): CrewTarget => ({ section: "employees", employeeId: d.employee.id });
