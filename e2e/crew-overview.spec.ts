// 「工作」的「看板」（#134；#202 起照 v5 的 10-board.html）：一行篩選列（清單｜看板、專案、只看需要注意的、專案進度）、
// 四欄的標題與件數、卡片的一個狀態、件數上限與兩個按鈕的去處（「另 N 件」到清單、「全部」到「紀錄」）、拿掉的元素不存在、
// 點工作追到清單（還沒交件到「交辦」）、員工只看自己專案、訪客是空狀態。1280 與 390 都不橫向捲動；
// 390 時看板改成依狀態切換的一欄（分段按鈕）。只在有 crew/demo.json 的客戶執行；/api/ask 是假的回應（openApp）。
import { expect, test, type Locator, type Page } from "@playwright/test";
import { openApp, switchIdentity } from "./support/app";
import { access, language, readClientJson } from "./support/client";
import {
  assignmentTitle,
  backToList,
  crewContent,
  crewFill,
  crewSections,
  ct,
  gotoWorksBoard,
  hasCrewDemo,
  openCrew,
  reviewPanel,
  worksViewSwitch,
} from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 crew 頁）");

type Status = "notSubmitted" | "awaiting" | "revising" | "done";
const STATUS_LABEL: Record<Status, keyof typeof ct.overview> = {
  notSubmitted: "statusNotSubmitted",
  awaiting: "statusAwaiting",
  revising: "statusRevising",
  done: "statusDone",
};
const demoToday = hasCrewDemo ? readClientJson<{ today?: string }>("crew/demo.json").today : undefined;
const projectLabel = (id: string) => access.projects.find((p) => p.id === id)!.label[language];

const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const escape = (s: string) => s.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&");
const board = (page: Page) => page.getByRole("region", { name: ct.overview.boardLabel, exact: true });
const filters = (page: Page) => crewContent(page).locator(".crew-overview__filters");
const projectSelect = (page: Page) => crewContent(page).getByRole("combobox", { name: ct.overview.filterProject, exact: true });
const attention = (page: Page) => crewContent(page).getByRole("checkbox", { name: ct.overview.filterAttention, exact: true });
const progress = (page: Page, id: string, done: number, total: number) =>
  filters(page).getByRole("img", { name: crewFill(ct.overview.projectProgressLabel, { project: projectLabel(id), done, total }), exact: true });
const column = (page: Page, status: Status) => board(page).getByRole("region", { name: new RegExp(`^${escape(ct.overview[STATUS_LABEL[status]])}`) });
const cards = (page: Page, status: Status) => column(page, status).locator(".crew-overview__work");
const workCard = (page: Page, status: Status, id: string) => column(page, status).getByRole("button").filter({ hasText: assignmentTitle(id) });

// 窄螢幕一次只顯示一欄：以分段按鈕切到該狀態；桌機四欄並排，分段按鈕不顯示
async function showColumn(page: Page, status: Status): Promise<Locator> {
  const picker = board(page).getByRole("group", { name: ct.overview.statusPicker });
  if (await picker.isVisible()) {
    const button = picker.getByRole("button", { name: new RegExp(`^${escape(ct.overview[STATUS_LABEL[status]])}`) });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
  }
  await expect(column(page, status)).toBeVisible();
  return column(page, status);
}

async function openBoardAs(page: Page, identity: string): Promise<void> {
  await openApp(page);
  await switchIdentity(page, identity);
  await openCrew(page);
  await gotoWorksBoard(page);
}

