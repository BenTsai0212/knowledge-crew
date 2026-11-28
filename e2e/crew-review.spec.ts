// 驗收面板（#72 計畫第 7 點；#195 的少字版）：結論、重點的標記與點選、退回原因的後果、手機寬度不破版。
// 四種交件（回信、貼文、知識庫條目、程式修改）各自的畫面。只在有 crew/demo.json 的客戶執行；/api/ask 是假的回應（openApp）。
import { expect, test, type Locator, type Page } from "@playwright/test";
import { openApp, switchIdentity } from "./support/app";
import { language, readClientJson, theme } from "./support/client";
import { crewContent, crewFill, crewSections, ct, employeeName, gotoCrewSection, hasCrewDemo, openCrew, returnDialog, reviewPanel, trustRow } from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 crew 頁）");
test.use({ viewport: { width: 1440, height: 900 } });

const glossary = hasCrewDemo ? readClientJson<Record<string, string>>(`i18n/crew/glossary.${language}.json`) : {};
type DemoAssignment = {
  id: string;
  title: Record<string, string>;
  works: { body: Record<string, string>; changes: { summary: Record<string, string> }[] }[];
};
const assignments = hasCrewDemo ? readClientJson<{ assignments: DemoAssignment[] }>("crew/demo.json").assignments : [];
const titles = new Map(assignments.map((a) => [a.id, a.title[language]]));
// 最新一輪第 i 項變更的說明
const demoChange = (id: string, i: number) => assignments.find((a) => a.id === id)!.works.at(-1)!.changes[i].summary[language];

// 最新一輪全文中某個區塊標頭行的名稱（`@@ <鍵> … | <名稱>`）
const demoLabel = (id: string, key: string) =>
  assignments
    .find((a) => a.id === id)!
    .works.at(-1)!
    .body[language].split("\n")
    .find((l) => l.startsWith(`@@ ${key} `))!
    .split("|")[1]
    .trim();

// theme.json 的顏色（#RRGGBB）→ getComputedStyle 的寫法
function rgb(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
}

async function openWork(page: Page, id: string): Promise<Locator> {
  const title = titles.get(id)!;
  await page.getByRole("navigation", { name: ct.review.listLabel }).getByRole("button").filter({ hasText: title }).click();
  const panel = reviewPanel(page, title);
  await expect(panel).toBeVisible();
  return panel;
}

// 「請你確認」區（#195：標題是「AI ○○ 請你確認 N 處」，與系統檢查並排）；重點的按鈕不含逐條回饋的切換按鈕
const pointsCard = (panel: Locator) => panel.locator(".crew-review__confirm");
// 「?」說明（#193 的 Qmark：summary.ui-qmark，可存取名稱是 aria-label）
const qmark = (scope: Locator, label: string) => scope.locator(`summary.ui-qmark[aria-label="${label}"]`);
const pointButtons = (panel: Locator) => pointsCard(panel).locator("button.crew-review__point");

test.beforeEach(async ({ page }) => {
  await openApp(page);
  await switchIdentity(page, "manager");
  await openCrew(page);
  await gotoCrewSection(page, ct.common.sectionWorks);
});

test("結論：未通過是「先別寄出：報價對不上」（18px 粗體 danger），檢查中是「還在檢查」，已驗收的工作沒有結論", async ({ page }) => {
  const s14 = await openWork(page, "s14");
  const fail = crewFill(ct.review.verdictFail, { verb: ct.review.verbReply, reason: glossary.checkQuoteMatchShort });
  const verdict = s14.locator(".crew-verdict[data-tone=fail]");
  await expect(verdict).toHaveText(fail);
  await expect(verdict).toHaveCSS("font-size", "18px");
  await expect(verdict).toHaveCSS("font-weight", "700");
  await expect(verdict).toHaveCSS("color", rgb(theme.colors.danger));

  const c11 = await openWork(page, "c11");
  const pending = crewFill(ct.review.conclusionPending, { checks: glossary.checkLinks });
  await expect(c11.locator(".crew-verdict[data-tone=pending]")).toHaveText(pending);

  const recent = page.getByRole("navigation", { name: ct.review.listLabel }).getByRole("button").filter({ hasText: ct.review.verdictAccepted }).first();
  await recent.click();
  const decided = crewContent(page).getByRole("article").first();
  await expect(decided.getByText(ct.review.verdictAccepted, { exact: true })).toBeVisible();
  await expect(decided.locator(".crew-verdict")).toHaveCount(0);
  await expect(decided.getByText(ct.review.decisionReply, { exact: true })).toHaveCount(0);
});

