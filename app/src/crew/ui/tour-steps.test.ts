// 第一次來的導覽（#122）：步驟、看過的紀錄、對話框的位置，以及回流知識庫那一步選到的工作。
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fill } from "../../client/i18n";
import { clientConfig } from "../../client/load";
import { openDatabase, type Database } from "../../db/database";
import { crewMigrations } from "../db/migrate";
import { DEMO_RAW } from "../demo/load";
import { demoSeed } from "../demo/seed";
import { crewStrings } from "../i18n";
import { readReviewPanel } from "./review";
import {
  dialogPlace,
  inView,
  phoneTargetTop,
  PHONE_GAP,
  pickTarget,
  PRIMARY_WAIT_MS,
  readTourFlowback,
  readTourSeen,
  scrollBlock,
  TOUR_STEPS,
  TOUR_STORAGE_KEY,
  writeTourSeen,
  type SeenStorage,
} from "./tour-steps";

const lang = clientConfig.client.defaultLanguage;
const DB_TIMEOUT = 20_000;

describe("TOUR_STEPS", () => {
  it("5 步：今天的工作 → 驗收 → 退回 → 審查方式 → 收進知識庫（#220）", () => {
    expect(TOUR_STEPS.map((s) => s.id)).toEqual(["today", "review", "return", "trust", "flowback"]);
    expect(TOUR_STEPS.map((s) => s.go.kind)).toEqual(["home", "crew", "crew", "crew", "flowback"]);
  });

  it("守則、抽查、補記錯誤三步不在導覽中，文字也已移除（#220）", () => {
    for (const id of ["guidelines", "spot", "correction"]) expect(TOUR_STEPS.map((s) => s.id)).not.toContain(id);
    for (const language of clientConfig.client.languages) {
      const keys = Object.keys(crewStrings("tour", language));
      for (const gone of ["guidelinesTitle", "guidelinesBody", "spotTitle", "spotBody", "correctionTitle", "correctionBody", "escHint", "dialogLabel"]) expect(keys, language).not.toContain(gone);
    }
  });

  it("驗收與退回的步驟打開 demo 的 s14（#202：手機進到「工作」不自動打開）", () => {
    for (const id of ["review", "return"]) expect(TOUR_STEPS.find((s) => s.id === id)!.go).toEqual({ kind: "crew", target: { section: "works", assignmentId: "s14" } });
  });

  // #217：首頁的入口是頁首的「第一次來？看導覽」，不寫步數（原本的入口小卡寫步數，#171）
  it("5 步；首頁入口按鈕的文字不寫步數", () => {
    expect(TOUR_STEPS).toHaveLength(5);
    for (const language of clientConfig.client.languages) expect(crewStrings("tour", language).homeButton, language).not.toMatch(/\d|Five/);
  });

  it("審查方式一步切到「員工」（#191：原本的「信任」子頁移到員工卡內），標出第一個審查方式的列", () => {
    const step = TOUR_STEPS.find((s) => s.id === "trust")!;
    expect(step.go).toEqual({ kind: "crew", target: { section: "employees" } });
    expect(step.targets).toEqual([".crew-employees__work", ".crew-employees"]);
  });

  it("每一步都有標題、說明與至少一個目標，文字在每種語言都有", () => {
    for (const step of TOUR_STEPS) {
      expect(step.targets.length, step.id).toBeGreaterThan(0);
      for (const language of clientConfig.client.languages) {
        const t = crewStrings("tour", language);
        expect(t[step.title], `${step.id}.${language}`).not.toBe("");
        expect(t[step.body], `${step.id}.${language}`).not.toBe("");
      }
    }
  });

  // #220：每步一句話，中文不含標點與空白 30 字內；英文 20 個字內
  it("中文每步的說明不含標點與空白 30 字內，英文 20 個字內", () => {
    const zh = crewStrings("tour", "zh-TW");
    const en = crewStrings("tour", "en");
    for (const step of TOUR_STEPS) {
      expect(zh[step.body].replace(/[\p{P}\p{S}\s]/gu, "").length, step.id).toBeLessThanOrEqual(30);
      expect(en[step.body].split(/\s+/).filter(Boolean).length, step.id).toBeLessThanOrEqual(20);
    }
  });

  it("進度畫面上寫「N / 5」，輔助技術讀「導覽，第 N 步，共 5 步」（#220）", () => {
    const zh = crewStrings("tour", "zh-TW");
    expect(fill(zh.progress, { current: 2, total: TOUR_STEPS.length }, "zh-TW")).toBe("2 / 5");
    expect(fill(zh.progressLabel, { current: 2, total: TOUR_STEPS.length }, "zh-TW")).toBe("導覽，第 2 步，共 5 步");
  });
});