// 從清單切回看板（#191）；窄螢幕打開面板時只顯示面板（#202）：先按「← 待驗收」
async function backToBoard(page: Page): Promise<void> {
  if (await backToList(page).isVisible()) await backToList(page).click();
  await worksViewSwitch(page).getByRole("button", { name: ct.common.viewBoard, exact: true }).click();
}

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test.describe(`${viewport.width}`, () => {
    test.use({ viewport });

    test("主管：篩選列（切換、專案、只看需要注意的、專案進度）；拿掉的元素不存在", async ({ page }) => {
      expect(demoToday).toBe("2026-11-20");
      await openBoardAs(page, "manager");
      await expect(crewSections(page).getByRole("button", { name: ct.common.sectionWorks, exact: true })).toHaveAttribute("aria-current", "page");
      // 切換在篩選列的最前面
      await expect(filters(page).getByRole("group", { name: ct.common.viewLabel, exact: true })).toBeVisible();
      await expect(worksViewSwitch(page).getByRole("button", { name: ct.common.viewBoard, exact: true })).toHaveAttribute("aria-pressed", "true");
      // 專案選單：「全部專案」＋各專案
      await expect(projectSelect(page).locator("option")).toHaveText([ct.overview.filterAll, projectLabel("bluewing"), projectLabel("longpier")]);
      await expect(attention(page)).not.toBeChecked();
      // 專案進度：「{專案名} {已通過}/{全部}」＋進度條（role="img"）
      await expect(progress(page, "bluewing", 27, 32)).toBeVisible();
      await expect(progress(page, "longpier", 26, 32)).toBeVisible();
      await expect(filters(page).locator('[data-project="bluewing"]')).toHaveText(`${projectLabel("bluewing")}${crewFill(ct.overview.projectProgress, { done: 27, total: 32 })}`);

      // 拿掉的：專案卡、「AI 員工」「工作類型」篩選、目前的篩選、卡上的優先、停滯徽章、停留天數、輪次、還沒交件的提示
      await expect(crewContent(page).locator(".crew-overview__projects, .crew-overview__project, .crew-overview__lead")).toHaveCount(0);
      await expect(crewContent(page).getByRole("combobox")).toHaveCount(1);
      await expect(crewContent(page).getByRole("checkbox")).toHaveCount(1);
      await expect(crewContent(page).locator(".crew-overview__active")).toHaveCount(0);
      await expect(board(page).locator(".crew-priority, .badge, .crew-overview__stalled, .crew-overview__stay, .crew-overview__round, .crew-overview__hint")).toHaveCount(0);
      expect(await noHorizontalScroll(page)).toBe(true);
    });

    test("主管：4 欄的標題與件數；卡片的狀態；待驗收 3 件、已通過 2 件", async ({ page }) => {
      await openBoardAs(page, "manager");
      for (const [status, count] of [["notSubmitted", 2], ["awaiting", 7], ["revising", 2], ["done", 53]] as const) {
        const col = await showColumn(page, status);
        await expect(col.getByRole("heading")).toHaveText(new RegExp(`^${escape(ct.overview[STATUS_LABEL[status]])}\\s*${count}$`));
      }
      // 待驗收的件數用 count--you
      await showColumn(page, "awaiting");
      await expect(column(page, "awaiting").getByRole("heading").locator(".ui-count--you")).toHaveText("7");
      await expect(board(page).locator(".ui-count--you")).toHaveCount(1);

      // 還沒交件：相對期限（k14 逾期 1 天、s15 7 天後到期）
      await showColumn(page, "notSubmitted");
      await expect(workCard(page, "notSubmitted", "k14").locator(".crew-due")).toHaveAttribute("data-due", "overdue");
      await expect(workCard(page, "notSubmitted", "s15").locator(".crew-due")).toHaveAttribute("data-due", "later");
      await expect(workCard(page, "notSubmitted", "s15").locator(".crew-ai-mark")).toHaveCount(1);

      // 待驗收：與清單同序（有問題的排在前面），只顯示 3 件＋「另 4 件」
      await showColumn(page, "awaiting");
      await expect(cards(page, "awaiting")).toHaveCount(3);
      await expect(cards(page, "awaiting").nth(0)).toContainText(assignmentTitle("s14"));
      await expect(cards(page, "awaiting").nth(1)).toContainText(assignmentTitle("k13"));
      await expect(cards(page, "awaiting").nth(2)).toContainText(assignmentTitle("c12"));
      // s14：系統檢查沒通過＋逾期（「✕ 報價核對・逾期」）；k13：只有檢查；c12：逾期 3 天
      const s14 = workCard(page, "awaiting", "s14").locator(".crew-overview__check-failed");
      await expect(s14).toHaveText(new RegExp(`^✕ .+${escape(crewFill(ct.overview.cardCheckFailDue, { check: "", due: ct.overview.cardOverdueShort }).replace(/^✕ /, ""))}$`));
      await expect(s14).toHaveCSS("font-weight", "700");
      await expect(workCard(page, "awaiting", "k13").locator(".crew-overview__check-failed")).toHaveText(/^✕ /);
      await expect(workCard(page, "awaiting", "k13").locator(".crew-due")).toHaveCount(0);
      await expect(workCard(page, "awaiting", "c12").locator(".crew-due")).toHaveAttribute("data-due", "overdue");
      await expect(column(page, "awaiting").getByRole("button", { name: crewFill(ct.overview.moreAwaiting, { count: 4 }), exact: true })).toBeVisible();

      // 退回，等重交：沒有狀態，沿用「顯示全部」（2 件不到上限，沒有按鈕）
      await showColumn(page, "revising");
      await expect(workCard(page, "revising", "s16").locator(".crew-due, .crew-overview__check-failed")).toHaveCount(0);
      await expect(column(page, "revising").getByRole("button", { name: new RegExp(`^${escape(ct.overview.showAll.split(/[（(]/)[0].trim())}`) })).toHaveCount(0);

      // 已通過：最近通過的 2 件＋「全部」，沒有狀態
      await showColumn(page, "done");
      await expect(cards(page, "done")).toHaveCount(2);
      await expect(cards(page, "done").nth(0)).toContainText(assignmentTitle("j15"));
      await expect(cards(page, "done").nth(1)).toContainText(assignmentTitle("j14"));
      await expect(cards(page, "done").locator(".crew-due, .crew-overview__check-failed")).toHaveCount(0);
      await expect(column(page, "done").getByRole("button", { name: ct.overview.allDone, exact: true })).toBeVisible();
      expect(await noHorizontalScroll(page)).toBe(true);
    });

    test("主管：「另 N 件」切到清單、「全部」到「紀錄」", async ({ page }) => {
      await openBoardAs(page, "manager");
      await showColumn(page, "awaiting");
      await column(page, "awaiting").getByRole("button", { name: crewFill(ct.overview.moreAwaiting, { count: 4 }), exact: true }).click();
      await expect(worksViewSwitch(page).getByRole("button", { name: ct.common.viewList, exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByRole("navigation", { name: ct.review.listLabel })).toBeVisible();
      await expect(board(page)).toHaveCount(0);

      await backToBoard(page);
      await showColumn(page, "done");
      await column(page, "done").getByRole("button", { name: ct.overview.allDone, exact: true }).click();
      await expect(crewSections(page).getByRole("button", { name: ct.common.sectionRecords, exact: true })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("table", { name: ct.ledger.listLabel })).toBeVisible();
      expect(await noHorizontalScroll(page)).toBe(true);
    });

    test("主管：專案與「只看需要注意的」篩選", async ({ page }) => {
      await openBoardAs(page, "manager");
      await projectSelect(page).selectOption("longpier");
      await showColumn(page, "awaiting");
      await expect(workCard(page, "awaiting", "c12")).toHaveCount(0);
      await expect(workCard(page, "awaiting", "k13")).toBeVisible();
      await expect(column(page, "awaiting").getByRole("button", { name: crewFill(ct.overview.moreAwaiting, { count: 1 }), exact: true })).toBeVisible();
      // 專案進度不隨篩選改變
      await expect(progress(page, "bluewing", 27, 32)).toBeVisible();

      // 再加上「只看需要注意的」：長堤只剩 j11（3 天內到期、停滯）與 k14（逾期、停滯）
      await attention(page).check();
      await expect(cards(page, "awaiting")).toHaveCount(1);
      await expect(workCard(page, "awaiting", "j11")).toBeVisible();
      await expect(workCard(page, "awaiting", "j11").locator(".crew-due")).toHaveAttribute("data-due", "tomorrow");
      await expect(await showColumn(page, "notSubmitted")).toContainText(assignmentTitle("k14"));
      expect(await noHorizontalScroll(page)).toBe(true);

      // 回到全部專案
      await attention(page).uncheck();
      await projectSelect(page).selectOption({ label: ct.overview.filterAll });
      await expect(column(page, "notSubmitted")).toContainText(assignmentTitle("s15"));
    });

    test("主管：點工作切回「清單」並選中那一件；已通過的也能追到；還沒交件切到「交辦」", async ({ page }) => {
      await openBoardAs(page, "manager");
      await showColumn(page, "awaiting");
      await workCard(page, "awaiting", "c12").click();
      await expect(crewSections(page).getByRole("button", { name: ct.common.sectionWorks, exact: true })).toHaveAttribute("aria-current", "page");
      await expect(reviewPanel(page, assignmentTitle("c12"))).toBeVisible();

      await backToBoard(page);
      await showColumn(page, "done");
      await workCard(page, "done", "j15").click();
      await expect(reviewPanel(page, assignmentTitle("j15"))).toBeVisible();
      // #202：已通過的不在清單上，面板照常打開
      await expect(page.getByRole("navigation", { name: ct.review.listLabel }).locator(".ui-list").getByRole("button").filter({ hasText: assignmentTitle("j15") })).toHaveCount(0);

      // 還沒交件沒有交件可以驗收：切到「交辦」
      await backToBoard(page);
      await showColumn(page, "notSubmitted");
      await workCard(page, "notSubmitted", "s15").click();
      await expect(crewSections(page).getByRole("button", { name: ct.common.sectionAssignments, exact: true })).toHaveAttribute("aria-current", "page");
      expect(await noHorizontalScroll(page)).toBe(true);
    });

    test("一般員工只看到自己專案；訪客是空狀態", async ({ page }) => {
      await openBoardAs(page, "staff");
      await expect(projectSelect(page).locator("option")).toHaveText([ct.overview.filterAll, projectLabel("bluewing")]);
      await expect(filters(page).getByRole("img")).toHaveCount(1);
      await expect(progress(page, "bluewing", 27, 32)).toBeVisible();
      await showColumn(page, "awaiting");
      await expect(workCard(page, "awaiting", "c12")).toBeVisible();
      await expect(workCard(page, "awaiting", "j11")).toHaveCount(0);
      expect(await noHorizontalScroll(page)).toBe(true);

      await switchIdentity(page, "guest");
      await openCrew(page);
      await expect(crewContent(page).getByText(ct.overview.empty, { exact: true })).toBeVisible();
      await expect(crewContent(page).getByRole("alert")).toHaveCount(0);
      expect(await noHorizontalScroll(page)).toBe(true);
    });
  });
}