// ---- 少字版（#195）：三種狀態共用的順序與元素 ----
const STATES = [
  { id: "s14", state: "全部看", badge: ".ui-badge--item", tip: () => ct.review.itemTipLabel },
  { id: "k17", state: "抽查", badge: ".crew-review__spot", tip: () => ct.review.spotTipLabel },
  { id: "k13", state: "只看標記處", badge: ".ui-way", tip: () => ct.review.lightTipLabel },
];
for (const width of [1280, 390]) {
  for (const { id, state, badge, tip } of STATES) {
    test(`${width}px・${state}（${id}）：標題＋徽章＋「?」→ 一行說明＋「詳細」→ 結論 → 請你確認＋系統檢查 → 交件 → 決定列`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const panel = await openWork(page, id);
      const title = panel.getByRole("heading", { level: 2, name: titles.get(id)!, exact: true });
      const parts = [
        title,
        panel.locator(`.crew-review__title-row ${badge}`),
        qmark(panel.locator(".crew-review__title-row"), tip()),
        panel.locator(".crew-review__line summary.ui-tip__link"),
        panel.locator(".crew-verdict"),
        panel.locator(".crew-review__confirm").getByRole("heading", { level: 3, name: ct.review.points }),
        panel.locator(".crew-review__system").getByRole("heading", { level: 3, name: ct.review.checks, exact: true }),
        panel.locator(".crew-review__decision"),
      ];
      for (const part of parts) await expect(part).toBeVisible();
      await expect(panel.locator(".crew-review__line")).toContainText(employeeName(id === "s14" ? "rowan" : "linden"));
      // 拿掉的大卡、分區標籤與說明段落（#195）
      await expect(panel.locator(".crew-review__light, .crew-review__zone, .crew-review__self-reported, .crew-conclusion")).toHaveCount(0);
      // 由上到下：標題列 → 說明 → 結論 → 兩區 → 交件 → 決定列（DOM 順序）
      const order = await panel.evaluate((el) =>
        [".crew-review__title-row", ".crew-review__line", ".crew-verdict", ".crew-review__pane", ".crew-review__decision"].map((sel) => {
          const target = el.querySelector(sel);
          return target === null ? -1 : [...el.querySelectorAll("*")].indexOf(target);
        }),
      );
      expect(order.every((n, i) => n >= 0 && (i === 0 || n > order[i - 1]))).toBe(true);
      // 兩區：720px 以上左右並排，窄時上下
      const [a, b] = [(await panel.locator(".crew-review__confirm").boundingBox())!, (await panel.locator(".crew-review__system").boundingBox())!];
      if (width >= 720) expect(a.x).toBeLessThan(b.x);
      else expect(a.y).toBeLessThan(b.y);
      // 「詳細」打開後有交件時間與輪次
      await panel.locator(".crew-review__line summary.ui-tip__link").click();
      await expect(panel.locator(".crew-review__line .ui-tip__body")).toContainText(crewFill(ct.review.detailsRound, { round: 1 }));
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
}

test("系統檢查的標籤：未通過是 danger 框＋粗體，通過是 success 字", async ({ page }) => {
  const panel = await openWork(page, "s14");
  const failed = panel.locator(".ui-check[data-status=fail]");
  await expect(failed).toContainText(glossary.checkQuoteMatch);
  await expect(failed).toHaveCSS("border-top-color", rgb(theme.colors.danger));
  await expect(failed).toHaveCSS("font-weight", "700");
  const passed = panel.locator(".ui-check[data-status=pass]").first();
  await expect(passed).toHaveCSS("color", rgb(theme.colors.success));
});

test("點「請你確認」的一處：交件中同編號的位置加底線", async ({ page }) => {
  const panel = await openWork(page, "s14");
  await pointButtons(panel).nth(0).click();
  const mark = panel.getByRole("article", { name: ct.review.deliverableReply }).locator('.crew-review__mark[data-point~="1"]').first();
  await expect(mark).toHaveCSS("text-decoration-line", "underline");
  await expect(mark).toBeInViewport();
});

test("重點：重點卡列出內容中的位置，內容中的對應文字有編號的標記", async ({ page }) => {
  const panel = await openWork(page, "s14");
  const items = pointsCard(panel).locator(".crew-review__points > li");
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText(glossary.positionReplyP2);
  const body = panel.getByRole("article", { name: ct.review.deliverableReply });
  await expect(body.locator('[data-point="1"]')).toHaveCount(1);
  await expect(body.locator('[data-point="1"]')).toContainText(crewFill(ct.review.pointMark, { n: 1 }));
  await expect(body.getByText(crewFill(ct.review.modified, { summary: demoChange("s14", 0) }), { exact: true })).toBeVisible();
});

test("點重點：按鈕變成 aria-pressed，內容中的對應位置是 surfaceRaised 底，再點一次取消；鍵盤也能操作", async ({ page }) => {
  const panel = await openWork(page, "s14");
  const buttons = pointButtons(panel);
  await expect(buttons).toHaveCount(2);
  const [first, second] = [buttons.nth(0), buttons.nth(1)];
  const body = panel.getByRole("article", { name: ct.review.deliverableReply });
  const spot = (n: number) => body.locator(`[data-point~="${n}"]`).first();
  const transparent = "rgba(0, 0, 0, 0)";

  await expect(first).toHaveAttribute("aria-pressed", "false");
  await expect(spot(1)).toHaveCSS("background-color", transparent);
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(first).toHaveCSS("box-shadow", `${rgb(theme.colors.text)} 0px 0px 0px 1px inset`);
  await expect(spot(1)).toHaveCSS("background-color", rgb(theme.colors.surfaceRaised));
  await expect(spot(2)).toHaveCSS("background-color", transparent);
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await expect(spot(1)).toHaveCSS("background-color", transparent);

  await first.focus();
  // #195：「沒問題／有問題」要按「逐條標記」才出現，所以下一個重點緊接在後
  await page.keyboard.press("Tab");
  await expect(second).toBeFocused();
  await page.keyboard.press("Space");
  await expect(second).toHaveAttribute("aria-pressed", "true");
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await expect(spot(2)).toHaveCSS("background-color", rgb(theme.colors.surfaceRaised));
});

test("決定列與退回對話框（#195）：問句；「為什麼退回？」三選一、預設不選，選項下寫後果；「退回」是墨色", async ({ page }) => {
  const panel = await openWork(page, "s14");
  await expect(panel.getByText(ct.review.decisionReply, { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: ct.review.return, exact: true }).click();
  const dialog = returnDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { level: 2 })).toHaveText(ct.review.returnTitle);
  for (const reason of [ct.review.reasonWrong, ct.review.reasonDifferentApproach, ct.review.reasonProcess]) {
    await expect(dialog.getByRole("radio", { name: reason, exact: true })).not.toBeChecked();
  }
  // 後果：「做錯了」→「○○ 會改回全部看」（danger 字）；其他兩個 →「審查方式不變」
  const wrong = dialog.locator("label").filter({ has: page.getByRole("radio", { name: ct.review.reasonWrong, exact: true }) });
  const impact = wrong.locator(".crew-review__impact");
  await expect(impact).toHaveText(new RegExp(`${employeeName("rowan")}.*${ct.review.impactTrust.split("{employee}")[1].trim()}`));
  await expect(impact).toHaveCSS("color", rgb(theme.colors.danger));
  await expect(dialog.getByRole("radio", { name: ct.review.reasonWrong, exact: true })).toHaveAccessibleDescription(new RegExp(employeeName("rowan")));
  for (const reason of [ct.review.reasonDifferentApproach, ct.review.reasonProcess]) {
    await expect(dialog.getByRole("radio", { name: reason, exact: true })).toHaveAccessibleDescription(ct.review.impactNone);
  }
  await expect(dialog.getByText(ct.review.impactNone, { exact: true })).toHaveCount(2);
  // 「錯在沒標記的地方」只在選了「做錯了」時出現
  const notInPoints = dialog.getByRole("checkbox", { name: ct.review.correctionNotInPoints, exact: true });
  await expect(notInPoints).toHaveCount(0);
  const confirm = dialog.getByRole("button", { name: ct.review.confirmReturn, exact: true });
  await expect(confirm).toBeDisabled();
  await expect(confirm).toHaveCSS("background-color", rgb(theme.colors.text));
  await wrong.click();
  await expect(confirm).toBeEnabled();
  await expect(notInPoints).toBeVisible();
  await dialog.getByRole("radio", { name: ct.review.reasonDifferentApproach, exact: true }).check();
  await expect(notInPoints).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: ct.review.cancel, exact: true })).toBeVisible();
  // 關閉（Esc）後對話框消失，不寫入
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(panel.getByText(ct.review.verdictReturned, { exact: true })).toHaveCount(0);
});

