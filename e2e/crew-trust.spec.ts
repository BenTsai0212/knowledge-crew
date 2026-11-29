// 審查方式的時間軸（#75，設計規格 v3 第 6.4 節；#191 起在「員工」子頁的員工卡內）：四位員工 demo 開始時的狀態、staff 看到的文字，與手機 390 不破版。
// 紀錄的統計表（#121；#210 起 7 欄）的測試在 crew-ledger.spec.ts。
// 每個 test 重新開頁，資料庫在瀏覽器記憶體中從 migration 與虛構資料重建。只在有 crew/demo.json 的客戶執行。
import { expect, test, type Locator, type Page } from "@playwright/test";
import { openApp, switchIdentity } from "./support/app";
import { access, language } from "./support/client";
import {
  assignmentTitle,
  crewContent,
  crewFill,
  crewSections,
  ct,
  employeeCard,
  employeeName,
  gotoCrewSection,
  hasCrewDemo,
  openCrew,
  recordsFilter,
  trustRow,
  reviewPanel,
} from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 crew 頁）");

async function openTrustAs(page: Page, identity: string): Promise<void> {
  await openApp(page);
  await switchIdentity(page, identity);
  await openCrew(page);
  await gotoCrewSection(page, ct.common.sectionEmployees);
}

// 圓點的清單（aria-label 是摘要，例如「通過 9、做錯了 1」）
const dots = (row: Locator) => row.getByRole("list").filter({ has: row.page().locator(".crew-trust__dot") });
// 「建議的經過」的每一步（#125）
const historySteps = (row: Locator) => row.getByRole("region", { name: ct.trust.historyTitle }).getByRole("listitem");
// 經手的身分名稱（client/access.json）
const roleName = (id: string) => access.roles.find((r) => r.id === id)!.label[language];
const badge = (level: string) => crewFill(ct.trust.levelBadge, { level });
const summary = (parts: [string, number][]) => parts.map(([key, count]) => crewFill(key, { count })).join(ct.trust.dotsAriaSeparator);
// 員工卡的一句目前狀態與「?」（#205：取代原本列下方的說明、按鈕與依據）
const status = (card: Locator) => card.locator(".crew-employees__status");
const sentence = (card: Locator) => status(card).locator(".crew-employees__sentence");
const statusTip = (card: Locator) => status(card).locator(`summary.ui-qmark[aria-label="${ct.employees.statusTipLabel}"]`);

