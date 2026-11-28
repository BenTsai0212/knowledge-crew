// 驗收面板的請你確認與系統檢查（#195）與逐條回饋（#168，crew ADR 0008 第 12～16 點）：純函式、readReviewPanel() 讀回的資料與面板的 HTML。
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fill } from "../../client/i18n";
import { clientConfig } from "../../client/load";
import { openDatabase, type Database } from "../../db/database";
import { createReview } from "../db/store";
import { crewMigrations } from "../db/migrate";
import { DEMO_RAW } from "../demo/load";
import { demoSeed } from "../demo/seed";
import { crewStrings } from "../i18n";
import { readReviewPanel } from "./review";
import { feedbackInput, feedbackItem, NO_MARKS, POINT_RESULTS, storedMarks, toggled } from "./review/feedback";
import { FeedbackToggle } from "./review/FeedbackMarks";
import { ReviewPanel } from "./review/ReviewPanel";
import { canReviewOf } from "./today";

const lang = clientConfig.client.defaultLanguage;
const t = crewStrings("review", lang);
const open = () => openDatabase(clientConfig, { migrations: crewMigrations, seed: demoSeed(DEMO_RAW, clientConfig) });
const panel = async (db: Database, identity: string, id: string) =>
  (await readReviewPanel(db, identity, lang, id, canReviewOf(clientConfig.access, identity)))!;
const render = (p: Awaited<ReturnType<typeof panel>>) =>
  renderToStaticMarkup(createElement(ReviewPanel, { anchor: { current: null }, panel: p, language: lang, saving: false, saveFailed: false, decide: async () => {} }));
const count = (html: string, text: string) => html.split(text).length - 1;

const DB_TIMEOUT = 20_000;

describe("逐條回饋的純函式", () => {
  it("同一對象最多選一個；再選一次已選的結果時取消", () => {
    const a = toggled(new Map<number, "ok" | "problem">(), 1, "ok");
    expect([...a]).toEqual([[1, "ok"]]);
    expect([...toggled(a, 1, "problem")]).toEqual([[1, "problem"]]);
    expect([...toggled(a, 1, "ok")]).toEqual([]);
  });

  it("沒有標記時不傳 feedback；有標記時重點依序號排序", () => {
    expect(feedbackInput(NO_MARKS)).toBeUndefined();
    const marks = { points: new Map([[2, "problem" as const], [1, "ok" as const]]), guidelines: new Map() };
    expect(feedbackInput(marks)).toEqual({ points: [{ ordinal: 1, result: "ok" }, { ordinal: 2, result: "problem" }] });
    expect(feedbackInput({ points: new Map(), guidelines: new Map([["g01", "not_done" as const]]) })).toEqual({ guidelines: [{ guidelineId: "g01", result: "not_done" }] });
  });

  it("組名的 {item} 是文字的前 20 字（以字元計）", () => {
    expect(feedbackItem("  短的  ")).toBe("短的");
    expect(feedbackItem("一二三四五六七八九十一二三四五六七八九十多出來")).toBe("一二三四五六七八九十一二三四五六七八九十");
    expect(feedbackItem("Uncertain entities (model numbers)")).toBe("Uncertain entities (");
  });

  it("已驗收的逐條回饋換成 Marks", () => {
    const m = storedMarks({ points: [{ ordinal: 2, result: "problem" }], guidelines: [{ guidelineId: "g05", result: "done" }] });
    expect([m.points.get(2), m.guidelines.get("g05")]).toEqual(["problem", "done"]);
  });
});

