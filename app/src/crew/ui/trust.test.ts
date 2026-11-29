// 「員工」「信任」的資料整理（#37）：以匯入虛構資料後的資料庫，檢查三種身分的結果、同意改看重點與收回的寫入。
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fill } from "../../client/i18n";
import { clientConfig } from "../../client/load";
import { openDatabase, type Database } from "../../db/database";
import { crewMigrations } from "../db/migrate";
import { createReview, getAssignmentWorks, getTrustInputs } from "../db/store";
import { DEMO_RAW } from "../demo/load";
import { demoSeed } from "../demo/seed";
import type { DemoFile } from "../demo/types";
import { crewStrings } from "../i18n";
import { relaxSuggestion } from "../trust/rules";
import { DEMO_PARAMS } from "../trust/demo-params";
import { workTypeLabel } from "./labels";
import { canReviewOf } from "./today";
import type { LevelDecision, Review } from "../trust/types";
import { agreeRelax, decidedSpotChecks, isSameDay, readTrust, revokeRelax, shortDate, type Trust, type TrustRow } from "./trust";

const demo = DEMO_RAW as DemoFile;
const lang = clientConfig.client.defaultLanguage;
const other = clientConfig.client.languages.find((l) => l !== lang)!;

const open = () => openDatabase(clientConfig, { migrations: crewMigrations, seed: demoSeed(DEMO_RAW, clientConfig) });
const read = (db: Database, identity: string | null, language = lang) =>
  readTrust(db, identity, language, canReviewOf(clientConfig.access, identity));
const pairs = (t: Trust) => t.rows.map((r) => [r.employee.id, r.workTypeId]);
const row = (t: Trust, employeeId: string, workTypeId: string): TrustRow => {
  const found = t.rows.find((r) => r.employee.id === employeeId && r.workTypeId === workTypeId);
  if (!found) throw new Error(`沒有 ${employeeId} × ${workTypeId}`);
  return found;
};
const count = (dots: string[], dot: string) => dots.filter((d) => d === dot).length;

// 每個測試開自己的資料庫（套用全部 migration 並匯入虛構資料），接近 Vitest 預設的 5 秒（seed.test.ts 的 DB_TIMEOUT，PR #47）
const DB_TIMEOUT = 20_000;

let db: Database;
beforeAll(async () => {
  db = await open();
});
afterAll(() => db.close());

