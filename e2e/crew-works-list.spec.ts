// 「工作」的清單（#202，設計規格 v5 的 13-works.html）：標題列「待驗收」＋件數＋「清單｜看板」，每列是標題、AI 員工與最多兩個狀態，
// 有問題的排在前面（s14 這類有沒通過檢查的在最前），沒有「最近驗收過」，底部「已驗收的工作在「紀錄」」到「紀錄」子頁。
// 只在有 crew/demo.json 的客戶執行；/api/ask 是假的回應（openApp）。
import { expect, test, type Page } from "@playwright/test";
import { openApp, switchIdentity } from "./support/app";
import { assignmentTitle, crewContent, crewFill, crewSections, ct, employeeName, gotoCrewSection, hasCrewDemo, openCrew, reviewPanel, worksViewSwitch } from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 crew 頁）");

const workList = (page: Page) => page.getByRole("navigation", { name: ct.review.listLabel });
const rows = (page: Page) => workList(page).locator(".ui-list > li");
// 有問題的排在前面：① 檢查沒通過 s14（逾期）、k13 ② 逾期 c12 ③ 明天到期 j11 ④ 其他依交辦時間 k17、c11、j06
const ORDER = ["s14", "k13", "c12", "j11", "k17", "c11", "j06"];
const fail = (check: string) => crewFill(ct.review.rowCheckFail, { check });

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test.describe(`${viewport.width}`, () => {
    test.use({ viewport });

    test("清單卡：待驗收＋件數＋清單｜看板；列的順序與狀態；沒有最近驗收過；「已驗收的工作在「紀錄」」到紀錄", async ({ page }) => {
      await openApp(page);
      await switchIdentity(page, "manager");
      await openCrew(page);
      await gotoCrewSection(page, ct.common.sectionWorks);

      const list = workList(page);
      await expect(list.getByRole("heading", { level: 2, name: ct.review.awaiting, exact: true })).toBeVisible();
      await expect(list.locator(".ui-card-head .ui-count--you")).toHaveText(String(ORDER.length));
      // 切換在卡片的標題列
      await expect(list.getByRole("group", { name: ct.common.viewLabel, exact: true })).toBeVisible();
      await expect(worksViewSwitch(page)).toHaveCount(1);
      // 沒有「最近驗收過」
      await expect(crewContent(page).getByText(ct.review.verdictAccepted, { exact: true })).toHaveCount(0);
      await expect(list.getByRole("heading", { level: 2 })).toHaveCount(1);

      await expect(rows(page).locator(".ui-row__title")).toHaveText(ORDER.map(assignmentTitle));
      const row = (id: string) => rows(page).nth(ORDER.indexOf(id)).locator(".ui-row__meta");
      // 每列：AI 標記＋員工名，再接最多兩個狀態
      await expect(row("s14").locator(":scope > *").first().locator(".crew-ai-mark")).toBeVisible();
      await expect(row("s14").locator(":scope > *").first()).toContainText(employeeName("rowan"));
      await expect(row("s14").locator(":scope > *")).toHaveCount(3);
      await expect(row("s14").locator(":scope > *").nth(1)).toHaveText(fail(ct.glossary.checkQuoteMatch));
      await expect(row("s14").locator(":scope > *").nth(1)).toHaveCSS("font-weight", "700");
      await expect(row("s14").locator(":scope > *").nth(2)).toHaveText(ct.review.rowOverdue);
      await expect(row("k13").locator(":scope > *").nth(1)).toHaveText(fail(ct.glossary.checkRequiredFields));
      await expect(row("c12").locator("[data-due]")).toHaveText(ct.review.rowOverdue);
      await expect(row("j11").locator("[data-due]")).toHaveText(ct.common.dueTomorrow);
      await expect(row("k17").locator(":scope > *").nth(1)).toHaveText(ct.review.rowSpot);
      await expect(row("c11").locator(":scope > *").nth(1)).toHaveText(ct.review.checkPending);
      await expect(row("j06").locator(":scope > *").nth(1)).toHaveText(ct.review.checkPending);
      // 來源、PR 編號、優先、輪次、工作類型不在列上
      await expect(row("j06")).not.toContainText("38");
      await expect(rows(page).getByText(ct.common.priorityHigh, { exact: true })).toHaveCount(0);
      // 抽查、檢查沒通過、逾期是不同的顏色（逾期與沒通過是 danger）
      const color = (el: ReturnType<Page["locator"]>) => el.evaluate((node) => getComputedStyle(node).color);
      expect(await color(row("s14").locator(":scope > *").nth(1))).toBe(await color(row("c12").locator("[data-due]")));
      expect(await color(row("c11").locator(":scope > *").nth(1))).toBe(await color(row("j11").locator("[data-due]")));

      if (viewport.width >= 720) {
        // 桌機：自動打開第一件（s14），那一列是選取
        await expect(reviewPanel(page, assignmentTitle("s14"))).toBeVisible();
        await expect(rows(page).first().getByRole("button")).toHaveAttribute("aria-current", "true");
      } else {
        // 手機：不自動打開
        await expect(crewContent(page).locator(".crew-review__panel")).toHaveCount(0);
      }

      await list.getByRole("button", { name: ct.review.recordsLink, exact: true }).click();
      await expect(crewSections(page).getByRole("button", { name: ct.common.sectionRecords, exact: true })).toHaveAttribute("aria-current", "page");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  });
}
