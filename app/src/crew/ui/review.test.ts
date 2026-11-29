// 「工作與驗收」的資料整理（#39）：以匯入虛構資料後的資料庫，檢查三種身分的清單與面板、換語言、寫入後讀回。
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fill } from "../../client/i18n";
import { clientConfig } from "../../client/load";
import { openDatabase, type Database } from "../../db/database";
import { createAssignment, createCorrection, createReview, createWork, getTrustInputs, nextExternalRef } from "../db/store";
import { reviewLevel } from "../trust/rules";
import { crewMigrations } from "../db/migrate";
import { DEMO_RAW } from "../demo/load";
import { demoSeed } from "../demo/seed";
import type { DemoFile } from "../demo/types";
import { parseWorkBody } from "../work/body";
import { initialSelection, readReviewPanel, readWorkList, rowStatus, sortAwaiting, type WorkListItem } from "./review";
import { canReviewOf } from "./today";
import { ReviewPanel } from "./review/ReviewPanel";
import { crewStrings } from "../i18n";

const demo = DEMO_RAW as DemoFile;
const lang = clientConfig.client.defaultLanguage;
const other = clientConfig.client.languages.find((l) => l !== lang)!;
const open = () => openDatabase(clientConfig, { migrations: crewMigrations, seed: demoSeed(DEMO_RAW, clientConfig) });
const list = (db: Database, identity: string | null, language = lang) => readWorkList(db, identity, language);
const panel = (db: Database, identity: string | null, id: string, language = lang) =>
  readReviewPanel(db, identity, language, id, canReviewOf(clientConfig.access, identity));
const ids = (items: { id: string }[]) => items.map((i) => i.id);

// 來源的顯示名稱（#60 的 `## 決定` 2）
const label = (id: string, language = lang) => {
  const s = demo.sources.find((x) => x.id === id)!;
  return s.label?.[language] ?? s.name;
};
// 待驗收（#202「有問題的排在前面」）：① 檢查沒通過 s14（逾期 2 天）、k13 ② 逾期 c12 ③ 明天到期 j11 ④ 其他依交件時間（k17、c11、j06）
const AWAITING = ["s14", "k13", "c12", "j11", "k17", "c11", "j06"];
const STAFF_AWAITING = ["s14", "c12", "c11"];
// k13 的檢查：format 先 pending 後 pass（同名只取最新一筆）、required-fields 是 fail；依名稱排序
const K13_CHECKS = [
  { name: "duplicates", status: "pass" },
  { name: "format", status: "pass" },
  { name: "required-fields", status: "fail" },
];

// 每個測試開自己的資料庫（套用全部 migration 並匯入虛構資料），接近 Vitest 預設的 5 秒（seed.test.ts 的 DB_TIMEOUT，PR #47）
const DB_TIMEOUT = 20_000;

let db: Database;
beforeAll(async () => {
  db = await open();
});
afterAll(() => db.close());