test.describe("信任：四種狀態（主管，桌機 1280）", () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test.beforeEach(async ({ page }) => openTrustAs(page, "manager"));

  test("頁首的說明與圖例一行（#205：取代原本的標語、說明、圖例清單與規則說明）", async ({ page }) => {
    // 子頁的主標題是頁首的 h1（#179）；#191 起審查方式在「員工」子頁
    await expect(page.getByRole("heading", { level: 1, name: ct.common.sectionEmployees, exact: true })).toBeVisible();
    await expect(page.locator(".ui-page-head__lead")).toHaveText(ct.employees.lead);
    const legend = page.getByRole("group", { name: ct.employees.legendLabel });
    await expect(legend).toContainText(ct.employees.legendWrong);
    // 規則說明收進圖例的「?」（#205），原本的說明與規則不在頁面上
    await expect(page.locator(".crew-trust__rules, .crew-trust__heading")).toHaveCount(0);
    // 圖例一行放得下
    const lines = await legend.evaluate((el) => Math.round(el.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(el).lineHeight)));
    expect(lines).toBe(1);
  });

  test("Rowan：做錯了依規則自動改回，說明要重新累積，沒有按鈕", async ({ page }) => {
    const row = trustRow(page, "rowan", "support");
    await expect(row.locator(".crew-level-badge")).toHaveText(badge(ct.trust.levelItem));
    // #134：最近 10 次含 s16 的退回（其他退回）
    await expect(dots(row)).toHaveAttribute("aria-label", summary([[ct.trust.dotsAriaOk, 8], [ct.trust.dotsAriaWrong, 1], [ct.trust.dotsAriaNeutral, 1]]));
    await expect(row.getByText(crewFill(ct.trust.eventReset, { date: "10/15" }), { exact: false })).toBeVisible();
    // #205：一句目前狀態在員工卡（s12 是抽查），沒有同意或收回的按鈕
    const card = employeeCard(page, "rowan");
    await expect(sentence(card)).toHaveText(crewFill(ct.employees.statusResetSpot, { date: "10/15" }));
    await expect(card.getByRole("button", { name: ct.trust.agreeRelax, exact: true })).toHaveCount(0);
    await expect(card.getByRole("button", { name: ct.trust.revoke, exact: true })).toHaveCount(0);
  });

  test("Sorrel：同意改看重點 → 事件「今天」與「收回，改回逐項看」→ 收回後說明下一份起改回逐項看", async ({ page }) => {
    const row = trustRow(page, "sorrel", "content");
    const card = employeeCard(page, "sorrel");
    // 建議的經過跟著更新（#125）：提出 → 同意 → 收回；#205 起按鈕在員工卡的一句目前狀態旁
    await expect(historySteps(row)).toHaveCount(1);
    await card.getByRole("button", { name: ct.trust.agreeRelax, exact: true }).click();
    await expect(row.locator(".crew-level-badge")).toHaveText(badge(ct.trust.levelLight));
    await expect(row.getByText(crewFill(ct.trust.eventRelax, { date: ct.trust.today }), { exact: true })).toBeVisible();
    await expect(historySteps(row)).toHaveCount(2);
    await expect(historySteps(row).last()).toHaveText(crewFill(ct.trust.historyRelax, { date: ct.trust.today, actor: roleName("manager") }));
    await expect(sentence(card)).toHaveText(crewFill(ct.employees.statusLight, { date: ct.trust.today }));
    await card.getByRole("button", { name: ct.trust.revoke, exact: true }).click();
    await expect(row.locator(".crew-level-badge")).toHaveText(badge(ct.trust.levelItem));
    await expect(sentence(card)).toHaveText(crewFill(ct.employees.statusRevoke, { date: ct.trust.today }));
    await expect(historySteps(row)).toHaveCount(3);
    await expect(historySteps(row).last()).toHaveText(crewFill(ct.trust.historyRevoke, { date: ct.trust.today, actor: roleName("manager") }));
  });

  test("Linden：看重點中，事件 10/13，有「收回，改回逐項看」", async ({ page }) => {
    const row = trustRow(page, "linden", "knowledge");
    await expect(row.locator(".crew-level-badge")).toHaveText(badge(ct.trust.levelLight));
    await expect(row.getByText(crewFill(ct.trust.eventRelax, { date: "10/13" }), { exact: true })).toBeVisible();
    // #205：「10/13 你同意・下一件抽查」（k17 是同意後的第 5 件，待驗收）
    const card = employeeCard(page, "linden");
    await expect(status(card)).toContainText(crewFill(ct.employees.statusLight, { date: "10/13" }) + ct.employees.statusNextSpot);
    await expect(card.getByRole("button", { name: ct.trust.revoke, exact: true })).toBeVisible();
  });

  test("Rowan：建議的經過是提出 → 同意 → 生效 → 做錯了自動改回（#125）", async ({ page }) => {
    const steps = historySteps(trustRow(page, "rowan", "support"));
    await expect(steps).toHaveCount(4);
    await expect(steps.nth(0)).toHaveText(crewFill(ct.trust.historyProposed, { date: "10/03", count: 10, from: "09/01", to: "10/03" }));
    await expect(steps.nth(1)).toHaveText(crewFill(ct.trust.historyRelax, { date: "10/09", actor: roleName("manager") }));
    // #161：同意後的第一次驗收是 s17（10/10）；做錯了的 s12 是同意後的第 5 件（抽查）
    await expect(steps.nth(2)).toContainText(crewFill(ct.trust.historyEffective, { date: "10/10" }));
    await expect(steps.nth(3)).toHaveText(crewFill(ct.trust.historyReset, { date: "10/15", title: assignmentTitle("s12") }));
  });

  test("Juniper：不用操作就有完整一輪：提出 → 同意 → 生效 → 收回；點生效的那件到「工作」（#125）", async ({ page }) => {
    const row = trustRow(page, "juniper", "dev");
    await expect(dots(row).getByRole("listitem")).toHaveCount(10);
    await expect(row.locator(".crew-level-badge")).toHaveText(badge(ct.trust.levelItem));
    // #161：同意與收回（改為 11/10）之間看重點驗收 5 次，兩個事件在不同的格
    const events = [crewFill(ct.trust.eventRelax, { date: "10/19" }), crewFill(ct.trust.eventRevoke, { date: "11/10" })].map((text) => row.getByText(text, { exact: true }));
    for (const event of events) await expect(event).toBeVisible();
    // 1280 時每個事件各自一行（不從「改回逐項看」的中間斷開，#131）
    for (const item of await row.locator(".crew-trust__event-item").all()) {
      expect(await item.evaluate((el) => Math.round(el.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(el).lineHeight)))).toBe(1);
    }
    await expect(sentence(employeeCard(page, "juniper"))).toHaveText(crewFill(ct.employees.statusRevoke, { date: "11/10" }));
    const steps = historySteps(row);
    await expect(steps).toHaveCount(4);
    await expect(steps.nth(0)).toHaveText(crewFill(ct.trust.historyProposed, { date: "10/16", count: 10, from: "09/04", to: "10/16" }));
    await expect(steps.nth(1)).toHaveText(crewFill(ct.trust.historyRelax, { date: "10/19", actor: roleName("manager") }));
    await expect(steps.nth(2)).toContainText(crewFill(ct.trust.historyEffective, { date: "10/22" }));
    await expect(steps.nth(3)).toHaveText(crewFill(ct.trust.historyRevoke, { date: "11/10", actor: roleName("manager") }));
    // 沒有看重點的建議（收回後要重新累積），只有打開那一件的按鈕
    await expect(employeeCard(page, "juniper").getByRole("button", { name: ct.trust.agreeRelax, exact: true })).toHaveCount(0);
    await steps.nth(2).getByRole("button", { name: crewFill(ct.trust.historyOpenWork, { title: assignmentTitle("j05") }), exact: true }).click();
    await expect(crewSections(page).getByRole("button", { name: ct.common.sectionWorks, exact: true })).toHaveAttribute("aria-current", "page");
    // 已驗收的 j05 不在清單上（#202）：面板照常打開，清單沒有選取的列
    await expect(reviewPanel(page, assignmentTitle("j05"))).toBeVisible();
    await expect(crewContent(page).getByRole("navigation", { name: ct.review.listLabel }).locator('[aria-current="true"]')).toHaveCount(0);
  });

  test("Sorrel：建議的依據在「?」裡（#205：取代依據清單與「在紀錄看這幾次」）；卡片底部的「紀錄」到「紀錄」並篩選成 Sorrel", async ({ page }) => {
    const row = trustRow(page, "sorrel", "content");
    const card = employeeCard(page, "sorrel");
    await expect(status(card)).toContainText(crewFill(ct.employees.statusSuggestion, { count: 10 }));
    await statusTip(card).click();
    await expect(status(card).locator(".ui-tip__body")).toHaveText(crewFill(ct.employees.tipBasis, { count: 10, from: "09/09", to: "10/27" }));
    // 依據的清單與「在紀錄看這幾次」拿掉了
    await expect(card.locator(".crew-trust__basis")).toHaveCount(0);
    await expect(card.locator(".crew-trust__basis-list li")).toHaveCount(0);
    await expect(historySteps(row)).toHaveCount(1);
    await expect(historySteps(row).first()).toHaveText(crewFill(ct.trust.historyProposed, { date: "10/21", count: 10, from: "09/04", to: "10/21" }));
    await card.getByRole("button", { name: ct.employees.linkRecords, exact: true }).click();
    await expect(crewSections(page).getByRole("button", { name: ct.common.sectionRecords, exact: true })).toHaveAttribute("aria-current", "page");
    // #210：篩選是工具列的員工選單（只篩員工、事件是全部）
    await expect(recordsFilter(page, ct.ledger.filterEmployee)).toHaveValue("sorrel");
    await expect(recordsFilter(page, ct.ledger.filterEvent)).toHaveValue("all");
    await expect(ledgerRows(page).first()).toBeVisible();
    const n = await ledgerRows(page).count();
    for (let i = 0; i < n; i++) await expect(ledgerRows(page).nth(i).getByRole("cell").nth(2)).toContainText(employeeName("sorrel"));
    for (const id of ["c10", "c09"]) await expect(ledgerRows(page).filter({ hasText: assignmentTitle(id) }).first()).toBeVisible();
    await expect(ledgerRows(page).filter({ hasText: ct.ledger.kindProposed })).toHaveCount(1);
  });
});