describe("readTrust：匯入虛構資料後", () => {
  it("manager：四個組合，依員工再依工作類型排序", async () => {
    const trust = await read(db, "manager");
    expect(trust.canReview).toBe(true);
    expect(pairs(trust)).toEqual([["juniper", "dev"], ["linden", "knowledge"], ["rowan", "support"], ["sorrel", "content"]]);
  });

  // #134 加了 k15-1（不一樣的做法），其他退回從 1 個變 2 個
  it("manager：Linden × 知識庫整理是看重點，最近 10 次有 2 個其他退回、沒有做錯了，沒有建議", async () => {
    const r = row(await read(db, "manager"), "linden", "knowledge");
    expect(r.level).toBe("light");
    expect(r.dots).toHaveLength(DEMO_PARAMS.dots);
    expect(count(r.dots, "neutral")).toBe(2);
    expect(count(r.dots, "wrong")).toBe(0);
    expect(r.lastReset).toBeNull();
    expect(r.suggestion).toBeNull();
  });

  it("manager：Rowan × 客戶回覆是逐項看，看重點期間做錯了改回，lastReset 是 s12-1 的時間、沒有建議", async () => {
    const r = row(await read(db, "manager"), "rowan", "support");
    expect(r.level).toBe("item");
    expect(count(r.dots, "wrong")).toBe(1);
    const { reviews } = await getTrustInputs(db, "manager", "rowan", "support");
    expect(r.lastReset).toBe(reviews.find((x) => x.id === "s12-1")!.decidedAt);
    expect(r.suggestion).toBeNull();
  });

  it("manager：Sorrel × 貼文與商品介紹是逐項看且有建議，依據是最近 10 次、basisReviewId 是其中最新一筆", async () => {
    const r = row(await read(db, "manager"), "sorrel", "content");
    expect(r.level).toBe("item");
    expect(r.reviewCount).toBeGreaterThanOrEqual(10);
    const { reviews, decisions } = await getTrustInputs(db, "manager", "sorrel", "content");
    const basis = relaxSuggestion(reviews, decisions, DEMO_PARAMS)!.basis;
    expect(r.suggestion).toEqual({ count: 10, basisReviewId: basis.at(-1)!.id, basisReviewIds: basis.map((b) => b.id) });
    expect(r.suggestion!.basisReviewId).toBe(reviews.at(-1)!.id);
  });

  it("manager：Juniper × 網站與工具開發是逐項看、沒有建議（收回後還沒有驗收）", async () => {
    const r = row(await read(db, "manager"), "juniper", "dev");
    expect(r.level).toBe("item");
    expect(r.suggestion).toBeNull();
    // #161 加了 j12～j15
    expect(r.reviewCount).toBe(15);
    expect(r.dots.length).toBe(DEMO_PARAMS.dots);
  });

  it("staff：只看到青翼專案的組合（Rowan × 客戶回覆、Sorrel × 貼文與商品介紹），沒有建議", async () => {
    const trust = await read(db, "staff");
    expect(trust.canReview).toBe(false);
    expect(pairs(trust)).toEqual([["rowan", "support"], ["sorrel", "content"]]);
    expect(trust.rows.every((r) => r.suggestion === null)).toBe(true);
  });

  it("guest 與沒有身分：沒有組合，不拋錯", async () => {
    expect((await read(db, "guest")).rows).toEqual([]);
    expect(await read(db, null)).toEqual({ canReview: false, employees: [], rows: [] });
  });

  it("員工說明依目前語言；找不到時顯示資料庫的原文", async () => {
    const sorrel = demo.employees.find((e) => e.id === "sorrel")!;
    for (const language of [lang, other]) {
      expect(row(await read(db, "manager", language), "sorrel", "content").employee).toEqual({
        id: "sorrel",
        displayName: "Sorrel",
        roleNote: sorrel.roleNote[language],
      });
    }
    expect(row(await read(db, "manager", "xx"), "sorrel", "content").employee.roleNote).toBe(sorrel.roleNote[lang]);
  });
});

describe("同意改看重點與收回（每個測試用自己的資料庫）", { timeout: DB_TIMEOUT }, () => {
  it("manager 同意改看重點：Sorrel × 貼文與商品介紹變為看重點、建議消失，basis_review_id 是依據中最新一筆", async () => {
    const own = await open();
    try {
      const before = row(await read(own, "manager"), "sorrel", "content");
      await agreeRelax(own, "manager", { ...before, suggestion: before.suggestion! });
      const after = row(await read(own, "manager"), "sorrel", "content");
      expect(after.level).toBe("light");
      expect(after.suggestion).toBeNull();
      const stored = await own.withIdentity("manager", async (tx) =>
        (await tx.query<{ basis: string }>(
          "SELECT basis_review_id AS basis FROM crew.level_decisions WHERE employee_id = 'sorrel' AND work_type_id = 'content'",
        )).rows,
      );
      expect(stored).toEqual([{ basis: before.suggestion!.basisReviewId }]);
    } finally {
      await own.close();
    }
  });

  it("manager 收回：Linden × 知識庫整理變回逐項看", async () => {
    const own = await open();
    try {
      await revokeRelax(own, "manager", row(await read(own, "manager"), "linden", "knowledge"));
      const after = row(await read(own, "manager"), "linden", "knowledge");
      expect(after.level).toBe("item");
      expect(after.lastReset).toBeNull();
      expect(after.suggestion).toBeNull();
    } finally {
      await own.close();
    }
  });

  it("staff 與 guest 不能寫入，讀回不變", async () => {
    const own = await open();
    try {
      const manager = await read(own, "manager");
      const docs = row(manager, "sorrel", "content");
      const ui = row(manager, "linden", "knowledge");
      for (const identity of ["staff", "guest"]) {
        await expect(agreeRelax(own, identity, { ...docs, suggestion: docs.suggestion! })).rejects.toThrow();
        await expect(revokeRelax(own, identity, ui)).rejects.toThrow();
      }
      expect(await read(own, "manager")).toEqual(manager);
    } finally {
      await own.close();
    }
  });

  it("看重點期間做錯了：Linden × 知識庫整理改回逐項看，lastReset 是該次驗收的時間", async () => {
    const own = await open();
    try {
      const work = (await getAssignmentWorks(own, "manager", "k13")).at(-1)!;
      expect(work.review).toBeNull();
      expect(row(await read(own, "manager"), "linden", "knowledge").level).toBe("light");
      await createReview(own, "manager", { workId: work.id, verdict: "returned", reason: "wrong" });
      const after = row(await read(own, "manager"), "linden", "knowledge");
      const { reviews } = await getTrustInputs(own, "manager", "linden", "knowledge");
      expect(after.level).toBe("item");
      expect(after.dots.at(-1)).toBe("wrong");
      expect(after.lastReset).toBe(reviews.at(-1)!.decidedAt);
    } finally {
      await own.close();
    }
  });
});