describe("到期日與優先順序（#133）", () => {
  it("demo 的今天固定：待驗收有逾期、3 天內到期、還早與沒有到期日，兩個專案都有", async () => {
    expect(demo.today).toBe("2026-11-20");
    const { awaiting } = await list(db, "manager");
    const brief = awaiting.map(({ id, dueAt, priority, due }) => ({ id, dueAt, priority, due }));
    // #134 加了 c12（青翼專案、逾期）、j11（長堤專案、3 天內到期），依交件時間排在最前面
    expect(brief).toEqual([
      { id: "s14", dueAt: "2026-11-18", priority: "high", due: { kind: "overdue", days: 2 } },
      { id: "k13", dueAt: "2026-12-04", priority: "low", due: { kind: "inDays", days: 14 } },
      { id: "c12", dueAt: "2026-11-17", priority: "high", due: { kind: "overdue", days: 3 } },
      { id: "j11", dueAt: "2026-11-21", priority: "normal", due: { kind: "tomorrow" } },
      { id: "k17", dueAt: "2026-12-02", priority: "normal", due: { kind: "inDays", days: 12 } },
      { id: "c11", dueAt: "2026-11-22", priority: "normal", due: { kind: "inDays", days: 2 } },
      { id: "j06", dueAt: null, priority: "high", due: { kind: "none" } },
    ]);
    // 已通過的交辦不顯示相對期限（不標逾期），到期日仍在 dueAt
    expect((await panel(db, "manager", "s13"))!.item).toMatchObject({ dueAt: "2026-10-31", priority: "low", due: { kind: "none" } });
  });

  it("今天可以指定：換一天，狀態跟著換", async () => {
    const { awaiting } = await readWorkList(db, "manager", lang, "2026-12-10");
    // #134 加了 c12、j11；#161 加了 k17
    expect(awaiting.map((i) => i.due.kind)).toEqual(["overdue", "overdue", "overdue", "overdue", "overdue", "overdue", "none"]);
    expect(awaiting.find((i) => i.id === "s14")!.due).toEqual({ kind: "overdue", days: 22 });
  });

  it("面板的標題卡顯示到期日與「高」優先；逾期標成 overdue", async () => {
    const t = crewStrings("common", lang);
    const p = (await panel(db, "manager", "s14"))!;
    expect(p.item).toMatchObject({ due: { kind: "overdue", days: 2 }, priority: "high" });
    const html = renderToStaticMarkup(createElement(ReviewPanel, { anchor: { current: null }, panel: p, language: lang, saving: false, saveFailed: false, decide: async () => {} }));
    expect(html).toContain('data-due="overdue"');
    expect(html).toContain(t.priorityHigh);
    // 相對期限（#193）：s14 在 11-18 到期，今天 11-20
    expect(html).toContain(fill(t.dueOverdueDays, { days: 2 }, lang));
    // 一般與低不標優先順序；沒有到期日時不顯示日期
    const k13 = renderToStaticMarkup(createElement(ReviewPanel, { anchor: { current: null }, panel: (await panel(db, "manager", "k13"))!, language: lang, saving: false, saveFailed: false, decide: async () => {} }));
    expect(k13).toContain('data-due="later"');
    expect(k13).toContain(fill(t.dueInDays, { days: 14 }, lang));
    expect(k13).not.toContain(t.priorityHigh);
    const j06 = renderToStaticMarkup(createElement(ReviewPanel, { anchor: { current: null }, panel: (await panel(db, "manager", "j06"))!, language: lang, saving: false, saveFailed: false, decide: async () => {} }));
    expect(j06).not.toContain("data-due");
    expect(j06).toContain(t.priorityHigh);
  });
});

