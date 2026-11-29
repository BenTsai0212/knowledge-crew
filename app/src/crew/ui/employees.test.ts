// 「員工」的資料整理（#37）：以匯入虛構資料後的資料庫，檢查三種身分看到的員工與每類工作的層級、驗收次數。
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clientConfig } from "../../client/load";
import { openDatabase, type Database } from "../../db/database";
import { crewMigrations } from "../db/migrate";
import { getTrustInputs } from "../db/store";
import { DEMO_RAW } from "../demo/load";
import { demoSeed } from "../demo/seed";
import type { DemoFile } from "../demo/types";
import { closedSummary, guidelineSummary } from "./EmployeeGuidelines";
import { groupEmployees, readEmployees, type EmployeeGuideline } from "./employees";

const lang = clientConfig.client.defaultLanguage;
const shape = (list: Awaited<ReturnType<typeof readEmployees>>) =>
  list.map((e) => [e.id, e.workTypes.map((w) => [w.workTypeId, w.level])]);
const reviewCount = async (identity: string, employeeId: string, workTypeId: string) =>
  (await getTrustInputs(db, identity, employeeId, workTypeId)).reviews.length;

// 員工本身沒有專案（guest 以外都看得到），工作類型只列出看得到交辦的組合（groupEmployees）
const STAFF_EMPLOYEES = [
  ["juniper", []],
  ["linden", []],
  ["rowan", ["support"]],
  ["sorrel", ["content"]],
];

const demo = (id: string) => (DEMO_RAW as DemoFile).guidelines!.find((g) => g.id === id)!;

let db: Database;
beforeAll(async () => {
  db = await openDatabase(clientConfig, { migrations: crewMigrations, seed: demoSeed(DEMO_RAW, clientConfig) });
});
afterAll(() => db.close());

describe("readEmployees：匯入虛構資料後", () => {
  it("manager：四位員工各一類工作（Linden 看重點、其他逐項看），附名稱、說明與最近 10 次圓點", async () => {
    const list = await readEmployees(db, "manager", lang);
    expect(shape(list)).toEqual([
      ["juniper", [["dev", "item"]]],
      ["linden", [["knowledge", "light"]]],
      ["rowan", [["support", "item"]]],
      ["sorrel", [["content", "item"]]],
    ]);
    expect(list.map((e) => e.displayName)).toEqual(["Juniper", "Linden", "Rowan", "Sorrel"]);
    expect(list.every((e) => e.roleNote)).toBe(true);
    expect(list.map((e) => e.workTypes[0].dots.length)).toEqual([10, 10, 10, 10]);
    expect(list.every((e) => e.workTypes[0].dotSpots!.length === e.workTypes[0].dots.length)).toBe(true);
  });

  it("staff：只有青翼專案的 Rowan × 客戶回覆、Sorrel × 貼文與商品介紹；長堤專案的 Linden、Juniper 沒有看得到的工作", async () => {
    const list = await readEmployees(db, "staff", lang);
    expect(list.map((e) => [e.id, e.workTypes.map((w) => w.workTypeId)])).toEqual(STAFF_EMPLOYEES);
    const rowan = list.find((e) => e.id === "rowan")!;
    expect(rowan.workTypes[0].dots).toHaveLength(Math.min(10, await reviewCount("staff", "rowan", "support")));
    expect(list.flatMap((e) => e.workTypes.map((w) => w.workTypeId))).toEqual(["support", "content"]);
  });

  it("guest（看得到員工、看不到交辦）與沒有身分：空的，不拋錯", async () => {
    expect(await readEmployees(db, "guest", lang)).toEqual([]);
    expect(await readEmployees(db, null, lang)).toEqual([]);
  });
});

