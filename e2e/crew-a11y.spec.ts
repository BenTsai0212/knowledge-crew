// crew 畫面的 axe 可近用性檢查（#155，#153 第 9 點）：只在只展示 AI 員工的 build（VITE_CREW_ONLY=1）執行（playwright.config.ts）。
// 掃 crew 的畫面：登入面板、首頁的主標題與「今天的工作」、AI 員工各子頁的 .crew-page 之內，以及 #207 加回的問答（預錄的回答）、
// 上傳（範例文件，預錄的萃取）與待審（範例文件的接縫）；
// 不含側欄、頁首與底部分頁列。
// 違規數要是 0；失敗時列出每個違規的規則 id 與節點選擇器。每個視窗一個 test 依序走完（不每頁重開，避免每次重建 PGlite）。
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { blockModelDownload, gotoView, passSameName, s, signInPanel } from "./support/app";
import {
  assignmentTitle,
  ct,
  crewContent,
  gotoCrewSection,
  gotoRecordsStats,
  gotoWorksBoard,
  hasCrewDemo,
  homeChanges,
  homeToday,
  openCrew,
  openWork,
  returnDialog,
  worksViewSwitch,
} from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（crew-only 不生效）");

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
// 登入面板內屬於 knowledge-kit、且有違規的節點（不在此修，列在 PR 說明）；目前沒有
const SIGN_IN_EXCLUDE: string[] = [];

interface Scan {
  name: string;
  ms: number;
  violations: string[];
}

async function scan(
  page: Page,
  scans: Scan[],
  name: string,
  include: string[],
  exclude: string[] = [],
): Promise<void> {
  for (const selector of include)
    await expect(page.locator(selector).first()).toBeVisible();
  // 進場動畫（逐句淡入、卡片升起）播完再掃：播放中的半透明文字會被算成對比不足（#207 PR 2 起掃有內容的待審）；不等無限循環的動畫
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().endTime === Infinity),
  );
  const started = Date.now();
  let builder = new AxeBuilder({ page }).withTags(TAGS);
  for (const selector of include) builder = builder.include(selector);
  for (const selector of exclude) builder = builder.exclude(selector);
  const { violations } = await builder.analyze();
  scans.push({
    name,
    ms: Date.now() - started,
    violations: violations.flatMap((v) =>
      v.nodes.map(
        (n) => `${v.id}（${v.impact ?? "?"}）：${n.target.join(" ")}`,
      ),
    ),
  });
}

function report(scans: Scan[]): void {
  const total = scans.reduce((sum, s) => sum + s.ms, 0);
  for (const s of scans)
    console.log(`axe ${s.name}：${s.violations.length} 個違規，${s.ms} ms`);
  console.log(`axe 合計：${scans.length} 次掃描，${total} ms`);
  const failed = scans
    .filter((s) => s.violations.length > 0)
    .map((s) => `${s.name}\n  ${s.violations.join("\n  ")}`);
  expect(failed, `axe 違規：\n${failed.join("\n")}`).toEqual([]);
}

const CREW = [".crew-page"];