describe("readWorkList：匯入虛構資料後", () => {
  it("manager：待驗收是 s14、k13、c12、j11、k17、c11、j06（有問題的在前）；已驗收的不列", async () => {
    const { awaiting } = await list(db, "manager");
    expect(ids(awaiting)).toEqual(AWAITING);
    // #202：清單只列待驗收；已驗收（通過或退回）的 k15、s16、j15 不在清單上
    expect(awaiting.every((i) => i.verdict === null)).toBe(true);
    expect(ids(awaiting)).not.toContain("k15");
    expect(ids(awaiting)).not.toContain("s16");
    expect(ids(awaiting)).not.toContain("j15");
    // s14 有沒通過的檢查（報價核對），排在第 1 筆
    expect(awaiting[0]).toEqual({
      id: "s14",
      title: demo.assignments.find((a) => a.id === "s14")!.title[lang],
      sourceKind: "mailbox",
      sourceName: label("support-inbox"),
      externalRef: "1054",
      workRef: null,
      employee: { id: "rowan", displayName: "Rowan", roleNote: demo.employees.find((e) => e.id === "rowan")!.roleNote[lang] },
      workTypeId: "support",
      round: 1,
      verdict: null,
      // #133：demo 的今天是 2026-11-20，s14 在 11-18 到期（逾期）、優先順序高
      dueAt: "2026-11-18",
      priority: "high",
      due: { kind: "overdue", days: 2 },
      spotCheck: false,
      check: { status: "fail", name: "quote-match" },
    });
    expect(awaiting.find((a) => a.id === "j06")).toMatchObject({ sourceName: "example-org/company-site", externalRef: "26", workRef: "38", workTypeId: "dev" });
    expect(awaiting.find((a) => a.id === "c11")).toMatchObject({ sourceKind: "social", sourceName: label("social-account"), externalRef: null, workRef: null });
  });

  // 抽查（#166）：待驗收中只有 k17（Linden 同意看重點後的第 5 件）是抽查；已驗收的不標
  it("待驗收中只有 k17 標成抽查；已驗收的面板不標", async () => {
    const { awaiting } = await list(db, "manager");
    expect(awaiting.filter((i) => i.spotCheck).map((i) => i.id)).toEqual(["k17"]);
    expect((await panel(db, "manager", "k15"))!.item.spotCheck).toBe(false);
  });

  it("多輪的交辦顯示最新一輪的輪次與 PR 編號", async () => {
    const j04 = (await panel(db, "manager", "j04"))!.item;
    expect(j04).toMatchObject({ round: 2, workRef: "36", verdict: "accepted" });
  });

  // #134 加了青翼專案的 c12
  it("staff：只看到青翼專案（客服信箱、官方社群帳號），待驗收只有 s14、c12、c11", async () => {
    const { awaiting } = await list(db, "staff");
    expect(ids(awaiting)).toEqual(STAFF_AWAITING);
    expect(awaiting.every((i) => [label("support-inbox"), label("social-account")].includes(i.sourceName))).toBe(true);
    // 看不到的專案的工作，面板也打不開
    expect(await panel(db, "staff", "k13")).toBeNull();
  });

  it("guest 與沒有身分：兩組都是空的，不拋錯", async () => {
    expect(await list(db, "guest")).toEqual({ awaiting: [] });
    expect(await list(db, null)).toEqual({ awaiting: [] });
  });

  it("initialSelection：待驗收的第一筆；沒有待驗收時不選取", async () => {
    // #134 加了更早交件的 c12
    expect(initialSelection(await list(db, "manager"))).toBe(AWAITING[0]);
    expect(initialSelection(await list(db, "guest"))).toBeNull();
    expect(initialSelection({ awaiting: [] })).toBeNull();
  });
});

