// 看板的資料整理（#134；#202 起照 v5 的 10-board.html）：以匯入虛構資料後的資料庫，檢查三種身分的專案進度、狀態與需注意的標記、
// 篩選、看板的排序、件數上限與卡片的狀態。
// demo 的今天固定（2026-11-20），狀態與標記不隨真實日期改變。
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clientConfig } from "../../client/load";
import { openDatabase, type Database } from "../../db/database";
import { crewMigrations } from "../db/migrate";
import { DEMO, DEMO_RAW } from "../demo/load";
import { demoSeed } from "../demo/seed";
import { crewStrings } from "../i18n";
import { WORK_STATUSES } from "../work/status";
import { OverviewView } from "./OverviewView";
import {
  AWAITING_LIMIT,
  boardColumns,
  cardStatus,
  COLUMN_LIMIT,
  columnLimit,
  compareActive,
  DONE_LIMIT,
  filterItems,
  NO_FILTER,
  readOverview,
  summarizeProjects,
  toOverviewItem,
  type Overview,
  type OverviewItem,
  type OverviewRow,
} from "./overview";
import { readReviewPanel, readWorkList } from "./review";

const lang = clientConfig.client.defaultLanguage;
const read = (identity: string | null, language = lang) => readOverview(db, identity, language, clientConfig.access);
const ids = (items: readonly { id: string }[]) => items.map((i) => i.id);
const byStatus = (o: Overview) => Object.fromEntries(WORK_STATUSES.map((s) => [s, ids(o.items.filter((i) => i.status === s)).sort()]));

let db: Database;
beforeAll(async () => {
  db = await openDatabase(clientConfig, { migrations: crewMigrations, seed: demoSeed(DEMO_RAW, clientConfig) });
});
afterAll(() => db.close());

describe("readOverview：匯入虛構資料後", () => {
  it("demo 的今天固定是 2026-11-20", () => {
    expect(DEMO?.today).toBe("2026-11-20");
  });

  it("manager：兩個專案；四種狀態依交件與驗收推算", async () => {
    const o = await read("manager");
    // #161 加了已通過的 9 件與待驗收的 k17
    expect(o.items).toHaveLength(64);
    expect(byStatus(o)).toEqual({
      notSubmitted: ["k14", "s15"],
      awaiting: ["c11", "c12", "j06", "j11", "k13", "k17", "s14"],
      revising: ["k15", "s16"],
      done: expect.any(Array),
    });
    expect(byStatus(o).done).toHaveLength(53);
    const item = (id: string) => o.items.find((i) => i.id === id)!;
    // 待驗收的 s14 有系統檢查沒通過（k13 也是），記下第一個沒通過的檢查名稱；c11 的檢查還在進行（看板不標）
    expect(ids(o.items.filter((i) => i.check !== null)).sort()).toEqual(["k13", "s14"]);
    expect(item("s14").check).toEqual({ status: "fail", name: expect.any(String) });
    expect(item("c11").check).toBeNull();
    // 已完成沒有停留天數，也不顯示相對期限（j05 的到期日 10-30 早於今天）
    expect(item("j05")).toMatchObject({ status: "done", stayDays: null, due: { kind: "none" }, flags: { overdue: false, soon: false, stalled: false } });
  });

  it("需注意的標記：逾期、3 天內到期與停滯在兩個專案都有", async () => {
    const o = await read("manager");
    const flagged = (flag: "overdue" | "soon" | "stalled") => ids(o.items.filter((i) => i.flags[flag])).sort();
    expect(flagged("overdue")).toEqual(["c12", "k14", "s14"]);
    expect(flagged("soon")).toEqual(["c11", "j11"]);
    expect(flagged("stalled")).toEqual(["c12", "j11", "k14"]);
    const item = (id: string) => o.items.find((i) => i.id === id)!;
    // 停留天數：c12 11-13 交件（7 天）、k14 11-12 交辦（8 天）、s14 11-17 交件（3 天，不算停滯）
    expect([item("c12").stayDays, item("k14").stayDays, item("s14").stayDays]).toEqual([7, 8, 3]);
  });

  it("manager：專案進度（名稱、已通過／全部），依 access.json 的順序", async () => {
    const o = await read("manager");
    const t = (id: string) => clientConfig.access.projects.find((p) => p.id === id)!.label[lang];
    expect(o.projects).toEqual([
      { id: "bluewing", label: t("bluewing"), total: 32, done: 27 },
      { id: "longpier", label: t("longpier"), total: 32, done: 26 },
    ]);
  });

  it("staff：只看到自己專案（青翼）的進度與工作", async () => {
    const o = await read("staff");
    expect(o.projects.map((p) => p.id)).toEqual(["bluewing"]);
    expect(o.items).toHaveLength(32);
    expect(new Set(o.items.map((i) => i.projectId))).toEqual(new Set(["bluewing"]));
  });

  it("guest 與沒有身分：沒有專案與工作", async () => {
    expect(await read("guest")).toEqual({ projects: [], items: [] });
    expect(await read(null)).toEqual({ projects: [], items: [] });
  });

  it("標題依語言（找不到翻譯時用原文）", async () => {
    for (const language of clientConfig.client.languages) {
      const o = await read("manager", language);
      expect(o.items.find((i) => i.id === "c12")!.title).toBe(DEMO!.assignments.find((a) => a.id === "c12")!.title[language]);
    }
  });
});

