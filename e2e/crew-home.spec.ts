// 首頁的 crew 區塊（#217，設計規格 v5 第 3 節，畫面以 docs/crew/design/v5/screens/01-home.html 為準）：一般 build（含問答）。
// 頁首的一行與導覽按鈕、今天的工作（前 5 件，順序與工作清單相同）、等你決定、最近的變化；「AI 員工」的待驗收件數。
// crew-only 的 build 在 crew-only.spec.ts。只在有 crew/demo.json 的客戶執行；/api/ask 是假的回應（openApp）。
import { expect, test, type Page } from "@playwright/test";
import { gotoView, openApp, switchIdentity } from "./support/app";
import { access } from "./support/client";
import {
  assignmentTitle,
  crewFill,
  crewSections,
  ct,
  employeeCard,
  employeeName,
  hasCrewDemo,
  homeChanges,
  homeDecide,
  homeReviewRow,
  homeToday,
  reviewPanel,
  tourButton,
} from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 AI 員工）");

const manager = access.roles.find((r) => r.canReview)!;
const staff = access.roles.find((r) => !r.canReview && r.canUpload);
const guest = access.roles.find((r) => !r.canReview && !r.canUpload);

async function openHomeAs(page: Page, identity: string): Promise<void> {
  await openApp(page);
  await switchIdentity(page, identity);
  expect(await gotoView(page, "home")).toBe(true);
  await expect(page.locator(".home")).toBeVisible();
}

const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const rows = (page: Page) => homeToday(page).locator(".ui-list > li");
const crewBadge = (page: Page) => page.locator(':is(.primary-tabs, .mobile-tabbar, .nav-rail, .more-list) [data-view="crew"] .crew-tab-count');
const worksButton = (page: Page) => crewSections(page).getByRole("button", { name: ct.common.sectionWorks, exact: true });
const employeesButton = (page: Page) => crewSections(page).getByRole("button", { name: ct.common.sectionEmployees, exact: true });

