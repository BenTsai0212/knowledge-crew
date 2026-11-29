// 「沒被標成重點」與事後更正的統計（#168 PR 2，crew ADR 0008 第 14、15 點）：員工頁守則的「被標沒做到 N 次」、
// 紀錄的統計表（#210：「補記錯誤」欄與「?」裡的「其中錯在沒標記的地方 N 次」），以及由補記錯誤觸發的改回；員工卡的次數說明（missSummary）在 #205 拿掉。
// k13 對守則選「沒做到」後退回（做錯了、勾「沒被標成重點」）→ 員工頁的守則與紀錄的統計各加 1；k12 補記錯誤 → 統計與事件。
// 桌機 1280 與手機 390 各跑一次，截圖附在測試報告（`miss-*.png`）。只在有 crew/demo.json 的客戶執行；/api/ask 一律是 page.route 的假回應（openApp）。
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import type { DemoFile } from "../app/src/crew/demo/types";
import { openApp, switchIdentity } from "./support/app";
import { language, readClientJson } from "./support/client";
import { assignmentTitle, crewContent, crewFill, ct, employeeName, gotoCrewSection, gotoRecordsStats, hasCrewDemo, openCrew, openWork, returnDialog, reviewPanel, trustRow } from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 crew 頁）");

const guidelines = hasCrewDemo ? readClientJson<DemoFile>("crew/demo.json").guidelines : [];
const guidelineText = (id: string) => {
  const g = guidelines.find((x) => x.id === id)!;
  return g.decisions.find((d) => d.revisedText)?.revisedText?.[language] ?? g.text[language];
};

const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const report = (page: Page) => page.getByRole("table", { name: ct.trust.reportLabel });
const reportRow = (page: Page, employee: string, workType: string) =>
  report(page).locator(`tbody tr[data-employee="${employee}"][data-work-type="${workType}"]`);
// 欄的順序（#210）：員工、審查方式、驗收、一次就過、做錯了、抽查、補記錯誤
const reportCell = (page: Page, employee: string, workType: string, column: number) => reportRow(page, employee, workType).getByRole("cell").nth(column);
// 「補記錯誤」欄名旁的「?」：通過後才發現的錯；其中錯在沒標記的地方 N 次（表上各列的合計）
// 手機（719px 以下）表頭不顯示（ui-tbl 的堆疊，同設計稿的 tbl--stack），「?」只在桌機檢查
async function expectNotInPointsTip(page: Page, count: number): Promise<void> {
  if (page.viewportSize()!.width < 720) {
    await expect(report(page).locator("thead")).toBeHidden();
    return;
  }
  const head = report(page).locator("thead");
  await head.locator(`summary.ui-qmark[aria-label="${ct.trust.reportCorrectionsTipLabel}"]`).click();
  await expect(head.locator(".ui-tip__body").filter({ visible: true })).toHaveText(crewFill(ct.trust.reportCorrectionsTip, { count }));
  await page.keyboard.press("Escape");
}
// #205：次數的說明（原本審查方式列下方的 .crew-trust__miss）拿掉
const miss = (row: Locator) => row.locator(".crew-trust__miss");
// 「被標沒做到 N 次」：en 有單複數，只比對數字
const notDoneText = (count: number): string | RegExp =>
  ct.employees.guidelineNotDone.includes(", plural") ? new RegExp(`\\b${count}\\b`) : crewFill(ct.employees.guidelineNotDone, { count });
const employeeCard = (page: Page, id: string) => page.getByRole("region", { name: employeeName(id) }).filter({ has: page.locator(".crew-employees__top") });
const guidelineItem = (page: Page, employee: string, id: string) =>
  employeeCard(page, employee).locator(".crew-employees__guidelines").getByRole("listitem").filter({ hasText: guidelineText(id) });
// #205：「被標沒做到 N 次」在守則的「?」裡；打開後回傳說明
async function guidelineTip(item: Locator): Promise<Locator> {
  await item.locator(`summary.ui-qmark[aria-label="${ct.employees.guidelineTipLabel}"]`).click();
  return item.locator(".ui-tip__body");
}

async function shot(page: Page, testInfo: TestInfo, name: string, target?: Locator): Promise<void> {
  const body = target ? await target.screenshot() : await page.screenshot({ fullPage: true });
  await testInfo.attach(`miss-${name}-${page.viewportSize()!.width}px.png`, { body, contentType: "image/png" });
}


test.beforeEach(async ({ page }) => {
  await openApp(page);
  await switchIdentity(page, "manager");
  await openCrew(page);
});