describe("pickTarget", () => {
  const has = (...present: string[]) => (selector: string) => present.includes(selector);

  it("先只找第一個目標，過了 PRIMARY_WAIT_MS 才用退路", () => {
    expect(pickTarget([".a", ".b"], has(".a", ".b"), 0)).toBe(".a");
    expect(pickTarget([".a", ".b"], has(".b"), 0)).toBeNull();
    expect(pickTarget([".a", ".b"], has(".b"), PRIMARY_WAIT_MS)).toBe(".b");
    expect(pickTarget([".a", ".b"], has(), PRIMARY_WAIT_MS)).toBeNull();
  });
});

describe("看過的紀錄", () => {
  const memory = (): SeenStorage & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
  };
  const throwing: SeenStorage = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
  };

  it("沒寫過是沒看過；寫入後是看過", () => {
    const storage = memory();
    expect(readTourSeen(() => storage)).toBe(false);
    writeTourSeen(() => storage);
    expect(storage.data.get(TOUR_STORAGE_KEY)).toBe("1");
    expect(readTourSeen(() => storage)).toBe(true);
  });

  it("讀寫拋錯或沒有 localStorage 時當成沒看過，不拋錯", () => {
    expect(readTourSeen(() => throwing)).toBe(false);
    expect(() => writeTourSeen(() => throwing)).not.toThrow();
    expect(readTourSeen(() => null)).toBe(false);
    expect(() => writeTourSeen(() => null)).not.toThrow();
    expect(
      readTourSeen(() => {
        throw new Error("SecurityError");
      }),
    ).toBe(false);
  });
});

describe("對話框的位置與捲動", () => {
  it("目標在下半部時放上方，其他（含沒有目標）放下方", () => {
    expect(dialogPlace({ top: 600, height: 100 }, 800)).toBe("top");
    expect(dialogPlace({ top: 100, height: 100 }, 800)).toBe("bottom");
    expect(dialogPlace(null, 800)).toBe("bottom");
  });

  it("比畫面高六成的目標對齊上緣，其他置中；整個在畫面上時不必捲動", () => {
    expect(scrollBlock({ top: 0, height: 700 }, 800)).toBe("start");
    expect(scrollBlock({ top: 0, height: 200 }, 800)).toBe("center");
    expect(inView({ top: 10, height: 200 }, 800)).toBe(true);
    expect(inView({ top: 700, height: 200 }, 800)).toBe(false);
    expect(inView({ top: -5, height: 200 }, 800)).toBe(false);
  });
});

describe("phoneTargetTop：手機的目標捲到對話框上方（#131）", () => {
  // 頂端列到 91、底部分頁列從 772 開始、對話框高 191：可用空間是 103～557（454px）
  const frame = { top: 91, bottom: 772 };
  const space = { top: 91 + PHONE_GAP, bottom: 772 - PHONE_GAP - 191 - PHONE_GAP };

  it("放得下時在對話框上方的空間置中，整個不被對話框蓋住", () => {
    const top = phoneTargetTop(300, frame, 191);
    expect(top).toBe(space.top + Math.floor((space.bottom - space.top - 300) / 2));
    expect(top).toBeGreaterThanOrEqual(space.top);
    expect(top + 300).toBeLessThanOrEqual(space.bottom);
  });

  it("比空間高時對齊空間的上緣：上緣不被頂端列蓋住，空間內全是目標", () => {
    expect(phoneTargetTop(486, frame, 191)).toBe(space.top);
    expect(phoneTargetTop(space.bottom - space.top, frame, 191)).toBe(space.top);
  });

  it("沒有頂端列與分頁列時以整個畫面計算", () => {
    expect(phoneTargetTop(100, { top: 0, bottom: 800 }, 200)).toBe(PHONE_GAP + Math.floor((800 - 3 * PHONE_GAP - 200 - 100) / 2));
  });
});

describe.skipIf(DEMO_RAW === null)("readTourFlowback：匯入虛構資料後", () => {
  let db: Database;
  beforeAll(async () => {
    db = await openDatabase(clientConfig, { migrations: crewMigrations, seed: demoSeed(DEMO_RAW, clientConfig) });
  }, DB_TIMEOUT);
  afterAll(() => db.close());

  const reviewer = clientConfig.access.roles.find((r) => r.canReview)!.id;

  it("能驗收的身分：最新一件已回流的知識庫工作（最新一輪通過；#202 起不經清單）", async () => {
    const id = await readTourFlowback(db, reviewer);
    expect(id).not.toBeNull();
    const p = (await readReviewPanel(db, reviewer, lang, id!, true))!;
    expect(p.item.verdict).toBe("accepted");
    expect(p.item.workTypeId).toBe("knowledge");
    expect(p.knowledgePassage).not.toBeNull();
  }, DB_TIMEOUT);
});