async function walk(page: Page): Promise<void> {
  const scans: Scan[] = [];
  await blockModelDownload(page);
  await page.route("**/api/**", (route) => route.abort());

  await page.goto("/");
  await scan(page, scans, "登入", ["section.sign-in"], SIGN_IN_EXCLUDE);

  await signInPanel(page)
    .getByRole("button", { name: ct.common.directEntry, exact: true })
    .click();
  await expect(homeToday(page)).toBeVisible();
  // #217：今天的工作、等你決定與最近的變化都顯示後再掃；問知識庫含展示版的常見問題與說明
  await expect(homeToday(page).locator(".ui-list > li").first()).toBeVisible();
  await expect(homeChanges(page)).toBeVisible();
  await scan(page, scans, "首頁", ["#home-title", ".crew-home", ".crew-home-decide", ".crew-home-changes", ".crew-home-ask"]);

  // 最近的變化（#182）：鈴鐺打開的面板掃一次，Esc 關閉
  await page.getByRole("button", { name: ct.changes.bell, exact: true }).click();
  await expect(page.locator("dialog.crew-changes-sheet .crew-changes__item").first()).toBeVisible();
  // 桌機的面板是淡入（kFade）：動畫結束後再掃，否則對比度以半透明計算
  await page.locator("dialog.crew-changes-sheet").evaluate((d) => Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished)));
  await scan(page, scans, "最近的變化", ["dialog.crew-changes-sheet"]);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog.crew-changes-sheet")).toBeHidden();

  await openCrew(page);
  // 工作的看板（#191：原本的「總覽」）
  await gotoWorksBoard(page);
  // #202：專案卡拿掉，專案進度在篩選列右側
  await expect(page.locator(".crew-overview__progress-list")).toBeVisible();
  await scan(page, scans, "工作（看板）", CREW);
  // 員工（#191：含原本「信任」每類工作的審查方式）
  for (const [name, section] of [
    ["員工", ct.common.sectionEmployees],
    ["交辦", ct.common.sectionAssignments],
  ] as const) {
    await gotoCrewSection(page, section);
    await expect(crewContent(page).first()).toBeVisible();
    await scan(page, scans, name, CREW);
  }
  // 交辦（#209）：選填展開、缺欄位時的錯誤摘要各掃一次
  const form = page.getByRole("form", { name: ct.assign.formTitle });
  await form.getByText(ct.assign.optionalSummary, { exact: true }).click();
  await expect(form.getByLabel(ct.assign.fieldSource, { exact: true })).toBeVisible();
  await form.getByRole("button", { name: ct.assign.submit, exact: true }).click();
  await expect(form.locator(".ui-error-summary")).toBeFocused();
  await scan(page, scans, "交辦（缺欄位）", CREW);

  // 工作的清單（原本的「工作與驗收」）：打開一筆，退回對話框打開與關閉各掃一次
  await gotoCrewSection(page, ct.common.sectionWorks);
  await worksViewSwitch(page).getByRole("button", { name: ct.common.viewList, exact: true }).click();
  const content = page.locator(".crew-page");
  // 清單（#202）：手機只顯示清單（還沒打開任何一件）時也掃一次
  await expect(page.getByRole("navigation", { name: ct.review.listLabel }).locator(".ui-list")).toBeVisible();
  await scan(page, scans, "工作（清單）", CREW);
  await page
    .getByRole("navigation", { name: ct.review.listLabel })
    .locator(".ui-list")
    .getByRole("button")
    .first()
    .click();
  const returnButton = content.getByRole("button", {
    name: ct.review.return,
    exact: true,
  });
  await expect(returnButton).toBeVisible();
  await scan(page, scans, "工作與驗收", CREW);
  await returnButton.click();
  // 退回對話框（#195）：選「做錯了」，讓「錯在沒標記的地方」也出現
  const dialog = returnDialog(page);
  await dialog
    .getByRole("radio", { name: ct.review.reasonWrong, exact: true })
    .check();
  const cancel = dialog.getByRole("button", {
    name: ct.review.cancel,
    exact: true,
  });
  await expect(cancel).toBeVisible();
  // 進場動畫（淡入）結束後才掃，否則半透明的文字會被算成對比不足
  await dialog.evaluate((d) =>
    Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished)),
  );
  await scan(page, scans, "工作與驗收（退回對話框打開）", CREW);
  await cancel.click();
  await expect(dialog).toHaveCount(0);
  await expect(returnButton).toBeVisible();
  await scan(page, scans, "工作與驗收（退回對話框關閉）", CREW);

  // 已通過（#197，13e）：k12 掃一次；補記錯誤對話框打開時再掃一次（不送出）
  // 已驗收的工作不在清單上（#202）：openWork() 從看板打開，看板的已通過只列最近 2 件時從「紀錄」打開
  await openWork(page, "k12");
  const correctionOpen = content.getByRole("button", { name: ct.review.correctionOpen, exact: true });
  await expect(correctionOpen).toBeVisible();
  await scan(page, scans, "工作與驗收（已通過）", CREW);
  await correctionOpen.click();
  const correctionDialog = page.getByRole("dialog", { name: ct.review.correctionTitle, exact: true });
  await expect(
    correctionDialog.getByRole("button", {
      name: ct.review.correctionSubmit,
      exact: true,
    }),
  ).toBeVisible();
  await correctionDialog.evaluate((d) =>
    Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished)),
  );
  await scan(page, scans, "工作與驗收（補記錯誤對話框打開）", CREW);
  await correctionDialog.getByRole("button", { name: ct.review.cancel, exact: true }).click();
  await expect(correctionDialog).toHaveCount(0);

  // 抽查（#166）：k17 的「抽查：這次全部看」徽章（#195）、k13 按下「這次全部看」後各掃一次
  await openWork(page, "k17");
  await expect(content.locator(".crew-review__spot")).toHaveText(ct.review.spotTag);
  await scan(page, scans, "工作與驗收（抽查）", CREW);
  await openWork(page, "k13");
  // 只看標記處（#195）：按下「逐條標記」後掃一次（切換按鈕出現）
  await content.locator(".crew-review__mark-each").click();
  await expect(content.locator(".crew-review__feedback").first()).toBeVisible();
  await scan(page, scans, "工作與驗收（只看標記處、逐條標記）", CREW);
  await content.getByRole("button", { name: ct.review.fullOnce, exact: true }).click();
  await expect(content.getByRole("button", { name: ct.review.fullOnce, exact: true })).toHaveAttribute("aria-pressed", "true");
  await scan(page, scans, "工作與驗收（這次全部看）", CREW);

  // 紀錄的事件（原本的「工作帳本」）與統計（原本信任頁上方的總表，#191）
  await gotoCrewSection(page, ct.common.sectionRecords);
  await expect(crewContent(page).first()).toBeVisible();
  await scan(page, scans, "紀錄（事件）", CREW);
  // 已補記錯誤（#197，13d）：k01 從事件「補記錯誤」的那一列點進去
  await crewContent(page).getByRole("combobox", { name: new RegExp(`^${ct.ledger.filterEvent}`) }).selectOption({ label: ct.ledger.eventCorrected });
  await page
    .getByRole("table", { name: ct.ledger.listLabel })
    .locator("tbody")
    .getByRole("row")
    .filter({ hasText: ct.ledger.kindCorrected })
    .getByRole("button", { name: assignmentTitle("k01"), exact: true })
    .click();
  await expect(content.getByRole("list", { name: ct.review.historyLabel, exact: true })).toBeVisible();
  await scan(page, scans, "工作與驗收（已補記錯誤）", CREW);
  await gotoCrewSection(page, ct.common.sectionRecords);
  await gotoRecordsStats(page);
  await expect(page.getByRole("table", { name: ct.trust.reportLabel })).toBeVisible();
  await scan(page, scans, "紀錄（統計）", CREW);

  // 問答（#207）：還沒提問時掃一次；點第一個預設問題、預錄的回答出現後再掃一次
  await gotoView(page, "qa");
  const qa = ".qa-center";
  await expect(page.getByRole("group", { name: s.presetQuestions })).toBeVisible();
  await scan(page, scans, "問答", [qa]);
  await page.getByRole("group", { name: s.presetQuestions }).getByRole("button").first().click();
  const answer = page.locator("section.answer").last();
  await passSameName(answer);
  await expect(answer.locator("button.citation").first()).toBeVisible();
  await scan(page, scans, "問答（預錄的回答）", [qa]);
  // 上傳（#207 PR 2）：還沒選文件時掃一次；「用範例文件試試」上傳、萃取完成後掃確認視窗
  await gotoView(page, "upload");
  const upload = (page.viewportSize()?.width ?? 1280) <= 600 ? ".upload-page--phone" : ".upload-page";
  await expect(page.locator(upload)).toBeVisible();
  await scan(page, scans, "上傳", [upload]);
  await page.getByRole("button", { name: ct.common.sampleTry, exact: true }).click();
  await page.getByRole("button", { name: s.uploadPreview }).click();
  const uploadDialog = page.getByRole("dialog", { name: s.uploadConfirmTitle });
  await uploadDialog.getByRole("button", { name: s.uploadSubmit, exact: true }).click();
  await expect(uploadDialog.getByText(s.uploadDone)).toBeVisible();
  await expect(uploadDialog.locator(".extraction-batches > li:not(.is-done)")).toHaveCount(0);
  await scan(page, scans, "上傳（範例文件萃取完成）", ["dialog.upload-dialog"]);
  await uploadDialog.getByRole("button", { name: s.uploadAnother }).click();
  await expect(uploadDialog).toBeHidden();
  // 待審（#207）：範例文件的接縫；只寫瀏覽器內的資料庫
  await gotoView(page, "review");
  await expect(page.locator(".review-page h1")).toBeVisible();
  await expect(page.locator(".review-seams .ask-card").first()).toBeVisible();
  await scan(page, scans, "待審", [".review-page"]);

  report(scans);
}

test.describe("桌機 1280×800", () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test("登入、首頁、AI 員工的 4 個子頁（含看板與統計）、問答、上傳與待審：axe 沒有違規", async ({ page }) =>
    walk(page));
});

test.describe("手機 390×844", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("登入、首頁、AI 員工的 4 個子頁（含看板與統計）、問答、上傳與待審：axe 沒有違規", async ({ page }) =>
    walk(page));
});
