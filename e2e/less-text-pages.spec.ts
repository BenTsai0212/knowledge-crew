// 少字版的問答、圖譜、時間軸（knowledge-crew #222 PR 2，docs/crew/design/v5/screens/02-qa.html～04-timeline.html）：
// 問答的預設問題只寫問題本身、在輸入框上方，沒有對話時沒有空狀態卡；圖譜的工具列是類型膠囊與「至少幾條關係」「改用清單」、沒有圖例、圖下一行說明；
// 時間軸的卡片只有標題、專案與「原文 N 段」（沒有可見等級、語言、「提到」與「依實體篩選」字樣），有 AI 員工時守則的文件有書籤、補記錯誤的文件有徽章。
// 桌機 1280 與手機 390 的截圖附在測試報告（每個客戶一份）。/api/ask 一律是假的回應（openApp）
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { gotoView, language, openApp, presetQuestions, s, switchIdentity } from "./support/app";
import { clientName, knowledgeModel, reviewer } from "./support/client";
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

async function open(page: Page, view: string): Promise<void> {
  await openApp(page);
  if (viewer !== undefined) await switchIdentity(page, viewer);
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
  });
}
