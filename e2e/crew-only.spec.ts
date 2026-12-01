// 只展示 AI 員工的 build（VITE_CREW_ONLY=1，#84，crew ADR 0005）：只在這個 build 執行（playwright.config.ts）。
// 不要求邀請碼、「直接體驗」以主管進入首頁（今天的工作在首頁，#96）、左側欄是首頁、問答、圖譜、時間軸、上傳、待審（能驗收的身分）與 AI 員工
// （#91，RFC 0001 的 2026-11-22 修訂；#207 加回問答、上傳與待審，crew ADR 0005 的 2026-11-29 修訂）、問答是預錄的回答（只答預設問題，
// 切到看不到的身分變成拒答）、範例文件的萃取是預錄的結果（從上傳走到待審再到圖譜）、圖譜沒有「在問答中問」、身分可切換，
// 整個流程沒有任何 /api/* 請求。
// 部署的是 assets-only（wrangler.crew-demo.jsonc），沒有 /api/*：這裡讓 /api/* 一被呼叫就失敗並記錄下來。
import { expect, test, type Page } from "@playwright/test";
import { blockModelDownload, chooseAccount, EVALS_PATH, field, gotoView, passSameName, presetQuestions, s, signInPanel, sourcePanel, switchIdentity, userCard, waitForReview } from "./support/app";
import { access, language, readClientJson } from "./support/client";
import { ct, crewContent, crewSections, gotoCrewSection, gotoWorksBoard, hasCrewDemo, homeAsk, homeReviewRow, homeToday, openCrew, reviewPanel, tourButton, tourDialog, walkTour } from "./support/crew";
import { toFlowbackDocument } from "../app/src/crew/knowledge/flowback";
import type { Cy } from "./support/graph";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（crew-only 不生效）");

const apiRequests: string[] = [];

test.beforeEach(async ({ page }) => {
  apiRequests.length = 0;
  await blockModelDownload(page);
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) apiRequests.push(request.url());
  });
  await page.route("**/api/**", (route) => route.abort());
});

test.afterEach(() => {
  expect(apiRequests).toEqual([]);
});

const directEntry = (page: Page) => signInPanel(page).getByRole("button", { name: ct.common.directEntry, exact: true });
const navViews = (page: Page) => page.locator(":is(.primary-tabs, .mobile-tabbar, .nav-rail) [data-view]");
// 左側欄（手機是底部分頁列）的頁籤：knowledge-kit 的首頁、問答、圖譜、時間軸、上傳、待審（只給能驗收的身分），AI 員工接在後面（#91、#207）
const VIEWS = (canReview = true) => (canReview ? ["home", "qa", "graph", "timeline", "upload", "review", "crew"] : ["home", "qa", "graph", "timeline", "upload", "crew"]);
// 一開始的身分（主管，能驗收）與不能驗收也不能上傳的身分（訪客）
const startRole = access.roles.find((r) => r.canReview) ?? access.roles[0];
const guestRole = access.roles.find((r) => !r.canReview && !r.canUpload);

async function expectViews(page: Page, canReview = true): Promise<void> {
  const views = VIEWS(canReview);
  await expect(navViews(page)).toHaveCount(views.length);
  for (const [i, view] of views.entries()) await expect(navViews(page).nth(i)).toHaveAttribute("data-view", view);
  await expect(page.getByRole("navigation", { name: s.views }).getByRole("button", { name: new RegExp(`^${s.tabEvals}`) })).toHaveCount(0);
}

