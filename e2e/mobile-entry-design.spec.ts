// 手機的登入與「只用邀請碼」（#355；少字版 knowledge-crew #222，docs/crew/design/v5/screens/00-signin.html）：390×844 時登入前沒有分頁列與身分徽章
// （展示模式也一樣），頂端列與桌機相同（產品名稱、「虛構資料」、語言選單；客戶名稱只給輔助技術），登入後照舊。帳號登入：登入卡片在上、
// 有 AI 員工的客戶的標語在下；單選卡、邀請碼、「登入」與「只用邀請碼」。只用邀請碼：「ACCESS」與標題、mono 的邀請碼欄，
// 「開始使用」與「← 返回帳號登入」在下方。輸入框與按鈕高 52px、文字按鈕 44px，沒有橫向捲動；英文介面不破版。
// 截圖附在測試報告（CI 的 E2E artifact）。/api/ask 一律是假的回應。
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { ACCESS_CODE, blockModelDownload, chooseAccount, identityBadge, s, signInPanel } from "./support/app";
import { access, client, language } from "./support/client";
import { hasCrewDemo } from "./support/crew";
import { routeFakeAsk } from "./support/fake-ask";
import { demoAccount } from "../app/src/ui/sign-in";

test.use({ viewport: { width: 390, height: 844 } });

const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const box = async (el: Locator) => (await el.boundingBox())!;
const panel = (page: Page) => page.locator(".entry__panel");
const hero = (page: Page) => page.locator("main.entry .crew-signin");
const entryBar = (page: Page) => page.locator("header.entry-bar");
const codeForm = (page: Page) => page.locator("form.access-code");
// 登入前不該出現的導覽：手機的頂端列、分頁列、身分徽章，以及其他寬度的導覽
const navigation = (page: Page) => page.locator(":is(.mobile-topbar, .mobile-tabbar, .identity-badge, .sidebar, .nav-rail)");
// 看得到的輸入框與按鈕（文字按鈕另外量 44px；單選鈕的觸控範圍是整列）
const FORM_CONTROLS = 'input:not([type="checkbox"], [type="radio"]), button:not(.link, .sign-in__alt)';

const tokenColor = (page: Page, name: string) =>
  page.evaluate((n) => {
    const probe = document.createElement("span");
    probe.style.color = `var(--color-${n})`;
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  }, name);

async function heights(scope: Locator, selector: string): Promise<number[]> {
  return scope.locator(selector).evaluateAll((els) => els.filter((el) => el.checkVisibility()).map((el) => el.getBoundingClientRect().height));
}

async function expectControlHeights(page: Page): Promise<void> {
  for (const h of await heights(panel(page), FORM_CONTROLS)) expect(h).toBeGreaterThanOrEqual(52);
  for (const h of await heights(panel(page), ":is(button.link, .sign-in__alt)")) expect(h).toBeGreaterThanOrEqual(44);
}