describe("readReviewPanel：匯入虛構資料後", () => {
  // 抽查（#161，crew ADR 0008 第 7～9 點）：Linden 同意看重點後的第 5 件 k17 被抽查，變更逐項列出；第 6 件 k13 是一般的看重點
  it("manager 打開 k17（看重點期間的抽查）：層級仍是看重點，變更逐項列出，帶抽查的序號與 N", async () => {
    const p = (await panel(db, "manager", "k17"))!;
    expect(p.focus.level).toBe("light");
    expect(p.focus.spotCheck).toEqual({ ordinal: 5, every: 5 });
    expect(p.focus.changes).toEqual({ mode: "items", items: p.changeItems });
    expect(p.canDecide).toBe(true);
    const k13 = (await panel(db, "manager", "k13"))!;
    expect(k13.focus.spotCheck).toBeUndefined();
    expect(k13.focus.changes.mode).toBe("summary");
  });

  // #195：k17 是虛線框徽章「抽查：這次全部看」＋「?」（沒有關閉或收起的按鈕）；k13 是「只看標記處｜這次全部看」兩格＋「?」
  it("面板：k17 是抽查的徽章（第 5 件）、沒有兩格；k13 是兩格與「?」，連到員工頁", async () => {
    const t = crewStrings("review", lang);
    const html = async (id: string) =>
      renderToStaticMarkup(
        createElement(ReviewPanel, {
          anchor: { current: null },
          panel: (await panel(db, "manager", id))!,
          language: lang,
          saving: false,
          saveFailed: false,
          decide: async () => {},
          onOpenEmployee: () => {},
        }),
      );
    const k17 = await html("k17");
    expect(k17).toMatch(new RegExp(`class="ui-badge ui-badge--spot crew-review__spot" data-level="spot">.*${t.spotTag}</span>`));
    expect(k17).toContain(`aria-label="${t.spotTipLabel}"`);
    expect(k17).toContain(fill(t.spotTip, { every: 5, ordinal: 5 }).split("{employee}").at(-1)!);
    expect(k17).not.toContain("ui-way");
    expect(k17).not.toContain(t.lightTipLabel);
    const k13 = await html("k13");
    expect(k13).toContain(`<span class="ui-way" role="group" aria-label="${t.wayLabel}" data-level="light">`);
    expect(k13).toContain(`aria-pressed="true">${t.levelLight}</button>`);
    expect(k13).toContain(`aria-pressed="false">${t.fullOnce}</button>`);
    expect(k13).toContain(`aria-label="${t.lightTipLabel}"`);
    expect(k13).toMatch(new RegExp(`<button type="button" class="link">.*Linden.*${fill(t.openEmployeeWay, {}).split("{employee}").at(-1)!}</button>`));
    expect(k13).not.toContain(t.spotTag);
  });

  it("manager 打開 k13（Linden × 知識庫整理，看重點）：變更收成摘要、全文收起、可以驗收", async () => {
    const p = (await panel(db, "manager", "k13"))!;
    expect(p.focus.level).toBe("light");
    expect(p.focus.points).toHaveLength(2);
    expect(p.focus.noPoints).toBe(false);
    expect(p.focus.changes).toEqual({ mode: "summary", count: 2 });
    expect(p.focus.body.collapsed).toBe(true);
    // 同名檢查只取最新一筆
    expect(p.focus.checks).toEqual(K13_CHECKS);
    expect(p.current).toMatchObject({ id: "k13-w1", round: 1, externalRef: null });
    expect(p.earlier).toEqual([]);
    expect(p.canDecide).toBe(true);
    // 為什麼是看重點（#102）：10/13 同意改看重點（d02），最近 10 次沒有做錯；變更的內容給「逐項列出」用
    expect(p.light).toEqual({ relaxedAt: new Date("2026-10-13T10:00:00+08:00").toISOString(), recent: 10 });
    expect(p.changeItems.map((c) => c.path)).toEqual(["kb/pre-orders", "kb/pre-orders#owner"]);
  });

  it("manager 打開 c11（Sorrel × 貼文與商品介紹，逐項看）：變更逐項列出", async () => {
    const p = (await panel(db, "manager", "c11"))!;
    expect(p.light).toBeNull();
    expect(p.focus.level).toBe("item");
    expect(p.focus.changes.mode).toBe("items");
    expect(p.focus.changes.mode === "items" && p.focus.changes.items).toHaveLength(3);
    expect(p.canDecide).toBe(true);
  });

  it("前幾輪與其驗收結果：s12 的第 1 輪退回「做錯了」；已驗收的工作不能再驗收", async () => {
    const p = (await panel(db, "manager", "s12"))!;
    expect(p.earlier).toHaveLength(1);
    // 退回的意見是 demo.json 的預設語言（#142 補上）
    const note = demo.assignments.find((a) => a.id === "s12")!.works[0].review!.note![clientConfig.client.defaultLanguage];
    expect(p.earlier[0]).toMatchObject({ round: 1, externalRef: null, review: { verdict: "returned", reason: "wrong", note } });
    // 意見依目前語言換成 demo.json 的文字
    const en = (await panel(db, "manager", "s12", "en"))!;
    expect(en.earlier[0].review?.note).toBe(demo.assignments.find((a) => a.id === "s12")!.works[0].review!.note!.en);
    expect(p.current.round).toBe(2);
    expect(p.canDecide).toBe(false);
  });

  it("staff 打開 c11：內容同 manager 但不能驗收；k13 看不到", async () => {
    const [m, s] = [(await panel(db, "manager", "c11"))!, (await panel(db, "staff", "c11"))!];
    expect(s.focus).toEqual(m.focus);
    expect(s.canDecide).toBe(false);
    expect(await panel(db, "staff", "k13")).toBeNull();
  });

  it("guest、沒有身分與不存在的交辦：null", async () => {
    expect(await panel(db, "guest", "c11")).toBeNull();
    expect(await panel(db, null, "c11")).toBeNull();
    expect(await panel(db, "manager", "nope")).toBeNull();
  });

  it("標題、摘要、重點、變更說明與全文依目前語言顯示", async () => {
    const w = demo.assignments.find((a) => a.id === "k13")!.works[0];
    for (const language of [lang, other]) {
      const p = (await panel(db, "manager", "k13", language))!;
      expect(p.item.title).toBe(demo.assignments.find((a) => a.id === "k13")!.title[language]);
      expect(p.item.sourceName).toBe(label("company-kb", language));
      expect(p.current.summary).toBe(w.summary[language]);
      expect(p.focus.points).toEqual(w.points.map((t) => t[language]));
      // 原始全文交給 parseWorkBody()，依結構呈現（#72 計畫第 1 點）
      expect(p.focus.body.text).toBe(w.body[language]);
      expect(p.body).toEqual(parseWorkBody(w.body[language], w.points.length));
      expect(p.body.structured).toBe(true);
      expect(p.body.sections.map((s) => s.key)).toContain("kb/pre-orders#effective-date");
      expect(p.item.employee.roleNote).toBe(demo.employees.find((e) => e.id === "linden")!.roleNote[language]);
      const c11 = (await panel(db, "manager", "c11", language))!;
      const cw = demo.assignments.find((a) => a.id === "c11")!.works[0];
      expect(c11.focus.changes).toEqual({ mode: "items", items: cw.changes.map((c) => ({ path: c.path, summary: c.summary[language] })) });
    }
  });
});