for (const width of [1280, 390]) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 900 } });

    test("虛構資料：員工頁 Rowan 的 g01 被標沒做到 1 次；員工頁的審查方式與紀錄的統計的統計", async ({ page }, testInfo) => {
      await gotoCrewSection(page, ct.common.sectionEmployees);
      const g01 = guidelineItem(page, "rowan", "g01");
      await expect((await guidelineTip(g01)).locator(".crew-employees__guideline-not-done")).toHaveText(notDoneText(1));
      // 被標過沒做到的才列出
      await expect((await guidelineTip(guidelineItem(page, "linden", "g05"))).locator(".crew-employees__guideline-not-done")).toHaveCount(0);
      expect(await noHorizontalScroll(page)).toBe(true);
      await shot(page, testInfo, "employee-g01", g01);

      // #191：審查方式的列在「員工」的員工卡內，報表在「紀錄」的「看統計」
      // #205：員工卡的次數說明（補記錯誤、錯在沒標記的地方）與抽查的說明拿掉，次數在報表
      const rowan = trustRow(page, "rowan", "support");
      await expect(rowan).toBeVisible();
      await expect(miss(rowan)).toHaveCount(0);
      await expect(rowan.locator(".crew-trust__spot")).toHaveCount(0);
      await expect(miss(trustRow(page, "linden", "knowledge"))).toHaveCount(0);
      await expect(miss(trustRow(page, "juniper", "dev"))).toHaveCount(0);
      await expect(miss(trustRow(page, "sorrel", "content"))).toHaveCount(0);
      await shot(page, testInfo, "trust-rowan", rowan);

      await gotoRecordsStats(page);
      // 補記錯誤欄：Linden 的 k01-2；錯在沒標記的地方（Rowan 的 s12-1 退回＋Linden 的補記錯誤）在「?」裡
      for (const [employee, workType, count] of [["rowan", "support", "0"], ["linden", "knowledge", "1"], ["juniper", "dev", "0"], ["sorrel", "content", "0"]]) {
        const cell = reportCell(page, employee, workType, 6);
        await expect(cell).toHaveText(count);
        await expect(cell).toHaveAttribute("data-label", ct.trust.reportColumnCorrections);
      }
      await expectNotInPointsTip(page, 2);
      expect(await noHorizontalScroll(page)).toBe(true);
      await shot(page, testInfo, "report", report(page));
    });

    test("k13：守則選「沒做到」後退回（做錯了、沒被標成重點）→ 員工頁、員工頁的審查方式與紀錄的統計各加 1", async ({ page }) => {
      const panel = await openWork(page, "k13");
      // #195：按「逐條標記」才出現切換按鈕；守則列另有「?」（details 的 role 也是 group），只找逐條回饋的那一組
      await panel.locator(".crew-review__mark-each").click();
      const notDone = panel.locator(".crew-review__followed-list .crew-review__feedback").first().getByRole("button", { name: ct.review.feedbackGuidelineNotDone, exact: true });
      await notDone.click();
      await expect(notDone).toHaveAttribute("aria-pressed", "true");
      await panel.getByRole("button", { name: ct.review.return, exact: true }).click();
      const dialog = returnDialog(page);
      await dialog.getByRole("radio", { name: ct.review.reasonWrong, exact: true }).check();
      await dialog.getByRole("checkbox", { name: ct.review.correctionNotInPoints, exact: true }).check();
      await dialog.getByRole("button", { name: ct.review.confirmReturn, exact: true }).click();
      await expect(panel.getByText(ct.review.notInPointsShown, { exact: true })).toBeVisible();

      await gotoCrewSection(page, ct.common.sectionEmployees);
      await expect((await guidelineTip(guidelineItem(page, "linden", "g05"))).locator(".crew-employees__guideline-not-done")).toHaveText(notDoneText(1));

      await expect(miss(trustRow(page, "linden", "knowledge"))).toHaveCount(0);
      await gotoRecordsStats(page);
      // 做錯了加 1、補記錯誤不變；錯在沒標記的地方加 1
      await expect(reportCell(page, "linden", "knowledge", 4)).toHaveText("2");
      await expect(reportCell(page, "linden", "knowledge", 6)).toHaveText("1");
      await expectNotInPointsTip(page, 3);
      expect(await noHorizontalScroll(page)).toBe(true);
    });

    test("k12 補記錯誤 → 統計的補記錯誤加 1，數字切回事件是「補記錯誤」；事件有「補記錯誤後自動改回全部看」", async ({ page }, testInfo) => {
      const panel = await openWork(page, "k12");
      await panel.getByRole("button", { name: ct.review.correctionOpen, exact: true }).click();
      await panel.getByRole("textbox", { name: ct.review.correctionNote, exact: true }).fill("Cutoff is 15:00, not 17:00");
      await panel.getByRole("button", { name: ct.review.correctionSubmit, exact: true }).click();
      await expect(panel.getByRole("button", { name: ct.review.correctionOpen, exact: true })).toHaveCount(0);

      await gotoCrewSection(page, ct.common.sectionEmployees);
      await expect(miss(trustRow(page, "linden", "knowledge"))).toHaveCount(0);
      await gotoRecordsStats(page);
      const linden = reportRow(page, "linden", "knowledge");
      await expect(reportCell(page, "linden", "knowledge", 6)).toHaveText("2");
      expect(await noHorizontalScroll(page)).toBe(true);
      await shot(page, testInfo, "report-correction", linden);
      await reportCell(page, "linden", "knowledge", 6).getByRole("button").click();
      const events = page.getByRole("table", { name: ct.ledger.listLabel }).locator("tbody").getByRole("row");
      await expect(events).toHaveCount(2);
      for (const row of await events.all()) await expect(row).toHaveAttribute("data-kind", "corrected");
      await crewContent(page).getByRole("combobox", { name: ct.ledger.filterEvent, exact: true }).selectOption({ label: ct.ledger.eventLevel });
      await expect(events.first()).toContainText(ct.ledger.kindAutoResetCorrection);
    });
  });
}