describe("篩選與看板", () => {
  it("看板四欄的排序：還沒交件與退回是逾期 → 優先順序高 → 到期日近 → 停留久；已通過是最近通過的在前", async () => {
    const columns = boardColumns((await read("manager")).items);
    expect(ids(columns.notSubmitted)).toEqual(["k14", "s15"]);
    expect(ids(columns.revising)).toEqual(["s16", "k15"]);
    const doneAt = columns.done.map((i) => i.doneAt!);
    expect(doneAt).toEqual([...doneAt].sort().reverse());
    expect(ids(columns.done.slice(0, DONE_LIMIT))).toEqual(["j15", "j14"]);
  });

  it("待驗收欄與清單同一個順序（#202「有問題的排在前面」）：檢查沒通過 → 逾期 → 今天或明天到期 → 其他", async () => {
    const columns = boardColumns((await read("manager")).items);
    const { awaiting } = await readWorkList(db, "manager", lang);
    expect(ids(columns.awaiting)).toEqual(ids(awaiting));
    // s14（檢查沒通過、逾期 2 天）→ k13（檢查沒通過）→ c12（逾期 3 天）→ j11（明天到期）→ 其他
    expect(ids(columns.awaiting).slice(0, 4)).toEqual(["s14", "k13", "c12", "j11"]);
  });

  it("件數上限（#202）：待驗收 3 件、已通過 2 件，還沒交件與退回沿用 5 件", () => {
    expect([AWAITING_LIMIT, DONE_LIMIT, COLUMN_LIMIT]).toEqual([3, 2, 5]);
    expect(columnLimit("awaiting")).toBe(AWAITING_LIMIT);
    expect(columnLimit("done")).toBe(DONE_LIMIT);
    expect(columnLimit("notSubmitted")).toBe(COLUMN_LIMIT);
    expect(columnLimit("revising")).toBe(COLUMN_LIMIT);
  });

  it("專案與「只看需要注意的」可以疊加（判斷不變：逾期、3 天內到期、停滯）", async () => {
    const { items } = await read("manager");
    expect(filterItems(items, NO_FILTER)).toHaveLength(items.length);
    const longpier = { ...NO_FILTER, projectId: "longpier" };
    expect(filterItems(items, longpier)).toHaveLength(32);
    expect(ids(filterItems(items, { ...longpier, attentionOnly: true })).sort()).toEqual(["j11", "k14"]);
    expect(ids(filterItems(items, { ...NO_FILTER, attentionOnly: true })).sort()).toEqual(["c11", "c12", "j11", "k14", "s14"]);
  });

  it("卡片的狀態（#202）：還沒交件是相對期限；待驗收是檢查沒通過（接短的期限）或逾期、今天、明天到期；退回與已通過沒有", async () => {
    const o = await read("manager");
    const status = (id: string) => cardStatus(o.items.find((i) => i.id === id)!);
    expect(status("k14")).toEqual({ kind: "due", due: { kind: "overdue", days: 1 } });
    expect(status("s15")).toEqual({ kind: "due", due: { kind: "inDays", days: 7 } });
    expect(status("s14")).toEqual({ kind: "checkFail", name: expect.any(String), due: { kind: "overdue", days: 2 } });
    expect(status("k13")).toMatchObject({ kind: "checkFail", due: null });
    expect(status("c12")).toEqual({ kind: "due", due: { kind: "overdue", days: 3 } });
    expect(status("j11")).toEqual({ kind: "due", due: { kind: "tomorrow" } });
    // c11 是 2 天後到期：待驗收不顯示；檢查中也不標（只在清單上）
    expect(status("c11")).toBeNull();
    expect(status("s16")).toBeNull();
    expect(status("j15")).toBeNull();
  });

  it("cardStatus：還沒交件沒有到期日時沒有狀態；待驗收今天到期時接「今天到期」", () => {
    const base = { check: null, due: { kind: "none" } } as const;
    expect(cardStatus({ ...base, status: "notSubmitted" })).toBeNull();
    expect(cardStatus({ status: "awaiting", check: { status: "fail", name: "x" }, due: { kind: "today" } })).toEqual({ kind: "checkFail", name: "x", due: { kind: "today" } });
    expect(cardStatus({ status: "awaiting", check: { status: "fail", name: "x" }, due: { kind: "inDays", days: 2 } })).toEqual({ kind: "checkFail", name: "x", due: null });
    expect(cardStatus({ status: "revising", check: null, due: { kind: "overdue", days: 1 } })).toBeNull();
  });

  it("沒有身分的資料列也能推算（純函式）：summarizeProjects 沒有工作的專案是 0／0", () => {
    const row: OverviewRow = {
      id: "x1", title: "X", employeeId: "rowan", employeeName: "Rowan", projectId: "bluewing",
      assignedAt: "2026-11-01T12:00:00Z", dueAt: "2026-11-21", priority: "high",
      latestRound: null, latestSubmittedAt: null, latestVerdict: null, latestDecidedAt: null, failedCheck: "quote-match",
    };
    const item = toOverviewItem(row, "2026-11-20");
    // 還沒交件沒有檢查：check 只在待驗收時標出
    expect(item).toMatchObject({ status: "notSubmitted", check: null, stayDays: 19, flags: { overdue: false, soon: true, stalled: true } });
    const [p] = summarizeProjects([{ id: "longpier", label: "L" }], [item]);
    expect(p).toEqual({ id: "longpier", label: "L", total: 0, done: 0 });
  });

  it("compareActive：同樣逾期時優先順序高的在前，其他相同時停留久的在前", () => {
    const base = toOverviewItem(
      {
        id: "a", title: "A", employeeId: "rowan", employeeName: "Rowan", projectId: "bluewing",
        assignedAt: "2026-11-18T12:00:00Z", dueAt: null, priority: "normal",
        latestRound: null, latestSubmittedAt: null, latestVerdict: null, latestDecidedAt: null, failedCheck: null,
      },
      "2026-11-20",
    );
    const older: OverviewItem = { ...base, id: "b", stayDays: 5 };
    const high: OverviewItem = { ...base, id: "c", priority: "high" };
    expect([base, older, high].sort(compareActive).map((i) => i.id)).toEqual(["c", "b", "a"]);
  });
});

