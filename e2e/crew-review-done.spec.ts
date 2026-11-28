// 已驗收的工作（#197，設計規格 v5；畫面以 docs/crew/design/v5/screens/13d、13e 為準）：1280 與 390 各跑一次。
// j15（已通過，13e）：「已通過」徽章、沒有審查方式徽章與兩格、一行說明的「當時抽查」、當時的請你確認與系統檢查、「通過後發現錯誤？」只給能驗收的身分；
// k01（已補記錯誤，13d）：經過的三列、沒有「通過後發現錯誤？」、交件是通過的版本；
// j15 補記錯誤（對話框）→ 面板換成 13d 的樣子、焦點在經過的新一列 → 員工頁的 Juniper × 程式修改是全部看。
// 只在有 crew/demo.json 的客戶執行；/api/ask 一律是 page.route 的假回應（openApp）。
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { openApp, switchIdentity } from "./support/app";
import { assignmentTitle, crewContent, crewFill, ct, gotoCrewSection, hasCrewDemo, openCrew, reviewPanel, shortDay, trustRow } from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 crew 頁）");

const history = (panel: Locator) => panel.getByRole("list", { name: ct.review.historyLabel, exact: true });
const correctionButton = (panel: Locator) => panel.getByRole("button", { name: ct.review.correctionOpen, exact: true });
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await testInfo.attach(`review-done-${name}-${page.viewportSize()!.width}px.png`, { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
}

async function openWork(page: Page, id: string): Promise<Locator> {
  await gotoCrewSection(page, ct.common.sectionWorks);
  const title = assignmentTitle(id);
  await page.getByRole("navigation", { name: ct.review.listLabel }).getByRole("button").filter({ hasText: title }).click();
  const panel = reviewPanel(page, title);
  await expect(panel).toBeVisible();
  return panel;
}

/** k01 較早驗收、不在最近驗收過的清單：從工作帳本「只看退回」的「事後更正」點進去 */
async function openK01(page: Page): Promise<Locator> {
  await gotoCrewSection(page, ct.common.sectionRecords);
  await crewContent(page).getByRole("combobox", { name: new RegExp(`^${ct.ledger.filterEvent}`) }).selectOption({ label: ct.ledger.eventReturned });
  const row = page.getByRole("table", { name: ct.ledger.listLabel }).locator("tbody").getByRole("row").filter({ hasText: ct.ledger.kindCorrected });
  await row.getByRole("button", { name: assignmentTitle("k01"), exact: true }).click();
  const panel = reviewPanel(page, assignmentTitle("k01"));
  await expect(panel).toBeVisible();
  return panel;
}

/** 已驗收的標題列：「已通過」徽章；沒有審查方式徽章、「只看標記處｜這次全部看」、結論與決定列 */
async function expectDecidedHead(panel: Locator): Promise<void> {
  await expect(panel.locator(".crew-review__title-row .ui-badge--ok")).toHaveText(ct.review.verdictAccepted);
  await expect(panel.locator(".ui-badge--item, .ui-badge--light, .ui-badge--spot")).toHaveCount(0);
  await expect(panel.getByRole("group", { name: ct.review.wayLabel, exact: true })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: ct.review.fullOnce, exact: true })).toHaveCount(0);
  await expect(panel.locator(".crew-verdict")).toHaveCount(0);
  await expect(panel.locator(".crew-review__decision")).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await openApp(page);
  await switchIdentity(page, "manager");
  await openCrew(page);
});