describe("readEmployees：員工卡的圓點與一句目前狀態（#205）", () => {
  const day = (iso: string | null) => iso?.slice(5, 10);

  it("manager：Sorrel 有建議、Linden 只看標記處且下一件抽查、Rowan 抽查時做錯了、Juniper 你改回全部看", async () => {
    const list = await readEmployees(db, "manager", lang, true);
    const work = (id: string) => list.find((e) => e.id === id)!.workTypes[0];
    // 抽查的圓點：Rowan 做錯了的 s12 是抽查；Juniper 最後一次是抽查
    expect(work("rowan").dots.filter((d, i) => d === "wrong" && work("rowan").dotSpots![i])).toHaveLength(1);
    expect(work("juniper").dotSpots!.filter(Boolean)).toHaveLength(1);

    const sorrel = work("sorrel").status;
    expect(sorrel).toMatchObject({ kind: "suggestion", basis: { count: 10 } });
    expect(sorrel?.kind === "suggestion" && [day(sorrel.basis.from), day(sorrel.basis.to)]).toEqual(["09-09", "10-27"]);
    expect(work("sorrel").suggestion?.count).toBe(10);

    const linden = work("linden").status;
    expect(linden).toMatchObject({ kind: "light", nextSpot: true, basis: { count: 10 } });
    expect(linden?.kind === "light" && day(linden.agreedAt)).toBe("10-13");
    expect(linden?.kind === "light" && linden.effectiveAt).not.toBeNull();

    const rowan = work("rowan").status;
    expect(rowan).toMatchObject({ kind: "reset", spot: true, title: (DEMO_RAW as DemoFile).assignments.find((a) => a.id === "s12")!.title[lang] });
    expect(rowan?.kind === "reset" && day(rowan.at)).toBe("10-15");

    const juniper = work("juniper").status;
    expect(juniper).toMatchObject({ kind: "revoke", at: "2026-11-10T02:00:00.000Z" });
    expect(juniper?.kind === "revoke" && day(juniper.since)).toBe("10-22");
  });

  it("不能驗收時沒有建議：Sorrel 沒有目前狀態", async () => {
    const list = await readEmployees(db, "manager", lang, false);
    const sorrel = list.find((e) => e.id === "sorrel")!.workTypes[0];
    expect(sorrel.suggestion).toBeNull();
    expect(sorrel.status).toBeNull();
  });
});

describe("groupEmployees", () => {
  const fern = { id: "fern", displayName: "Fern", roleNote: null };
  const basil = { id: "basil", displayName: "Basil", roleNote: null };
  const docs = {
    employee: basil,
    workTypeId: "docs",
    dots: ["ok" as const],
    dotCorrections: [null],
    dotSpots: [false],
    level: "item" as const,
    reviewCount: 1,
    lastReset: null,
    lastResetSpot: false,
    nextSpot: false,
    suggestion: null,
    timeline: { cells: [], empty: 0, events: [] },
    note: null,
    spotChecks: { total: 0, accepted: 0, wrong: 0, other: 0 },
    misses: { corrections: 0, notInPoints: 0 },
  };

  it("沒有看得到的組合的員工也列出，workTypes 為空；完全沒有組合時是空的", () => {
    expect(groupEmployees({ employees: [basil, fern], rows: [docs] }, [])).toEqual([
      { ...basil, workTypes: [{ workTypeId: "docs", level: "item", dots: ["ok"], dotCorrections: [null], dotSpots: [false], suggestion: null, status: null }] },
      { ...fern, workTypes: [] },
    ]);
    expect(groupEmployees({ employees: [fern], rows: [] }, [])).toEqual([]);
  });

  it("有建議時，目前狀態是建議（依據的驗收帳本看不到時沒有日期）", () => {
    const suggestion = { count: 10, basisReviewId: "r", basisReviewIds: ["r"] };
    const [{ workTypes }] = groupEmployees({ employees: [basil], rows: [{ ...docs, suggestion }] }, []);
    expect(workTypes[0].suggestion).toEqual(suggestion);
    expect(workTypes[0].status).toEqual({ kind: "suggestion", basis: { count: 10, from: null, to: null } });
  });
});

