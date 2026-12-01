// 登入頁的兩條路（#287，docs/design.md「日常工具」的「登入」）：登入頁沒有身分選單；帳號登入（展示）身分固定、不能切換；使用邀請碼體驗與展示模式進入後可以切換。
// 這個 build 沒有公開碼（線上 demo 的帳號登入見 demo.spec.ts），所以帳號登入也要輸入邀請碼。/api/ask 一律是假的回應。
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { ACCESS_CODE, blockModelDownload, chooseAccount, identityBadge, identitySegments, identitySheet, language, openApp, openTab, presetQuestions, s, signInPanel, switchIdentity, userCard } from "./support/app";
import { access, client } from "./support/client";
import { ct, hasCrewDemo } from "./support/crew";
import { routeFakeAsk } from "./support/fake-ask";
import { demoAccount } from "../app/src/ui/sign-in";

// 身分選單：桌機是左側欄的使用者卡（#330），登入頁沒有
const identityMenu = (page: Page) => identityBadge(page);

test("帳號登入：沒有密碼欄、不是表單；登入後沒有身分選單，帳號與邀請碼不保存，/api/ask 仍帶邀請碼；登出回到登入頁", async ({ page }) => {
  const question = presetQuestions[0];
  await blockModelDownload(page);
  await routeFakeAsk(page);
  await page.goto("/");

  const panel = signInPanel(page);
  // 登入頁沒有身分選單（語言選單保留）：身分由登入決定（#287 PR 1 審查）
  await expect(identityMenu(page)).toHaveCount(0);
  await expect(page.getByRole("banner").getByLabel(s.language)).toBeVisible();
  await expect(panel.locator("form")).toHaveCount(0);
  // 少字版（knowledge-crew #222）：沒有密碼欄；邀請碼欄不讓瀏覽器自動填入
  await expect(panel.locator('input[type="password"]:disabled')).toHaveCount(0);
  await expect(panel.getByLabel(s.accessCodeLabel)).toHaveAttribute("autocomplete", "off");

  const login = panel.getByRole("button", { name: s.signInSubmit, exact: true });
  await chooseAccount(panel, question.role);
  // 沒有公開碼：沒填邀請碼不能登入
  await expect(login).toBeDisabled();
  await panel.getByLabel(s.accessCodeLabel).fill(ACCESS_CODE);
  await login.click();
  // 有 AI 員工的客戶（knowledge-crew #217）：首頁沒有常見問題，改在問答頁點預設問題
  if (hasCrewDemo) await openTab(page, s.tabQa);
  await expect(page.getByRole("button", { name: question.text, exact: true })).toBeEnabled();

  // 身分是登入的帳號：使用者卡顯示帳號與角色，選單只有語言與「登出」，不能切換身分（#330 決定 2）
  const role = access.roles.find((r) => r.id === question.role)!;
  await expect(userCard(page).locator(".user-card__name")).toHaveText(demoAccount(question.role));
  await expect(userCard(page).locator(".user-card__role")).toHaveText(role.label[language]);
  await identityMenu(page).click();
  await expect(identitySheet(page)).toBeVisible();
  await expect(identitySheet(page).getByRole("radio")).toHaveCount(0);
  await expect(identitySheet(page).getByRole("group", { name: s.language })).toBeVisible();
  await expect(identitySheet(page).getByRole("button", { name: s.signOut })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(identitySheet(page)).toBeHidden();
  // 帳號與邀請碼都不寫入瀏覽器的儲存：重新整理後回到登入頁
  const stored = await page.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage }));
  expect(stored).not.toContain(ACCESS_CODE);
  expect(stored).not.toContain("@example.test");

  const request = page.waitForRequest("**/api/ask");
  await page.getByRole("button", { name: question.text, exact: true }).click();
  expect((await request).headers()["x-access-code"]).toBe(ACCESS_CODE);

  await userCard(page).getByRole("button", { name: s.signOut }).click();
  await expect(signInPanel(page)).toBeVisible();
  await expect(identityMenu(page)).toHaveCount(0);
});

test("只用邀請碼：進入後才出現身分選單，可以切換到每個身分", async ({ page }) => {
  await blockModelDownload(page);
  await page.goto("/");
  await page.getByRole("button", { name: s.signInWithCode }).click();
  // 輸入邀請碼的畫面也還是登入頁：沒有身分選單
  await expect(page.getByLabel(s.accessCodeLabel)).toBeVisible();
  await expect(identityMenu(page)).toHaveCount(0);
  await openApp(page);
  for (const role of access.roles) {
    await switchIdentity(page, role.id);
    await expect(userCard(page).locator(".user-card__name")).toHaveText(role.label[language]);
  }
});