for (const width of [1280, 390]) {
  test.describe(`${width}`, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 900 } });

    test("j15（已通過）：當時抽查、當時的請你確認與系統檢查、「通過後發現錯誤？」；沒有經過", async ({ page }, testInfo) => {
      const panel = await openWork(page, "j15");
      await expectDecidedHead(panel);
      const line = panel.locator(".crew-review__line");
      await expect(line).toContainText(ct.review.thenSpot);
      await expect(line).toContainText(crewFill(ct.review.decidedAccepted, { date: shortDay("2026-11-07T15:00:00+08:00") }));
      const pane = panel.getByRole("region", { name: ct.review.paneThenLabel, exact: true });
      await expect(pane).toBeVisible();
      await expect(pane.locator(".ui-check")).not.toHaveCount(0);
      await expect(panel.locator(".crew-review__mark-each")).toHaveCount(0);
      await expect(history(panel)).toHaveCount(0);
      await expect(correctionButton(panel)).toBeVisible();
      expect(await noHorizontalScroll(page)).toBe(true);
      await shot(page, testInfo, "j15");
    });

    test("k01（已補記錯誤）：經過三列依時間排列、沒有「通過後發現錯誤？」、交件是通過的版本", async ({ page }, testInfo) => {
      const panel = await openK01(page);
      await expectDecidedHead(panel);
      await expect(panel.locator(".crew-review__line")).toContainText(ct.review.thenItem);
      const steps = history(panel).getByRole("listitem");
      await expect(steps).toHaveCount(3);
      await expect(steps.nth(0)).toContainText(crewFill(ct.review.historyReturned, { reason: ct.review.reasonWrong }));
      await expect(steps.nth(1)).toContainText(crewFill(ct.review.historyAccepted, { round: 2, way: ct.review.thenItem }));
      await expect(steps.nth(2)).toContainText(ct.review.correctionTitle);
      await expect(steps.nth(2)).toContainText(ct.review.historyCounted);
      await expect(steps.locator("time")).toHaveText(["2026-09-02T15:00:00+08:00", "2026-09-03T14:00:00+08:00", "2026-09-04T16:00:00+08:00"].map(shortDay));
      await expect(panel.getByRole("region", { name: ct.review.paneThenLabel, exact: true })).toHaveCount(0);
      await expect(correctionButton(panel)).toHaveCount(0);
      await expect(panel.getByRole("article", { name: crewFill(ct.review.passedVersion, { name: ct.review.deliverableKb }), exact: true })).toBeVisible();
      expect(await noHorizontalScroll(page)).toBe(true);
      await shot(page, testInfo, "k01");
    });

    test("j15 補記錯誤 → 面板變成 13d 的樣子、焦點在經過的新一列 → Juniper × 程式修改是全部看", async ({ page }, testInfo) => {
      const panel = await openWork(page, "j15");
      await correctionButton(panel).click();
      const dialog = page.getByRole("dialog", { name: ct.review.correctionTitle, exact: true });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("textbox", { name: ct.review.correctionNote, exact: true })).toBeFocused();
      await expect(dialog.getByRole("checkbox", { name: ct.review.correctionNotInPoints, exact: true })).toBeVisible();
      await expect(dialog.getByRole("checkbox", { name: ct.review.returnAsGuideline, exact: true })).toBeVisible();
      await expect(dialog.getByText(ct.review.correctionConsequence, { exact: true })).toBeVisible();
      await expect(dialog.locator(".ui-btn--ink")).toHaveText(ct.review.correctionSubmit);
      expect(await noHorizontalScroll(page)).toBe(true);
      await shot(page, testInfo, "dialog");
      await dialog.getByRole("textbox", { name: ct.review.correctionNote, exact: true }).fill("Hint text overflows on mobile");
      await dialog.getByRole("button", { name: ct.review.correctionSubmit, exact: true }).click();

      await expect(dialog).toHaveCount(0);
      const steps = history(panel).getByRole("listitem");
      await expect(steps).toHaveCount(2);
      await expect(steps.nth(0)).toContainText(crewFill(ct.review.historyAccepted, { round: 1, way: ct.review.thenSpot }));
      await expect(steps.nth(1)).toContainText(crewFill(ct.review.historyNote, { note: "Hint text overflows on mobile" }));
      await expect(steps.nth(1)).toBeFocused();
      await expect(correctionButton(panel)).toHaveCount(0);
      await expectDecidedHead(panel);
      expect(await noHorizontalScroll(page)).toBe(true);
      await shot(page, testInfo, "j15-corrected");

      await gotoCrewSection(page, ct.common.sectionEmployees);
      await expect(trustRow(page, "juniper", "dev").locator(".crew-level-badge")).toHaveText(crewFill(ct.trust.levelBadge, { level: ct.trust.levelItem }));
    });
  });
}

test("一般員工（不能驗收）：已通過的工作沒有「通過後發現錯誤？」", async ({ page }) => {
  await switchIdentity(page, "staff");
  await gotoCrewSection(page, ct.common.sectionWorks);
  const recent = page.getByRole("navigation", { name: ct.review.listLabel }).getByRole("button").filter({ hasText: ct.review.verdictAccepted }).first();
  await recent.click();
  const panel = crewContent(page).getByRole("article").first();
  await expectDecidedHead(panel);
  await expect(panel.getByRole("region", { name: ct.review.paneThenLabel, exact: true })).toBeVisible();
  await expect(correctionButton(panel)).toHaveCount(0);
});
