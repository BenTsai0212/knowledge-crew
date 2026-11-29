// crew 的冒煙、權限與手機（#53，#15 計畫第 7、8 節的 L）：五個子頁都能進入（「今天」併入首頁，#100）、staff 沒有寫入按鈕、guest 看到空狀態、
// 手機從「更多」進入後在「工作與驗收」選一筆，面板標題在畫面上（#50）。只在有 crew/demo.json 的客戶執行；/api/ask 是假的回應（openApp）。
import { expect, test, type Page } from "@playwright/test";
import { openApp, switchIdentity } from "./support/app";
import {
  crewContent,
  assignmentTitle,
  crewFill,
  ct,
  demo,
  employeeName,
  gotoCrewSection,
  hasCrewDemo,
  openCrew,
  sourceLabel,
  sourceOf,
  sourcesOf,
  trustRow,
  workTypeName,
  gotoRecordsStats,
  reviewPanel,
} from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 crew 頁）");

// #191：子頁 4 個（工作、員工、交辦、紀錄）
const SECTIONS = [ct.common.sectionEmployees, ct.common.sectionAssignments, ct.common.sectionWorks, ct.common.sectionRecords];

// 畫面上每個員工名字都在 AI 標記之後（#66）；至少要出現一個名字
async function expectAiMarks(page: Page): Promise<void> {
  let seen = 0;
  for (const { displayName } of demo.employees) {
    const hits = crewContent(page).getByText(displayName);
    const n = await hits.count();
    for (let i = 0; i < n; i++) await expect(hits.nth(i).locator(".crew-ai-mark")).toHaveCount(1);
    seen += n;
  }
  expect(seen).toBeGreaterThan(0);
}

async function openCrewAs(page: Page, identity: string): Promise<void> {
  await openApp(page);
  await switchIdentity(page, identity);
  await openCrew(page);
}

