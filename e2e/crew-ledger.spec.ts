// 「紀錄」（#210，v5 的 15-records.html；原本的工作帳本 #77 與信任頁的總表 #121）：工具列一行、事件表四欄與各種事件的寫法、灰底列、
// 篩選、「更早的紀錄」；統計表七欄、數字連結的去處、「?」的定義；手機 390 時兩個表都改成堆疊、頁面不橫向捲動；拿掉的元素不存在。
// 只在有 crew/demo.json 的客戶執行；/api/ask 是假的回應（openApp）。
import { expect, test, type Locator, type Page } from "@playwright/test";
import { openApp, switchIdentity } from "./support/app";
import { theme } from "./support/client";
import {
  assignmentTitle,
  crewContent,
  crewFill,
  ct,
  employeeName,
  gotoCrewSection,
  gotoRecordsStats,
  hasCrewDemo,
  openCrew,
  recordsFilter,
  returnedText,
} from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 crew 頁）");

// 與 app/src/crew/ui/ledger.ts 的 LEDGER_PAGE_SIZE 相同
const PAGE_SIZE = 20;

const tl = ct.ledger;
const tt = ct.trust;
const table = (page: Page) => page.getByRole("table", { name: tl.listLabel });
const rows = (page: Page) => table(page).locator("tbody").getByRole("row");
const kindRows = (page: Page, kind: string) => table(page).locator(`tbody tr[data-kind="${kind}"]`);
const report = (page: Page) => page.getByRole("table", { name: tt.reportLabel });
const reportRow = (page: Page, employee: string) => report(page).locator(`tbody tr[data-employee="${employee}"]`);
// 統計表的欄：員工、審查方式、驗收、一次就過、做錯了、抽查、補記錯誤
const reportCell = (page: Page, employee: string, column: number) => reportRow(page, employee).getByRole("cell").nth(column);
const toggle = (page: Page, name: string) => crewContent(page).getByRole("button", { name, exact: true });
const loadMore = (page: Page) => crewContent(page).getByRole("button", { name: tl.loadMore, exact: true });
const qmark = (scope: Locator, label: string) => scope.locator(`summary.ui-qmark[aria-label="${label}"]`);
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const aiOption = (id: string) => crewFill(ct.common.aiOption, { name: employeeName(id) });
const you = `${tl.separator}${tl.actorYou}`;

function rgb(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
}

async function openRecords(page: Page, identity = "manager"): Promise<void> {
  await openApp(page);
  await switchIdentity(page, identity);
  await openCrew(page);
  await gotoCrewSection(page, ct.common.sectionRecords);
}

async function selectEvent(page: Page, label: string): Promise<void> {
  await recordsFilter(page, tl.filterEvent).selectOption({ label });
}