// 沒有橫向捲動（不破版）
async function expectNoOverflow(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

// 首頁（#207、#217）：問知識庫的輸入框下方是常見問題與「示意版只回答預設問題。」；「等你處理」只給能驗收的身分、「有更新」只給其他身分，
// 都是有內容時才顯示；沒有最近新增的文件
async function expectHome(page: Page, canReview = true): Promise<void> {
  await expect(page.locator(".home")).toBeVisible();
  const ask = homeAsk(page);
  const input = ask.getByRole("textbox", { name: s.questionLabel });
  await expect(input).toBeVisible();
  const presets = ask.getByRole("group", { name: s.home.commonQuestions });
  await expect(presets).toBeVisible();
  const note = ask.getByText(ct.home.askPresetsOnly, { exact: true });
  await expect(note).toBeVisible();
  const inputY = (await input.boundingBox())!.y;
  expect((await presets.boundingBox())!.y).toBeGreaterThan(inputY);
  expect((await note.boundingBox())!.y).toBeGreaterThan((await presets.boundingBox())!.y);
  await expect(page.getByText(ct.common.qaPresetsOnly, { exact: true })).toHaveCount(0);
  for (const [selector, shown] of [[".home__waiting", canReview], [".home__updates", !canReview]] as const) {
    const region = page.locator(selector);
    if (!shown) await expect(region).toHaveCount(0);
    else if ((await region.count()) > 0) await expect(region.locator(".home__row, .home__stat").first()).toBeVisible();
  }
  await expect(page.locator(".home__documents")).toHaveCount(0);
}

// 問答頁的預設問題：點了之後等回答（同名的反問選「都想知道」），回傳這一題的回答區塊
async function askPreset(page: Page, question: string) {
  await page.getByRole("group", { name: s.presetQuestions }).getByRole("button", { name: question, exact: true }).click();
  const answer = page.locator("section.answer").last();
  await expect(answer.getByRole("heading", { name: question })).toBeVisible();
  await passSameName(answer);
  await expect(answer.getByText(s.answering)).toHaveCount(0);
  return answer;
}

// 圖譜：畫布有節點；回傳一個名稱不重複的節點名稱（沒有時是 null）
async function openGraph(page: Page): Promise<string | null> {
  await gotoView(page, "graph");
  const canvas = ".graph-page .graph-canvas";
  let labels: string[] = [];
  await expect(async () => {
    labels = await page.evaluate((selector) => {
      const cy = document.querySelector<HTMLElement & { _cyreg?: { cy?: Cy } }>(selector)?._cyreg?.cy;
      return cy === undefined ? [] : cy.nodes().map((n) => String(n.data("label")));
    }, canvas);
    expect(labels.length).toBeGreaterThan(0);
  }).toPass();
  return labels.find((name) => labels.filter((x) => x === name).length === 1) ?? null;
}

async function expectTimeline(page: Page): Promise<void> {
  await gotoView(page, "timeline");
  await expect(page.locator("ol.timeline > li").first()).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
}

// 「直接體驗」進入：資料庫載入完成後是首頁，主管的今天的工作有待驗收（#96）
async function enter(page: Page, path = "/"): Promise<void> {
  await page.goto(path);
  await directEntry(page).click();
  await expect(page.locator('[data-view="home"][aria-current="page"]')).toHaveCount(1);
  await expect(homeToday(page)).toBeVisible();
  // #217：今天的工作是前 5 件待驗收，第一列是「驗收」
  await expect(homeToday(page).getByRole("heading", { name: ct.home.title, exact: true })).toBeVisible();
  await expect(homeReviewRow(page)).toHaveCount(1);
}

test.describe("桌機", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("登入頁：不要求邀請碼，「只用邀請碼」換成「直接體驗」；頂端列只有「虛構資料」的標示（#222 拿掉「展示用權限」）", async ({ page }) => {
    await page.goto("/");
    const panel = signInPanel(page);
    await expect(panel).toBeVisible();
    await expect(panel.getByLabel(s.accessCodeLabel)).toHaveCount(0);
    await expect(panel.getByRole("button", { name: s.signInWithCode, exact: true })).toHaveCount(0);
    await expect(directEntry(page)).toBeVisible();
    await expect(page.getByText(s.fictionalData, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(s.demoPermissions, { exact: true })).toHaveCount(0);
  });

  test("直接體驗：以主管進入首頁，今天的工作有待驗收；左側欄是首頁、問答、圖譜、時間軸、上傳、待審、AI 員工，沒有「更換邀請碼」", async ({ page }) => {
    await enter(page);
    await expect(homeReviewRow(page)).toBeVisible();
    // 側欄的 AI 員工有待驗收件數
    await expect(page.locator('.primary-tabs [data-view="crew"] .crew-tab-count')).toHaveText(/^[1-9]\d*/);
    await expect(navViews(page)).toHaveCount(VIEWS().length);
    await expect(navViews(page).last()).toHaveAttribute("data-view", "crew");
    await expectViews(page);
    await expect(userCard(page).getByRole("button", { name: s.changeAccessCode, exact: true })).toHaveCount(0);
    await expect(page.getByText(s.fictionalData, { exact: false }).first()).toBeVisible();
    // 第一次來的導覽（#122）：不自動彈出，只有首頁頁首的「第一次來？看導覽」（#217）
    await expect(tourButton(page)).toBeVisible();
    await expect(tourDialog(page)).toHaveCount(0);
  });

  test("直接體驗後焦點在首頁的主標題（#153 第 6 點）", async ({ page }) => {
    await enter(page);
    await expect(page.locator(".home__top h1")).toBeFocused();
  });

  test("第一次來的導覽：8 步走完，沒有 /api/* 請求（afterEach）", async ({ page }) => {
    await enter(page);
    await walkTour(page);
  });

  test("四個子頁都能開啟，沒有錯誤（#191）", async ({ page }) => {
    await enter(page);
    await openCrew(page);
    for (const section of [ct.common.sectionEmployees, ct.common.sectionAssignments, ct.common.sectionRecords, ct.common.sectionWorks]) {
      await gotoCrewSection(page, section);
      await expect(crewContent(page).first()).toBeVisible();
      await expect(crewContent(page).getByRole("alert")).toHaveCount(0);
    }
  });

  test("切換身分後內容改變：訪客的「工作」是空狀態", async ({ page }) => {
    const guest = access.roles.find((r) => !r.canReview && !r.canUpload);
    test.skip(guest === undefined, "沒有不能審查也不能上傳的身分");
    await enter(page);
    await switchIdentity(page, guest!.id);
    // 訪客沒有可做的事：首頁不顯示今天的工作；有提問框（預設問題）與「有更新」，沒有「等你處理」，頁籤沒有待審
    await expect(homeToday(page)).toHaveCount(0);
    await expectHome(page, false);
    await expectViews(page, false);
    await openCrew(page);
    // 預設是「工作」的清單（#191）：訪客沒有資料時是空狀態；看板（原本的「總覽」）同樣是空狀態
    await expect(page.getByText(ct.review.awaitingEmpty, { exact: true })).toBeVisible();
    await gotoWorksBoard(page);
    await expect(crewContent(page).getByText(ct.overview.empty, { exact: true })).toBeVisible();
  });

  test("帳號登入：沒有邀請碼欄，按「登入」就進入首頁", async ({ page }) => {
    await page.goto("/");
    const panel = signInPanel(page);
    await chooseAccount(panel, access.roles[0].id);
    await panel.getByRole("button", { name: s.signInSubmit, exact: true }).click();
    await expect(page.locator(".home")).toBeVisible();
    await expect(crewSections(page)).toHaveCount(0);
    await expectViews(page, access.roles[0].canReview);
  });

  // 回流知識庫（#92 PR 3）：驗收、寫入文件與段落、原文的來源都在瀏覽器內完成，不呼叫 /api/*（afterEach）
  test("驗收 k13 後「已收進知識庫」，打開原文看到來源，點來源回到 k13", async ({ page }) => {
    const k13 = readClientJson<{ assignments: { id: string; title: Record<string, string>; works: { body: Record<string, string> }[] }[] }>("crew/demo.json").assignments.find((a) => a.id === "k13");
    const entry = k13 ? toFlowbackDocument(k13.works[0].body[language]) : null;
    test.skip(k13 === undefined || entry === null, "沒有待驗收的知識庫條目 k13");
    const title = k13!.title[language];
    await enter(page);
    // 「直接體驗」後是首頁（#96），從導覽進 AI 員工
    await openCrew(page);
    await gotoCrewSection(page, ct.common.sectionWorks);
    await page.getByRole("navigation", { name: ct.review.listLabel }).getByRole("button").filter({ hasText: title }).click();
    const panel = reviewPanel(page, title);
    await panel.getByRole("button", { name: ct.review.accept, exact: true }).click();
    await expect(panel.getByText(ct.review.knowledgeFlowed, { exact: true })).toBeVisible();
    await panel.getByRole("button", { name: ct.review.knowledgeFlowed, exact: true }).click();
    const source = page.locator("aside.source");
    await expect(source.getByRole("heading", { level: 2 })).toHaveText(entry!.title);
    // 「這條知識經過的把關」（#147；原本是含交辦標題的一行按鈕）的「看這次驗收」
    await source.getByRole("region", { name: ct.knowledge.originTitle, exact: true }).getByRole("button", { name: ct.knowledge.originOpen, exact: true }).click();
    await expect(source).toHaveCount(0);
    await expect(reviewPanel(page, title)).toBeVisible();
  });

  for (const path of [EVALS_PATH, "/?mode=presentation"]) {
    test(`網址 ${path} 不改變畫面：頁籤仍是首頁、問答、圖譜、時間軸、上傳、待審、AI 員工`, async ({ page }) => {
      await enter(page, path);
      await expect(navViews(page)).toHaveCount(VIEWS().length);
      await expect(navViews(page).last()).toHaveAttribute("data-view", "crew");
      await expectViews(page);
    });
  }
});

// 問答示意版（#207）：預設問題的回答是預錄的（client/crew/recorded-answers.json），不呼叫 /api/*（afterEach）
// 用的題目：情境角色是一開始的身分（主管）的第一題，以主管回答、以訪客拒答（參考情境的長堤專案只有主管看得到）
const managerPreset = presetQuestions.find((q) => q.role === startRole.id);

test.describe("問答示意（#207）", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("頁首是示意的說明；點預設問題出現有引用的回答，點引用打開右側原文；切到看不到的身分變成拒答", async ({ page }) => {
    test.skip(managerPreset === undefined || guestRole === undefined, "沒有主管的預設問題或沒有訪客");
    await enter(page);
    await gotoView(page, "qa");
    await expect(page.locator(".qa-header").getByText(ct.common.qaRecorded, { exact: true })).toBeVisible();
    await expect(page.locator(".qa-header").getByText(s.qaHeaderNote, { exact: true })).toHaveCount(0);

    const answer = await askPreset(page, managerPreset!.text);
    await expect(answer.locator(".answer__body")).toBeVisible();
    await expect(answer.locator(".refusal")).toHaveCount(0);
    const citations = answer.locator("button.citation");
    expect(await citations.count()).toBeGreaterThan(0);
    await citations.first().click();
    await expect(sourcePanel(page)).toBeVisible();

    // 同一題換成看不到被引用段落的身分：現有的拒答畫面（和真的問答一樣只答你看得到的）
    await switchIdentity(page, guestRole!.id);
    await gotoView(page, "qa");
    const refused = await askPreset(page, managerPreset!.text);
    await expect(refused.locator(".refusal")).toContainText(s.refusal);
    await expect(refused.locator("button.citation")).toHaveCount(0);
  });

  test("自由輸入不送出：輸入框上方是「只回答預設問題」的說明，按 Enter 不會多一題", async ({ page }) => {
    await enter(page);
    await gotoView(page, "qa");
    await expect(page.getByText(ct.common.qaPresetsOnly, { exact: true })).toBeVisible();
    const input = page.getByPlaceholder(s.questionPlaceholder);
    await input.fill("E2E 示意版的自由輸入");
    await expect(page.getByRole("button", { name: s.askButton, exact: true })).toBeDisabled();
    await input.press("Enter");
    await expect(page.locator("section.answer")).toHaveCount(0);
    await expect(input).toHaveValue("E2E 示意版的自由輸入");
  });

  test("首頁的常見問題切到問答並回答；首頁的自由輸入不送出；待審頁能開", async ({ page }) => {
    await enter(page);
    // 首頁的問知識庫：自由輸入不送出（只回答預設問題）
    const input = homeAsk(page).getByPlaceholder(ct.home.askPlaceholder);
    await input.fill("E2E 首頁的自由輸入");
    await expect(homeAsk(page).getByRole("button", { name: s.askButton, exact: true })).toBeDisabled();
    await input.press("Enter");
    await expect(page.locator('[data-view="home"][aria-current="page"]')).toHaveCount(1);
    await input.fill("");
    const home = page.getByRole("group", { name: s.home.commonQuestions });
    const first = home.getByRole("button").first();
    const question = (await first.innerText()).trim();
    await first.click();
    await expect(page.locator('[data-view="qa"][aria-current="page"]')).toHaveCount(1);
    const answer = page.locator("section.answer").last();
    await expect(answer.getByRole("heading", { name: question })).toBeVisible();
    await passSameName(answer);
    await expect(answer.locator("button.citation").first()).toBeVisible();

    await gotoView(page, "review");
    await expect(page.locator(".review-page").getByRole("heading", { level: 1, name: s.tabReview })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
});

test.describe("桌機 1280：首頁、圖譜、時間軸（#91）", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("三個頁都能開，圖譜沒有「在問答中問」，不破版", async ({ page }) => {
    await enter(page);
    await expectViews(page);

    await gotoView(page, "home");
    await expectHome(page);
    await expectNoOverflow(page);

    const name = await openGraph(page);
    await expectNoOverflow(page);
    if (name !== null) {
      await page.getByRole("combobox", { name: s.graphSearch, exact: true }).fill(name);
      await page.getByRole("option", { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} `) }).click();
      const panel = page.getByRole("region", { name });
      await expect(panel.getByRole("button", { name: s.graphShowOnly })).toBeVisible();
      await expect(panel.getByRole("button", { name: s.graphAskAbout })).toHaveCount(0);
      // A 鍵（在問答中問）不切到問答
      await page.keyboard.press("a");
      await expect(page.locator(".graph-page")).toBeVisible();
    }
    await expect(page.getByRole("button", { name: s.graphAskAbout })).toHaveCount(0);

    await expectTimeline(page);
    await expectNoOverflow(page);
    await expect(page.getByRole("textbox", { name: s.questionLabel })).toHaveCount(0);
  });
});

test.describe("手機", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("直接體驗後是首頁的今天的工作，焦點在主標題（#153）；點一列到「工作與驗收」該件", async ({ page }) => {
    await enter(page);
    await expect(page.locator(".home__top h1")).toBeFocused();
    const row = homeReviewRow(page);
    await row.click();
    await expect(crewSections(page).getByRole("button", { name: ct.common.sectionWorks, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(crewContent(page).first()).toBeVisible();
  });
});

// 上傳與待審示意（#207 PR 2）：「用範例文件試試」載入 client/crew/sample-upload.json 的範例文件，萃取與比對用預錄的結果，
// 照常經過去重、直接收錄（接縫留在待審）與說法不同的比對；範例以外的文件不萃取。整個過程沒有 /api/* 請求（afterEach）
type SampleFile = { document: { title: string }; entities: { key: string; names: Record<string, string> }[] };
const sampleUpload = readClientJson<SampleFile>("crew/sample-upload.json");
const sampleName = (key: string) => sampleUpload.entities.find((e) => e.key === key)!.names[language];

async function graphLabels(page: Page): Promise<string[]> {
  await gotoView(page, "graph");
  let labels: string[] = [];
  await expect(async () => {
    labels = await page.evaluate(() => {
      const cy = document.querySelector<HTMLElement & { _cyreg?: { cy?: Cy } }>(".graph-page .graph-canvas")?._cyreg?.cy;
      return cy === undefined ? [] : cy.nodes().map((n) => String(n.data("label")));
    });
    expect(labels.length).toBeGreaterThan(0);
  }).toPass();
  return labels;
}

// 上傳頁：貼上的文字或範例文件 → 預覽 → 送出；回傳確認視窗
async function submitUpload(page: Page) {
  await page.getByRole("button", { name: s.uploadPreview }).click();
  const dialog = page.getByRole("dialog", { name: s.uploadConfirmTitle });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: s.uploadSubmit, exact: true }).click();
  await expect(dialog.getByText(s.uploadDone)).toBeVisible();
  return dialog;
}

test.describe("上傳與待審示意（#207 PR 2）", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("範例文件從上傳走到待審再到圖譜：步驟列是真實數字，接縫留在待審，核准後出現在圖譜", async ({ page }) => {
    await enter(page);
    // 上傳前：圖譜沒有範例文件裡新的人
    expect(await graphLabels(page)).not.toContain(sampleName("chen"));

    await gotoView(page, "upload");
    await page.getByRole("button", { name: ct.common.sampleTry, exact: true }).click();
    await expect(page.locator(".upload textarea")).not.toHaveValue("");
    await expect(field(page, s.uploadDocTitle, "input")).toHaveValue(sampleUpload.document.title);
    const dialog = await submitUpload(page);
    // 萃取：每批一格，依序完成；送審的筆數是真實的
    await expect(dialog.locator(".extraction-batches > li").first()).toBeVisible();
    await expect(dialog.locator(".extraction-batches > li:not(.is-done)")).toHaveCount(0);
    await expect(dialog.getByText(ct.common.sampleOnly, { exact: true })).toHaveCount(0);
    await dialog.getByRole("button", { name: s.uploadAnother }).click();
    await expect(dialog).toBeHidden();

    // 待審：兩位林志明是接縫（AI 在問你），其他直接收錄；說法不同照常列出
    await waitForReview(page, sampleName("lin"));
    const card = page.locator("section.review-doc").filter({ hasText: sampleUpload.document.title });
    const lin = card.locator(".review-seams .ask-card").filter({ has: page.locator(".ask-card__item strong", { hasText: sampleName("lin") }) });
    await expect(lin).toHaveCount(1);
    await expect(card.locator(".review-auto")).toBeVisible();
    // 選第一個候選：接縫消失，只寫瀏覽器內的資料庫
    await lin.locator(".refusal-ask__options button").first().click();
    await expect(lin).toHaveCount(0);

    // 圖譜：直接收錄的新的人出現
    expect(await graphLabels(page)).toContain(sampleName("chen"));
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("範例以外的文件照常上傳與切段，萃取的位置顯示「只對範例文件」，不進待審", async ({ page }) => {
    await enter(page);
    await gotoView(page, "upload");
    await page.locator(".upload textarea").fill("E2E 的其他文件（虛構）：這份文件不是範例，只用來確認示意版不萃取。");
    await field(page, s.uploadDocTitle, "input").fill("E2E 其他文件");
    const dialog = await submitUpload(page);
    await expect(dialog.getByText(ct.common.sampleOnly, { exact: true })).toBeVisible();
    await expect(dialog.locator(".extraction-batches")).toHaveCount(0);
    await dialog.getByRole("button", { name: s.uploadAnother }).click();
    await gotoView(page, "review");
    await expect(page.locator(".review-page h1")).toBeVisible();
    await expect(page.locator("section.review-doc").filter({ hasText: "E2E 其他文件" })).toHaveCount(0);
  });
});

test.describe("手機 390：首頁、圖譜、時間軸（#91）", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("底部分頁列是首頁、問答、圖譜、AI 員工與「更多」（時間軸、上傳、待審）；三個頁都能開，圖譜沒有「在問答中問」，不破版", async ({ page }) => {
    await enter(page);
    // 7 個頁籤超過手機的 5 個（app/src/ui/layout.ts 的 CREW_PHONE_PRIORITY）：時間軸、上傳與待審收進「更多」（#207）
    const tabbar = page.locator(".mobile-tabbar [data-view]");
    await expect(tabbar).toHaveCount(5);
    for (const [i, view] of ["home", "qa", "graph", "crew", "more"].entries()) await expect(tabbar.nth(i)).toHaveAttribute("data-view", view);
    await page.locator('.mobile-tabbar [data-view="more"]').click();
    const more = page.locator("dialog.more-sheet .more-list button");
    await expect(more).toHaveCount(3);
    expect(await more.evaluateAll((bs) => bs.map((b) => b.getAttribute("data-view")))).toEqual(["timeline", "upload", "review"]);
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog.more-sheet")).toBeHidden();

    await gotoView(page, "home");
    await expectHome(page);
    await expectNoOverflow(page);

    await openGraph(page);
    await expect(page.getByRole("button", { name: s.graphAskAbout })).toHaveCount(0);
    await expectNoOverflow(page);

    await expectTimeline(page);
    await expectNoOverflow(page);
  });

  test("問答（#207）：點預設問題出現有引用的回答，不破版", async ({ page }) => {
    test.skip(managerPreset === undefined, "沒有主管的預設問題");
    await enter(page);
    await gotoView(page, "qa");
    const answer = await askPreset(page, managerPreset!.text);
    await expect(answer.locator("button.citation").first()).toBeVisible();
    await expectNoOverflow(page);
  });

  test("AI 員工：子頁是按鈕列、帶待驗收件數，決定列固定在底部（#103）", async ({ page }) => {
    await enter(page);
    await openCrew(page);
    // 預設是「工作」（#191），再明確切一次
    await expect(crewSections(page).getByRole("button", { name: ct.common.sectionWorks, exact: true })).toHaveAttribute("aria-current", "page");
    await gotoCrewSection(page, ct.common.sectionWorks);
    const works = crewSections(page).getByRole("button", { name: ct.common.sectionWorks, exact: true });
    await expect(works).toHaveAttribute("aria-current", "page");
    await expect(works.locator(".ui-count")).toBeVisible();
    // #191：子頁減為 4 個，按鈕列不一定需要橫向滑動；按鈕列本身不超出畫面
    expect(await crewSections(page).evaluate((el) => el.getBoundingClientRect().right <= window.innerWidth + 1)).toBe(true);
    // #202：手機進到「工作」只顯示清單、不自動打開；點第一列後只顯示面板
    const list = page.getByRole("navigation", { name: ct.review.listLabel });
    const first = list.getByRole("listitem").first().getByRole("button");
    await expect(first).toBeVisible();
    await first.click();
    await expect(crewContent(page).getByRole("article").first()).toBeVisible();
    await expect(list).toBeHidden();
    const bar = page.locator(".crew-review__decision");
    await expect(bar).toBeVisible();
    expect(await bar.evaluate((el) => getComputedStyle(el).position)).toBe("sticky");
    await expectNoOverflow(page);
  });
});
