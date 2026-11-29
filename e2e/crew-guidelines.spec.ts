// 守則的畫面（#145，ADR 0007）：首頁的等你確認 → 員工頁確認 → 子導覽與摘要的數字改變 → 帳本的「確認守則」；
// 退回時記成守則；收回；staff 只看得到內容。1280 與 390 各跑一次主要流程。只在有 crew/demo.json 的客戶執行；/api/ask 是假的回應（openApp）。
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { DemoFile } from "../app/src/crew/demo/types";
import { gotoView, openApp, switchIdentity } from "./support/app";
import { language, readClientJson } from "./support/client";
import { assignmentTitle, crewContent, crewFill, crewSections, ct, employeeName, gotoCrewSection, hasCrewDemo, homeToday, openCrew, returnDialog, reviewPanel, workTypeName } from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 crew 頁）");

const guidelines = hasCrewDemo ? readClientJson<DemoFile>("crew/demo.json").guidelines : [];
const text = (id: string) => guidelines.find((g) => g.id === id)!.text[language];

const card = (page: Page, id: string) => page.getByRole("region", { name: employeeName(id) }).filter({ has: page.locator(".crew-employees__top") });
// 區塊名稱是「<員工> 的守則」（#153 第 5 點）
const section = (c: Locator) => c.locator(".crew-employees__guidelines");
const item = (c: Locator, guideline: string) => section(c).getByRole("listitem").filter({ hasText: guideline });
const employeesButton = (page: Page) => crewSections(page).getByRole("button", { name: ct.common.sectionEmployees, exact: true });
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
// 標題「守則 n 條・新提的 n 條」（#205）；沒有採用中的時是「守則」
const title = (c: Locator) => section(c).locator(".crew-employees__guidelines-title");
const summary = (active: number, pending: number) =>
  [active > 0 ? crewFill(ct.employees.guidelinesActive, { count: active }) : ct.employees.guidelinesTitle, pending > 0 ? crewFill(ct.employees.guidelinesNew, { count: pending }) : null]
    .filter((x) => x !== null)
    .join(ct.employees.guidelinesSeparator);
// 採用中的守則的「?」（#205：何時記下或採用、之後依照 N 次）；打開後回傳說明
async function tip(li: Locator): Promise<Locator> {
  await li.locator(`summary.ui-qmark[aria-label="${ct.employees.guidelineTipLabel}"]`).click();
  return li.locator(".ui-tip__body");
}

async function openAs(page: Page, identity: string): Promise<void> {
  await openApp(page);
  await switchIdentity(page, identity);
}

async function openEmployees(page: Page): Promise<void> {
  await openCrew(page);
  await gotoCrewSection(page, ct.common.sectionEmployees);
}

for (const width of [1280, 390]) {
  test(`主管（${width}）：首頁看到 Rowan 的守則等確認 → 員工頁確認 → 數字改變 → 帳本出現「確認守則」`, async ({ page }) => {
    test.skip(ct.employees.guidelinesActive.includes(", plural"), "標題的比對只寫了沒有單複數的語言");
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await openAs(page, "manager");
    expect(await gotoView(page, "home")).toBe(true);
    const decide = homeToday(page).getByRole("region", { name: ct.home.groupDecide, exact: true });
    const row = decide.getByRole("listitem").filter({ hasText: crewFill(ct.home.guidelineItem, { employee: "", workType: workTypeName("support") }).trim() });
    await expect(row).toContainText(employeeName("rowan"));
    await expect(row.getByText(ct.home.guidelineNote, { exact: true })).toBeVisible();
    await row.getByRole("button").click();

    await expect(employeesButton(page)).toHaveAttribute("aria-current", "page");
    // #191：「員工」的數字是等你決定的件數（Rowan 的守則 1＋Sorrel 的審查方式建議 1）
    await expect(employeesButton(page).locator(".ui-count")).toHaveText("2");
    const rowan = card(page, "rowan");
    await expect(rowan).toBeInViewport();
    await expect(title(rowan)).toHaveText(summary(1, 1));
    // 新提的排最前（#205：primary 框、全文、採用＝primary、改寫後採用、不採用＝ghost，沒有「?」）
    const pending = item(rowan, text("g02"));
    await expect(section(rowan).getByRole("listitem").first()).toContainText(text("g02"));
    await expect(pending).toHaveAttribute("data-status", "pending");
    for (const name of [ct.employees.guidelineConfirm, ct.employees.guidelineEditConfirm, ct.employees.guidelineDecline]) {
      await expect(pending.getByRole("button", { name, exact: true })).toBeVisible();
    }
    await expect(pending.getByRole("button", { name: ct.employees.guidelineConfirm, exact: true })).toHaveClass(/ui-btn--primary/);
    await expect(pending.getByRole("button", { name: ct.employees.guidelineDecline, exact: true })).toHaveClass(/ui-btn--ghost/);
    await expect(pending.locator("summary.ui-qmark")).toHaveCount(0);
    expect(await noHorizontalScroll(page)).toBe(true);
    await pending.getByRole("button", { name: ct.employees.guidelineConfirm, exact: true }).click();

    await expect(title(rowan)).toHaveText(summary(2, 0));
    // 確認守則後剩 Sorrel 的審查方式建議（#191 前只算守則，會歸零）
    await expect(employeesButton(page).locator(".ui-count")).toHaveText("1");
    await expect(item(rowan, text("g02")).getByRole("button", { name: ct.employees.guidelineRetire, exact: true })).toBeVisible();

    await gotoCrewSection(page, ct.common.sectionRecords);
    await crewContent(page).getByRole("combobox", { name: new RegExp(`^${ct.ledger.filterEvent}`) }).selectOption({ label: ct.ledger.eventGuideline });
    const first = page.getByRole("table", { name: ct.ledger.listLabel }).locator("tbody").getByRole("row").first();
    await expect(first).toContainText(ct.ledger.kindGuidelineConfirmed);
    await expect(first).toContainText(employeeName("rowan"));
    // 工作欄是守則的文字，點了追到來源交辦（s12）
    await first.getByRole("button").click();
    await expect(reviewPanel(page, assignmentTitle("s12"))).toBeVisible();
  });
}