describe("readReviewPanel：交件的種類與全文的結構", () => {
  it("工作類型決定交件的種類：客服是回信、內容是貼文、知識庫是條目、開發是程式修改", async () => {
    const kinds = await Promise.all(AWAITING.map(async (id) => (await panel(db, "manager", id))!.deliverable));
    // 順序同 AWAITING：s14 回信、k13 條目、c12 貼文、j11 程式修改、k17 條目、c11 貼文、j06 程式修改
    expect(kinds).toEqual(["reply", "kb", "post", "code", "kb", "post", "code"]);
  });

  it.each([lang, other])("待驗收七件的全文（%s）都解析成功，每個重點在內容中都有位置", async (language) => {
    for (const id of AWAITING) {
      const p = (await panel(db, "manager", id, language))!;
      expect(p.body.structured, id).toBe(true);
      expect(p.body.errors, id).toEqual([]);
      expect(p.body.points, id).toHaveLength(p.focus.points.length);
      expect(p.body.points.every((l) => l.length > 0), id).toBe(true);
    }
  });
});

describe("readReviewPanel：事後更正（#164）", { timeout: DB_TIMEOUT }, () => {
  it("k01（已更正）：任何看得到的身分都有更正的日期與備註，不能再更正", async () => {
    // demo 的 cr01：2026-09-04 16:00（+08:00）更正，有備註
    for (const identity of ["manager", "staff"]) {
      const p = await panel(db, identity, "k01");
      if (p === null) continue;
      expect(p.correction, identity).toEqual({ correctedAt: "2026-09-04T08:00:00.000Z", note: expect.stringMatching(/\S/), notInPoints: true });
      expect(p.canCorrect, identity).toBe(false);
    }
  });

  // 已驗收的工作（#197）：驗收時間與當時的審查方式（不是目前的）
  it("decided：k01-2 當時全部看、j15 當時抽查、k12 當時只看標記處；待驗收的是 null", async () => {
    const [k01, j15, k12, s14] = await Promise.all(["k01", "j15", "k12", "s14"].map(async (id) => (await panel(db, "manager", id))!));
    expect(k01.decided).toEqual({ at: "2026-09-03T06:00:00.000Z", way: "item" });
    expect(j15.decided).toEqual({ at: "2026-11-07T07:00:00.000Z", way: "spot" });
    expect(k12.decided).toEqual({ at: "2026-10-27T07:00:00.000Z", way: "light" });
    expect(s14.decided).toBeNull();
  });

  it("k12（已通過、沒有更正）：manager 可以更正，staff 看不到或不能更正；記下更正後層級改回逐項看", async () => {
    const own = await open();
    try {
      const p = (await panel(own, "manager", "k12"))!;
      expect([p.correction, p.canCorrect, p.focus.level]).toEqual([null, true, "light"]);
      expect((await panel(own, "staff", "k12"))?.canCorrect ?? false).toBe(false);
      await createCorrection(own, "manager", { reviewId: p.reviewId!, note: "Cutoff is 15:00", notInPoints: true });
      const after = (await panel(own, "manager", "k12"))!;
      expect(after.correction).toMatchObject({ note: "Cutoff is 15:00", notInPoints: true });
      // 面板是當時的審查方式（#197）；目前的層級改回逐項看
      expect([after.canCorrect, after.focus.level, after.decided?.way]).toEqual([false, "light", "light"]);
      const inputs = await getTrustInputs(own, "manager", "linden", "knowledge");
      expect(reviewLevel(inputs.reviews, inputs.decisions, inputs.corrections)).toBe("item");
    } finally {
      await own.close();
    }
  });
});

