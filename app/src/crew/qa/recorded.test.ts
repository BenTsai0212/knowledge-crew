// 預錄回答（#207）：資料檔的形狀與引用，以及 recordedAnswer() 的權限判斷（看得到與看不到以假的 visible() 代入；
// 真的資料庫與每個身分的結果在 app/tests/crew/recorded-access.test.ts）。
import { describe, expect, it } from "vitest";
import { clientConfig } from "../../client/load";
import { strings } from "../../client/i18n";
import { dataset } from "../../dataset/load";
import { findRecorded, RECORDED_ANSWERS, recordedAnswer, type RecordedAnswer } from "./recorded";

const { scenarios, client } = clientConfig;
const presets = scenarios.scenarios.flatMap((s) => s.questions);
const passageIds = new Set(Object.values(dataset.documents).flatMap((d) => d.passages.map((p) => p.id)));
// 句子：句末標點（中文的。！？，英文的 .!? 後接空白或結尾）之後切開
const sentences = (text: string) =>
  text
    .split(/(?<=[。！？])|(?<=[.!?])(?=\s|$)/)
    .map((s) => s.trim())
    .filter((s) => s !== "");

describe("client/crew/recorded-answers.json", () => {
  const file = RECORDED_ANSWERS;

  it("存在，每個預設問題各一份、沒有多的，問題不重複", () => {
    expect(file).not.toBeNull();
    const ids = file!.answers.map((a) => a.question);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(presets.map((q) => q.id).sort());
  });

  for (const recorded of RECORDED_ANSWERS?.answers ?? []) {
    if (recorded.refusal) continue;
    describe(recorded.question, () => {
      it("引用的段落都存在於資料集、不重複", () => {
        expect(recorded.passages.length).toBeGreaterThan(0);
        expect(new Set(recorded.passages).size).toBe(recorded.passages.length);
        for (const id of recorded.passages) expect(passageIds.has(id), id).toBe(true);
      });

      for (const language of client.languages) {
        it(`${language}：每一句都有引用，引用編號都對得上段落，每一段都被引用`, () => {
          const text = recorded.text[language];
          expect(text, language).toBeTruthy();
          const all = sentences(text);
          expect(all.length).toBeGreaterThan(0);
          for (const sentence of all) expect(sentence, sentence).toMatch(/\[\d+\]/);
          const cited = new Set<number>();
          for (const m of text.matchAll(/\[(\d+)\]/g)) cited.add(Number(m[1]));
          for (const n of cited) expect(n >= 1 && n <= recorded.passages.length, `[${n}]`).toBe(true);
          // 每一段至少被一種語言的回答引用（不引用的段落不該列在 passages）
          const anyLanguage = new Set(client.languages.flatMap((l) => [...recorded.text[l].matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]))));
          expect([...anyLanguage].sort()).toEqual(recorded.passages.map((_, i) => i + 1));
        });
      }
    });
  }
});

describe("findRecorded", () => {
  it("任一種語言的預設問題文字都找得到（前後空白不計）；自由輸入找不到", () => {
    const q = presets[0];
    for (const language of client.languages) expect(findRecorded(RECORDED_ANSWERS, scenarios, ` ${q.text[language]} `)?.question).toBe(q.id);
    expect(findRecorded(RECORDED_ANSWERS, scenarios, "隨便問一題")).toBeUndefined();
    expect(findRecorded(null, scenarios, q.text[client.defaultLanguage])).toBeUndefined();
  });
});

describe("recordedAnswer", () => {
  const recorded: RecordedAnswer = { question: "q", passages: ["p1", "p2"], text: { "zh-TW": "甲 [1]。乙 [2]。", en: "A [1]. B [1][2]." } };
  const visible = (ids: string[]) => async (id: string) => ids.includes(id);

  it("引用的段落都看得到：與模型回答相同的格式", async () => {
    const answer = await recordedAnswer(recorded, "zh-TW", { visible: visible(["p1", "p2"]) });
    expect(answer).toEqual({ kind: "answer", text: "甲 [1]。乙 [2]。", numbering: ["p1", "p2"], cited: ["p1", "p2"], dropped: [], uncited: false, incomplete: false });
  });

  it("有一段看不到：拒答（拒答文字與真的問答相同），記下檢索到的段落", async () => {
    const answer = await recordedAnswer(recorded, "en", { visible: visible(["p1"]), retrieved: async () => ["p1"] });
    expect(answer).toEqual({ kind: "refusal", text: strings("en").refusal, retrieved: ["p1"] });
  });

  it("預錄的拒答：不檢查段落", async () => {
    let asked = 0;
    const answer = await recordedAnswer({ question: "q", refusal: true }, "zh-TW", { visible: async () => (asked++, true) });
    expect(answer).toEqual({ kind: "refusal", text: strings("zh-TW").refusal, retrieved: [] });
    expect(asked).toBe(0);
  });

  it("這個語言沒有回答或沒有引用：拒答", async () => {
    const answer = await recordedAnswer({ question: "q", passages: ["p1"], text: { "zh-TW": "沒有引用。" } }, "zh-TW", { visible: async () => true });
    expect(answer.kind).toBe("refusal");
  });
});
