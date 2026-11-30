// 首頁的 crew 區塊（#217）：頁首的一行、今天的工作（前 5 件，與工作清單同一個順序）、每列的狀態、等你決定與點了到哪裡。
// 以匯入虛構資料後的資料庫檢查三種身分；畫面以 renderToStaticMarkup 檢查。
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clientConfig } from "../../client/load";
import { openDatabase, type Database } from "../../db/database";
import { crewMigrations } from "../db/migrate";
import { DEMO_RAW } from "../demo/load";
import { demoSeed } from "../demo/seed";
import { crewStrings } from "../i18n";
import { awaitingCount, decideTarget, guidelineNote, HOME_TODAY_LIMIT, homeRowStatus, homeSummary, readHomeToday, workTarget, type HomeToday } from "./home-today";
import { readWorkList, type WorkListItem } from "./review";
import { canReviewOf } from "./today";

const read = (identity: string, language = "zh-TW") => readHomeToday(db, identity, language, canReviewOf(clientConfig.access, identity));

let db: Database;
beforeAll(async () => {
  db = await openDatabase(clientConfig, { migrations: crewMigrations, seed: demoSeed(DEMO_RAW, clientConfig) });
});
afterAll(() => db.close());

const employee = { id: "e", displayName: "E", roleNote: null };
const item = (over: Partial<WorkListItem>): Pick<WorkListItem, "check" | "due" | "spotCheck"> => ({ check: null, due: { kind: "none" }, spotCheck: false, ...over });
const home = (over: Partial<HomeToday>): HomeToday => ({ canReview: true, awaiting: [], decide: [], guidelines: [], ...over });

async function render(data: HomeToday, identity = "manager", language = "zh-TW"): Promise<string> {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { HomeCrewGrid } = await import("./HomeToday");
  return renderToStaticMarkup(createElement(HomeCrewGrid, { db: null, state: { identity, data, awaiting: awaitingCount(data) }, identity, language, onOpen: () => {} }));
}

describe("readHomeToday：匯入虛構資料後", () => {
  it("manager：待驗收與工作清單同一份、同一個順序（sortAwaiting()，有問題的在前）；一個建議、一條守則", async () => {
    const h = await read("manager");
    expect(h.awaiting.map((a) => a.id)).toEqual((await readWorkList(db, "manager", "zh-TW")).awaiting.map((a) => a.id));
    expect(h.awaiting).toHaveLength(7);
    // 系統檢查沒通過的排在最前面（設計規格 v3 第 6.1 節的例子：Rowan 的報價核對、Linden 的必填欄位）
    expect(h.awaiting.slice(0, 2).map((a) => a.check?.status)).toEqual(["fail", "fail"]);
    expect(h.decide.map((d) => [d.employee.id, d.count])).toEqual([["sorrel", 10]]);
    expect(h.guidelines.map((g) => g.id)).toEqual(["g02"]);
    expect(awaitingCount(h)).toBe(7);
    expect(homeSummary(h, "zh-TW")).toBe("7 件等你驗收・2 件等你決定");
    expect(homeSummary(h, "en")).toBe("7 to review · 2 to decide");
  });

  it("staff：只看得到自己專案的待驗收，沒有等你決定、側欄件數與頁首的一行", async () => {
    const h = await read("staff");
    expect(h.awaiting.map((a) => a.id).sort()).toEqual(["c11", "c12", "s14"]);
    expect([...h.decide, ...h.guidelines]).toEqual([]);
    expect(awaitingCount(h)).toBeNull();
    expect(homeSummary(h, "zh-TW")).toBeNull();
  });

  it("guest：都是空的，沒有頁首的一行", async () => {
    const h = await read("guest");
    expect([...h.awaiting, ...h.decide, ...h.guidelines]).toEqual([]);
    expect(homeSummary(h, "zh-TW")).toBeNull();
  });
});

describe("homeSummary", () => {
  it("能驗收的身分都是 0 時是「今天沒有要你處理的事」", () => {
    expect(homeSummary(home({}), "zh-TW")).toBe("今天沒有要你處理的事");
    expect(homeSummary(home({}), "en")).toBe("Nothing needs you today");
  });
});