describe("readReviewPanel 與面板（#168）", { timeout: DB_TIMEOUT }, () => {
  let db: Database;
  beforeAll(async () => {
    db = await open();
  });
  afterAll(() => db.close());

  it("待驗收的 k13（manager）：請你確認與系統檢查兩區（#195）；「逐條標記」按鈕沒按下，切換按鈕不顯示", async () => {
    const k13 = await panel(db, "manager", "k13");
    expect(k13.feedback).toBeNull();
    const html = render(k13);
    // 拿掉「員工標出的」「系統檢查」分區與說明段落（#195）：兩區的標題是 h3（面板標題是 h2，不跳級）
    for (const old of ["crew-review-zone-self", "crew-review-zone-independent", "crew-review-followed-title"]) expect(html).not.toContain(old);
    expect(html).toMatch(/<h2 id="crew-review-title"/);
    expect(html).toMatch(/<h3 id="crew-review-points-title">.*<\/h3>/);
    expect(html).toContain(`<h3 id="crew-review-checks-title">${t.checks}</h3>`);
    expect(html).toContain(fill(t.guidelineRow, { text: k13.guidelines[0].text }));
    // 請你確認在系統檢查之前，重點在守則之前
    expect(html.indexOf('id="crew-review-points-title"')).toBeLessThan(html.indexOf("crew-review__followed-list"));
    expect(html.indexOf("crew-review__followed-list")).toBeLessThan(html.indexOf('id="crew-review-checks-title"'));
    const groups = k13.focus.points.length + k13.guidelines.length;
    expect(groups).toBeGreaterThan(1);
    // 逐條標記（#195，13a 的 #f=mark）：按鈕在「請你確認」的標題旁，未按時不顯示「沒問題／有問題」「做到／沒做到」；按下後的開關與保留見 e2e/crew-feedback.spec.ts
    expect(html).toMatch(new RegExp(`<button type="button" class="ui-btn ui-btn--sm crew-review__mark-each" aria-pressed="false">${t.markStart}</button>`));
    expect(html.indexOf('id="crew-review-points-title"')).toBeLessThan(html.indexOf("crew-review__mark-each"));
    expect(count(html, 'class="ui-seg crew-review__feedback" role="group"')).toBe(0);
    expect(count(html, `>${t.feedbackPointOk}<`)).toBe(0);
    expect(count(html, `>${t.feedbackGuidelineNotDone}<`)).toBe(0);
  });

  it("切換按鈕（#195：ui-seg）：一組兩個 aria-pressed 的按鈕，組名是前 20 字", () => {
    const html = renderToStaticMarkup(
      createElement(FeedbackToggle, { item: "答應的到貨日期", results: POINT_RESULTS, selected: "problem", onSelect: () => {}, t }),
    );
    expect(html).toContain(`class="ui-seg crew-review__feedback" role="group" aria-label="${fill(t.feedbackFor, { item: feedbackItem("答應的到貨日期") })}"`);
    expect(html).toContain(`data-result="ok" aria-pressed="false">${t.feedbackPointOk}<`);
    expect(html).toContain(`data-result="problem" aria-pressed="true">${t.feedbackPointProblem}<`);
    expect(html).not.toContain("chip");
  });

  it("已驗收的 k12：重點 1 沒問題、重點 2 有問題、守則 g05 做到是唯讀標籤，沒有按鈕與選填提示", async () => {
    const k12 = await panel(db, "manager", "k12");
    expect(k12.feedback).toEqual({
      points: [{ ordinal: 1, result: "ok" }, { ordinal: 2, result: "problem" }],
      guidelines: [{ guidelineId: "g05", result: "done" }],
    });
    const html = render(k12);
    expect(html).toContain(`id="crew-review-points-title"`);
    expect(html).not.toContain("crew-review__feedback\"");
    expect(html).not.toContain("crew-review__mark-each");
    expect(html).not.toContain('class="ui-seg crew-review__feedback" role="group"');
    expect(count(html, `data-result="ok">${t.feedbackPointOk}<`)).toBe(1);
    expect(count(html, `data-result="problem">${t.feedbackPointProblem}<`)).toBe(1);
    expect(count(html, `data-result="done">${t.feedbackGuidelineDone}<`)).toBe(1);
  });

  it("只能看的身分：沒有切換按鈕與選填提示", async () => {
    // 不能驗收（canDecide 為 false）的面板一律沒有按鈕；demo 中看得到 k13 的只能看身分也一樣
    const k13 = await panel(db, "manager", "k13");
    expect(render({ ...k13, canDecide: false })).not.toContain('class="ui-seg crew-review__feedback" role="group"');
    expect(render({ ...k13, canDecide: false })).not.toContain("crew-review__mark-each");
    for (const { id } of clientConfig.access.roles.filter((r) => !r.canReview)) {
      const p = await readReviewPanel(db, id, lang, "k13", false);
      if (p === null) continue;
      expect(p.canDecide, id).toBe(false);
      expect(render(p), id).not.toContain('class="ui-seg crew-review__feedback" role="group"');
      expect(render(p), id).toContain(t.viewOnlyNote);
    }
  });

  it("s12 的第 1 輪（s12-1，退回）：前幾輪列出 g01 沒做到與「這個錯沒有被標成重點」", async () => {
    const s12 = await panel(db, "manager", "s12");
    const first = s12.earlier.find((w) => w.round === 1)!;
    expect(first.review).toMatchObject({ verdict: "returned", reason: "wrong", notInPoints: true });
    expect(first.review!.feedback).toEqual([{ text: expect.stringMatching(/\S/), result: "not_done" }]);
    const html = render(s12);
    expect(html).toContain(t.notInPointsShown);
    expect(html).toContain(`data-result="not_done">${t.feedbackGuidelineNotDone}<`);
  });

  it("manager 對 k13 逐條回饋並退回（做錯了、沒被標成重點）：讀回後是唯讀標籤與 notInPointsShown", async () => {
    const own = await open();
    try {
      const before = await panel(own, "manager", "k13");
      const guideline = before.guidelines[0].id;
      await createReview(own, "manager", {
        workId: before.current.id,
        verdict: "returned",
        reason: "wrong",
        notInPoints: true,
        feedback: { points: [{ ordinal: 1, result: "problem" }], guidelines: [{ guidelineId: guideline, result: "not_done" }] },
      });
      const after = await panel(own, "manager", "k13");
      expect(after.returned).toEqual({ reason: "wrong", notInPoints: true });
      expect(after.feedback).toEqual({ points: [{ ordinal: 1, result: "problem" }], guidelines: [{ guidelineId: guideline, result: "not_done" }] });
      const html = render(after);
      expect(html).toContain(t.reasonWrong);
      expect(html).toContain(t.notInPointsShown);
      expect(html).not.toContain('role="group"');
      expect(html).toContain(`data-result="problem">${t.feedbackPointProblem}<`);
      expect(html).toContain(`data-result="not_done">${t.feedbackGuidelineNotDone}<`);
    } finally {
      await own.close();
    }
  });

  it("沒勾「沒被標成重點」的退回不顯示 notInPointsShown", async () => {
    const own = await open();
    try {
      const before = await panel(own, "manager", "k13");
      await createReview(own, "manager", { workId: before.current.id, verdict: "returned", reason: "wrong" });
      const after = await panel(own, "manager", "k13");
      expect(after.returned).toEqual({ reason: "wrong", notInPoints: false });
      expect(render(after)).not.toContain(t.notInPointsShown);
    } finally {
      await own.close();
    }
  });
});