test("展示模式：登入頁只有邀請碼，進入後是問答且可以切換身分", async ({ page }) => {
  await blockModelDownload(page);
  await routeFakeAsk(page);
  await page.goto("/?mode=presentation");
  await expect(signInPanel(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: s.signInWithCode })).toHaveCount(0);
  await expect(identityMenu(page)).toHaveCount(0);
  await page.getByLabel(s.accessCodeLabel).fill(ACCESS_CODE);
  await page.getByRole("button", { name: s.accessCodeSubmit }).click();
  await expect(page.getByRole("button", { name: presetQuestions[0].text, exact: true })).toBeEnabled();
  const other = access.roles.at(-1)!;
  // 展示模式的身分是頂端列的分段切換（#260）
  await switchIdentity(page, other.id);
  await expect(identitySegments(page).getByRole("radio", { name: other.label[language], exact: true })).toBeChecked();
});

// 桌機的登入頁（#334；少字版 knowledge-crew #222，00-signin.html）：沒有左側導覽，頂端列＋登入卡片（寬 360～460px）；
// 有 AI 員工的客戶左側是標語、卡片在右，沒有時只有置中的卡片
test.describe("桌機（1440×900）", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const entryPanel = (page: Page) => page.locator(".entry__panel");
  const hero = (page: Page) => page.locator("main.entry .crew-signin");
  const focusedText = (page: Page) => page.evaluate(() => document.activeElement?.textContent ?? "");
  const box = async (locator: Locator) => (await locator.boundingBox())!;
  // 輸入框滿寬：與同一個面板中滿寬的主要按鈕同寬、左緣對齊（標籤在上，不與輸入框同列）
  async function expectFullWidth(input: Locator, button: Locator): Promise<void> {
    const [field, full] = [await box(input), await box(button)];
    expect(field.x).toBeCloseTo(full.x, 0);
    expect(field.width).toBeCloseTo(full.width, 0);
  }

  async function expectDesktopEntry(page: Page): Promise<void> {
    await expect(page.locator(":is(.sidebar, .nav-rail, .mobile-topbar)")).toHaveCount(0);
    // 頂端列：標籤只有「虛構資料」，沒有「展示用權限」；語言選單不顯示「語言」字樣（名稱在 aria-label）。切換語言後文字也換了，所以以元素找
    const banner = page.getByRole("banner");
    await expect(banner.locator(".entry-bar__tag")).toHaveCount(1);
    await expect(banner.getByText(s.demoPermissions, { exact: true })).toHaveCount(0);
    const languageSelect = banner.locator("select");
    await expect(languageSelect).toBeVisible();
    await expect(banner.locator("label")).toHaveCount(0);
    // 右側內距留給自繪的下拉箭頭，選項文字不壓到箭頭
    expect(await languageSelect.evaluate((el) => parseFloat(getComputedStyle(el).paddingRight))).toBeGreaterThanOrEqual(28);
    const panel = await box(entryPanel(page));
    expect(panel.width).toBeGreaterThanOrEqual(360);
    expect(panel.width).toBeLessThanOrEqual(460);
    if (hasCrewDemo) {
      // 標語在卡片左側
      const left = await box(hero(page));
      expect(left.x + left.width).toBeLessThanOrEqual(panel.x);
    } else {
      await expect(hero(page)).toHaveCount(0);
      expect(panel.x + panel.width / 2).toBeCloseTo(720, -1);
    }
    expect(await noHorizontalScroll(page)).toBe(true);
  }

  test("帳號登入：頂端列與卡片照 HTML；帳號是單選卡（身分名稱粗體、帳號小字等寬，方向鍵可切換）；英文不破版", async ({ page }) => {
    await blockModelDownload(page);
    await page.goto("/");
    const panel = signInPanel(page);
    await expect(panel).toBeVisible();
    await expectDesktopEntry(page);
    await expect(page.getByRole("banner").locator(".entry-bar__tag")).toHaveText(s.fictionalData);
    await expect(page.getByRole("banner").getByRole("heading", { level: 1 })).toContainText(client.displayName[language]);
    await expect(panel.getByRole("heading", { level: 2 })).toHaveText(s.signInTitle);
    // 拿掉的元素（#222）：密碼欄、「SIGN IN」小標、「或」分隔線、帳號下方的說明段落
    await expect(panel.locator('input[type="password"]:disabled')).toHaveCount(0);
    await expect(panel.locator(".entry-eyebrow, .sign-in__or")).toHaveCount(0);
    await expect(panel.locator("p.muted")).toHaveCount(0);

    const group = panel.getByRole("radiogroup", { name: s.signInAccount });
    const radios = group.getByRole("radio");
    await expect(radios).toHaveCount(access.roles.length);
    expect(access.roles.length).toBeGreaterThanOrEqual(3);
    for (const [index, role] of access.roles.entries()) await expect(radios.nth(index)).toHaveAccessibleName(new RegExp(role.id));
    await chooseAccount(panel, access.roles[0].id);
    await radios.nth(0).focus();
    await page.keyboard.press("ArrowDown");
    await expect(radios.nth(1)).toBeChecked();
    await expect(radios.nth(1)).toBeFocused();
    // 每張卡：左邊圓點、右邊身分名稱（粗體）在上、展示帳號（等寬）在下
    const cards = panel.locator(".account-card");
    await expect(cards).toHaveCount(access.roles.length);
    for (let i = 0; i < access.roles.length; i++) {
      const roleName = cards.nth(i).locator(".account-card__role");
      const account = cards.nth(i).locator(".account-card__account");
      await expect(roleName).toHaveText(access.roles[i].label[language]);
      await expect(account).toHaveText(demoAccount(access.roles[i].id));
      await expect(roleName).toHaveCSS("font-weight", "700");
      await expect(account).toHaveCSS("font-family", /Mono/);
      const [radio, nameBox, accountBox] = [await box(radios.nth(i)), await box(roleName), await box(account)];
      expect(nameBox.x).toBeGreaterThan(radio.x + radio.width);
      expect(accountBox.y).toBeGreaterThanOrEqual(nameBox.y + nameBox.height - 1);
    }

    // 「登入」在邀請碼欄下方，「只用邀請碼」在「登入」下方
    const login = panel.getByRole("button", { name: s.signInSubmit, exact: true });
    const alt = panel.getByRole("button", { name: s.signInWithCode, exact: true });
    const code = await box(panel.getByLabel(s.accessCodeLabel));
    expect((await box(login)).y).toBeGreaterThan(code.y);
    expect((await box(alt)).y).toBeGreaterThan((await box(login)).y);
    await expectFullWidth(panel.getByLabel(s.accessCodeLabel), login);

    // 英文版面（#288）：客戶有英文時切換後也不破版
    if (client.languages.includes("en")) {
      await page.getByRole("banner").getByLabel(s.language).selectOption("en");
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expectDesktopEntry(page);
    }
  });

  test("只用邀請碼與返回帳號登入在同一個面板切換，焦點移到新標題", async ({ page }) => {
    await blockModelDownload(page);
    await page.goto("/");
    await page.getByRole("button", { name: s.signInWithCode }).click();
    await expect(page.getByLabel(s.accessCodeLabel)).toBeVisible();
    await expect.poll(() => focusedText(page)).toBe(s.accessCodeTitle);
    await expectFullWidth(page.getByLabel(s.accessCodeLabel), page.getByRole("button", { name: s.accessCodeSubmit }));
    await expectDesktopEntry(page);

    await page.getByRole("button", { name: s.signInBack }).click();
    await expect(signInPanel(page)).toBeVisible();
    await expect.poll(() => focusedText(page)).toBe(s.signInTitle);
  });

  test("展示模式：只有邀請碼，也是沒有左側欄的卡片", async ({ page }) => {
    await blockModelDownload(page);
    await page.goto("/?mode=presentation");
    await expect(page.getByLabel(s.accessCodeLabel)).toBeVisible();
    await expect(signInPanel(page)).toHaveCount(0);
    await expectDesktopEntry(page);
  });
});

