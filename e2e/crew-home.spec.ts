// 首頁的 crew 區塊（#217，設計規格 v5 第 3 節，畫面以 docs/crew/design/v5/screens/01-home.html 為準）：一般 build（含問答）。
// 頁首的一行與導覽按鈕、今天的工作（前 5 件，順序與工作清單相同）、等你決定、最近的變化；「AI 員工」的待驗收件數。
// 兩欄下方的問知識庫（沒有常見問題）與 knowledge-kit 的區塊（沒有內容時不顯示、拿掉最近新增的文件）。
// crew-only 的 build 在 crew-only.spec.ts。只在有 crew/demo.json 的客戶執行；/api/ask 是假的回應（openApp）。
import { expect, test, type Page } from "@playwright/test";
import { gotoView, openApp, s, switchIdentity, tab } from "./support/app";
import { access, language } from "./support/client";
import {
  assignmentTitle,
  crewFill,
  crewSections,
  ct,
  employeeCard,
  employeeName,
  firstScreenText,
  hasCrewDemo,
  homeChanges,
  homeAsk,
  homeDecide,
  homeReviewRow,
  homeToday,
  reviewPanel,
  tourButton,
  wordCount,
} from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 AI 員工）");

// 首頁第一個畫面的字數上限（#217 的決定：最近的變化改用短句後 280 字；線上展示的常見問題是例外，不另檢查）
const HOME_WORD_LIMIT = 280;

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

  test("主管：最近的變化 3 則（日期＋一句話），與鈴鐺面板的前 3 則是同樣的事；首頁是短句（不附原因）", async ({ page }) => {
    await openHomeAs(page, manager.id);
    const items = homeChanges(page).locator(".crew-changes > li");
    await expect(items).toHaveCount(3);
    await expect(items.locator("time")).toHaveCount(3);
    const kinds = (list: typeof items) => list.evaluateAll((els) => els.map((el) => el.getAttribute("data-kind")));
    const [homeKinds, homeDates, homeTexts] = [await kinds(items), await items.locator("time").allTextContents(), await items.allTextContents()];
    await page.getByRole("button", { name: ct.changes.bell, exact: true }).click();
    const bell = page.locator("dialog.crew-changes-sheet .crew-changes > li");
    await expect(bell.first()).toBeVisible();
    // 同樣的事、同樣的順序與日期（#185）；句子是首頁的短句（#217 的決定），鈴鐺面板不變
    expect((await kinds(bell)).slice(0, 3)).toEqual(homeKinds);
    expect((await bell.locator("time").allTextContents()).slice(0, 3)).toEqual(homeDates);
    const bellTexts = (await bell.allTextContents()).slice(0, 3);
    for (const [i, text] of homeTexts.entries()) expect(text.length).toBeLessThanOrEqual(bellTexts[i].length);
    // 示範資料的前 3 則有退回與新提的守則：退回不附原因，守則是「提了一條守則」
    const reasons = [ct.ledger.reasonWrong, ct.ledger.reasonDifferentApproach, ct.ledger.reasonProcess];
    const returned = items.and(page.locator('[data-kind="returned"]'));
    await expect(returned).not.toHaveCount(0);
    for (const text of await returned.allTextContents()) for (const reason of reasons) expect(text).not.toContain(reason);
    const guideline = items.and(page.locator('[data-kind="guideline"]'));
    await expect(guideline).not.toHaveCount(0);
    for (const text of await guideline.allTextContents()) expect(text.endsWith(ct.changes.briefGuideline.split("{employee}")[1])).toBe(true);
  });

  test(`主管：第一個畫面 main 裡可見的文字 ${HOME_WORD_LIMIT} 字內（不含空白與只給輔助技術的文字；「AI」標記算）`, async ({ page }, testInfo) => {
    test.skip(language !== "zh-TW", "280 字是中文的字數");
    await openHomeAs(page, manager.id);
    await expect(homeToday(page)).toBeVisible();
    await expect(homeChanges(page).locator(".crew-changes > li")).toHaveCount(3);
    await expect(homeAsk(page)).toBeVisible();
    const text = await firstScreenText(page.locator("main"), { hidden: ".visually-hidden" });
    console.log(`首頁字數：${wordCount(text)}`);
    await testInfo.attach("words-home.txt", { body: `${wordCount(text)}\n${text}`, contentType: "text/plain" });
    // 有算到頁首、今天的工作與最近的變化（沒有算漏）
    expect(text).toContain(ct.home.title);
    expect(text).toContain(ct.changes.title);
    expect(wordCount(text), text).toBeLessThanOrEqual(HOME_WORD_LIMIT);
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
    await expect(homeAsk(page)).toBeVisible();
    await expect(homeToday(page)).toHaveCount(0);
    await expect(homeDecide(page)).toHaveCount(0);
    await expect(homeChanges(page)).toHaveCount(0);
    await expect(page.locator(".crew-home__summary")).toHaveCount(0);
    await expect(crewBadge(page)).toHaveCount(0);
  });

  test("問知識庫：兩欄下方的標題、一行輸入框與「提問」，沒有常見問題；提問到問答頁", async ({ page }) => {
    await openHomeAs(page, manager.id);
    const ask = homeAsk(page);
    await expect(ask.getByRole("heading", { level: 2 })).toHaveText(ct.home.askTitle);
    const input = ask.getByRole("textbox", { name: s.questionLabel });
    await expect(input).toHaveAttribute("placeholder", ct.home.askPlaceholder);
    expect(await input.evaluate((el) => el.tagName)).toBe("INPUT");
    const submit = ask.getByRole("button", { name: s.askButton, exact: true });
    // 輸入框與「提問」在同一行，「提問」在右側
    const [inputBox, submitBox] = [(await input.boundingBox())!, (await submit.boundingBox())!];
    expect(submitBox.x).toBeGreaterThan(inputBox.x + inputBox.width - 1);
    expect(Math.abs(submitBox.y + submitBox.height / 2 - (inputBox.y + inputBox.height / 2))).toBeLessThan(2);
    await expect(ask.getByRole("group", { name: s.home.commonQuestions })).toHaveCount(0);
    await expect(ask.locator(".question-presets-only")).toHaveCount(0);
    // 在兩欄下方
    const askBox = (await ask.boundingBox())!;
    for (const card of [homeToday(page), homeChanges(page)]) {
      const box = (await card.boundingBox())!;
      expect(askBox.y).toBeGreaterThan(box.y + box.height - 1);
    }

    await input.fill("E2E home ask question");
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(tab(page, s.tabQa)).toHaveAttribute("aria-current", "page");
    await expect(page.locator("section.answer").first()).toBeVisible();
  });

  test("knowledge-kit 的區塊：沒有內容時不顯示、沒有最近新增的文件；問過問題後「問過的問題」在問知識庫下方", async ({ page }) => {
    await openHomeAs(page, manager.id);
    await expect(homeAsk(page)).toBeVisible();
    const asked = page.getByRole("region", { name: s.home.askedTitle, exact: true });
    const viewed = page.getByRole("region", { name: s.home.viewedTitle, exact: true });
    // 參考情境的主管一開始沒有待審（待審頁籤是 0）、沒有問過與看過
    await expect(page.locator(':is(.primary-tabs, .nav-rail) [data-view="review"] .tab-count')).toHaveText("0");
    for (const empty of [page.getByRole("region", { name: s.home.waitingTitle, exact: true }), asked, viewed]) await expect(empty).toHaveCount(0);
    await expect(page.getByRole("region", { name: s.home.recentDocumentsTitle, exact: true })).toHaveCount(0);
    await expect(page.locator(".home__documents, .home__cards")).toHaveCount(0);
    await expect(page.getByText(s.home.askedEmpty)).toHaveCount(0);

    const question = "E2E asked on home";
    const input = homeAsk(page).getByRole("textbox", { name: s.questionLabel });
    await input.fill(question);
    await expect(homeAsk(page).getByRole("button", { name: s.askButton, exact: true })).toBeEnabled();
    await input.press("Enter");
    await expect(tab(page, s.tabQa)).toHaveAttribute("aria-current", "page");
    expect(await gotoView(page, "home")).toBe(true);
    await expect(asked).toBeVisible();
    await expect(asked.getByRole("button", { name: `${s.home.askAgain}${s.colon}${question}` })).toBeVisible();
    const askBox = (await homeAsk(page).boundingBox())!;
    expect((await asked.boundingBox())!.y).toBeGreaterThan(askBox.y + askBox.height - 1);
    await expect(viewed).toHaveCount(0);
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