describe("追到工作與驗收（#134；#202 起清單只列待驗收）", () => {
  it("已完成的工作不在清單上，面板照常打開", async () => {
    const { items } = await read("manager");
    const { awaiting } = await readWorkList(db, "manager", lang);
    const done = items.filter((i) => i.status === "done");
    expect(done.length).toBeGreaterThan(0);
    expect(awaiting.every((i) => i.verdict === null)).toBe(true);
    expect(ids(awaiting).some((id) => done.some((d) => d.id === id))).toBe(false);
    const panel = await readReviewPanel(db, "manager", lang, done[0].id, true);
    expect(panel?.item).toMatchObject({ id: done[0].id, verdict: "accepted" });
    // 還沒驗收的仍在清單上
    expect(ids(awaiting)).toContain("c12");
  });
});

describe("OverviewView", () => {
  it("一開始顯示讀取中（伺服器端產生的 HTML 不讀資料庫）", () => {
    const html = renderToStaticMarkup(createElement(OverviewView, { db: {} as never, identity: "manager", language: lang }));
    expect(html).toContain(crewStrings("overview", lang).loading);
    // 說明句拿掉了（#202）
    expect(html).not.toContain("crew-overview__lead");
    // 子頁的主標題是 CrewPage 頁首的 h1（#179），畫面內沒有標題
    expect(html).not.toContain("<h2");
  });
});
