// 問答的示意版（#207，crew ADR 0005 的 2026-11-29 修訂）：只展示 AI 員工的 build（VITE_CREW_ONLY=1）不呼叫 /api/*，
// 預設問題的回答是 client/crew/recorded-answers.json 預先準備的資料。格式與模型回答相同（[n] 是 passages 的第 n 段），
// 畫面沿用問答的元件；顯示前以目前身分檢查被引用的段落看不看得到（RLS），有看不到的就是拒答，和真的問答一樣只答看得到的。
import type { LanguageCode, LocalizedText, ScenariosFile } from "../../client/types";
import { strings } from "../../client/i18n";
import type { Answer } from "../../qa/answer";
import { resolveCitations } from "../../qa/citations";

/** 一題預設問題的預錄回答：question 是 scenarios.json 的問題 id；refusal 為 true 時是拒答（資料裡沒有答案）。 */
export type RecordedAnswer =
  | { question: string; passages: string[]; text: LocalizedText; refusal?: undefined }
  | { question: string; refusal: true };

export interface RecordedAnswersFile {
  answers: RecordedAnswer[];
}

const files = import.meta.glob<RecordedAnswersFile>("@client/crew/recorded-answers.json", { eager: true, import: "default" });

/** 選定客戶的預錄回答；沒有這個檔時是 null（示意版不回答任何問題）。 */
export const RECORDED_ANSWERS: RecordedAnswersFile | null = Object.values(files)[0] ?? null;

/** 問題文字（任一種語言，前後空白不計）對應到的預錄回答；不是預設問題或沒有預錄時是 undefined。 */
export function findRecorded(file: RecordedAnswersFile | null, scenarios: ScenariosFile, question: string): RecordedAnswer | undefined {
  const text = question.trim();
  const id = scenarios.scenarios.flatMap((s) => s.questions).find((q) => Object.values(q.text).some((t) => t.trim() === text))?.id;
  return id === undefined ? undefined : file?.answers.find((a) => a.question === id);
}

export interface RecordedDeps {
  /** 目前身分看不看得到這個段落（App 以 readSource() 經 RLS 讀取）。 */
  visible(passageId: string): Promise<boolean>;
  /** 以目前身分檢索到的段落 id：拒答時記下，首頁的重查（#408）用；省略時是空的。 */
  retrieved?(): Promise<string[]>;
}

/**
 * 預錄回答 → 與 ask() 相同的 Answer。只檢查這個語言的回答實際引用到的段落：任一段看不到（或是預錄的拒答）就是拒答，
 * 拒答文字與真的問答相同。不呼叫模型、不經過 /api/*。
 */
export async function recordedAnswer(recorded: RecordedAnswer, language: LanguageCode, deps: RecordedDeps): Promise<Answer> {
  const refusal = async (): Promise<Answer> => ({ kind: "refusal", text: strings(language).refusal, retrieved: (await deps.retrieved?.()) ?? [] });
  if (recorded.refusal) return refusal();
  const text = recorded.text[language] ?? "";
  const { text: resolved, cited, dropped } = resolveCitations(text, recorded.passages);
  if (cited.length === 0) return refusal();
  for (const id of cited) if (!(await deps.visible(id))) return refusal();
  return { kind: "answer", text: resolved, numbering: [...recorded.passages], cited, dropped, uncited: false, incomplete: false };
}