async function screenshot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await testInfo.attach(name, { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
}

async function open(page: Page, path = "/"): Promise<void> {
  await blockModelDownload(page);
  await routeFakeAsk(page);
  await page.goto(path);
}

test("帳號登入：沒有分頁列；頂端列是產品名稱、「虛構資料」與語言選單（客戶名稱只給輔助技術）；卡片在上、標語在下，拿掉密碼欄", async ({ page }, testInfo) => {
  await open(page);
  const form = signInPanel(page);
  await expect(form).toBeVisible();
  await expect(navigation(page)).toHaveCount(0);

  // 頂端列（#222）：「展示用權限」不顯示；客戶名稱視覺上隱藏，標題仍包含它
  const bar = entryBar(page);
  await expect(bar.getByRole("heading", { level: 1 })).toContainText(s.productName);
  await expect(bar.getByRole("heading", { level: 1 })).toContainText(client.displayName[language]);
  await expect(bar.locator(".entry-bar__client")).toHaveCSS("clip-path", "inset(50%)");
  await expect(bar.getByText(s.fictionalData, { exact: true })).toBeVisible();
  await expect(page.getByText(s.demoPermissions, { exact: true })).toHaveCount(0);
  await expect(bar.getByRole("combobox", { name: s.language })).toBeVisible();
  expect((await box(bar.locator("select"))).height).toBeGreaterThanOrEqual(40);

  // 卡片在頂端列下方；有 AI 員工的客戶，標語在卡片下方
  const barBox = await box(bar);
  const panelBox = await box(panel(page));
  expect(panelBox.y).toBeGreaterThanOrEqual(barBox.y + barBox.height - 1);
  expect(panelBox.width).toBeCloseTo(390 - 32, 0);
  if (hasCrewDemo) {
    expect((await box(hero(page))).y).toBeGreaterThanOrEqual(panelBox.y + panelBox.height);
    await expect(hero(page).getByRole("listitem")).toHaveCount(3);
  } else await expect(hero(page)).toHaveCount(0);

  // 卡片：標題、單選卡（每個角色一張，展示帳號是 mono）；沒有密碼欄、「SIGN IN」、「或」與說明段落
  await expect(form).toHaveCSS("border-top-style", "solid");
  await expect(form.getByRole("heading", { level: 2, name: s.signInTitle })).toHaveCSS("font-size", "24px");
  await expect(form.getByRole("radiogroup", { name: s.signInAccount })).toBeVisible();
  await expect(form.getByRole("radio")).toHaveCount(access.roles.length);
  const first = form.locator(".account-card").first();
  await expect(first.locator(".account-card__role")).toHaveText(access.roles[0].label[language]);
  await expect(first.locator(".account-card__role")).toHaveCSS("font-weight", "700");
  await expect(first.locator(".account-card__account")).toHaveText(demoAccount(access.roles[0].id));
  await expect(first.locator(".account-card__account")).toHaveCSS("font-family", /Mono/);
  // 選中的卡是 text 色的框（00-signin.html 的 .choice--on）
  await expect(form.locator(".account-card").filter({ has: page.locator("input:checked") })).toHaveCSS("border-top-color", await tokenColor(page, "text"));
  await expect(form.locator('input[type="password"]:disabled')).toHaveCount(0);
  await expect(form.locator(".entry-eyebrow, .sign-in__or, p.muted")).toHaveCount(0);

  // 「登入」在「只用邀請碼」上方
  const submit = form.getByRole("button", { name: s.signInSubmit, exact: true });
  const alt = form.getByRole("button", { name: s.signInWithCode });
  expect((await box(alt)).y).toBeGreaterThan((await box(submit)).y);
  // 邀請碼欄滿寬，與「登入」同寬（± 1px）
  expect(Math.abs((await box(form.getByLabel(s.accessCodeLabel))).width - (await box(submit)).width)).toBeLessThanOrEqual(1);
  await expectControlHeights(page);
  expect(await noHorizontalScroll(page)).toBe(true);
  await screenshot(page, testInfo, "entry-mobile-account");
});

test("只用邀請碼：沒有導覽；ACCESS、標題、mono 的邀請碼欄；「開始使用」與「返回帳號登入」在下方", async ({ page }, testInfo) => {
  await open(page);
  await page.getByRole("button", { name: s.signInWithCode }).click();
  const form = codeForm(page);
  const title = form.getByRole("heading", { level: 2, name: s.accessCodeTitle });
  await expect(title).toBeFocused();
  await expect(title).toHaveCSS("font-size", "24px");
  await expect(navigation(page)).toHaveCount(0);

  await expect(form.getByText(s.accessCodeEyebrow, { exact: true })).toBeVisible();
  const input = form.getByLabel(s.accessCodeLabel);
  await expect(input).toHaveCSS("font-family", /Mono/);

  // 「開始使用」在邀請碼欄下方、「返回帳號登入」在最下方，都在第一個畫面內
  const submit = form.getByRole("button", { name: s.accessCodeSubmit });
  const back = page.getByRole("button", { name: s.signInBack });
  const inputBox = await box(input);
  const submitBox = await box(submit);
  const backBox = await box(back);
  expect(inputBox.height).toBeGreaterThanOrEqual(52);
  expect(submitBox.y).toBeGreaterThan(inputBox.y + inputBox.height);
  // 邀請碼欄滿寬，與「開始使用」同寬（± 1px）
  expect(Math.abs(inputBox.width - submitBox.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(inputBox.x - submitBox.x)).toBeLessThanOrEqual(1);
  expect(backBox.y).toBeGreaterThanOrEqual(submitBox.y + submitBox.height);
  expect(backBox.y + backBox.height).toBeLessThanOrEqual(844);
  expect(backBox.width).toBeGreaterThanOrEqual(44);
  await expectControlHeights(page);
  expect(await noHorizontalScroll(page)).toBe(true);
  await screenshot(page, testInfo, "entry-mobile-code");

  // 返回帳號登入：焦點在帳號登入的標題
  await back.click();
  await expect(signInPanel(page).getByRole("heading", { level: 2, name: s.signInTitle })).toBeFocused();
});

test("登入後照舊：帳號登入固定身分、只用邀請碼可以切換身分，兩者都有分頁列與身分徽章", async ({ page }) => {
  await open(page);
  const role = access.roles[access.roles.length - 1];
  const form = signInPanel(page);
  await chooseAccount(form, role.id);
  const code = form.getByLabel(s.accessCodeLabel);
  // 沒有公開碼的部署：帳號登入也要輸入邀請碼
  if (await code.isVisible()) await code.fill(ACCESS_CODE);
  await form.getByRole("button", { name: s.signInSubmit, exact: true }).click();
  await expect(page.locator(".mobile-tabbar")).toBeVisible();
  // #182：頭像的名稱在 aria-label；「展示用權限」只在桌機側欄
  await expect(identityBadge(page)).toHaveAccessibleName(s.identityBadge.replace("{role}", role.label[language]));
  await expect(page.locator(".mobile-topbar").getByText(s.demoPermissions)).toHaveCount(0);

  await page.reload();
  await page.getByRole("button", { name: s.signInWithCode }).click();
  await codeForm(page).getByLabel(s.accessCodeLabel).fill(ACCESS_CODE);
  await codeForm(page).getByRole("button", { name: s.accessCodeSubmit }).click();
  await expect(page.locator(".mobile-tabbar")).toBeVisible();
  await expect(identityBadge(page)).toBeVisible();
});

test("展示模式的登入頁也沒有導覽，只有邀請碼", async ({ page }) => {
  await open(page, "/?mode=presentation");
  await expect(codeForm(page)).toBeVisible();
  await expect(page.locator(":is(.mobile-topbar, .mobile-tabbar, .mobile-segmented, .presentation-bar)")).toHaveCount(0);
  await expect(page.getByRole("button", { name: s.signInBack })).toHaveCount(0);
  await expectControlHeights(page);
  expect(await noHorizontalScroll(page)).toBe(true);
});

// 頂端列的語言選單切成英文（#222 起手機登入前也有語言選單）
test("英文介面：帳號登入與只用邀請碼不破版", async ({ page }, testInfo) => {
  test.skip(!client.languages.includes("en"), "client.json 的 languages 沒有 en");
  await open(page);
  await entryBar(page).locator("select").selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(navigation(page)).toHaveCount(0);
  await expect(signInPanel(page)).toBeVisible();
  await expectControlHeights(page);
  expect(await noHorizontalScroll(page)).toBe(true);
  await screenshot(page, testInfo, "entry-mobile-account-en");

  await page.locator(".sign-in__alt").click();
  await expect(codeForm(page)).toBeVisible();
  await expectControlHeights(page);
  expect(await noHorizontalScroll(page)).toBe(true);
  await screenshot(page, testInfo, "entry-mobile-code-en");
});