describe("圓點、審查方式與抽查：匯入虛構資料後（#205：時間軸與說明拿掉，員工卡的圓點與一句目前狀態用這些）", () => {
  const spotCells = (r: TrustRow) => r.dots.flatMap((d, i) => (r.dotSpots[i] ? [[i, d]] : []));

  // #134 加了 s16-1；#161 在同意與做錯了之間加了 s17～s20（做錯了的 s12-1 是抽查）
  it("Rowan：10 格，第 7 格是做錯了（抽查）；全部看，最近一次改回是抽查時做錯了", async () => {
    const r = row(await read(db, "manager"), "rowan", "support");
    expect(r.dots).toHaveLength(DEMO_PARAMS.dots);
    expect(r.dots.indexOf("wrong")).toBe(6);
    expect(r.level).toBe("item");
    expect(r.lastReset).not.toBeNull();
    expect(r.lastResetSpot).toBe(true);
  });

  it("Sorrel：10 格、全部看、沒有改回；manager 有建議，staff 沒有", async () => {
    const r = row(await read(db, "manager"), "sorrel", "content");
    expect(r.dots).toHaveLength(10);
    expect([r.level, r.lastReset]).toEqual(["item", null]);
    expect(r.suggestion).not.toBeNull();
    expect(row(await read(db, "staff"), "sorrel", "content").suggestion).toBeNull();
  });

  it("Linden：只看標記處中，下一件是抽查（k17）", async () => {
    const r = row(await read(db, "manager"), "linden", "knowledge");
    expect(r.level).toBe("light");
    expect(r.nextSpot).toBe(true);
  });

  it("Juniper：10 格、收回後是全部看，沒有建議（要重新累積）", async () => {
    const r = row(await read(db, "manager"), "juniper", "dev");
    expect(r.dots).toHaveLength(DEMO_PARAMS.dots);
    expect([r.level, r.suggestion, r.nextSpot]).toEqual(["item", null, false]);
  });

  // 抽查（#166，crew ADR 0008 第 9 點）：s12-1（抽查時做錯了）、j15-1（抽查通過）；Linden 的 k17 抽查還沒驗收
  it("抽查記號與統計：Rowan 做錯了那格、Juniper 的 j15 那格是抽查；Linden 沒有已驗收的抽查；Sorrel 沒有抽查", async () => {
    const t = await read(db, "manager");
    const rowan = row(t, "rowan", "support");
    expect(spotCells(rowan)).toEqual([[6, "wrong"]]);
    expect(rowan.spotChecks).toEqual({ total: 1, accepted: 0, wrong: 1, other: 0 });
    const juniper = row(t, "juniper", "dev");
    expect(spotCells(juniper)).toEqual([[9, "ok"]]);
    expect(juniper.spotChecks).toEqual({ total: 1, accepted: 1, wrong: 0, other: 0 });
    const linden = row(t, "linden", "knowledge");
    expect(spotCells(linden)).toEqual([]);
    expect(linden.spotChecks.total).toBe(1);
    expect(decidedSpotChecks(linden.spotChecks)).toBe(0);
    const sorrel = row(t, "sorrel", "content");
    expect(spotCells(sorrel)).toEqual([]);
    expect(decidedSpotChecks(sorrel.spotChecks)).toBe(0);
  });

  // #168（crew ADR 0008 第 15 點）：報表的「錯在沒標記的地方」欄用 misses
  it("事後更正與沒標成重點的錯：Rowan 0／1、Linden 1／1；Juniper、Sorrel 都是 0", async () => {
    const t = await read(db, "manager");
    const misses = (employeeId: string, workTypeId: string) => row(t, employeeId, workTypeId).misses;
    expect(misses("rowan", "support")).toEqual({ corrections: 0, notInPoints: 1 });
    expect(misses("linden", "knowledge")).toEqual({ corrections: 1, notInPoints: 1 });
    expect(misses("juniper", "dev")).toEqual({ corrections: 0, notInPoints: 0 });
    expect(misses("sorrel", "content")).toEqual({ corrections: 0, notInPoints: 0 });
  });

  it("Linden 的 k17（抽查）通過後：最後一格是抽查、已驗收的抽查是通過 1", { timeout: DB_TIMEOUT }, async () => {
    const own = await open();
    try {
      const work = (await getAssignmentWorks(own, "manager", "k17")).at(-1)!;
      await createReview(own, "manager", { workId: work.id, verdict: "accepted" });
      const linden = row(await read(own, "manager"), "linden", "knowledge");
      expect([linden.dots.at(-1), linden.dotSpots.at(-1)]).toEqual(["ok", true]);
      expect(linden.spotChecks).toEqual({ total: 1, accepted: 1, wrong: 0, other: 0 });
      expect(decidedSpotChecks(linden.spotChecks)).toBe(1);
    } finally {
      await own.close();
    }
  });

  it("Sorrel 同意改看重點後是只看標記處、沒有建議；收回後是全部看、沒有建議（要重新累積）", { timeout: DB_TIMEOUT }, async () => {
    const own = await open();
    try {
      const before = row(await read(own, "manager"), "sorrel", "content");
      await agreeRelax(own, "manager", { ...before, suggestion: before.suggestion! });
      const agreed = row(await read(own, "manager"), "sorrel", "content");
      expect([agreed.level, agreed.suggestion]).toEqual(["light", null]);
      await revokeRelax(own, "manager", agreed);
      const revoked = row(await read(own, "manager"), "sorrel", "content");
      expect([revoked.level, revoked.suggestion]).toEqual(["item", null]);
    } finally {
      await own.close();
    }
  });
});