describe("寫入後讀回", { timeout: DB_TIMEOUT }, () => {
  it("人新增的工作：找不到翻譯時顯示原文；沒有重點時即使看重點也逐項列出", async () => {
    const own = await open();
    try {
      const { id } = await createAssignment(own, "manager", { sourceId: "company-kb", title: "Own task", workTypeId: "knowledge", employeeId: "linden" });
      const externalRef = await nextExternalRef(own, "manager", "company-kb");
      const changes = [{ path: "a.ts", summary: "Change A" }];
      await createWork(own, "manager", { assignmentId: id, externalRef, summary: "Sum", body: "Body", points: [], changes, checks: [] });
      const p = (await panel(own, "manager", id, other))!;
      expect(p.item.title).toBe("Own task");
      expect(p.focus.body.text).toBe("Body");
      // 舊格式（沒有標頭行）：一個沒有鍵的區塊，畫面退回純文字
      expect(p.body).toMatchObject({ structured: false, sections: [{ key: null, text: "Body" }], errors: [] });
      expect(p.focus.level).toBe("light");
      expect(p.focus.noPoints).toBe(true);
      expect(p.focus.changes).toEqual({ mode: "items", items: changes });
      expect(ids((await list(own, "manager")).awaiting)).toEqual([...AWAITING, id]);
    } finally {
      await own.close();
    }
  });

  it("manager 退回 k13（做錯了）：不再待驗收、面板是已退回、Linden × 知識庫整理變回逐項看", async () => {
    const own = await open();
    try {
      await createReview(own, "manager", { workId: "k13-w1", verdict: "returned", reason: "wrong", note: "Check the owner" });
      const { awaiting } = await list(own, "manager");
      expect(ids(awaiting)).toEqual(AWAITING.filter((x) => x !== "k13"));
      const p = (await panel(own, "manager", "k13"))!;
      expect(p.item).toMatchObject({ id: "k13", verdict: "returned" });
      // 面板是當時的審查方式（#197：退回前是只看標記處）；目前的層級改回逐項看
      expect(p.focus.level).toBe("light");
      expect(p.decided?.way).toBe("light");
      const inputs = await getTrustInputs(own, "manager", "linden", "knowledge");
      expect(reviewLevel(inputs.reviews, inputs.decisions, inputs.corrections)).toBe("item");
      expect(p.canDecide).toBe(false);
      expect(p.earlier).toEqual([]);
    } finally {
      await own.close();
    }
  });

  it("manager 通過 c11：不再待驗收、面板是已通過", async () => {
    const own = await open();
    try {
      await createReview(own, "manager", { workId: "c11-w1", verdict: "accepted" });
      const { awaiting } = await list(own, "manager");
      expect(ids(awaiting)).toEqual(AWAITING.filter((x) => x !== "c11"));
      expect((await panel(own, "manager", "c11"))!.item).toMatchObject({ id: "c11", verdict: "accepted" });
      expect((await panel(own, "manager", "c11"))!.canDecide).toBe(false);
    } finally {
      await own.close();
    }
  });

  it("staff 與 guest 不能驗收，讀回後資料不變", async () => {
    const own = await open();
    try {
      const before = await list(own, "manager");
      for (const identity of ["staff", "guest"]) {
        await expect(createReview(own, identity, { workId: "s14-w1", verdict: "accepted" })).rejects.toThrow();
      }
      expect(await list(own, "manager")).toEqual(before);
    } finally {
      await own.close();
    }
  });
});