describe("homeRowStatus：最多兩個", () => {
  it("沒通過＋期限；檢查中不寫；期限只寫逾期、今天、明天；都沒有時是抽查", () => {
    expect(homeRowStatus(item({ check: { status: "fail", name: "quote-match" }, due: { kind: "overdue", days: 2 } }))).toEqual([
      { kind: "checkFail", name: "quote-match" },
      { kind: "due", due: { kind: "overdue", days: 2 } },
    ]);
    expect(homeRowStatus(item({ check: { status: "pending" }, spotCheck: true }))).toEqual([{ kind: "spot" }]);
    expect(homeRowStatus(item({ due: { kind: "inDays", days: 3 } }))).toEqual([]);
    expect(homeRowStatus(item({ due: { kind: "tomorrow" }, spotCheck: true }))).toEqual([{ kind: "due", due: { kind: "tomorrow" } }]);
  });
});

describe("guidelineNote", () => {
  it("中文取開頭 12 字，超過時加「…」；沒超過時原樣；英文不切在字中間", () => {
    expect(guidelineNote("遇到重複扣款，先請客戶提供交易時間與卡號末四碼", "zh-TW")).toBe("遇到重複扣款，先請客戶提…");
    expect(guidelineNote("重複扣款怎麼回", "zh-TW")).toBe("重複扣款怎麼回");
    expect(guidelineNote("For a duplicate charge, first ask the customer", "en")).toBe("For a duplicate charge,…");
  });
});

describe("點了到哪裡", () => {
  it("待驗收打開那件的驗收面板；建議與守則到「員工」並捲到那位員工", () => {
    expect(workTarget({ id: "x" })).toEqual({ section: "works", assignmentId: "x" });
    expect(decideTarget({ employee })).toEqual({ section: "employees", employeeId: "e" });
  });
});

describe("HomeCrewGrid", () => {
  it("沒有資料時不讀 crew 的翻譯檔（沒有翻譯檔的語言也不拋錯），不輸出任何內容", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { HomeCrewGrid, HomeTodaySummary } = await import("./HomeToday");
    const props = { db: null, state: null, identity: "manager", language: "xx", onOpen: () => {} };
    expect(renderToStaticMarkup(createElement(HomeCrewGrid, props))).toBe("");
    expect(renderToStaticMarkup(createElement(HomeTodaySummary, props))).toBe("");
  });

  it("manager：前 5 件、只有第一列有「驗收」、其他列是箭頭；「全部 7 件」；沒通過的列是 ✕ 與簡短原因；等你決定兩列", async () => {
    const t = crewStrings("home", "zh-TW");
    const data = await read("manager");
    const html = await render(data);
    expect(HOME_TODAY_LIMIT).toBe(5);
    expect(html.match(/class="ui-row crew-home__row"/g)).toHaveLength(HOME_TODAY_LIMIT + 2);
    expect(html.match(/crew-home__review/g)).toHaveLength(1);
    expect(html.match(/crew-home__chev/g)).toHaveLength(HOME_TODAY_LIMIT - 1 + 2);
    expect(html).toContain(`>${t.actionReview}</span>`);
    expect(html).toContain(">全部 7 件</button>");
    expect(html.match(/crew-home__lead is-bad/g)).toHaveLength(2);
    expect(html).toContain('<span class="crew-home__fail">報價對不上</span>');
    expect(html).toContain("Sorrel</span> 可以只看標記處了");
    expect(html).toContain("<span>10 次沒做錯</span>");
    expect(html).toContain("Rowan</span> 提了一條守則");
    expect(html).toContain(">遇到重複扣款，先請客戶提…</span>");
    // 拿掉的元素（#217）：分組、「開始驗收」「查看」、工作類型與來源
    for (const gone of ["crew-home__group", "crew-home__employee", "crew-home__primary", "開始驗收", "查看", "客戶回覆"]) expect(html).not.toContain(gone);
  });

  it("staff：沒有「驗收」，沒有等你決定", async () => {
    const html = await render(await read("staff"), "staff");
    expect(html).not.toContain("crew-home__review");
    expect(html).not.toContain("crew-home-decide");
    expect(html.match(/class="ui-row crew-home__row"/g)).toHaveLength(3);
  });

  it("guest 與空的卡片：都不顯示（最近的變化在讀取後才顯示）", async () => {
    expect(await render(await read("guest"), "guest")).toBe("");
    expect(await render(home({}))).toBe("");
  });

  it("讀取失敗：今天的工作顯示錯誤", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { HomeCrewGrid } = await import("./HomeToday");
    const html = renderToStaticMarkup(
      createElement(HomeCrewGrid, { db: null, state: { identity: "manager", data: "failed", awaiting: null }, identity: "manager", language: "zh-TW", onOpen: () => {} }),
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain(crewStrings("home", "zh-TW").loadFailed);
  });
});