test.describe("冒煙（主管，桌機）", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.beforeEach(async ({ page }) => openCrewAs(page, "manager"));

  test("員工：每個員工一張卡片，列出工作類型、交件與目前層級", async ({ page }) => {
    await gotoCrewSection(page, ct.common.sectionEmployees);
    const card = page.getByRole("region", { name: employeeName("linden") }).filter({ has: page.locator(".crew-employees__top") });
    // 卡內另有審查方式的列（#191），層級與工作類型以卡片頂端為準
    // #205：審查方式是兩格，目前的一格填色（只看標記處＝success）
    await expect(card.locator(".ui-way__opt--mark")).toHaveText(ct.employees.levelLight);
    await expect(card.locator(".crew-employees__top").getByText(workTypeName("knowledge"), { exact: false })).toBeVisible();
    await expect(page.getByRole("region", { name: employeeName("sorrel") }).filter({ has: page.locator(".crew-employees__top") })).toBeVisible();
  });

  test("交辦（#209）：表單只有兩個必填欄位、選填收起；最近交辦 3 件", async ({ page }) => {
    await gotoCrewSection(page, ct.common.sectionAssignments);
    const form = page.getByRole("form", { name: ct.assign.formTitle });
    await expect(form.getByRole("textbox", { name: ct.assign.fieldTitle, exact: true })).toBeVisible();
    await expect(form.getByRole("textbox", { name: ct.assign.fieldTitle, exact: true })).toHaveAttribute("placeholder", ct.assign.fieldTitlePlaceholder);
    // 缺欄位時才擋（不是先停用按鈕）
    await expect(form.getByRole("button", { name: ct.assign.submit, exact: true })).toBeEnabled();
    await expect(form.getByText(ct.assign.demoNote, { exact: true })).toBeVisible();
    // 標題與常駐的說明拿掉了；表單外沒有「交辦新工作」的標題
    await expect(page.getByRole("heading", { name: ct.assign.formTitle })).toHaveCount(0);
    await expect(form.getByRole("status")).toHaveCount(0);
    // 必填只有要做什麼、交給誰：其他欄位收在「選填」，一開始看不到
    const optional = form.locator("details");
    await expect(optional).not.toHaveAttribute("open");
    await expect(form.getByLabel(ct.assign.fieldDue, { exact: true })).toBeHidden();
    await expect(form.getByLabel(ct.assign.fieldPriority, { exact: true })).toBeHidden();
    await expect(form.getByLabel(ct.assign.fieldSource, { exact: true })).toBeHidden();
    // 看得到的欄位只有要做什麼（單選卡之外）
    await expect(form.locator("input:visible:not([type=radio]), select:visible")).toHaveCount(1);
    await expect(form.getByRole("group", { name: ct.assign.fieldEmployee })).toHaveCount(1);

    const list = page.getByRole("region", { name: ct.assign.listTitle });
    await expect(list.getByRole("listitem")).toHaveCount(3);
    await expect(list.getByRole("heading", { level: 2, name: ct.assign.listTitle, exact: true })).toBeVisible();
    await expectAiMarks(page);
  });

  test("交辦（#209）：單選卡只有名字與工作類型；選了員工帶入平常的來源（可改），優先預設一般", async ({ page }) => {
    await gotoCrewSection(page, ct.common.sectionAssignments);
    const form = page.getByRole("form", { name: ct.assign.formTitle });
    const cards = form.getByRole("group", { name: ct.assign.fieldEmployee }).getByRole("radio");
    await expect(cards).toHaveCount(demo.employees.length);
    for (const e of ["juniper", "linden", "rowan", "sorrel"]) {
      const workType = demo.assignments.find((a) => a.employee === e)!.workType;
      await expect(form.getByRole("radio", { name: new RegExp(employeeName(e)) })).toHaveAccessibleName(new RegExp(`${employeeName(e)}\\s*${workTypeName(workType)}$`));
    }
    await form.getByText(ct.assign.optionalSummary, { exact: true }).click();
    const source = form.getByLabel(ct.assign.fieldSource, { exact: true });
    const priority = form.getByLabel(ct.assign.fieldPriority, { exact: true });
    await expect(source).toBeVisible();
    await expect(source).toHaveValue("");
    await expect(source.locator("option").first()).toHaveText(ct.assign.sourceAuto);
    await expect(priority).toHaveValue("normal");
    await expect(priority.locator("option")).toHaveText([ct.assign.priorityNormal, ct.assign.priorityHigh, ct.assign.priorityLow]);
    await form.getByRole("radio", { name: new RegExp(employeeName("rowan")) }).check();
    await expect(source).toHaveValue(sourceOf("rowan", "support").id);
    await source.selectOption(sourceOf("sorrel", "content").id);
    await expect(source).toHaveValue(sourceOf("sorrel", "content").id);
    await form.getByRole("textbox", { name: ct.assign.fieldTitle, exact: true }).fill("回覆詢問到貨日的來信");
    await expect(form.getByRole("button", { name: ct.assign.submit, exact: true })).toBeEnabled();
  });

  test("工作與驗收：工作清單與驗收面板", async ({ page }) => {
    await gotoCrewSection(page, ct.common.sectionWorks);
    await expect(page.getByRole("navigation", { name: ct.review.listLabel }).getByRole("button").first()).toBeVisible();
    const panel = crewContent(page).getByRole("article");
    // #195：「AI ○○ 請你確認 N 處」與「系統檢查」是 h3
    await expect(panel.getByRole("heading", { level: 3, name: ct.review.points })).toBeVisible();
    await expect(panel.getByRole("heading", { level: 3, name: ct.review.checks, exact: true })).toBeVisible();
    // 系統檢查（#195）：每一項檢查是一個 .ui-check 標籤；「執行中」改為「檢查中」
    await expect(panel.locator(".ui-check").first()).toBeVisible();
    await expect(crewContent(page)).not.toContainText("執行中");
    await expectAiMarks(page);
  });

  test("員工的審查方式（#191：原本的「信任」）：每個員工 × 工作類型的圓點與目前層級", async ({ page }) => {
    await gotoCrewSection(page, ct.common.sectionEmployees);
    const row = trustRow(page, "linden", "knowledge");
    await expect(row.locator(".crew-level-badge")).toHaveText(crewFill(ct.trust.levelBadge, { level: ct.trust.levelLight }));
    await expect(row.getByRole("listitem").first()).toBeVisible();
    await expectAiMarks(page);
  });

  test("紀錄（原本的「工作帳本」）：篩選與事件", async ({ page }) => {
    await gotoCrewSection(page, ct.common.sectionRecords);
    await expect(crewContent(page).getByRole("combobox", { name: new RegExp(`^${ct.ledger.filterEmployee}`) })).toBeVisible();
    await expect(page.getByRole("table", { name: ct.ledger.listLabel }).locator("tbody").getByRole("row").first()).toBeVisible();
  });
});

