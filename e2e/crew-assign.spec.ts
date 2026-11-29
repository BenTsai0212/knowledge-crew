// 「交辦」少字版（#209，docs/crew/design/v5/screens/12-assign.html）：缺欄位時的錯誤摘要與焦點（#f=err）、交辦成功後出現在最近交辦、
// 模擬交件、待驗收的列點開驗收面板、「全部」到紀錄；最近交辦的列不顯示日期、來源與編號、工作類型、相對期限；手機 390 不破版。
// 每個 test 重新開頁，資料庫在瀏覽器記憶體中從 migration 與虛構資料重建。只在有 crew/demo.json 的客戶執行；/api/ask 是假的回應（openApp）。
import { expect, test, type Page } from "@playwright/test";
import { openApp, switchIdentity } from "./support/app";
import { assignListItem, crewContent, crewFill, ct, employeeName, gotoCrewSection, hasCrewDemo, openCrew, reviewPanel } from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 crew 頁）");

// 交辦的一句話（使用者輸入的內容，不是介面文字）
const TITLE = "E2E：回覆詢問發票抬頭的來信";
const ta = ct.assign;

async function openAssignAs(page: Page, identity: string): Promise<void> {
  await openApp(page);
  await switchIdentity(page, identity);
  await openCrew(page);
  await gotoCrewSection(page, ct.common.sectionAssignments);
}

const form = (page: Page) => page.getByRole("form", { name: ta.formTitle });
const list = (page: Page) => page.getByRole("region", { name: ta.listTitle });
const summary = (page: Page) => form(page).locator(".ui-error-summary");
const titleBox = (page: Page) => form(page).getByRole("textbox", { name: ta.fieldTitle, exact: true });
const employees = (page: Page) => form(page).getByRole("group", { name: ta.fieldEmployee });
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe("交辦（主管，桌機 1280）", () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test.beforeEach(async ({ page }) => openAssignAs(page, "manager"));

  test("缺欄位時送出不成功：錯誤摘要「還差 2 項」取得焦點，連結聚焦該欄，輸入後該欄的錯誤消失", async ({ page }) => {
    const before = await list(page).locator(".ui-row__title").allTextContents();
    await expect(summary(page)).toHaveCount(0);
    await form(page).getByRole("button", { name: ta.submit, exact: true }).click();

    await expect(summary(page)).toBeVisible();
    await expect(summary(page)).toBeFocused();
    await expect(summary(page)).toHaveAttribute("role", "alert");
    await expect(summary(page).getByText(crewFill(ta.errorSummary, { count: 2 }), { exact: true })).toBeVisible();
    await expect(summary(page).getByRole("link")).toHaveText([ta.fieldTitle, ta.fieldEmployee]);
    // 各欄下方的錯誤（danger、有圖示），並作為該欄的說明
    await expect(titleBox(page)).toHaveAccessibleDescription(ta.titleRequired);
    await expect(titleBox(page)).toHaveAttribute("aria-invalid", "true");
    await expect(employees(page)).toHaveAccessibleDescription(ta.employeeRequired);
    for (const text of [ta.titleRequired, ta.employeeRequired]) {
      const error = form(page).locator(".ui-field__error").filter({ hasText: text });
      await expect(error).toBeVisible();
      await expect(error.locator("svg")).toHaveCount(1);
    }

    // 點連結聚焦該欄（交給誰是第一張單選卡）
    await summary(page).getByRole("link", { name: ta.fieldEmployee, exact: true }).click();
    await expect(employees(page).getByRole("radio").first()).toBeFocused();
    await summary(page).getByRole("link", { name: ta.fieldTitle, exact: true }).click();
    await expect(titleBox(page)).toBeFocused();

    // 輸入後該欄的錯誤消失，摘要剩 1 項
    await titleBox(page).fill(TITLE);
    await expect(form(page).getByText(ta.titleRequired, { exact: true })).toHaveCount(0);
    await expect(summary(page).getByText(crewFill(ta.errorSummary, { count: 1 }), { exact: true })).toBeVisible();
    await expect(summary(page).getByRole("link")).toHaveText([ta.fieldEmployee]);
    await employees(page).getByRole("radio", { name: new RegExp(employeeName("rowan")) }).check();
    await expect(summary(page)).toHaveCount(0);
    await expect(form(page).getByText(ta.employeeRequired, { exact: true })).toHaveCount(0);
    // 沒有寫入
    await expect(list(page).locator(".ui-row__title")).toHaveText(before);
  });

  test("交辦成功後出現在最近交辦最上面（還沒交件＋模擬交件）；模擬交件後待驗收，點列打開驗收面板", async ({ page }) => {
    await titleBox(page).fill(TITLE);
    await employees(page).getByRole("radio", { name: new RegExp(employeeName("rowan")) }).check();
    await form(page).getByRole("button", { name: ta.submit, exact: true }).click();

    const item = assignListItem(page, TITLE);
    await expect(list(page).getByRole("listitem")).toHaveCount(3);
    await expect(list(page).getByRole("listitem").first()).toContainText(TITLE);
    await expect(item.locator(".ui-row__meta")).toContainText(employeeName("rowan"));
    await expect(item.locator(".ui-row__meta .crew-ai-mark")).toHaveCount(1);
    await expect(item.getByText(ta.statusNotSubmitted, { exact: true })).toBeVisible();
    await expect(titleBox(page)).toHaveValue("");
    await expect(summary(page)).toHaveCount(0);

    await item.getByRole("button", { name: ta.simulate, exact: true }).click();
    await expect(item.getByText(ta.statusAwaitingReview, { exact: true })).toBeVisible();
    // 待驗收的列整列是按鈕，沒有模擬交件
    await expect(item.getByRole("button", { name: ta.simulate })).toHaveCount(0);
    await item.getByRole("button").click();
    await expect(page.getByRole("heading", { level: 1, name: ct.common.sectionWorks, exact: true })).toBeVisible();
    await expect(reviewPanel(page, TITLE)).toBeVisible();
  });

  test("最近交辦：3 件，每列只有標題與員工・狀態；還沒交件與退回的列有模擬交件；「全部」到紀錄", async ({ page }) => {
    const rows = list(page).getByRole("listitem");
    await expect(rows).toHaveCount(3);
    await expect(list(page).locator(".ui-row__meta")).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      const meta = rows.nth(i).locator(".ui-row__meta > *");
      await expect(meta).toHaveCount(2);
      const status = await meta.nth(1).textContent();
      expect([ta.statusNotSubmitted, ta.statusAwaitingReview, ta.statusReturned, ta.statusAccepted]).toContain(status);
      const canSimulate = status === ta.statusNotSubmitted || status === ta.statusReturned;
      await expect(rows.nth(i).getByRole("button", { name: ta.simulate, exact: true })).toHaveCount(canSimulate ? 1 : 0);
    }
    // 拿掉交辦日期、來源與編號、工作類型、相對期限
    await expect(list(page).locator(".crew-assign__ref, .crew-due, [data-due], .badge")).toHaveCount(0);
    await expect(crewContent(page).locator(".crew-assign__more")).toHaveCount(0);

    await list(page).getByRole("button", { name: ta.listAll, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: ct.common.sectionRecords, exact: true })).toBeVisible();
  });
});

