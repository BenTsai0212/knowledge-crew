// 上傳與待審的示意版（#207 PR 2，crew ADR 0005 的 2026-11-29 修訂）：只展示 AI 員工的 build（VITE_CREW_ONLY=1）不呼叫 /api/*，
// 「用範例文件試試」載入 client/crew/sample-upload.json 的範例文件，萃取與說法不同的比對用預錄的結果。
// 預錄的結果以假的 AskTransport 回覆模型格式的 JSON，所以照常經過 parseExtraction()、同一份文件中的去重、直接收錄（接縫）、
// 合併建議與 parseConflicts()；出處以引文（quotes）找出段落，不依賴切段後的段落 id。
import type { LanguageCode, LocalizedText } from "../../client/types";
import type { Unsure } from "../../extraction/seams";
import type { AskBody, AskEvent, AskTransport } from "../../qa/types";
import { chunk } from "../../upload/chunk";

export interface RecordedSample {
  document: { title: string; language: LanguageCode; date: string; text: string };
  /** quotes：出處段落中逐字出現的文字（含任一句的段落都是出處）。 */
  entities: { key: string; type: string; names: LocalizedText; quotes: string[]; unsure?: Unsure }[];
  relations: { type: string; from: string; to: string; quotes: string[]; unsure?: Unsure }[];
  /** quote：新段落中的文字；existing：既有段落的 id（單元測試檢查）；existingQuote：既有段落中的文字（比對送出的段落時用）。 */
  conflicts: {
    quote: string;
    existing: string;
    existingQuote: string;
    summary: string;
    hypotheses: string[];
    evidence: { text: string; supports: number };
  }[];
}

const files = import.meta.glob<RecordedSample>("@client/crew/sample-upload.json", { eager: true, import: "default" });

/** 選定客戶的範例文件；沒有這個檔時是 null（上傳頁沒有「用範例文件試試」，所有文件都不萃取）。 */
export const RECORDED_SAMPLE: RecordedSample | null = Object.values(files)[0] ?? null;

/** 上傳的段落是不是範例文件（與上傳頁相同的切段）：只有範例文件用預錄的結果萃取。 */
export function isSample(sample: RecordedSample | null, passages: readonly string[], maxChars: number): boolean {
  if (sample === null) return false;
  const expected = chunk(sample.document.text, maxChars);
  return passages.length === expected.length && passages.every((p, i) => p === expected[i]);
}

const UNESCAPES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"' };
const unescape = (text: string) => text.replace(/&(amp|lt|gt|quot);/g, (m) => UNESCAPES[m]);

/** prompt 中某個區塊（沒有時是整段）的 <passage number="n">：依編號排列的內容。 */
function passagesIn(message: string, block?: string): string[] {
  const scope = block === undefined ? message : (new RegExp(`<${block}[^>]*>([\\s\\S]*?)</${block}>`).exec(message)?.[1] ?? "");
  return [...scope.matchAll(/<passage number="\d+"[^>]*>\n([\s\S]*?)\n<\/passage>/g)].map((m) => unescape(m[1]));
}

const numbersOf = (passages: readonly string[], quotes: readonly string[]) =>
  passages.flatMap((p, i) => (quotes.some((q) => p.includes(q)) ? [i + 1] : []));

/** 一批萃取的回覆（模型的輸出格式，docs/extraction.md）：出處在這一批的項目；關係的兩端都要在這一批。 */
export function recordedExtraction(sample: RecordedSample, passages: readonly string[]): string {
  const entities = sample.entities.flatMap(({ key, type, names, quotes, unsure }) => {
    const sources = numbersOf(passages, quotes);
    return sources.length === 0 ? [] : [{ key, type, names, sources, ...(unsure === undefined ? {} : { unsure }) }];
  });
  const keys = new Set(entities.map((e) => e.key));
  const relations = sample.relations.flatMap(({ type, from, to, quotes, unsure }) => {
    const sources = numbersOf(passages, quotes);
    return sources.length === 0 || !keys.has(from) || !keys.has(to) ? [] : [{ type, from, to, sources, ...(unsure === undefined ? {} : { unsure }) }];
  });
  return JSON.stringify({ entities, relations });
}

/** 說法不同的比對的回覆（docs/conflicts.md）：新段落與送出比對的既有段落都找得到時才列出。 */
export function recordedConflicts(sample: RecordedSample, news: readonly string[], existing: readonly string[]): string {
  const conflicts = sample.conflicts.flatMap(({ quote, existingQuote, summary, hypotheses, evidence }) => {
    const fresh = news.findIndex((p) => p.includes(quote));
    const old = existing.findIndex((p) => p.includes(existingQuote));
    return fresh < 0 || old < 0 ? [] : [{ new: fresh + 1, existing: old + 1, summary, hypotheses, evidence }];
  });
  return JSON.stringify({ conflicts });
}

/**
 * 取代 apiTransport() 的假 transport：不送出任何請求，依 prompt 回覆預錄的結果。delayMs 是每次回覆前的等待，
 * 讓上傳頁的步驟列看得到萃取的進度；signal 中止時不送出事件。
 */
export function recordedTransport(sample: RecordedSample, delayMs = 0): AskTransport {
  return {
    async *send(body: AskBody, signal?: AbortSignal): AsyncIterable<AskEvent> {
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (signal?.aborted) return;
      const message = body.messages.at(-1)?.content ?? "";
      const text = message.startsWith("<new_document")
        ? recordedConflicts(sample, passagesIn(message, "new_document"), passagesIn(message, "existing_passages"))
        : recordedExtraction(sample, passagesIn(message));
      yield { type: "delta", text };
      yield { type: "done", stopReason: "end_turn" };
    },
  };
}