test.describe("事件表（主管，桌機 1280）", () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test.beforeEach(async ({ page }) => {
    await openRecords(page);
    await expect(rows(page).first()).toBeVisible();
  });

  test("工具列一行：看統計、員工選單、事件選單（標籤只給輔助技術）；四欄；更早的紀錄", async ({ page }) => {
    await expect(page.getByRole("heading", { name: ct.common.sectionRecords, level: 1 })).toBeVisible();
    const button = toggle(page, ct.common.viewStats);
    const employee = recordsFilter(page, tl.filterEmployee);
    const event = recordsFilter(page, tl.filterEvent);
    // 員工依事件中出現的先後（新到舊）
    await expect(employee.locator("option")).toHaveText([tl.filterAllEmployees, ...["juniper", "linden", "rowan", "sorrel"].map(aiOption)]);
    await expect(event.locator("option")).toHaveText([tl.filterAll, tl.eventLevel, tl.eventReturned, tl.eventGuideline, tl.eventCorrected]);
    // 選單的標籤看不到（sr-only），名稱仍是「員工」「事件」
    for (const label of [tl.filterEmployee, tl.filterEvent]) {
      const el = crewContent(page).locator("label").filter({ hasText: label });
      await expect(el).toHaveClass(/visually-hidden/);
    }
    // 一行：三個控制項的上緣差不到 12px
    const tops = await Promise.all([button, employee, event].map(async (l) => (await l.boundingBox())!.y));
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(12);

    await expect(table(page).getByRole("columnheader")).toHaveText([tl.columnDate, tl.columnEvent, tl.columnEmployee, tl.columnWork]);
    await expect(rows(page)).toHaveCount(PAGE_SIZE);
    // 日期是等寬、淡色
    const date = rows(page).first().getByRole("cell").first();
    await expect(date).toHaveCSS("color", rgb(theme.colors.textMuted));
    await expect(date).toHaveCSS("font-family", /mono/i);
    await loadMore(page).click();
    await expect(rows(page)).toHaveCount(PAGE_SIZE * 2);
    expect(await noHorizontalScroll(page)).toBe(true);
  });

  test("拿掉的元素：頁首下方的說明句、員工・工作類型與經手欄、目前的篩選", async ({ page }) => {
    await expect(crewContent(page).locator(".crew-records > p, .crew-ledger__lead, .crew-ledger__active")).toHaveCount(0);
    await expect(table(page).getByRole("columnheader")).toHaveCount(4);
    // 交件與通過不寫第幾輪（只有一個詞）；j14 是第 1 輪就通過
    await expect(kindRows(page, "submitted").first().getByRole("cell").nth(1)).toHaveText(tl.kindSubmitted);
    await loadMore(page).click();
    await expect(kindRows(page, "accepted").filter({ hasText: assignmentTitle("j14") }).getByRole("cell").nth(1)).toHaveText(tl.kindAccepted);
  });

  test("事件的寫法：交件、通過、退回（做錯了整段粗體）、抽查徽章、審查方式改變・你、自動改回（灰底）、提了守則", async ({ page }) => {
    const danger = rgb(theme.colors.danger);
    // 11/18 的 k17 是抽查（Linden 只看標記處期間的第 5 件）：「交件・抽查」
    const k17 = kindRows(page, "submitted").filter({ hasText: assignmentTitle("k17") });
    await expect(k17.getByRole("cell").nth(1)).toHaveText(`${tl.kindSubmitted}${tl.separator}${tl.spot}`);
    await expect(k17.locator(".ui-badge--spot")).toHaveText(tl.spot);
    // 退回（其他原因）：只有「退回」是 danger
    const other = kindRows(page, "returned").filter({ hasText: assignmentTitle("k15") });
    await expect(other.getByRole("cell").nth(1)).toHaveText(`${tl.kindReturned}${tl.separator}${tl.reasonDifferentApproach}`);
    await expect(other.locator(".crew-records__bad")).toHaveText(tl.kindReturned);
    await expect(other.locator(".crew-records__bad")).toHaveCSS("color", danger);
    // 員工欄是 AI 標記＋名字；工作是連結
    await expect(other.getByRole("cell").nth(2)).toContainText(employeeName("linden"));
    await expect(other.getByRole("cell").nth(2).locator(".crew-ai-mark")).toHaveCount(1);
    await expect(other.getByRole("cell").nth(3).getByRole("button", { name: assignmentTitle("k15"), exact: true })).toBeVisible();
    // 提了守則：書籤圖示
    const proposed = kindRows(page, "guidelineProposed").first();
    await expect(proposed.getByRole("cell").nth(1)).toHaveText(tl.kindGuidelineProposed);
    await expect(proposed.getByRole("cell").nth(1).locator("svg")).toHaveCount(1);

    // 審查方式改變：粗體、灰底、「・你」，工作是 —
    await selectEvent(page, tl.eventLevel);
    const revoke = kindRows(page, "revoke").first();
    await expect(revoke.getByRole("cell").nth(1)).toHaveText(`${tl.kindRevoke}${you}`);
    await expect(revoke.locator("strong")).toHaveText(tl.kindRevoke);
    await expect(revoke).toHaveClass(/crew-records__hl/);
    await expect(revoke.getByRole("cell").first()).toHaveCSS("background-color", rgb(theme.colors.surfaceRaised));
    await expect(revoke.getByRole("cell").nth(3)).toHaveText(tl.noAssignment);
    const relax = kindRows(page, "relax").first();
    await expect(relax.getByRole("cell").nth(1)).toHaveText(`${tl.kindRelax}${you}`);
    const reset = kindRows(page, "autoReset");
    await expect(reset).toHaveCount(1);
    await expect(reset.getByRole("cell").nth(1)).toHaveText(tl.kindAutoReset);
    await expect(reset.locator("strong")).toHaveCSS("font-weight", "700");
    await expect(reset).toHaveClass(/crew-records__hl/);
    await expect(reset.getByRole("cell").nth(3)).toHaveText(tl.noAssignment);

    // 退回：做錯了整段 danger 粗體；s12-1 是抽查
    await selectEvent(page, tl.eventReturned);
    const n = await rows(page).count();
    expect(n).toBeGreaterThan(0);
    for (let i = 0; i < n; i++) await expect(rows(page).nth(i)).toHaveAttribute("data-kind", "returned");
    const wrong = rows(page).filter({ hasText: assignmentTitle("s12") });
    await expect(wrong.getByRole("cell").nth(1)).toHaveText(`${returnedText(tl.reasonWrong)}${tl.separator}${tl.spot}`);
    await expect(wrong.locator("strong.crew-records__bad")).toHaveText(returnedText(tl.reasonWrong));
    await expect(wrong.locator("strong.crew-records__bad")).toHaveCSS("color", danger);
    await expect(wrong).not.toHaveClass(/crew-records__hl/);

    // 守則
    await selectEvent(page, tl.eventGuideline);
    await expect(rows(page).first()).toHaveAttribute("data-kind", /^guideline/);
  });

  test("補記錯誤：旗子圖示、danger 粗體、灰底；工作名稱打開那一件", async ({ page }) => {
    await selectEvent(page, tl.eventCorrected);
    await expect(rows(page)).toHaveCount(1);
    const row = rows(page).first();
    await expect(row).toHaveAttribute("data-kind", "corrected");
    await expect(row).toHaveClass(/crew-records__hl/);
    const text = row.locator("strong.crew-records__bad");
    await expect(text).toHaveText(tl.kindCorrected);
    await expect(text.locator("svg")).toHaveCount(1);
    await expect(text).toHaveCSS("color", rgb(theme.colors.danger));
    await row.getByRole("button", { name: assignmentTitle("k01"), exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: ct.common.sectionWorks, exact: true })).toBeVisible();
  });

  test("員工選單：只列那位員工；篩選改變後從第一批顯示", async ({ page }) => {
    await loadMore(page).click();
    await recordsFilter(page, tl.filterEmployee).selectOption({ label: aiOption("rowan") });
    const m = await rows(page).count();
    expect(m).toBeGreaterThan(0);
    expect(m).toBeLessThanOrEqual(PAGE_SIZE);
    for (let i = 0; i < m; i++) await expect(rows(page).nth(i).getByRole("cell").nth(2)).toHaveText(new RegExp(`${employeeName("rowan")}$`));
  });
});

