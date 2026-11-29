// 交辦的到期日與優先順序（#133）：交辦表單可以填到期日與優先順序（#209 起收在「選填」），「工作與驗收」顯示相對期限（#193）與「高」優先；
// demo 的今天固定（client/crew/demo.json 的 today），逾期 N 天、明天到期、N 天後到期不隨真實日期改變。1280 與 390 都不橫向捲動。
// 只在有 crew/demo.json 的客戶執行；/api/ask 是假的回應（openApp）。
import { expect, test, type Page } from "@playwright/test";
import { openApp, switchIdentity } from "./support/app";
import { readClientJson } from "./support/client";
import { assignListItem, assignmentTitle, crewFill, ct, employeeName, gotoCrewSection, hasCrewDemo, openCrew, reviewPanel } from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 crew 頁）");

// 交辦的一句話（使用者輸入的內容，不是介面文字）
const TITLE = "E2E：月底前回覆保固詢問";
const demoToday = hasCrewDemo ? readClientJson<{ today?: string }>("crew/demo.json").today : undefined;

const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const reviewList = (page: Page) => page.getByRole("navigation", { name: ct.review.listLabel });
const listItem = (page: Page, title: string) => reviewList(page).getByRole("button").filter({ hasText: title });
// 相對期限的文字（#193）：demo 的今天是 2026-11-20
const overdueText = (days: number) => crewFill(ct.common.dueOverdueDays, { days });