test.describe("權限（桌機）", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const WRITE_BUTTONS = [ct.assign.submit, ct.assign.simulate, ct.review.accept, ct.review.return, ct.trust.agreeRelax, ct.trust.revoke];

  test("staff：看得到青翼專案的交辦與工作，各子頁都沒有寫入按鈕", async ({ page }) => {
    await openCrewAs(page, "staff");
    const bluewing = sourcesOf("bluewing").map(sourceLabel);
    const longpier = sourcesOf("longpier").map(sourceLabel);
    expect(bluewing.length).toBeGreaterThan(0);
    expect(longpier.length).toBeGreaterThan(0);

    await gotoCrewSection(page, ct.common.sectionAssignments);
    await expect(page.getByText(ct.assign.readOnlyNote, { exact: true })).toBeVisible();
    const list = page.getByRole("region", { name: ct.assign.listTitle });
    // 最近交辦只有 3 件、不顯示來源（#209）：每列的標題都是青翼專案來源的交辦
    const ofProject = (project: string) =>
      demo.assignments.filter((a) => sourcesOf(project).some((x) => x.id === a.source)).map((a) => assignmentTitle(a.id));
    const titles = await list.locator(".ui-row__title").allTextContents();
    expect(titles).toHaveLength(3);
    for (const title of titles) expect(ofProject("bluewing")).toContain(title);
    for (const title of titles) expect(ofProject("longpier")).not.toContain(title);
    await expect(list.getByRole("button", { name: ct.assign.simulate })).toHaveCount(0);

    await gotoCrewSection(page, ct.common.sectionWorks);
    await expect(page.getByRole("navigation", { name: ct.review.listLabel }).getByRole("button").first()).toBeVisible();
    // 驗收面板（外層的 article；交件本身也是 article，#72）；不能驗收的身分看到「只能查看」
    await expect(crewContent(page).getByRole("article").first()).toBeVisible();
    await expect(crewContent(page).getByText(ct.review.viewOnlyNote, { exact: true })).toBeVisible();

    for (const section of SECTIONS) {
      await gotoCrewSection(page, section);
      await expect(crewContent(page).first()).toBeVisible();
      await expect(page.getByText(ct.review.loading, { exact: true })).toHaveCount(0);
      for (const name of WRITE_BUTTONS) await expect(crewContent(page).getByRole("button", { name, exact: true })).toHaveCount(0);
      await expect(crewContent(page).getByRole("form")).toHaveCount(0);
    }
  });

  test("guest：各子頁都是空狀態，沒有錯誤", async ({ page }) => {
    await openCrewAs(page, "guest");
    const empty: [string, string][] = [
      [ct.common.sectionEmployees, ct.employees.empty],
      [ct.common.sectionAssignments, ct.assign.empty],
      [ct.common.sectionWorks, ct.review.awaitingEmpty],
      [ct.common.sectionRecords, ct.ledger.empty],
    ];
    for (const [section, text] of empty) {
      await gotoCrewSection(page, section);
      await expect(page.getByText(text, { exact: true })).toBeVisible();
      await expect(crewContent(page).getByRole("alert")).toHaveCount(0);
    }
    // 紀錄的統計（#191：原本信任頁的總表）也是空狀態
    await gotoRecordsStats(page);
    await expect(page.getByText(ct.trust.empty, { exact: true })).toBeVisible();
    await expect(crewContent(page).getByRole("alert")).toHaveCount(0);
  });
});

test.describe("手機", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("從「更多」進入 crew，在「工作與驗收」選一筆後面板標題在畫面上", async ({ page }) => {
    await openCrewAs(page, "manager");
    await gotoCrewSection(page, ct.common.sectionWorks);
    // 選最後一筆（#202：窄螢幕先只顯示清單，點一件後只顯示面板）
    const item = page.getByRole("navigation", { name: ct.review.listLabel }).getByRole("listitem").last().getByRole("button");
    await item.scrollIntoViewIfNeeded();
    const title = (await item.locator(".ui-row__title").textContent())!;
    await item.click();
    await expect(reviewPanel(page, title)).toBeVisible();
    await expect(page.getByRole("navigation", { name: ct.review.listLabel })).toBeHidden();
    await expect(crewContent(page).getByRole("article").getByRole("heading", { level: 2 }).first()).toBeInViewport();
  });
});