// 左側的標語（knowledge-crew #222，00-signin.html）：有 AI 員工的客戶是一句標語、一行說明與三點（編號圓點）；沒有 AI 員工的客戶不顯示，只留卡片。
// 桌機 1280 與手機 390 的截圖附在測試報告（CI 的 E2E artifact，每個客戶各一份）
const VIEWPORTS = [
  { name: "desktop-1280", width: 1280, height: 800 },
  { name: "phone-390", width: 390, height: 844 },
] as const;

async function attachShot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await testInfo.attach(name, { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
}

for (const viewport of VIEWPORTS) {
  test(`標語與截圖（${viewport.name}）：有 AI 員工時是標語＋三點，沒有時只有卡片；手機卡片在標語上方`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await blockModelDownload(page);
    await page.goto("/");
    await expect(signInPanel(page)).toBeVisible();
    const hero = page.locator("main.entry .crew-signin");
    if (hasCrewDemo) {
      await expect(hero.getByRole("heading", { level: 2 })).toHaveText(ct.common.signInTitle);
      await expect(hero.getByText(ct.common.signInLead, { exact: true })).toBeVisible();
      const points = hero.getByRole("list", { name: ct.common.signInPointsLabel }).getByRole("listitem");
      await expect(points).toHaveText([`1${ct.common.signInPoint1}`, `2${ct.common.signInPoint2}`, `3${ct.common.signInPoint3}`]);
      const [heroBox, panelBox] = [(await hero.boundingBox())!, (await page.locator(".entry__panel").boundingBox())!];
      if (viewport.width < 860) expect(heroBox.y).toBeGreaterThanOrEqual(panelBox.y + panelBox.height);
      else expect(heroBox.x + heroBox.width).toBeLessThanOrEqual(panelBox.x);
    } else {
      await expect(hero).toHaveCount(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await attachShot(page, testInfo, `sign-in-${viewport.name}`);
  });
}