// 回流知識庫的狀態（#92 PR 3）：已通過且回流的知識庫條目顯示「已收進知識庫」（#197：一行說明的最後一項，能打開原文時是按鈕）
describe("驗收面板：回流知識庫的狀態", () => {
  const t = crewStrings("review", lang);
  const render = (p: NonNullable<Awaited<ReturnType<typeof panel>>>, extra: { noUpload?: boolean; onOpenSource?: (id: string) => void } = {}) =>
    renderToStaticMarkup(
      createElement(ReviewPanel, { anchor: { current: null }, panel: p, language: lang, saving: false, saveFailed: false, decide: async () => {}, ...extra }),
    );

  it("seed 時回流的 k12：knowledgePassage 是回流文件的第一段；面板有「已收進知識庫」，有 onOpenSource 時才是按鈕", async () => {
    const k12 = (await panel(db, "manager", "k12"))!;
    expect(k12.knowledgePassage).toBe("crew-k12-w1-1");
    expect(render(k12)).toContain(t.knowledgeFlowed);
    expect(render(k12)).not.toContain(`<button type="button" class="link crew-review__knowledge">${t.knowledgeFlowed}</button>`);
    expect(render(k12, { onOpenSource: () => {} })).toContain(`<button type="button" class="link crew-review__knowledge">${t.knowledgeFlowed}</button>`);
  });

  it("待驗收的 k13、其他已通過的工作：沒有回流；沒有上傳權限時才註明原因", async () => {
    const [k13, c10] = [(await panel(db, "manager", "k13"))!, (await panel(db, "manager", "c10"))!];
    expect(k13.knowledgePassage).toBeNull();
    expect(c10.knowledgePassage).toBeNull();
    for (const html of [render(k13), render(c10)]) {
      expect(html).not.toContain(t.knowledgeFlowed);
      expect(html).not.toContain(t.knowledgeNoUpload);
    }
    expect(render(c10, { noUpload: true })).toContain(t.knowledgeNoUpload);
  });

  it("主管通過 k13 之後讀回：knowledgePassage 是回流文件的第一段", async () => {
    const own = await open();
    try {
      expect(await createReview(own, "manager", { workId: "k13-w1", verdict: "accepted" })).toMatchObject({ flowback: "flowed" });
      expect((await panel(own, "manager", "k13"))!.knowledgePassage).toBe("crew-k13-w1-1");
    } finally {
      await own.close();
    }
  });
});

// 已驗收的工作（#197，13d、13e）：標題列「已通過」、一行說明的當時審查方式；補記錯誤後是經過
describe("驗收面板：已通過與補記錯誤（#197）", { timeout: DB_TIMEOUT }, () => {
  const t = crewStrings("review", lang);
  const render = (p: NonNullable<Awaited<ReturnType<typeof panel>>>) =>
    renderToStaticMarkup(
      createElement(ReviewPanel, { anchor: { current: null }, panel: p, language: lang, saving: false, saveFailed: false, decide: async () => {}, correct: async () => {} }),
    );

  it("j15（已通過）：「已通過」徽章、當時抽查、「通過後發現錯誤？」；沒有審查方式徽章、兩格、結論、決定列與經過", async () => {
    const html = render((await panel(db, "manager", "j15"))!);
    expect(html).toContain(`ui-badge ui-badge--ok" data-verdict="accepted">${t.verdictAccepted}`);
    expect(html).toContain(t.thenSpot);
    expect(html).toContain(t.correctionOpen);
    expect(html).toContain(t.paneThenLabel);
    for (const absent of [t.spotTag, t.wayLabel, t.levelItem, "crew-verdict", "crew-review__decision", t.historyLabel]) expect(html).not.toContain(absent);
  });

  it("k01（已補記錯誤）：經過三列（退回、第 2 次交件通過・當時全部看、補記錯誤）；沒有「通過後發現錯誤？」與請你確認；交件是通過的版本", async () => {
    const p = (await panel(db, "manager", "k01"))!;
    const html = render(p);
    const rows = html.match(/crew-review__history-row/g) ?? [];
    expect(rows).toHaveLength(3);
    expect(html).toContain(fill(t.historyAccepted, { round: 2, way: t.thenItem }));
    expect(html).toContain(fill(t.historyReturned, { reason: t.reasonWrong }));
    expect(html).toContain(`<strong>${t.correctionTitle}</strong>`);
    expect(html).toContain(t.historyCounted);
    expect(html).toContain(fill(t.passedVersion, { name: t.deliverableKb }));
    expect(html).not.toContain(t.correctionOpen);
    expect(html).not.toContain(t.paneLabel);
  });
});