test.describe("桌機 1280", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("主管：頁首一行與導覽按鈕；今天的工作 5 件、只有第一列是「驗收」、「全部 N 件」；兩欄左寬右窄", async ({ page }) => {
    await openHomeAs(page, manager.id);
    await expect(homeToday(page)).toBeVisible();
    const awaiting = Number(await crewBadge(page).locator('[aria-hidden="true"]').textContent());
    expect(awaiting).toBeGreaterThan(5);
    const decide = await homeDecide(page).locator(".ui-list > li").count();
    await expect(page.locator(".home__top .crew-home__summary")).toHaveText(crewFill(ct.home.summary, { awaiting, decide }));
    await expect(tourButton(page)).toBeVisible();

    await expect(rows(page)).toHaveCount(5);
    await expect(homeReviewRow(page)).toHaveCount(1);
    await expect(rows(page).first().locator(".crew-home__review")).toHaveText(ct.home.actionReview);
    await expect(rows(page).locator(".crew-home__chev")).toHaveCount(4);
    await expect(homeToday(page).getByRole("button", { name: crewFill(ct.home.all, { count: awaiting }), exact: true })).toBeVisible();

    // 兩欄：今天的工作在左、比右欄寬；等你決定與最近的變化在右欄上下
    const [left, side] = [(await homeToday(page).boundingBox())!, (await homeDecide(page).boundingBox())!];
    expect(side.x).toBeGreaterThan(left.x + left.width - 1);
    expect(left.width).toBeGreaterThan(side.width);
    expect((await homeChanges(page).boundingBox())!.y).toBeGreaterThan(side.y);
    expect(await noHorizontalScroll(page)).toBe(true);
  });

  test("主管：順序與工作清單相同（有問題的在前）；沒通過的列是 ✕ 與簡短原因，期限只寫逾期／今天／明天到期", async ({ page }) => {
    await openHomeAs(page, manager.id);
    const titles = await rows(page).locator(".ui-row__title").allTextContents();
    // 第一件是 Rowan 的 s14（報價核對沒通過）、第二件是 Linden 的 k13（必填欄位沒通過）
    expect(titles.slice(0, 2)).toEqual([assignmentTitle("s14"), assignmentTitle("k13")]);
    await expect(rows(page).locator(".crew-home__lead.is-bad")).toHaveCount(2);
    // 沒通過的原因是驗收面板結論用的簡短說明（#195）
    await expect(rows(page).first().locator(".crew-home__fail")).toHaveText(ct.glossary.checkQuoteMatchShort);
    await expect(rows(page).first()).toContainText(employeeName("rowan"));
    for (const due of await rows(page).locator("[data-due]").evaluateAll((els) => els.map((e) => e.getAttribute("data-due")))) {
      expect(["overdue", "today", "tomorrow"]).toContain(due);
    }

    expect(await gotoView(page, "crew")).toBe(true);
    await expect(worksButton(page)).toHaveAttribute("aria-current", "page");
    const list = page.getByRole("navigation", { name: ct.review.listLabel }).locator(".crew-review__item .ui-row__title");
    await expect(list.first()).toBeVisible();
    expect((await list.allTextContents()).slice(0, 5)).toEqual(titles);
  });

  test("主管：第一列打開那件的驗收面板；「全部 N 件」到「工作」；等你決定兩列到員工頁並捲到那位員工", async ({ page }) => {
    await openHomeAs(page, manager.id);
    const title = await rows(page).first().locator(".ui-row__title").textContent();
    await homeReviewRow(page).click();
    await expect(worksButton(page)).toHaveAttribute("aria-current", "page");
    await expect(reviewPanel(page, title!)).toBeVisible();

    expect(await gotoView(page, "home")).toBe(true);
    await homeToday(page).locator(".crew-home__foot").getByRole("button").click();
    await expect(worksButton(page)).toHaveAttribute("aria-current", "page");

    // 建議：「{AI} Sorrel 可以只看標記處了」；守則：「{AI} Rowan 提了一條守則」，小字是守則開頭
    for (const [id, item] of [
      ["sorrel", ct.home.decideItem],
      ["rowan", ct.home.guidelineItem],
    ] as const) {
      expect(await gotoView(page, "home")).toBe(true);
      const row = homeDecide(page).getByRole("button").filter({ hasText: crewFill(item, { employee: "" }).trim() });
      await expect(row).toContainText(employeeName(id));
      await row.click();
      await expect(employeesButton(page)).toHaveAttribute("aria-current", "page");
      await expect(employeeCard(page, id).getByRole("heading", { level: 2 })).toBeInViewport();
    }
  });

  test("主管：最近的變化 3 則（日期＋一句話），與鈴鐺面板的前 3 則相同", async ({ page }) => {
    await openHomeAs(page, manager.id);
    const items = homeChanges(page).locator(".crew-changes > li");
    await expect(items).toHaveCount(3);
    await expect(items.locator("time")).toHaveCount(3);
    const home = await items.allTextContents();
    await page.getByRole("button", { name: ct.changes.bell, exact: true }).click();
    const bell = page.locator("dialog.crew-changes-sheet .crew-changes > li");
    await expect(bell.first()).toBeVisible();
    expect((await bell.allTextContents()).slice(0, 3)).toEqual(home);
  });

  test("拿掉的元素不存在：分組、「開始驗收」「查看」、工作類型、入口小卡與「重新看導覽」", async ({ page }) => {
    await openHomeAs(page, manager.id);
    await expect(homeToday(page)).toBeVisible();
    for (const gone of [".crew-home__group", ".crew-home__primary", ".crew-home__employee", ".crew-tour-card", ".crew-tour-replay"]) await expect(page.locator(gone)).toHaveCount(0);
    await expect(homeToday(page).getByRole("button", { name: /^(開始驗收|查看)/ })).toHaveCount(0);
  });

  test("一般員工：只有看得到的工作、沒有「驗收」與等你決定、沒有頁首的一行，側欄沒有待驗收件數", async ({ page }) => {
    test.skip(staff === undefined, "沒有能上傳、不能審查的身分");
    await openHomeAs(page, staff!.id);
    await expect(homeToday(page)).toBeVisible();
    await expect(rows(page)).toHaveCount(3);
    await expect(homeReviewRow(page)).toHaveCount(0);
    await expect(rows(page).locator(".crew-home__chev")).toHaveCount(3);
    await expect(homeDecide(page)).toHaveCount(0);
    await expect(page.locator(".crew-home__summary")).toHaveCount(0);
    await expect(crewBadge(page)).toHaveCount(0);
    expect(await noHorizontalScroll(page)).toBe(true);
  });

  test("訪客：沒有可做的事，crew 的區塊與頁首的一行都不顯示", async ({ page }) => {
    test.skip(guest === undefined, "沒有不能審查也不能上傳的身分");
    await openHomeAs(page, guest!.id);
    await expect(page.locator(".home__documents")).toBeVisible();
    await expect(homeToday(page)).toHaveCount(0);
    await expect(homeDecide(page)).toHaveCount(0);
    await expect(homeChanges(page)).toHaveCount(0);
    await expect(page.locator(".crew-home__summary")).toHaveCount(0);
    await expect(crewBadge(page)).toHaveCount(0);
  });
});

test.describe("手機 390", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("主管：上下排列、整列可以點、不破版；分頁列的 AI 員工有待驗收件數", async ({ page }) => {
    await openHomeAs(page, manager.id);
    await expect(homeToday(page)).toBeVisible();
    await expect(rows(page)).toHaveCount(5);
    // 窄時上下：等你決定在今天的工作下方
    expect((await homeDecide(page).boundingBox())!.y).toBeGreaterThan((await homeToday(page).boundingBox())!.y);
    expect(await noHorizontalScroll(page)).toBe(true);
    // #182：AI 員工在底部分頁列的第 4 格，不在「更多」
    await expect(page.locator('.mobile-tabbar [data-view="crew"] .crew-tab-count [aria-hidden="true"]')).toHaveText(/^[1-9]\d*$/);

    await homeReviewRow(page).click();
    await expect(worksButton(page)).toHaveAttribute("aria-current", "page");
    expect(await noHorizontalScroll(page)).toBe(true);
  });

  test("一般員工：沒有「驗收」，不破版", async ({ page }) => {
    test.skip(staff === undefined, "沒有能上傳、不能審查的身分");
    await openHomeAs(page, staff!.id);
    await expect(homeToday(page)).toBeVisible();
    await expect(homeReviewRow(page)).toHaveCount(0);
    expect(await noHorizontalScroll(page)).toBe(true);
  });
});
