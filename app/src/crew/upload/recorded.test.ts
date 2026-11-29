// 上傳的示意版（#207 PR 2）：client/crew/sample-upload.json 的形狀（名稱與關係的端點對得上、出處段落存在），
// 以及預錄的回覆經過 parseExtraction()、parseConflicts() 後不捨棄任何項目。整個流程（寫入待審、直接收錄、比對）在
// app/tests/crew/sample-upload.test.ts。
import { describe, expect, it } from "vitest";
import { clientConfig } from "../../client/load";
import { parseConflicts } from "../../conflicts/output";
import { dataset } from "../../dataset/load";
import { parseExtraction } from "../../extraction/output";
import { collect } from "../../extraction/run";
import { chunk } from "../../upload/chunk";
import { isSample, RECORDED_SAMPLE, recordedConflicts, recordedExtraction, recordedTransport } from "./recorded";

const { client, knowledgeModel } = clientConfig;
const sample = RECORDED_SAMPLE!;
const passages = sample === null ? [] : chunk(sample.document.text, client.upload.passageMaxChars);
const existingPassages = new Map(Object.values(dataset.documents).flatMap((d) => d.passages.map((p) => [p.id, { ...p, documentId: d.id }] as const)));

describe("client/crew/sample-upload.json", () => {
  it("存在，範例文件的語言是客戶的語言之一，切段後在批數上限內", () => {
    expect(RECORDED_SAMPLE).not.toBeNull();
    expect(client.languages).toContain(sample.document.language);
    expect(sample.document.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(passages.length).toBeGreaterThan(1);
  });

  it("實體：key 不重複、類型存在、每種語言都有名稱，出處的引文在範例文件的段落中", () => {
    const types = new Set(knowledgeModel.entityTypes.map((t) => t.id));
    const keys = sample.entities.map((e) => e.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const e of sample.entities) {
      expect(types.has(e.type), e.key).toBe(true);
      for (const language of client.languages) expect(e.names[language]?.trim(), `${e.key}／${language}`).toBeTruthy();
      expect(e.quotes.length, e.key).toBeGreaterThan(0);
      for (const q of e.quotes) expect(passages.some((p) => p.includes(q)), `${e.key}：${q}`).toBe(true);
    }
  });

  it("關係：端點是範例的實體、類型符合 from／to，出處的引文在段落中，而且兩端的實體也出現在那一段", () => {
    const byKey = new Map(sample.entities.map((e) => [e.key, e]));
    for (const r of sample.relations) {
      const label = `${r.from} ${r.type} ${r.to}`;
      const definition = knowledgeModel.relationTypes.find((t) => t.id === r.type);
      const from = byKey.get(r.from);
      const to = byKey.get(r.to);
      expect(definition, label).toBeDefined();
      expect(from && definition!.from.includes(from.type), label).toBe(true);
      expect(to && definition!.to.includes(to.type), label).toBe(true);
      for (const q of r.quotes) {
        const at = passages.filter((p) => p.includes(q));
        expect(at.length, `${label}：${q}`).toBeGreaterThan(0);
        for (const p of at) for (const end of [from!, to!]) expect(end.quotes.some((x) => p.includes(x)), `${label}：${end.key}`).toBe(true);
      }
    }
  });

  it("說法不同：新段落的引文在範例文件中，既有段落存在於資料集且含 existingQuote", () => {
    for (const c of sample.conflicts) {
      expect(passages.some((p) => p.includes(c.quote)), c.quote).toBe(true);
      expect(existingPassages.get(c.existing)?.text, c.existing).toContain(c.existingQuote);
    }
  });
});

describe("預錄的回覆", () => {
  it("每一批（一段一批或整份一批）經 parseExtraction() 不捨棄任何項目；全部批次合起來每個實體與關係都出現", () => {
    const seen = { entities: new Set<string>(), relations: new Set<string>() };
    for (const batch of [passages, ...passages.map((p) => [p])]) {
      const numbering = batch.map((_, i) => `p${i}`);
      const parsed = parseExtraction(recordedExtraction(sample, batch), numbering, knowledgeModel, client.languages);
      expect(parsed.dropped).toEqual({});
      for (const e of parsed.entities) seen.entities.add(e.key);
      for (const r of parsed.relations) seen.relations.add(`${r.from} ${r.type} ${r.to}`);
    }
    expect([...seen.entities].sort()).toEqual(sample.entities.map((e) => e.key).sort());
    expect([...seen.relations].sort()).toEqual(sample.relations.map((r) => `${r.from} ${r.type} ${r.to}`).sort());
  });

  it("說法不同：送出的既有段落中有對應的段落時才列出，經 parseConflicts() 保留假設與證據", () => {
    const news = passages.map((content, i) => ({ id: `new-${i}`, content }));
    const existing = sample.conflicts.map((c) => ({ id: c.existing, documentId: existingPassages.get(c.existing)!.documentId, content: existingPassages.get(c.existing)!.text }));
    const parsed = parseConflicts(recordedConflicts(sample, passages, existing.map((e) => e.content)), news, existing, "new-doc");
    expect(parsed.dropped).toEqual({});
    expect(parsed.fallback).toEqual({});
    expect(parsed.conflicts.map((c) => c.oldPassage)).toEqual(sample.conflicts.map((c) => c.existing));
    expect(JSON.parse(recordedConflicts(sample, passages, []))).toEqual({ conflicts: [] });
  });

  it("transport：依 prompt 回覆萃取或比對，不送出請求；跳脫的字元還原後比對", async () => {
    const transport = recordedTransport(sample);
    const message = `<passages>\n${passages.map((p, i) => `<passage number="${i + 1}">\n${p.replace(/&/g, "&amp;")}\n</passage>`).join("\n")}\n</passages>`;
    const result = await collect(transport.send({ model: client.model, system: "", messages: [{ role: "user", content: message }] }));
    expect(result).toEqual({ text: recordedExtraction(sample, passages) });
    const conflict = `<new_document title="t">\n<passage number="1">\n${passages.at(-1)}\n</passage>\n</new_document>\n\n<existing_passages>\n</existing_passages>`;
    expect(await collect(transport.send({ model: client.model, system: "", messages: [{ role: "user", content: conflict }] }))).toEqual({ text: '{"conflicts":[]}' });
  });

  it("isSample：與上傳頁相同的切段才是範例文件", () => {
    expect(isSample(sample, passages, client.upload.passageMaxChars)).toBe(true);
    expect(isSample(sample, passages.slice(1), client.upload.passageMaxChars)).toBe(false);
    expect(isSample(sample, ["其他文件"], client.upload.passageMaxChars)).toBe(false);
    expect(isSample(null, passages, client.upload.passageMaxChars)).toBe(false);
  });
});