test("staff：看得到時間軸，沒有按鈕；沒有建議，所以 Sorrel 沒有一句目前狀態", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTrustAs(page, "staff");
  const row = trustRow(page, "sorrel", "content");
  await expect(dots(row).getByRole("listitem")).toHaveCount(10);
  await expect(status(employeeCard(page, "sorrel"))).toHaveCount(0);
  await expect(row.getByRole("button")).toHaveCount(0);
  // 建議的經過照樣看得到（#125）；建議與它的按鈕只給能同意的身分
  await expect(historySteps(row)).toHaveCount(1);
  await expect(employeeCard(page, "sorrel").getByRole("button", { name: ct.trust.agreeRelax, exact: true })).toHaveCount(0);
  await expect(historySteps(trustRow(page, "rowan", "support"))).toHaveCount(4);
  await expect(trustRow(page, "juniper", "dev")).toHaveCount(0);
});

test("手機 390：沒有水平捲動，時間軸在卡片內", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openTrustAs(page, "manager");
  const row = trustRow(page, "rowan", "support");
  await expect(dots(row).getByRole("listitem")).toHaveCount(10);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const card = (await row.boundingBox())!;
  const list = (await dots(row).boundingBox())!;
  expect(list.x + list.width).toBeLessThanOrEqual(card.x + card.width);
  // 層級帶的名稱不截斷：兩格以上的換行顯示，一格的顯示短名（#106、#131）
  for (const band of await page.locator(".crew-trust__band").all()) {
    expect(await band.evaluate((b) => b.scrollWidth <= b.clientWidth && b.scrollHeight <= b.clientHeight)).toBe(true);
  }
  // 建議的經過與依據在卡片內（#125）
  for (const [employee, workType] of [["juniper", "dev"], ["sorrel", "content"]]) {
    const r = trustRow(page, employee, workType);
    const box = (await r.boundingBox())!;
    const history = (await r.getByRole("region", { name: ct.trust.historyTitle }).boundingBox())!;
    expect(history.x + history.width).toBeLessThanOrEqual(box.x + box.width);
  }
  // 一句目前狀態的「?」（#205）打開後也在畫面內
  await statusTip(employeeCard(page, "sorrel")).click();
  await expect(employeeCard(page, "sorrel").locator(".crew-employees__status .ui-tip__body")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

// 一格的「看重點」顯示短名（#131）。#161 之後 demo 沒有一格的看重點（Juniper 看重點驗收了 5 次），
// 這裡讓 Sorrel 同意改看重點、再通過 c11，最後一格就是只有一格的看重點
test("手機 390：只有一格的「看重點」看得到短名，不是空框（#131）", async ({ page }) => {
  await openTrustAs(page, "manager");
  await employeeCard(page, "sorrel").getByRole("button", { name: ct.trust.agreeRelax, exact: true }).click();
  await expect(employeeCard(page, "sorrel").getByRole("button", { name: ct.trust.revoke, exact: true })).toBeVisible();
  await gotoCrewSection(page, ct.common.sectionWorks);
  const title = assignmentTitle("c11");
  await page.getByRole("navigation", { name: ct.review.listLabel }).getByRole("button").filter({ hasText: title }).click();
  const panel = page.getByRole("article", { name: title });
  await panel.getByRole("button", { name: ct.review.accept, exact: true }).click();
  await expect(panel.getByRole("button", { name: ct.review.accept, exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoCrewSection(page, ct.common.sectionEmployees);
  const narrow = trustRow(page, "sorrel", "content").locator('.crew-trust__band[data-level="light"][data-span="1"]');
  await expect(narrow.locator(".crew-trust__band-short")).toBeVisible();
  await expect(narrow.locator(".crew-trust__band-short")).toHaveText(ct.trust.levelLightShort);
  await expect(narrow).toContainText(ct.trust.levelLight);
  expect(await narrow.evaluate((b) => b.scrollWidth <= b.clientWidth && b.scrollHeight <= b.clientHeight)).toBe(true);
});

// 紀錄的事件表（統計表的測試在 crew-ledger.spec.ts，#210）
const ledgerRows = (page: Page) => page.getByRole("table", { name: ct.ledger.listLabel }).locator("tbody").getByRole("row");