test.describe("統計表（主管，桌機 1280）", () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test.beforeEach(async ({ page }) => {
    await openRecords(page);
    await gotoRecordsStats(page);
  });

  test("七欄與數字；事件選單不顯示；拿掉的說明與欄", async ({ page }) => {
    await expect(recordsFilter(page, tl.filterEvent)).toHaveCount(0);
    await expect(recordsFilter(page, tl.filterEmployee)).toBeVisible();
    await expect(table(page)).toHaveCount(0);
    const headers = [tt.reportColumnEmployee, tt.reportColumnLevel, tt.reportColumnReviews, tt.reportColumnFirstPass, tt.reportColumnWrong, tt.reportColumnSpot, tt.reportColumnCorrections];
    await expect(report(page).locator("thead th")).toHaveCount(7);
    for (const [i, h] of headers.entries()) await expect(report(page).locator("thead th").nth(i)).toContainText(h);
    // 數字右對齊、等寬
    for (const i of [2, 3, 4, 5, 6]) {
      await expect(reportCell(page, "rowan", i)).toHaveCSS("text-align", "right");
      await expect(reportCell(page, "rowan", i)).toHaveCSS("font-family", /mono/i);
    }
    await expect(report(page).locator("tbody tr")).toHaveCount(4);
    // 欄的順序：juniper、linden、rowan、sorrel（設計稿的數字）
    const expected: Record<string, string[]> = {
      juniper: [tt.levelItem, "15", "85%", "0", "1", "0"],
      linden: [tt.levelLight, "16", "79%", "1", "0", "1"],
      rowan: [tt.levelItem, "20", "83%", "1", "1", "0"],
      sorrel: [tt.levelItem, "12", "80%", "1", "0", "0"],
    };
    for (const [id, cells] of Object.entries(expected)) {
      await expect(reportCell(page, id, 0)).toContainText(employeeName(id));
      await expect(reportCell(page, id, 0).locator(".crew-ai-mark")).toHaveCount(1);
      for (const [i, text] of cells.entries()) await expect(reportCell(page, id, i + 1)).toHaveText(text);
    }
    // 只看標記處是 success 粗體
    const light = reportCell(page, "linden", 1).locator("strong");
    await expect(light).toHaveCSS("color", rgb(theme.colors.success));
    await expect(light).toHaveCSS("font-weight", "700");
    await expect(reportCell(page, "rowan", 1).locator("strong")).toHaveCount(0);
    // 拿掉：表格上方的說明與標題、「在紀錄查看」、整列可點
    await expect(crewContent(page).locator(".crew-trust-report, .crew-records__card h2, .crew-records__card p")).toHaveCount(0);
    await expect(report(page).locator("tbody th, tbody button .visually-hidden")).toHaveCount(0);
    expect(await noHorizontalScroll(page)).toBe(true);
  });

  test("數字欄：是連結的數字與不是連結的 0 右緣對齊（連結沒有內距與外距）", async ({ page }) => {
    // 做錯了、抽查、補記錯誤：每欄都有連結（大於 0）與純文字（0）
    for (const column of [4, 5, 6]) {
      const edges = await report(page)
        .locator(`tbody tr td:nth-child(${column + 1})`)
        .evaluateAll((cells) =>
          cells.map((td) => {
            const target = td.querySelector("button") ?? td;
            const range = document.createRange();
            range.selectNodeContents(target);
            return { link: target !== td, right: range.getBoundingClientRect().right };
          }),
        );
      expect(edges.some((e) => e.link)).toBe(true);
      expect(edges.some((e) => !e.link)).toBe(true);
      for (const e of edges) expect(Math.abs(e.right - edges[0].right)).toBeLessThanOrEqual(1);
    }
    const link = reportCell(page, "linden", 4).getByRole("button");
    await expect(link).toHaveCSS("padding-right", "0px");
    await expect(link).toHaveCSS("margin-right", "0px");
  });

  test("「?」的定義：一次就過、補記錯誤（其中錯在沒標記的地方 N 次）", async ({ page }) => {
    const head = report(page).locator("thead");
    await qmark(head, tt.reportFirstPassTipLabel).click();
    await expect(head.locator(".ui-tip__body").filter({ visible: true })).toHaveText(tt.reportFirstPassTip);
    await page.keyboard.press("Escape");
    await qmark(head, tt.reportCorrectionsTipLabel).click();
    // 表上各列的合計：Rowan 1、Linden 1
    await expect(head.locator(".ui-tip__body").filter({ visible: true })).toHaveText(crewFill(tt.reportCorrectionsTip, { count: 2 }));
    for (const body of [tt.reportFirstPassTip, crewFill(tt.reportCorrectionsTip, { count: 2 })]) expect([...body].length).toBeLessThanOrEqual(60);
  });

  test("數字連結：做錯了＝員工＋退回、抽查＝只篩員工、補記錯誤＝員工＋補記錯誤；0 不是連結", async ({ page }) => {
    await expect(reportCell(page, "juniper", 4).getByRole("button")).toHaveCount(0);
    await expect(reportCell(page, "juniper", 3).getByRole("button")).toHaveCount(0);

    await reportCell(page, "sorrel", 4).getByRole("button", { name: crewFill(tt.reportOpenWrong, { count: 1, employee: aiOption("sorrel") }), exact: true }).click();
    await expect(toggle(page, ct.common.viewStats)).toBeFocused();
    await expect(recordsFilter(page, tl.filterEmployee)).toHaveValue("sorrel");
    await expect(recordsFilter(page, tl.filterEvent)).toHaveValue("returned");
    // 事件「退回」含三種原因：Sorrel 是做錯了 1＋流程上的小問題 1
    await expect(rows(page)).toHaveCount(2);
    for (const row of await rows(page).all()) await expect(row).toHaveAttribute("data-kind", "returned");
    await expect(rows(page).filter({ hasText: returnedText(tl.reasonWrong) })).toHaveCount(1);

    // 員工選單兩個表共用：回到統計時仍只有 Sorrel，選回「全部員工」
    await gotoRecordsStats(page);
    await expect(report(page).locator("tbody tr")).toHaveCount(1);
    await recordsFilter(page, tl.filterEmployee).selectOption({ value: "" });
    await reportCell(page, "rowan", 5).getByRole("button").click();
    await expect(recordsFilter(page, tl.filterEmployee)).toHaveValue("rowan");
    await expect(recordsFilter(page, tl.filterEvent)).toHaveValue("all");
    await expect(rows(page).first().getByRole("cell").nth(2)).toContainText(employeeName("rowan"));

    await gotoRecordsStats(page);
    await recordsFilter(page, tl.filterEmployee).selectOption({ value: "" });
    await reportCell(page, "linden", 6).getByRole("button").click();
    await expect(recordsFilter(page, tl.filterEmployee)).toHaveValue("linden");
    await expect(recordsFilter(page, tl.filterEvent)).toHaveValue("corrected");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toHaveAttribute("data-kind", "corrected");
  });

  test("員工選單也篩統計表", async ({ page }) => {
    await recordsFilter(page, tl.filterEmployee).selectOption({ label: aiOption("rowan") });
    await expect(report(page).locator("tbody tr")).toHaveCount(1);
    await expect(reportRow(page, "rowan")).toBeVisible();
  });
});

