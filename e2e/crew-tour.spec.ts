// 第一次來的導覽（#122）：首頁頁首的「第一次來？看導覽」（#217：導覽結束後不再顯示）、5 步（#220）都切到對應的畫面並標出區塊、鍵盤與 Esc、桌機 1280 與手機 390。
// 不自動彈出：進入首頁時只有入口按鈕，沒有對話框（線上 demo 的「直接體驗」在 crew-only.spec.ts）。
// 只在有 crew/demo.json 的客戶執行；/api/ask 一律是 page.route 的假回應（openApp）。
import { expect, test, type Page } from "@playwright/test";
import { gotoView, openApp, switchIdentity } from "./support/app";
import { access } from "./support/client";
import { ct, hasCrewDemo, homeToday, REMOVED_TOUR_STEPS, TOUR, tourButton, tourDialog, walkTour } from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 AI 員工，不顯示導覽）");

const manager = access.roles.find((r) => r.canReview)!;

async function openHome(page: Page): Promise<void> {
  await openApp(page);
  await switchIdentity(page, manager.id);
  expect(await gotoView(page, "home")).toBe(true);
  await expect(homeToday(page)).toBeVisible();
}

const seen = (page: Page) => page.evaluate(() => localStorage.getItem("knowledge-crew.tour.seen"));

for (const viewport of [
  { name: "桌機 1280", size: { width: 1280, height: 800 }, keyboard: false },
  { name: "手機 390", size: { width: 390, height: 844 }, keyboard: true },
]) {
  test.describe(viewport.name, () => {
    test.use({ viewport: viewport.size });

    test("首頁頁首有「第一次來？看導覽」、不自動彈出；走完 5 步後按鈕不再顯示並記住看過", async ({ page }) => {
      await openHome(page);
      await expect(tourButton(page)).toBeVisible();
      await expect(tourDialog(page)).toHaveCount(0);
      // 按鈕在頁首（問候的右側或下方），在「今天的工作」上方
      await expect(page.locator(".home__top .ui-page-head__actions").getByRole("button", { name: ct.tour.homeButton, exact: true })).toBeVisible();
      expect((await tourButton(page).boundingBox())!.y).toBeLessThan((await homeToday(page).boundingBox())!.y);
      expect(await seen(page)).toBeNull();

      const walked = await walkTour(page, { keyboard: viewport.keyboard });
      // #220：走過的就是這 5 步；守則、抽查、補記錯誤三步不在導覽中
      expect(walked).toEqual(TOUR.map((s) => s.id));
      for (const gone of REMOVED_TOUR_STEPS) expect(walked).not.toContain(gone);
      expect(await seen(page)).toBe("1");
      expect(await gotoView(page, "home")).toBe(true);
      await expect(homeToday(page)).toBeVisible();
      await expect(tourButton(page)).toHaveCount(0);
    });
  });
}

test.describe("桌機 1280：「結束」與 Esc", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("按「第一次來？看導覽」開始；Esc 結束後按鈕不再顯示、記住看過，焦點在首頁的主標題", async ({ page }) => {
    await openHome(page);
    await tourButton(page).click();
    const dialog = tourDialog(page);
    await expect(dialog.getByRole("heading", { level: 2 })).toHaveText(ct.tour.todayTitle);
    // 螢幕閱讀器：對話框的名稱是這一步的標題，說明是這一步的一句話
    await expect(dialog).toHaveAccessibleName(ct.tour.todayTitle);
    await expect(dialog).toHaveAccessibleDescription(ct.tour.todayBody);
    await expect(dialog.getByRole("button", { name: ct.tour.next, exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.locator(".crew-tour__spot")).toHaveCount(0);
    await expect(tourButton(page)).toHaveCount(0);
    expect(await seen(page)).toBe("1");
    await expect(page.locator("#home-title")).toBeFocused();
    // 切到其他頁再回首頁仍不顯示（沿用「看過」的紀錄）
    expect(await gotoView(page, "qa")).toBe(true);
    expect(await gotoView(page, "home")).toBe(true);
    await expect(homeToday(page)).toBeVisible();
    await expect(tourButton(page)).toHaveCount(0);
  });

  test("中途以「結束」結束：停在當時的畫面，不再顯示對話框", async ({ page }) => {
    await openHome(page);
    await tourButton(page).click();
    await tourDialog(page).getByRole("button", { name: ct.tour.next, exact: true }).click();
    await expect(tourDialog(page).getByRole("heading", { level: 2 })).toHaveText(ct.tour.reviewTitle);
    await tourDialog(page).getByRole("button", { name: ct.tour.end, exact: true }).click();
    await expect(tourDialog(page)).toHaveCount(0);
    await expect(page.locator('[data-view="crew"][aria-current="page"]').first()).toBeVisible();
    expect(await seen(page)).toBe("1");
  });
});