test.describe("交辦（主管，桌機 1280）：交給誰兩欄", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("四張單選卡排成 2×2；缺欄位時紅框包住整組，不與卡片邊框疊在一起", async ({ page }) => {
    await openAssignAs(page, "manager");
    const cards = employees(page).locator(".ui-choice");
    await expect(cards).toHaveCount(4);
    const boxes = await Promise.all([0, 1, 2, 3].map(async (i) => (await cards.nth(i).boundingBox())!));
    // 第一列兩張、第二列兩張，左右對齊
    expect(boxes[1].y).toBe(boxes[0].y);
    expect(boxes[1].x).toBeGreaterThan(boxes[0].x);
    expect(boxes[2].y).toBeGreaterThan(boxes[0].y);
    expect(boxes[2].x).toBe(boxes[0].x);
    expect(boxes[3].y).toBe(boxes[2].y);
    expect(boxes[3].x).toBe(boxes[1].x);

    await form(page).getByRole("button", { name: ta.submit, exact: true }).click();
    await expect(summary(page)).toBeFocused();
    const group = (await employees(page).locator(".ui-choice-group").boundingBox())!;
    const first = (await cards.nth(0).boundingBox())!;
    const last = (await cards.nth(3).boundingBox())!;
    // 整組的外框與卡片之間留有內距
    expect(first.x - group.x).toBeGreaterThan(2);
    expect(first.y - group.y).toBeGreaterThan(2);
    expect(group.x + group.width - (last.x + last.width)).toBeGreaterThan(2);
    expect(group.y + group.height - (last.y + last.height)).toBeGreaterThan(2);
  });
});

test.describe("交辦（主管，手機 390）", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("單選卡一欄、選填展開後不橫向捲動；缺欄位時也不破版", async ({ page }) => {
    await openAssignAs(page, "manager");
    const cards = employees(page).locator(".ui-choice");
    const [a, b] = [await cards.nth(0).boundingBox(), await cards.nth(1).boundingBox()];
    expect(b!.y).toBeGreaterThan(a!.y);
    expect(b!.x).toBe(a!.x);
    await form(page).getByText(ta.optionalSummary, { exact: true }).click();
    await expect(form(page).getByLabel(ta.fieldSource, { exact: true })).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
    await form(page).getByRole("button", { name: ta.submit, exact: true }).click();
    await expect(summary(page)).toBeFocused();
    expect(await noHorizontalScroll(page)).toBe(true);
  });
});

test.describe("交辦（一般員工，只能查看）", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("沒有表單與模擬交件，看得到最近交辦", async ({ page }) => {
    await openAssignAs(page, "staff");
    await expect(form(page)).toHaveCount(0);
    await expect(page.getByText(ta.readOnlyNote, { exact: true })).toBeVisible();
    await expect(list(page).getByRole("listitem")).toHaveCount(3);
    await expect(list(page).getByRole("button", { name: ta.simulate })).toHaveCount(0);
  });
});
