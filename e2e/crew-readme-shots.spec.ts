// AI 員工的 README 截圖（knowledge-crew #106；#226 改為設計規格 v5 的畫面）：桌機 1440×900 的首頁（home）、工作清單與 s14 的驗收面板（works）、
// k17 的抽查（spot-check）、k01 的補記錯誤（correction）、員工頁 Rowan 的卡（employees，含守則）、紀錄的統計（records）、
// 守則文件的原文面板的來歷（provenance），與手機 390×844 的首頁（mobile-home）與驗收面板（mobile-review），寫到 docs/crew/images/<名稱>.png。
// 不是測試，預設不執行：KC_README_SHOTS=1 時 playwright.config.ts 只執行這個檔案（重新產生的方式見 docs/testing.md「AI 員工的 README 截圖」）。
// 參考情境（client/）的虛構資料、預設語言、主管身分、Light 模式、減少動態效果；/api/ask 是 openApp() 的假回應（不呼叫模型）；
// openApp() 以邀請碼登入後才截圖，截圖中沒有登入頁與邀請碼。
import { expect, test, type Page } from "@playwright/test";
import { expandTimelineEntry, gotoView, openApp, s, switchIdentity } from "./support/app";
import { access } from "./support/client";
import { ct, employeeCard, gotoCrewSection, gotoRecordsStats, hasCrewDemo, homeToday, openCrew, openWork } from "./support/crew";

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };
const shotPath = (name: string) => `docs/crew/images/${name}.png`;
const manager = access.roles.find((r) => r.canReview && r.canUpload);

test.use({ colorScheme: "light", reducedMotion: "reduce" });

test.beforeEach(() => {
  test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 AI 員工）");
  test.skip(manager === undefined, "access.json 沒有同時 canUpload 與 canReview 的身分");
});

async function start(page: Page): Promise<void> {
  await openApp(page);
  await switchIdentity(page, manager!.id);
}

async function home(page: Page): Promise<void> {
  expect(await gotoView(page, "home")).toBe(true);
  await expect(homeToday(page)).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
}

// 虛構資料的一件工作：待驗收的從「工作」的清單打開，已驗收的從看板或「紀錄」打開（support/crew.ts 的 openWork）
async function work(page: Page, id: string): Promise<void> {
  await openCrew(page);
  await openWork(page, id);
  await page.evaluate(() => window.scrollTo(0, 0));
}

test.describe("桌機", () => {
  test.use({ viewport: DESKTOP });

  test("首頁、工作清單與驗收面板、抽查、補記錯誤", async ({ page }) => {
    await start(page);
    await home(page);
    await page.screenshot({ path: shotPath("home") });

    // Rowan 待驗收的回信（s14）：清單＋驗收面板
    await work(page, "s14");
    await page.screenshot({ path: shotPath("works") });

    await work(page, "k17");
    await expect(page.locator(".crew-review__spot")).toBeVisible();
    await page.screenshot({ path: shotPath("spot-check") });

    // k01 已驗收、不在清單上：openWork 從看板或「紀錄」打開
    await work(page, "k01");
    const correction = page.locator(".crew-review__correction");
    await expect(correction).toBeVisible();
    await correction.scrollIntoViewIfNeeded();
    await page.screenshot({ path: shotPath("correction") });
  });

  test("員工頁 Rowan 的卡、紀錄的統計、守則文件的原文面板", async ({ page }) => {
    await start(page);
    await openCrew(page);
    await gotoCrewSection(page, ct.common.sectionEmployees);
    const rowan = employeeCard(page, "rowan");
    await expect(rowan.locator(".crew-employees__guideline").first()).toBeVisible();
    await rowan.screenshot({ path: shotPath("employees") });

    await gotoRecordsStats(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: shotPath("records") });

    // g01（Rowan 的「先回答再說明」守則）的文件：時間軸展開 → 打開原文 → 這條守則的來歷
    expect(await gotoView(page, "timeline")).toBe(true);
    const entry = page.locator('ol.timeline > li[data-document-id="crew-guideline-g01"]');
    await expandTimelineEntry(entry);
    await entry.getByRole("button", { name: s.openSource }).first().click();
    const origin = page.getByRole("region", { name: ct.knowledge.guidelineTitle, exact: true });
    await expect(origin).toBeVisible();
    // 只截原文面板（時間軸的其他文件不入鏡）
    await page.locator("aside.source").filter({ has: origin }).screenshot({ path: shotPath("provenance") });
  });
});

test.describe("手機", () => {
  test.use({ viewport: MOBILE });

  test("首頁", async ({ page }) => {
    await start(page);
    await home(page);
    await page.screenshot({ path: shotPath("mobile-home") });
  });

  test("驗收面板（固定的決定列）", async ({ page }) => {
    await start(page);
    await work(page, "s14");
    // 決定列固定在底部分頁列之上
    await page.locator(".crew-review__decision").first().waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: shotPath("mobile-review") });
  });
});