describe("日期", () => {
  it("shortDate 是展示公司時區（Asia/Taipei）的 MM/DD；isSameDay 比對該時區的日期（#153 第 8 點）", () => {
    for (const language of clientConfig.client.languages) expect(shortDate("2026-09-08T23:30:00Z", language)).toBe("09/09");
    expect(shortDate("not a date", lang)).toBe("not a date");
    expect(isSameDay("2026-10-13T02:00:00Z", new Date("2026-10-13T15:59:00Z"))).toBe(true);
    expect(isSameDay("2026-10-13T02:00:00Z", new Date("2026-10-13T16:00:00Z"))).toBe(false);
  });
});

describe("「信任」「員工」的文字", () => {
  it("圖例的四種圓點有不同的文字說明（不只靠顏色；#205 起圖例在員工頁）", () => {
    for (const language of clientConfig.client.languages) {
      const e = crewStrings("employees", language);
      expect(new Set([e.legendOk, e.legendWrong, e.legendNeutral, e.legendSpot]).size).toBe(4);
    }
    expect(crewStrings("employees", "zh-TW").legendNeutral).toContain("其他原因");
  });

  it("兩個畫面的「逐項看／看重點」文字一致", () => {
    for (const language of clientConfig.client.languages) {
      const e = crewStrings("employees", language);
      const t = crewStrings("trust", language);
      expect([e.levelItem, e.levelLight]).toEqual([t.levelItem, t.levelLight]);
      expect(e.levelItem).not.toBe(e.levelLight);
    }
  });
});
