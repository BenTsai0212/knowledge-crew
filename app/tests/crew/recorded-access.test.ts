// 預錄回答的權限（#207）：每個身分 × 每個預設問題，以 readSource()（RLS）判斷看不看得到；
// 看得到全部被引用的段落時是回答，否則是拒答（以 oracle.ts 的預期可見範圍比對），切換身分看得到差別。
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clientConfig } from "../../src/client/load";
import { recordedAnswer, RECORDED_ANSWERS } from "../../src/crew/qa/recorded";
import { dataset } from "../../src/dataset/load";
import { seedDataset } from "../../src/dataset/seed";
import { openDatabase, type Database } from "../../src/db/database";
import { readSource } from "../../src/sources/source";
import { expectedVisible } from "../db/oracle";
import type { Sample } from "../db/sample";

const access = clientConfig.access;
const documents = Object.values(dataset.documents);
const sample: Sample = {
  docs: documents.map((d) => ({ id: d.id, level: d.visibility, project: d.project ?? null })),
  passages: documents.flatMap((d) =>
    d.passages.map((p) => ({ id: p.id, doc: d.id, level: p.visibility ?? d.visibility, project: p.project ?? d.project ?? null })),
  ),
  entities: dataset.entities.entities.map((e) => ({ id: e.id, sources: e.sources })),
  relations: dataset.relations.relations.map((r) => ({ id: r.id, from: r.from, to: r.to, sources: r.sources })),
};

let db: Database;
beforeAll(async () => {
  db = await openDatabase(clientConfig, { seed: (pg) => seedDataset(pg, clientConfig, dataset) });
});
afterAll(async () => {
  await db.close();
});

describe("recordedAnswer × 身分", { timeout: 30_000 }, () => {
  it("看得到全部被引用的段落才回答，否則拒答", async () => {
    const kinds = new Map<string, Set<string>>();
    for (const role of access.roles) {
      const visible = new Set(expectedVisible(access, sample, role.id).passages);
      for (const recorded of RECORDED_ANSWERS?.answers ?? []) {
        for (const language of clientConfig.client.languages) {
          const answer = await recordedAnswer(recorded, language, { visible: async (id) => (await readSource(db, role.id, id)) !== null });
          const cited = recorded.refusal ? [] : [...recorded.text[language].matchAll(/\[(\d+)\]/g)].map((m) => recorded.passages[Number(m[1]) - 1]);
          const expected = !recorded.refusal && cited.every((id) => visible.has(id)) ? "answer" : "refusal";
          expect(answer.kind, `${role.id}／${recorded.question}／${language}`).toBe(expected);
          (kinds.get(recorded.question) ?? kinds.set(recorded.question, new Set()).get(recorded.question)!).add(answer.kind);
        }
      }
    }
    // 至少一題會因身分不同而變成拒答（切換身分要能看到差別）
    expect([...kinds.values()].some((k) => k.size === 2)).toBe(true);
  });
});