describe("清單一列的狀態與排序（#202）", () => {
  const item = (id: string, over: Partial<WorkListItem>): WorkListItem => ({
    id, title: id, sourceKind: "mailbox", sourceName: "", externalRef: null, workRef: null,
    employee: { id: "e", displayName: "E", roleNote: null }, workTypeId: "support", round: 1, verdict: null, dueAt: null,
    priority: "normal", due: { kind: "none" }, spotCheck: false, check: null, ...over,
  });

  it("虛構資料：s14、k13 是第一個沒通過的檢查，c11、j06 檢查中，其他沒有", async () => {
    const { awaiting } = await list(db, "manager");
    const checks = Object.fromEntries(awaiting.map((i) => [i.id, i.check]));
    expect(checks).toEqual({
      s14: { status: "fail", name: "quote-match" },
      k13: { status: "fail", name: "required-fields" },
      c12: null,
      j11: null,
      k17: null,
      c11: { status: "pending" },
      j06: { status: "pending" },
    });
    expect(K13_CHECKS.filter((c) => c.status === "fail").map((c) => c.name)).toEqual(["required-fields"]);
  });

  it("rowStatus：檢查、期限（逾期／今天／明天）最多兩個；兩者都沒有時才寫抽查", () => {
    expect(rowStatus(item("a", { check: { status: "fail", name: "tone" }, due: { kind: "overdue", days: 1 }, spotCheck: true }))).toEqual([
      { kind: "checkFail", name: "tone" },
      { kind: "due", due: { kind: "overdue", days: 1 } },
    ]);
    expect(rowStatus(item("b", { check: { status: "pending" }, due: { kind: "inDays", days: 2 } }))).toEqual([{ kind: "checkPending" }]);
    expect(rowStatus(item("c", { due: { kind: "today" } }))).toEqual([{ kind: "due", due: { kind: "today" } }]);
    expect(rowStatus(item("d", { due: { kind: "tomorrow" }, spotCheck: true }))).toEqual([{ kind: "due", due: { kind: "tomorrow" } }]);
    expect(rowStatus(item("e", { due: { kind: "inDays", days: 5 }, spotCheck: true }))).toEqual([{ kind: "spot" }]);
    expect(rowStatus(item("f", {}))).toEqual([]);
  });

  it("sortAwaiting：沒通過 → 逾期 → 今天或明天 → 其他；前三組逾期天數多的在前，其餘維持原順序", () => {
    const sorted = sortAwaiting([
      item("other1", { due: { kind: "inDays", days: 4 } }),
      item("soon", { due: { kind: "tomorrow" } }),
      item("over1", { due: { kind: "overdue", days: 1 } }),
      item("failOld", { check: { status: "fail", name: "x" } }),
      item("over5", { due: { kind: "overdue", days: 5 } }),
      item("today", { due: { kind: "today" } }),
      item("failOver", { check: { status: "fail", name: "x" }, due: { kind: "overdue", days: 3 } }),
      item("pending", { check: { status: "pending" } }),
    ]);
    expect(ids(sorted)).toEqual(["failOver", "failOld", "over5", "over1", "soon", "today", "other1", "pending"]);
  });
});