test("統計表：staff 只有自己專案的兩列", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openRecords(page, "staff");
  await gotoRecordsStats(page);
  await expect(report(page).locator("tbody tr")).toHaveCount(2);
  await expect(reportRow(page, "rowan")).toBeVisible();
  await expect(reportRow(page, "sorrel")).toBeVisible();
});

test("guest：事件與統計都是空狀態（工具列照樣在）", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openRecords(page, "guest");
  await expect(page.getByText(tl.empty, { exact: true })).toBeVisible();
  await gotoRecordsStats(page);
  await expect(page.getByText(tt.empty, { exact: true })).toBeVisible();
  await expect(report(page)).toHaveCount(0);
});

test.describe("手機 390", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  // 每列一張：表頭不顯示，欄名是每格的 data-label；列在表格的寬度內
  async function expectStacked(page: Page, target: Locator, labels: string[]): Promise<void> {
    await expect(target.locator("thead")).toBeHidden();
    const box = (await target.boundingBox())!;
    // 欄名與值不貼著卡片的邊框：左右至少 16px（照 HTML 的 tbl-wrap 是 --s5）
    const card = (await target.locator("xpath=ancestor::section[1]").boundingBox())!;
    const list = await target.locator("tbody tr").all();
    expect(list.length).toBeGreaterThan(0);
    for (const row of list.slice(0, 5)) {
      const r = (await row.boundingBox())!;
      expect(r.x).toBeGreaterThanOrEqual(box.x - 0.5);
      expect(r.x + r.width).toBeLessThanOrEqual(box.x + box.width + 0.5);
      await expect(row.getByRole("cell")).toHaveCount(labels.length);
      for (const [i, label] of labels.entries()) await expect(row.getByRole("cell").nth(i)).toHaveAttribute("data-label", label);
      for (const cell of await row.getByRole("cell").all()) {
        const c = (await cell.boundingBox())!;
        expect(c.x - card.x).toBeGreaterThanOrEqual(16);
        expect(card.x + card.width - (c.x + c.width)).toBeGreaterThanOrEqual(16);
      }
      const content = await row.getByRole("cell").first().evaluate((td) => getComputedStyle(td, "::before").content);
      expect(content).not.toBe("none");
    }
    expect(await noHorizontalScroll(page)).toBe(true);
  }

  test("事件表與統計表都改成堆疊，頁面不橫向捲動", async ({ page }) => {
    await openRecords(page);
    await expect(rows(page).first()).toBeVisible();
    await expectStacked(page, table(page), [tl.columnDate, tl.columnEvent, tl.columnEmployee, tl.columnWork]);
    await expect(loadMore(page)).toBeVisible();
    await gotoRecordsStats(page);
    await expectStacked(page, report(page), [tt.reportColumnEmployee, tt.reportColumnLevel, tt.reportColumnReviews, tt.reportColumnFirstPass, tt.reportColumnWrong, tt.reportColumnSpot, tt.reportColumnCorrections]);
    await reportCell(page, "linden", 6).getByRole("button").click();
    await expect(rows(page)).toHaveCount(1);
    expect(await noHorizontalScroll(page)).toBe(true);
  });
});