test("手機寬度（390px）：驗收面板沒有水平捲動", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWork(page, "s14");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("回信：上方是寄給與主旨，段落有左側的名稱與「已修改」", async ({ page }) => {
  const panel = await openWork(page, "s14");
  const body = panel.getByRole("article", { name: ct.review.deliverableReply });
  const head = body.locator(".crew-review__reply-head");
  await expect(head.getByText(glossary.positionReplyTo, { exact: true })).toBeVisible();
  await expect(head.getByText(glossary.positionReplySubject, { exact: true })).toBeVisible();
  await expect(head.locator('[data-part="reply/subject"] .crew-review__block-text')).toHaveCSS("font-weight", "700");
  const p2 = body.locator('[data-part="reply/p2"]');
  await expect(p2.getByText(glossary.positionReplyP2, { exact: true })).toBeVisible();
  await expect(p2.getByText(crewFill(ct.review.modified, { summary: demoChange("s14", 0) }), { exact: true })).toBeVisible();
});

test("貼文：帳號列有首字，標籤與圖片說明，圖片是佔位方塊", async ({ page }) => {
  const panel = await openWork(page, "c11");
  const body = panel.getByRole("article", { name: ct.review.deliverablePost });
  await expect(body.locator('[data-part="post/account"] .crew-review__avatar')).toBeVisible();
  for (const label of [glossary.positionPostAccount, glossary.positionPostHashtags, glossary.positionPostImage, glossary.positionPostImageAlt]) {
    await expect(body.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(body.locator('[data-part="post/image"] .crew-review__block-text')).toHaveCSS("border-top-style", "dashed");
  await expect(body.locator("img")).toHaveCount(0);
});

test("知識庫條目：空白的必填欄位是 danger 虛線框的「空白・必填」", async ({ page }) => {
  const panel = await openWork(page, "k13");
  const body = panel.getByRole("article", { name: ct.review.deliverableKb });
  await expect(body.locator(".crew-review__kb-title")).toContainText(demoLabel("k13", "kb/pre-orders"));
  const field = body.locator(".crew-review__block").filter({ has: page.locator("dt", { hasText: demoLabel("k13", "kb/pre-orders#effective-date") }) });
  const empty = field.getByText(ct.review.fieldEmptyRequired, { exact: true });
  await expect(empty).toBeVisible();
  await expect(empty).toHaveCSS("border-top-style", "dashed");
  await expect(empty).toHaveCSS("border-top-color", rgb(theme.colors.danger));
  await expect(empty).toHaveCSS("color", rgb(theme.colors.danger));
  await expect(body.getByText(ct.review.fieldEmptyRequired, { exact: true })).toHaveCount(1);
});

test("程式修改：檔案清單，PR 描述預設收起、點到其中的重點時展開，合併在 GitHub 進行", async ({ page }) => {
  const panel = await openWork(page, "j06");
  const body = panel.getByRole("article", { name: ct.review.deliverableCode });
  await expect(body.getByRole("list", { name: ct.review.codeFiles }).getByRole("listitem")).toHaveCount(2);
  await expect(body.getByText(ct.review.fileAdded, { exact: true })).toBeVisible();
  await expect(body.getByText(ct.review.mergeNote, { exact: true })).toBeVisible();
  await expect(body.locator("a")).toHaveCount(0);
  const details = body.locator("details");
  await expect(details).toHaveJSProperty("open", false);
  await expect(body.locator('[data-point~="2"]').first()).toBeHidden();
  await pointButtons(panel).nth(1).click();
  await expect(details).toHaveJSProperty("open", true);
  await expect(body.locator('[data-point~="2"]').first()).toBeVisible();
  await expect(body.locator('[data-point~="2"]').first()).toHaveCSS("background-color", rgb(theme.colors.surfaceRaised));
});

test.describe("看重點（#102）：Linden 的 k13", () => {
  const label = (field: string) => demoLabel("k13", `kb/pre-orders#${field}`);
  const fieldName = (body: Locator, field: string) => body.locator("dt").filter({ hasText: label(field) });

  test("「只看標記處｜這次全部看」兩格與「?」；有重點與空白的欄位照樣顯示，其他欄位可以展開與收回；變更收成一行可以逐項列出", async ({ page }) => {
    const panel = await openWork(page, "k13");
    const way = panel.getByRole("group", { name: ct.review.wayLabel, exact: true });
    const mark = way.getByRole("button", { name: ct.review.levelLight, exact: true });
    await expect(mark).toHaveAttribute("aria-pressed", "true");
    await expect(mark).toHaveCSS("background-color", rgb(theme.colors.success));
    await expect(way.getByRole("button", { name: ct.review.fullOnce, exact: true })).toHaveAttribute("aria-pressed", "false");
    await qmark(panel, ct.review.lightTipLabel).click();
    await expect(panel.locator(".ui-tip__body").filter({ hasText: employeeName("linden") }).first()).toBeVisible();
    await qmark(panel, ct.review.lightTipLabel).click();

    const body = panel.getByRole("article", { name: ct.review.deliverableKb });
    for (const field of ["owner", "arrival", "effective-date"]) await expect(fieldName(body, field)).toBeVisible();
    await expect(body.getByText(ct.review.fieldEmptyRequired, { exact: true })).toBeVisible();
    // 沒標記的欄位收成一列「這次全部看（另 N 欄）」（#195，13c）：虛線框，按了展開、再按「收回」
    const toggle = body.locator(".crew-collapsed__toggle");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toHaveText(crewFill(ct.common.collapsedFields, { count: 2 }));
    await expect(body.locator(".crew-collapsed")).toHaveCSS("border-top-style", "dashed");
    for (const field of ["payment", "cancellation"]) await expect(fieldName(body, field)).toBeHidden();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(toggle).toHaveText(ct.common.collapseFields);
    for (const field of ["payment", "cancellation"]) await expect(fieldName(body, field)).toBeVisible();
    await toggle.click();
    for (const field of ["payment", "cancellation"]) await expect(fieldName(body, field)).toBeHidden();

    const line = body.locator(".crew-review__changes-line");
    await expect(line).toContainText(demoChange("k13", 0));
    await expect(line).toContainText(demoChange("k13", 1));
    const items = body.locator(".crew-review__changes-items li");
    await expect(items.first()).toBeHidden();
    await line.getByRole("button", { name: ct.review.changesList, exact: true }).click();
    await expect(items).toHaveCount(2);
    await expect(items.first()).toBeVisible();
    await line.getByRole("button", { name: ct.review.changesHide, exact: true }).click();
    await expect(items.first()).toBeHidden();

    // 決定列不變
    await expect(panel.getByText(ct.review.decisionKb, { exact: true })).toBeVisible();
  });

  test("「?」裡的「看 Linden 的審查方式」切到「員工」，看得到 Linden 的審查方式（#191、#195）", async ({ page }) => {
    const panel = await openWork(page, "k13");
    await qmark(panel, ct.review.lightTipLabel).click();
    await panel.locator(".ui-tip__body button.link").filter({ hasText: employeeName("linden") }).click();
    await expect(crewSections(page).getByRole("button", { name: ct.common.sectionEmployees, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(trustRow(page, "linden", "knowledge")).toBeInViewport();
  });

  test("全部看的件（Rowan 的回信 s14）是「全部看」徽章，沒有兩格，也沒有收起的欄位", async ({ page }) => {
    const panel = await openWork(page, "s14");
    await expect(panel.locator(".ui-badge--item")).toHaveText(ct.review.levelItem);
    await expect(panel.getByRole("group", { name: ct.review.wayLabel, exact: true })).toHaveCount(0);
    await expect(panel.locator(".crew-collapsed, .crew-review__changes-collapsed")).toHaveCount(0);
  });

  for (const width of [1280, 390]) {
    test(`${width}px：展開後沒有水平捲動`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const panel = await openWork(page, "k13");
      await panel.locator(".crew-collapsed__toggle").click();
      await panel.getByRole("button", { name: ct.review.changesList, exact: true }).click();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});

// ---- 焦點（#153 第 1、2 點，WCAG 2.4.3） ----
test.describe("焦點（#153）", () => {
  const panelTitle = (panel: Locator) => panel.getByRole("heading", { level: 2 }).first();

  test("初次載入、自動選第一筆時焦點不移到面板；在清單以 Enter 選一筆後焦點在面板標題", async ({ page }) => {
    const works = crewSections(page).getByRole("button", { name: ct.common.sectionWorks, exact: true });
    // #191：「工作」是預設的子頁，beforeEach 按下目前的分頁不算切換；先切到別的子頁再切回來
    await gotoCrewSection(page, ct.common.sectionEmployees);
    await gotoCrewSection(page, ct.common.sectionWorks);
    await expect(page.locator(".crew-review__panel")).toBeVisible();
    // #179：切換子頁後焦點在頁首的 h1（子頁名稱），不在面板
    await expect(works).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { level: 1, name: ct.common.sectionWorks })).toBeFocused();
    await expect(page.locator("#crew-review-title")).not.toBeFocused();

    const title = titles.get("s14")!;
    const item = page.getByRole("navigation", { name: ct.review.listLabel }).getByRole("button").filter({ hasText: title });
    await item.focus();
    await page.keyboard.press("Enter");
    const panel = reviewPanel(page, title);
    await expect(panelTitle(panel)).toHaveText(title);
    await expect(panelTitle(panel)).toBeFocused();
  });

  test("按「退回」後焦點在第一個原因；按「取消」後回到「退回」；沒選原因時對話框的「退回」有提示", async ({ page }) => {
    const panel = await openWork(page, "s14");
    const returnButton = panel.getByRole("button", { name: ct.review.return, exact: true });
    await returnButton.click();
    const dialog = returnDialog(page);
    await expect(dialog.getByRole("radio", { name: ct.review.reasonWrong, exact: true })).toBeFocused();

    const confirm = dialog.getByRole("button", { name: ct.review.confirmReturn, exact: true });
    await expect(confirm).toBeDisabled();
    await expect(confirm).toHaveAccessibleDescription(ct.review.confirmReturnHint);
    await expect(dialog.getByText(ct.review.confirmReturnHint, { exact: true })).toBeVisible();
    await dialog.getByRole("radio", { name: ct.review.reasonWrong, exact: true }).check();
    await expect(confirm).toBeEnabled();
    await expect(dialog.getByText(ct.review.confirmReturnHint, { exact: true })).toHaveCount(0);
    await expect(confirm).toHaveAccessibleDescription("");

    await dialog.getByRole("button", { name: ct.review.cancel, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(returnButton).toBeFocused();
    // 再打開時剛才選的原因還在（換一筆工作時才重設）
    await returnButton.click();
    await expect(dialog.getByRole("radio", { name: ct.review.reasonWrong, exact: true })).toBeChecked();
    await dialog.getByRole("button", { name: ct.review.closeDialog, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(returnButton).toBeFocused();
  });
});
