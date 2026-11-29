// 範例文件走完整流程（#207 PR 2）：主管上傳 client/crew/sample-upload.json 的範例文件，以預錄的 transport 萃取與比對，
// 照常經過同一份文件中的去重、直接收錄（review.mode 為 seams 時）與說法不同的比對；不呼叫 /api/*（transport 不送出請求）。
import { describe, expect, it } from "vitest";
import { clientConfig } from "../../src/client/load";
import { planConflicts, runConflicts, shouldDetectConflicts } from "../../src/conflicts/run";
import { readConflicts } from "../../src/conflicts/store";
import { RECORDED_SAMPLE, recordedTransport } from "../../src/crew/upload/recorded";
import { dataset } from "../../src/dataset/load";
import { seedDataset } from "../../src/dataset/seed";
import { openDatabase } from "../../src/db/database";
import { planExtraction, runExtraction } from "../../src/extraction/run";
import { readReview } from "../../src/extraction/store";
import { readGraph } from "../../src/graph/read";
import { openRetriever } from "../../src/retrieval/retrieve";
import { chunk } from "../../src/upload/chunk";
import { uploadDocument } from "../../src/upload/write";

const { client } = clientConfig;
const sample = RECORDED_SAMPLE!;
const uploader = clientConfig.access.roles.find((r) => r.canUpload && r.canReview)!.id;

describe("範例文件：上傳 → 萃取 → 待審 → 比對", { timeout: 30_000 }, () => {
  it.skipIf(RECORDED_SAMPLE === null)("以預錄的結果萃取：每批成功；接縫留在待審，其他直接收錄進圖譜；比對找到預錄的說法不同", async () => {
    const db = await openDatabase(clientConfig, { seed: (pg) => seedDataset(pg, clientConfig, dataset) });
    const { title, language, date, text } = sample.document;
    const passages = chunk(text, client.upload.passageMaxChars);
    const upload = await uploadDocument(db, uploader, { title, language, visibility: "internal", project: "longpier", date, passages }, { languages: client.languages });
    const withIds = upload.passageIds.map((id, i) => ({ id, content: passages[i] }));
    const transport = recordedTransport(sample);
    const state = planExtraction(clientConfig, { documentId: upload.documentId, uploader, documentLanguage: language, passages: withIds });
    const result = await runExtraction({ db, transport, config: clientConfig }, state);

    expect(result.batches.every((b) => b.status === "done")).toBe(true);
    expect(result.batches.reduce((n, b) => n + b.dropped, 0)).toBe(0);
    // 同一份文件中的去重：每個實體只寫入一筆
    expect(result.batches.reduce((n, b) => n + b.entities, 0)).toBe(sample.entities.length);

    const doc = (await readReview(db, uploader)).find((d) => d.id === upload.documentId);
    expect(doc).toBeDefined();
    const names = (status: string) => doc!.entities.filter((e) => e.status === status).map((e) => e.names[language]);
    if (client.review.mode === "seams") {
      // 兩位林志明（合併候選 2 個以上）是接縫、留在待審；只有一個候選或新的人直接收錄
      expect(names("pending")).toEqual(["林志明"]);
      expect(doc!.relations.filter((r) => r.status === "pending").length).toBeGreaterThan(0);
      const graph = await readGraph(db, uploader);
      expect(graph.entities.map((e) => e.names[language])).toContain("陳柏翰");
    } else {
      expect(names("pending").length).toBe(sample.entities.length);
    }

    expect(shouldDetectConflicts(clientConfig, result)).toBe(client.conflicts.enabled);
    const planned = await planConflicts(
      { retriever: openRetriever(db, client.retrieval), config: clientConfig },
      { documentId: upload.documentId, uploader, documentLanguage: language, document: { title, date }, passages: withIds },
    );
    const conflicts = await runConflicts({ db, transport, config: clientConfig }, planned);
    expect(conflicts.status).toBe("done");
    const found = (await readConflicts(db, uploader)).map((c) => c.oldPassage.id);
    for (const c of sample.conflicts) expect(found).toContain(c.existing);
    await db.close();
  });
});
