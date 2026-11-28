// 經過的意見摘要（#197，13d）：第一句
import { describe, expect, it } from "vitest";
import { firstClause } from "./Correction";

describe("firstClause", () => {
  it("到句尾標點為止，去掉句尾標點；逗號與分號不切", () => {
    expect(firstClause("退貨期限寫錯了。以合約為準")).toBe("退貨期限寫錯了");
    expect(firstClause("換貨期限寫成 14 天，合約是 7 天；客服依這條回覆了客戶")).toBe("換貨期限寫成 14 天，合約是 7 天；客服依這條回覆了客戶");
    expect(firstClause("Cutoff is 15:00, not 17:00. Fix it")).toBe("Cutoff is 15:00, not 17:00");
    expect(firstClause("Is it wrong? Yes")).toBe("Is it wrong");
  });

  it("小數點不切；沒有標點時是整段；空白是空字串", () => {
    expect(firstClause("Version 1.2 is wrong")).toBe("Version 1.2 is wrong");
    expect(firstClause("  寫錯了  ")).toBe("寫錯了");
    expect(firstClause("   ")).toBe("");
  });
});