describe("readEmployees：守則（#145）", () => {
  const ids = (g: { id: string }[]) => g.map((x) => x.id);
  const guidelinesOf = (list: Awaited<ReturnType<typeof readEmployees>>, id: string) => list.find((e) => e.id === id)!.guidelines;

  it("manager：等確認、生效、已收回與不採用分開；文字、來歷的日期之後依照的次數與被標沒做到的次數（#168）", async () => {
    const list = await readEmployees(db, "manager", lang, true);
    const rowan = guidelinesOf(list, "rowan");
    expect([ids(rowan.pending), ids(rowan.active), ids(rowan.closed)]).toEqual([["g02"], ["g01"], []]);
    const g01 = rowan.active[0];
    expect(g01).toMatchObject({ proposerKind: "human", status: "active", revised: false, followed: 14, notDone: 1, sourceAssignmentId: "s05", closedAt: null });
    expect(g01.text).toBe(demo("g01").text[lang]);
    expect(g01.confirmedAt).toBe(g01.proposedAt);
    const g02 = rowan.pending[0];
    expect(g02).toMatchObject({ proposerKind: "employee", confirmedAt: null, followed: 0, notDone: 0, sourceAssignmentId: "s12" });
    // 員工提的守則，來歷是那次退回的日期
    expect(Date.parse(g02.returnedAt)).toBeLessThan(Date.parse(g02.proposedAt));

    const linden = guidelinesOf(list, "linden");
    expect([ids(linden.pending), ids(linden.active), ids(linden.closed)]).toEqual([[], ["g05"], ["g04"]]);
    expect(linden.active[0]).toMatchObject({ revised: true, followed: 9, text: demo("g05").decisions[0].revisedText![lang], proposedText: demo("g05").text[lang] });
    expect(linden.closed[0]).toMatchObject({ status: "revoked", closedAt: "2026-10-20T02:00:00.000Z" });
    expect(guidelinesOf(list, "juniper").closed.map((g) => [g.id, g.status])).toEqual([["g06", "rejected"]]);
    expect(ids(guidelinesOf(list, "sorrel").active)).toEqual(["g03"]);
  });

  it("文字依目前語言", async () => {
    const other = lang === "en" ? "zh-TW" : "en";
    const list = await readEmployees(db, "manager", other, true);
    expect(guidelinesOf(list, "rowan").pending[0].text).toBe(demo("g02").text[other]);
  });

  it("staff：只看得到青翼專案的 Rowan、Sorrel 的守則（可見範圍由資料庫決定）", async () => {
    const list = await readEmployees(db, "staff", lang);
    const all = (id: string) => {
      const g = guidelinesOf(list, id);
      return [...g.pending, ...g.active, ...g.closed].map((x) => x.id);
    };
    expect(["rowan", "sorrel", "linden", "juniper"].map(all)).toEqual([["g02", "g01"], ["g03"], [], []]);
  });
});

describe("guidelineSummary、closedSummary", () => {
  const g = (status: "pending" | "active" | "rejected" | "revoked") => ({ status }) as EmployeeGuideline;

  it("0 的那段不顯示；都沒有時是「還沒有守則」；不能驗收的身分是「等決定」", () => {
    expect(guidelineSummary({ active: [g("active"), g("active")], pending: [g("pending")] }, true, "zh-TW")).toBe("守則 2 條・等你決定 1 條");
    expect(guidelineSummary({ active: [g("active")], pending: [] }, true, "zh-TW")).toBe("守則 1 條");
    expect(guidelineSummary({ active: [], pending: [g("pending")] }, true, "zh-TW")).toBe("等你決定 1 條");
    expect(guidelineSummary({ active: [], pending: [g("pending")] }, false, "zh-TW")).toBe("等決定 1 條");
    expect(guidelineSummary({ active: [], pending: [] }, true, "zh-TW")).toBe("還沒有守則");
    expect(guidelineSummary({ active: [g("active")], pending: [g("pending")] }, true, "en")).toBe("1 guideline · 1 for you to decide on");
  });

  it("已收回與不採用", () => {
    expect(closedSummary([g("revoked"), g("rejected"), g("revoked")], "zh-TW")).toBe("已收回 2 條・不採用 1 條");
    expect(closedSummary([g("rejected")], "zh-TW")).toBe("不採用 1 條");
    expect(closedSummary([g("revoked")], "en")).toBe("1 retired");
  });
});
