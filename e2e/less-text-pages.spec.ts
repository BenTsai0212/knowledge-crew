// 少字版的問答、圖譜、時間軸（knowledge-crew #222 PR 2，docs/crew/design/v5/screens/02-qa.html～04-timeline.html）：
// 問答的預設問題只寫問題本身、在輸入框上方，沒有對話時沒有空狀態卡；圖譜的工具列是類型膠囊與「至少幾條關係」「改用清單」、沒有圖例、圖下一行說明；
// 時間軸的卡片只有標題、專案與「原文 N 段」（沒有可見等級、語言、「提到」與「依實體篩選」字樣），有 AI 員工時守則的文件有書籤、補記錯誤的文件有徽章。
// PR 3（05-upload.html～07-evals.html）：上傳的步驟三格、欄位同一列、「上傳」；待審照 HTML、有 AI 員工時清單下方一行；評測台的副標題、A／B 並排與頁首的下載。
// 桌機 1280 與手機 390 的截圖附在測試報告（每個客戶一份）。/api/ask 一律是假的回應（openApp）
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { EVALS_PATH, field, gotoView, language, openApp, presetQuestions, s, switchIdentity, uploadButton } from "./support/app";
import { clientName, knowledgeModel, reviewer, uploader } from "./support/client";
import { ct, hasCrewDemo } from "./support/crew";

const VIEWPORTS = [
  { name: "desktop-1280", width: 1280, height: 900 },
  { name: "phone-390", width: 390, height: 844 },
] as const;