test.describe("桌機 1280", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("主管：退回一件交件並記成守則 → 員工頁出現這條，「?」的來歷是「退回時記下」", async ({ page }) => {
    await openAs(page, "manager");
    await openCrew(page);
    await gotoCrewSection(page, ct.common.sectionWorks);
    const title = assignmentTitle("s14");
    await page.getByRole("navigation", { name: ct.review.listLabel }).getByRole("button").filter({ hasText: title }).click();
    const panel = reviewPanel(page, title);
    await panel.getByRole("button", { name: ct.review.return, exact: true }).click();
    // 退回對話框（#195）：「流程上的小問題」時「記成守則，之後照做」停用並說明；其他兩種可以勾，預設不勾
    const dialog = returnDialog(page);
    await dialog.getByRole("radio", { name: ct.review.reasonProcess, exact: true }).check();
    const check = dialog.getByRole("checkbox", { name: ct.review.returnAsGuideline, exact: true });
    await expect(check).toBeDisabled();
    await expect(dialog.getByText(ct.review.guidelineProcessHint, { exact: true })).toBeVisible();
    await dialog.getByRole("radio", { name: ct.review.reasonDifferentApproach, exact: true }).check();
    await expect(check).toBeEnabled();
    await expect(check).not.toBeChecked();
    await expect(dialog.getByText(ct.review.guidelineProcessHint, { exact: true })).toHaveCount(0);
    // 意見欄的標籤是「給 ○○ 的意見」
    await expect(dialog.getByRole("textbox", { name: employeeName("rowan") })).toBeVisible();
    for (const part of ct.review.returnNote.split("{employee}")) await expect(dialog.locator(".ui-field__label")).toContainText(part.trim());
    // 勾了但意見是空的：顯示錯誤並停下；改動意見後錯誤消失
    await check.check();
    const confirm = dialog.getByRole("button", { name: ct.review.confirmReturn, exact: true });
    await confirm.click();
    await expect(dialog.getByText(ct.review.guidelineNeedsNote, { exact: true })).toBeVisible();
    const note = "報價要附上有效期限";
    await dialog.getByRole("textbox").fill(note);
    await expect(dialog.getByText(ct.review.guidelineNeedsNote, { exact: true })).toHaveCount(0);
    await confirm.click();
    await expect(panel.getByText(ct.review.guidelineSaved, { exact: true })).toBeVisible();

    await gotoCrewSection(page, ct.common.sectionEmployees);
    const saved = item(card(page, "rowan"), note);
    await expect(saved).toBeVisible();
    await expect(await tip(saved)).toContainText(ct.employees.guidelineSavedOnReturn.replace("{date}", "").trim());
  });

  test("主管：收回一條守則 → 先問，確定後不再列出（#205：拿掉「已收回 N 條」，紀錄看得到）", async ({ page }) => {
    await openAs(page, "manager");
    await openEmployees(page);
    const rowan = card(page, "rowan");
    const active = item(rowan, text("g01"));
    await active.getByRole("button", { name: ct.employees.guidelineRetire, exact: true }).click();
    await expect(active.getByText(ct.employees.guidelineRetireAsk, { exact: true })).toBeVisible();
    await active.getByRole("group").getByRole("button", { name: ct.employees.guidelineRetire, exact: true }).click();

    await expect(item(rowan, text("g01"))).toHaveCount(0);
    // 已收回與不採用的摘要（details）拿掉了；只剩新提的 g02
    await expect(section(rowan).locator("details:not(.ui-tip)")).toHaveCount(0);
    await expect(section(rowan).getByRole("listitem")).toHaveCount(1);
    await expect(title(rowan)).toHaveText(summary(0, 1));
  });

  test("staff：看得到青翼專案的守則，沒有決定的按鈕，子導覽沒有數字", async ({ page }) => {
    await openAs(page, "staff");
    await openEmployees(page);
    const rowan = card(page, "rowan");
    await expect(item(rowan, text("g01"))).toBeVisible();
    await expect(item(rowan, text("g02"))).toBeVisible();
    await expect(item(card(page, "sorrel"), text("g03"))).toBeVisible();
    for (const name of [ct.employees.guidelineConfirm, ct.employees.guidelineEditConfirm, ct.employees.guidelineDecline, ct.employees.guidelineRetire]) {
      await expect(crewContent(page).getByRole("button", { name, exact: true })).toHaveCount(0);
    }
    // #205：「看那次退回」拿掉；採用中的守則照樣有「?」
    await expect(section(rowan).locator("button.link")).toHaveCount(0);
    await expect(await tip(item(rowan, text("g01")))).toContainText(ct.employees.guidelineFollowed.split("{")[0]);
    await expect(employeesButton(page).locator(".ui-count")).toHaveCount(0);
  });
});
