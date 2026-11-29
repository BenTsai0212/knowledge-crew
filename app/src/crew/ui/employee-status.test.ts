// 員工卡的一句目前狀態（#205）：employeeStatus() 依序取第一個符合的，與 needsDecision()。以建議的經過（HistoryStep）的小例子檢查；
// 虛構資料的四種狀態在 employees.test.ts。
import { describe, expect, it } from "vitest";
import { employeeStatus, needsDecision } from "./employee-status";
import type { HistoryStep } from "./suggestion-history";

const day = (n: number) => new Date(Date.UTC(2026, 9, n, 12)).toISOString();
const work = (title: string) => ({ id: title, title, sourceKind: "mailbox" as const, sourceName: "inbox", externalRef: null });
const basis = (from: number, to: number) => [from, to].map((n) => ({ reviewId: `r${n}`, at: day(n), assignment: null }));
const row = (over: Partial<Parameters<typeof employeeStatus>[0]> = {}) => ({
  employee: { id: "basil" },
  workTypeId: "docs",
  level: "item" as const,
  suggestion: null,
  nextSpot: false,
  lastResetSpot: false,
  ...over,
});
const proposed = (n: number): HistoryStep => ({ kind: "proposed", at: day(n), basis: basis(1, n) });
const relax = (n: number): HistoryStep => ({ kind: "relax", at: day(n), actor: "manager" });
const effective = (n: number): HistoryStep => ({ kind: "effective", at: day(n), assignment: null });
const revoke = (n: number): HistoryStep => ({ kind: "revoke", at: day(n), actor: "manager" });
const reset = (n: number, title = "t"): HistoryStep => ({ kind: "autoReset", at: day(n), assignment: work(title) });

describe("employeeStatus", () => {
  it("1. 有建議時一律是建議（依據帳本看不到時沒有日期）", () => {
    const suggestion = { count: 10, basisReviewId: "r10", basisReviewIds: ["r1", "r10"] };
    expect(employeeStatus(row({ suggestion }), [], [proposed(3), relax(4), revoke(5)])).toEqual({ kind: "suggestion", basis: { count: 10, from: null, to: null } });
  });

  it("2. 只看標記處：同意的時間、依據（同意前最後一次提出）、生效的時間與下一件抽查", () => {
    expect(employeeStatus(row({ level: "light", nextSpot: true }), [], [proposed(3), relax(4), effective(5)])).toEqual({
      kind: "light",
      agreedAt: day(4),
      nextSpot: true,
      basis: { count: 2, from: day(1), to: day(3) },
      effectiveAt: day(5),
    });
    // 還沒有同意後的驗收：effectiveAt 是 null；上一輪的生效不算
    expect(employeeStatus(row({ level: "light" }), [], [relax(2), effective(3), revoke(4), proposed(6), relax(7)])).toMatchObject({ agreedAt: day(7), effectiveAt: null, basis: { to: day(6) } });
    // 看不到同意的事件
    expect(employeeStatus(row({ level: "light" }), [], [])).toEqual({ kind: "light", agreedAt: null, nextSpot: false, basis: null, effectiveAt: null });
  });

  it("3、4. 全部看：最近一次改回是做錯了（標題、抽查）或你改回（原本從哪天起只看標記處）", () => {
    expect(employeeStatus(row({ lastResetSpot: true }), [], [relax(2), effective(3), reset(5, "報價單")])).toEqual({ kind: "reset", at: day(5), spot: true, title: "報價單" });
    expect(employeeStatus(row(), [], [relax(2), effective(3), revoke(6)])).toEqual({ kind: "revoke", at: day(6), since: day(3) });
    // 還沒生效就收回：since 是同意的時間
    expect(employeeStatus(row(), [], [relax(2), revoke(2)])).toEqual({ kind: "revoke", at: day(2), since: day(2) });
    // 兩種都有時取最近的
    expect(employeeStatus(row(), [], [relax(1), reset(2), relax(3), revoke(4)])).toMatchObject({ kind: "revoke", since: day(3) });
    expect(employeeStatus(row(), [], [relax(1), revoke(2), relax(3), effective(4), reset(5)])).toMatchObject({ kind: "reset", at: day(5) });
  });

  it("5. 都沒有：null（只有提出、還沒同意時也是）", () => {
    expect(employeeStatus(row(), [], [])).toBeNull();
    expect(employeeStatus(row(), [], [proposed(3)])).toBeNull();
  });
});

describe("needsDecision", () => {
  const suggestion = { kind: "suggestion" as const, basis: { count: 10, from: null, to: null } };
  it("能驗收的身分有建議或新提的守則時是 true；不能驗收的身分一律是 false", () => {
    expect(needsDecision(true, [{ status: suggestion }], 0)).toBe(true);
    expect(needsDecision(true, [{ status: null }], 1)).toBe(true);
    expect(needsDecision(true, [{ status: null }], 0)).toBe(false);
    expect(needsDecision(false, [{ status: suggestion }], 1)).toBe(false);
  });
});