const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const shot = async (page: Page, testInfo: TestInfo, name: string) =>
  testInfo.attach(`${name}-${clientName || "client"}-${page.viewportSize()!.width}px.png`, { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// 有 AI 員工的客戶以主管看（守則的文件與補記錯誤都看得到），其他客戶以能審查的身分看
const viewer = hasCrewDemo ? "manager" : reviewer?.id;

async function open(page: Page, view: string, as = viewer, path = "/"): Promise<void> {
  await openApp(page, path);
  if (as !== undefined) await switchIdentity(page, as);
  expect(await gotoView(page, view)).toBe(true);
}

for (const viewport of VIEWPORTS) {
  test.describe(viewport.name, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test("問答：預設問題只寫問題本身、在輸入框上方；「輸入問題」＋「提問」；沒有對話時沒有空狀態卡", async ({ page }, testInfo) => {
      await open(page, "qa");
      const presets = page.getByRole("group", { name: s.presetQuestions });
      await expect(presets).toBeVisible();
      // 不顯示情境名稱與「情境角色：…」
      await expect(presets.locator("span")).toHaveCount(0);
      expect((await presets.getByRole("button").allInnerTexts()).map((t) => t.trim())).toEqual(presetQuestions.map((q) => q.text));
      if (language === "zh-TW") expect(s.questionPlaceholder).toBe("輸入問題");
      const input = page.getByPlaceholder(s.questionPlaceholder, { exact: true });
      await expect(input).toBeVisible();
      await expect(page.getByRole("button", { name: s.askButton, exact: true })).toBeVisible();
      const [above, below] = [await presets.boundingBox(), await input.boundingBox()];
      expect(above!.y + above!.height).toBeLessThanOrEqual(below!.y);
      await expect(page.locator(".conversation > *")).toHaveCount(0);
      await expect(page.locator("main .empty-state")).toHaveCount(0);
      expect(await noHorizontalScroll(page)).toBe(true);
      await shot(page, testInfo, "qa");
    });

    test("圖譜：類型膠囊、「至少幾條關係」與「改用清單」，沒有圖例，圖下一行說明", async ({ page }, testInfo) => {
      await open(page, "graph");
      await expect(page.locator(".graph-legend")).toHaveCount(0);
      if (viewport.width === 1280) {
        const toolbar = page.locator(".graph-toolbar");
        const types = toolbar.getByRole("list", { name: s.legend }).getByRole("checkbox");
        await expect(types).toHaveCount(knowledgeModel.entityTypes.length);
        for (const t of knowledgeModel.entityTypes) await expect(toolbar.getByRole("checkbox", { name: t.label[language], exact: true })).toBeChecked();
        const min = toolbar.getByRole("spinbutton", { name: s.graphZoom.minRelations });
        await expect(min).toHaveValue("0");
        const list = toolbar.getByRole("button", { name: s.graphListMode, exact: true });
        await expect(list).toHaveAttribute("aria-pressed", "false");
        // 類型在左、「至少幾條關係」與「改用清單」在右
        const [first, number, button] = [await types.first().boundingBox(), await min.boundingBox(), await list.boundingBox()];
        expect(first!.x).toBeLessThan(number!.x);
        expect(number!.x).toBeLessThan(button!.x);
        if (clientName === "") expect(s.graphHint).toBe("點一個人、部門或專案，看它出現在哪些文件。");
        await expect(page.getByText(s.graphHint, { exact: true })).toBeVisible();
      }
      expect(await noHorizontalScroll(page)).toBe(true);
      await shot(page, testInfo, "graph");
    });

    test("時間軸：一列只有標題、專案與「原文 N 段」；篩選沒有「依實體篩選」字樣；守則的書籤與補記錯誤", async ({ page }, testInfo) => {
      await open(page, "timeline");
      const rows = page.locator("ol.timeline > li");
      await expect(rows.first()).toBeVisible();
      await expect(page.getByRole("group", { name: s.timelineFilter })).toBeVisible();
      await expect(page.getByText(s.timelineFilter, { exact: true })).toHaveCount(0);
      await expect(page.locator(".timeline-card .access-badge.level, .timeline-lang, .timeline-mentions-line")).toHaveCount(0);

      if (hasCrewDemo) {
        // 守則的文件：標題前有書籤，標題是「{name} 的守則：{第一句}」
        const guideline = rows.filter({ has: page.locator(".crew-timeline-guideline") });
        expect(await guideline.count()).toBeGreaterThan(0);
        const title = new RegExp(`^${escape(ct.knowledge.guidelineDocTitle).replace("\\{employee\\}", ".+").replace("\\{text\\}", "[^，；。,;]+")}$`);
        for (const h of await guideline.locator("h3").allInnerTexts()) expect(h.trim()).toMatch(title);
        // 通過後補記錯誤的 k01-2：danger 的「補記錯誤」徽章
        await expect(page.locator('li[data-document-id="crew-k01-w2"] .badge.danger')).toHaveText(ct.knowledge.timelineCorrected);
      }
      expect(await noHorizontalScroll(page)).toBe(true);
      await shot(page, testInfo, "timeline");

      // 「原文 N 段」：展開後是 N 段，「提到」在展開後
      const first = rows.first();
      const toggle = first.locator("button.timeline-toggle");
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      const passages = await first.locator(".timeline-passages > li").count();
      await expect(toggle).toHaveText(new RegExp(`(^|\\D)${passages}(\\D|$)`));
    });

    test("上傳：步驟三格（上傳、整理、審核）；拖放區、欄位與「上傳」照 HTML；沒有上方的提示條", async ({ page }, testInfo) => {
      test.skip(uploader === undefined, "access.json 沒有 canUpload 的身分");
      await open(page, "upload", hasCrewDemo ? "manager" : uploader!.id);
      if (clientName === "") {
        expect([s.uploadStepUpload, s.uploadStepOrganize, s.uploadStepReview]).toEqual(["上傳", "整理", "審核"]);
        expect([s.uploadFile, s.uploadNoProject, s.demoUploadHint]).toEqual(["選擇檔案", "不屬於專案", "示範：重新整理後就會消失"]);
      }
      const panel = page.getByRole("tabpanel");
      if (viewport.width === 1280) {
        await expect(panel.locator(".upload-steps > li")).toHaveText([s.uploadStepUpload, s.uploadStepOrganize, s.uploadStepReview]);
        // 標題、語言、可見等級同一列
        const y = async (label: string, tag: "input" | "select") => (await field(page, label, tag).boundingBox())!.y;
        expect(await y(s.uploadLanguage, "select")).toBe(await y(s.uploadDocTitle, "input"));
        expect(await y(s.uploadVisibility, "select")).toBe(await y(s.uploadDocTitle, "input"));
      } else {
        await expect(panel.locator(".upload-bar__segment")).toHaveCount(3);
      }
      await expect(panel.locator(".drop-zone")).toContainText(s.uploadDrop);
      await expect(panel.locator(".drop-zone")).toContainText(s.uploadDropHint.replace("{size}", "10 MB"));
      await expect(panel.locator(".file-picker__button")).toHaveText(s.uploadFile);
      await expect(panel.locator(".file-picker__status")).toHaveCount(0);
      // 專案（選填）預設「不屬於專案」；「誰看得到」只在確認視窗
      const project = field(page, `${s.uploadProject}${s.uploadOptional}`, "select");
      await expect(project).toHaveValue("");
      await expect(project.locator("option").first()).toHaveText(s.uploadNoProject);
      await expect(panel.getByText(s.uploadAudience)).toHaveCount(0);
      // 「上傳」（primary）；示範的小字只在線上 demo（demo.spec.ts）
      await expect(uploadButton(page)).toBeVisible();
      await expect(panel.locator(".upload-hint, .badge.warning")).toHaveCount(0);
      await expect(panel.getByText(s.demoUploadHint)).toHaveCount(0);
      // 拖放區、貼上文字、欄位與「上傳」包在一張卡片裡，步驟在卡片上方（#225 審查）
      const card = panel.locator(".ui-card.upload-card");
      await expect(card).toHaveCount(1);
      for (const part of [".drop-zone", "textarea", ".upload-fields", ".upload-submit"]) await expect(card.locator(part).first()).toBeVisible();
      await expect(card.locator(".upload-steps, .upload-bar")).toHaveCount(0);
      const steps = (await panel.locator(".upload-steps, .upload-bar").first().boundingBox())!;
      expect((await card.boundingBox())!.y).toBeGreaterThanOrEqual(steps.y + steps.height);
      expect(await noHorizontalScroll(page)).toBe(true);
      await shot(page, testInfo, "upload");
    });

    test("待審：照 HTML（重新整理沒有圖示、空狀態兩行）；有 AI 員工時清單下方一行說明交件在哪裡驗收", async ({ page }, testInfo) => {
      test.skip(viewer === undefined, "access.json 沒有 canReview 的身分");
      await open(page, "review");
      await expect(page.locator(".review-refresh")).toHaveText(s.reviewRefresh);
      if (clientName === "") expect([s.reviewEmpty, s.reviewEmptyReason]).toEqual(["沒有待審的項目", "有新上傳的文件時，會出現在這裡。"]);
      if ((await page.locator(".review-doc").count()) === 0) {
        const empty = page.locator(".review-panel .empty-state");
        await expect(empty).toContainText(s.reviewEmpty);
        await expect(empty).toContainText(s.reviewEmptyReason);
      }
      const hint = page.locator(".crew-kit-review-hint");
      if (hasCrewDemo) {
        if (language === "zh-TW") expect(ct.knowledge.kitReviewHint).toBe("AI 員工的交件在「AI 員工 › 工作」驗收。");
        await expect(hint).toHaveText(ct.knowledge.kitReviewHint);
        const [panel, below] = [await page.locator(".review-panel").boundingBox(), await hint.boundingBox()];
        expect(below!.y).toBeGreaterThanOrEqual(panel!.y + panel!.height);
      } else {
        await expect(hint).toHaveCount(0);
      }
      expect(await noHorizontalScroll(page)).toBe(true);
      await shot(page, testInfo, "review");
    });

    test("評測台：副標題「N 題・檢查回答品質」；設定 A／B 並排；下載在頁首（桌機）；空狀態指向「開始評測」", async ({ page }, testInfo) => {
      await open(page, "evals", viewer, EVALS_PATH);
      const lead = page.locator(".eval-header .ui-page-head__lead");
      await expect(lead).toHaveText(new RegExp(`^${escape(s.evalBankSummary).replace("\\{questions\\}", "\\d+")}$`));
      if (clientName === "") await expect(lead).toHaveText(/^\d+ 題・檢查回答品質$/);
      const empty = page.locator(".eval-page .empty-state");
      await expect(empty).toContainText(s.evalEmptyReason);
      if (viewport.width === 1280) {
        const [a, b] = [page.getByRole("group", { name: s.evalSetName.replace("{name}", "A") }), page.getByRole("group", { name: s.evalSetName.replace("{name}", "B") })];
        expect((await a.boundingBox())!.y).toBe((await b.boundingBox())!.y);
        await expect(b.getByLabel(s.evalTopKShort, { exact: true })).toBeDisabled();
        const actions = page.locator(".eval-header .ui-page-head__actions");
        await expect(actions.getByRole("button")).toHaveText([s.evalDownload, s.evalReport.download]);
        // 「開始評測」只在設定卡片，空狀態沒有按鈕
        await expect(empty.getByRole("button")).toHaveCount(0);
        await expect(page.getByRole("button", { name: s.evalStart, exact: true })).toHaveCount(1);
      } else {
        // 手機的設定在底部面板，空狀態保留「開始評測」
        await expect(empty.getByRole("button", { name: s.evalStart, exact: true })).toBeVisible();
      }
      expect(await noHorizontalScroll(page)).toBe(true);
      await shot(page, testInfo, "evals");
    });
  });
}
