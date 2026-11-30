// 首頁「等你決定」的資料整理（#34；#217 起只讀建議與守則）：以匯入虛構資料後的資料庫，檢查三種身分與換語言。
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clientConfig } from "../../client/load";
import { openDatabase, type Database } from "../../db/database";
import { crewMigrations } from "../db/migrate";
import { DEMO_RAW } from "../demo/load";
import { demoSeed } from "../demo/seed";
import type { DemoFile } from "../demo/types";
import { crewStrings } from "../i18n";
import { workTypeLabel } from "./labels";
import { canReviewOf, readDecisions } from "./today";

const demo = DEMO_RAW as DemoFile;
const lang = clientConfig.client.defaultLanguage;
const other = clientConfig.client.languages.find((l) => l !== lang)!;
const read = (identity: string | null, language = lang) =>
  readDecisions(db, identity, language, canReviewOf(clientConfig.access, identity));

let db: Database;
beforeAll(async () => {
  db = await openDatabase(clientConfig, { migrations: crewMigrations, seed: demoSeed(DEMO_RAW, clientConfig) });
});
afterAll(() => db.close());

describe("canReviewOf：依 client/access.json 的角色", () => {
  it("manager 能驗收，staff、guest 與沒有身分不能", () => {
    expect(canReviewOf(clientConfig.access, "manager")).toBe(true);
    expect(canReviewOf(clientConfig.access, "staff")).toBe(false);
    expect(canReviewOf(clientConfig.access, "guest")).toBe(false);
    expect(canReviewOf(clientConfig.access, null)).toBe(false);
  });
});

describe("readDecisions：匯入虛構資料後（首頁的「等你決定」，#217）", () => {
  it("manager：建議改看重點 1（Sorrel × 貼文與商品介紹，10 次）、等確認的守則 1（Rowan 的 g02）", async () => {
    const d = await read("manager");
    expect(d.suggestions.map((s) => [s.employee.id, s.workTypeId, s.count])).toEqual([["sorrel", "content", 10]]);
    expect(d.guidelines.map((g) => [g.id, g.employee.id, g.workTypeId])).toEqual([["g02", "rowan", "support"]]);
  });

  it("staff、guest 與沒有身分：不能決定，都是空的（不計算）", async () => {
    for (const identity of ["staff", "guest", null]) expect(await read(identity)).toEqual({ suggestions: [], guidelines: [] });
  });

  it("守則的文字與員工說明依目前語言顯示；找不到時用資料庫的原文", async () => {
    const g02 = demo.guidelines.find((g) => g.id === "g02")!;
    const rowan = demo.employees.find((e) => e.id === "rowan")!;
    for (const language of [lang, other]) {
      const g = (await read("manager", language)).guidelines[0];
      expect(g.text).toBe(g02.text[language]);
      expect(g.employee).toEqual({ id: "rowan", displayName: "Rowan", roleNote: rowan.roleNote[language] });
    }
    expect((await read("manager", "xx")).guidelines[0].text).toBe(g02.text[lang]);
  });
});

describe("crew 共用的文字", () => {
  it("「虛構資料」標示只在外框（#182）：crew 的 common 沒有自己的一份", () => {
    for (const language of clientConfig.client.languages) {
      expect(crewStrings("common", language)).not.toHaveProperty("fictionalData");
    }
  });

  it("工作類型名稱來自 common；沒有的鍵顯示 id 本身", () => {
    expect(workTypeLabel("knowledge", "zh-TW")).toBe("知識庫整理");
    expect(workTypeLabel("dev", "en")).toBe("Site and tool changes");
    expect(workTypeLabel("design", "en")).toBe("design");
  });
});