async function openAsManager(page: Page): Promise<void> {
  await openApp(page);
  await switchIdentity(page, "manager");
  await openCrew(page);
}

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test.describe(`${viewport.width}`, () => {
    test.use({ viewport });

    test("工作與驗收：待驗收的清單與面板顯示相對期限（逾期 N 天、3 天內、還早）與「高」優先", async ({ page }) => {
      expect(demoToday).toBe("2026-11-20");
      await openAsManager(page);
      await gotoCrewSection(page, ct.common.sectionWorks);

      // #202：列上只放系統檢查與期限（逾期、今天、明天到期；2 天以上不顯示），優先順序不在列上（在面板的「詳細」）
      const due = (item: ReturnType<typeof listItem>) => item.locator("[data-due]");
      const s14 = listItem(page, assignmentTitle("s14"));
      // s14 的到期日是 11/18（逾期）：列上寫「逾期」，接在沒通過的檢查之後
      await expect(s14.getByText(crewFill(ct.review.rowCheckFail, { check: ct.glossary.checkQuoteMatch }), { exact: true })).toBeVisible();
      await expect(due(s14)).toHaveText(ct.review.rowOverdue);
      await expect(due(s14)).toHaveAttribute("data-due", "overdue");
      await expect(s14.getByText(ct.common.priorityHigh, { exact: true })).toHaveCount(0);
      // j11 的到期日是 11/21：明天到期
      const j11 = listItem(page, assignmentTitle("j11"));
      await expect(due(j11)).toHaveText(ct.common.dueTomorrow);
      await expect(due(j11)).toHaveAttribute("data-due", "tomorrow");
      // c11 的到期日是 11/22（2 天後）、k13 是 12/04：不顯示期限
      await expect(due(listItem(page, assignmentTitle("c11")))).toHaveCount(0);
      await expect(due(listItem(page, assignmentTitle("k13")))).toHaveCount(0);
      // 沒有到期日、優先順序高的 j06：不顯示期限也不標「高」
      const j06 = listItem(page, assignmentTitle("j06"));
      await expect(due(j06)).toHaveCount(0);
      await expect(j06.getByText(ct.common.priorityHigh, { exact: true })).toHaveCount(0);

      // 逾期是紅色（danger），明天到期是黃色（warning），兩者不同色
      const color = (el: ReturnType<Page["locator"]>) => el.evaluate((node) => getComputedStyle(node).color);
      expect(await color(due(s14))).not.toBe(await color(due(j11)));

      await s14.click();
      const panel = reviewPanel(page, assignmentTitle("s14"));
      await expect(panel.locator(".crew-review__head .crew-due")).toHaveText(overdueText(2));
      // #195：優先順序與到期日放在「詳細」裡
      await panel.locator(".crew-review__line summary.ui-tip__link").click();
      await expect(panel.locator(".crew-review__line .ui-tip__body")).toContainText(ct.review.detailsPriorityHigh);
      expect(await noHorizontalScroll(page)).toBe(true);
    });

    test("交辦一件有到期日、優先順序高的工作（#209：填在「選填」）：最近交辦不顯示期限與優先，交件後「工作」顯示「明天到期」與「高」", async ({ page }) => {
      await openAsManager(page);
      await gotoCrewSection(page, ct.common.sectionAssignments);
      const form = page.getByRole("form", { name: ct.assign.formTitle });
      await form.getByText(ct.assign.optionalSummary, { exact: true }).click();
      const due = form.getByLabel(ct.assign.fieldDue, { exact: true });
      const priority = form.getByLabel(ct.assign.fieldPriority, { exact: true });
      // 預設：沒有到期日、一般
      await expect(due).toHaveValue("");
      await expect(priority).toHaveValue("normal");
      expect(await noHorizontalScroll(page)).toBe(true);

      await form.getByRole("textbox", { name: ct.assign.fieldTitle, exact: true }).fill(TITLE);
      await form.getByRole("group", { name: ct.assign.fieldEmployee }).getByRole("radio", { name: new RegExp(employeeName("rowan")) }).check();
      await due.fill("2026-11-21");
      await priority.selectOption("high");
      await form.getByRole("button", { name: ct.assign.submit, exact: true }).click();

      const item = assignListItem(page, TITLE);
      await expect(item.getByText(ct.assign.statusNotSubmitted, { exact: true })).toBeVisible();
      // 最近交辦只有標題與員工・狀態（#209）：不顯示相對期限與優先
      await expect(item.locator(".crew-due")).toHaveCount(0);
      await expect(item.locator("[data-due]")).toHaveCount(0);
      await expect(item.getByText(ct.common.priorityHigh, { exact: true })).toHaveCount(0);
      // 送出後表單回到預設
      await expect(due).toHaveValue("");
      await expect(priority).toHaveValue("normal");

      // 沒填到期日與優先順序：照樣交辦，出現在最上面
      const plain = "E2E：沒有到期日的交辦";
      await form.getByRole("textbox", { name: ct.assign.fieldTitle, exact: true }).fill(plain);
      await form.getByRole("button", { name: ct.assign.submit, exact: true }).click();
      const plainItem = assignListItem(page, plain);
      await expect(plainItem.getByText(ct.assign.statusNotSubmitted, { exact: true })).toBeVisible();
      await expect(page.getByRole("region", { name: ct.assign.listTitle }).getByRole("listitem").first()).toContainText(plain);
      await expect(plainItem.getByText(ct.common.priorityHigh, { exact: true })).toHaveCount(0);

      // 模擬交件後，「工作」的待驗收顯示到期日，面板的「詳細」有「高」
      await item.getByRole("button", { name: ct.assign.simulate, exact: true }).click();
      await expect(item.getByText(ct.assign.statusAwaitingReview, { exact: true })).toBeVisible();
      await gotoCrewSection(page, ct.common.sectionWorks);
      await expect(listItem(page, TITLE).locator("[data-due]")).toHaveText(ct.common.dueTomorrow);
      await listItem(page, TITLE).click();
      const panel = reviewPanel(page, TITLE);
      await panel.locator(".crew-review__line summary.ui-tip__link").click();
      await expect(panel.locator(".crew-review__line .ui-tip__body")).toContainText(ct.review.detailsPriorityHigh);
      expect(await noHorizontalScroll(page)).toBe(true);
    });
  });
}
