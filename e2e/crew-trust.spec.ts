// 審查方式（#75；#191 起在「員工」子頁的員工卡內；#205 時間軸與「建議的經過」照 v5 拿掉）：四位員工 demo 開始時的狀態、staff 看到的文字，與手機 390 不破版。
// 總覽報表（#121；#191 起是「紀錄」的「看統計」）：欄位、點一列或退回的數字追到紀錄並套用篩選、清除篩選，與三種身分、手機 390 的卡片。
// 每個 test 重新開頁，資料庫在瀏覽器記憶體中從 migration 與虛構資料重建。只在有 crew/demo.json 的客戶執行。
import { expect, test, type Locator, type Page } from "@playwright/test";
import { openApp, switchIdentity } from "./support/app";
import {
  assignmentTitle,
  crewContent,
  crewFill,
  crewSections,
  ct,
  currentWay,
  employeeCard,
  employeeName,
  gotoCrewSection,
  gotoRecordsStats,
  hasCrewDemo,
  openCrew,
  trustRow,
  workTypeName,
  reviewPanel,
} from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 crew 頁）");

async function openTrustAs(page: Page, identity: string): Promise<void> {
  await openApp(page);
  await switchIdentity(page, identity);
  await openCrew(page);
  await gotoCrewSection(page, ct.common.sectionEmployees);
}

// 總覽報表在「紀錄」的「看統計」（#191）
async function openReportAs(page: Page, identity: string): Promise<void> {
  await openApp(page);
  await switchIdentity(page, identity);
  await openCrew(page);
  await gotoRecordsStats(page);
}

// 圓點（#205：時間軸拿掉，員工卡的圓點整排是一張圖，aria-label 是摘要，例如「通過 9、其他原因退回 1」）
const dots = (row: Locator) => row.locator(".crew-dots");
const te = ct.employees;
const summary = (parts: [string, number][]) => parts.map(([key, count]) => crewFill(key, { count })).join(te.dotsSeparator);
// 拿掉的時間軸、層級帶、事件與「建議的經過」（#205）
const removed = (scope: Locator | Page) => scope.locator(".crew-trust__row, .crew-trust__timeline, .crew-trust__band, .crew-trust__event, .crew-trust__history");
// 員工卡的一句目前狀態與「?」（#205：取代原本列下方的說明、按鈕與依據）
const status = (card: Locator) => card.locator(".crew-employees__status");
const sentence = (card: Locator) => status(card).locator(".crew-employees__sentence");
const statusTip = (card: Locator) => status(card).locator(`summary.ui-qmark[aria-label="${te.statusTipLabel}"]`);
const tipBody = (card: Locator) => status(card).locator(".ui-tip__body");

test.describe("審查方式：四種狀態（主管，桌機 1280）", () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test.beforeEach(async ({ page }) => openTrustAs(page, "manager"));

  test("頁首的說明與圖例一行（#205：取代原本的標語、說明、圖例清單與規則說明）", async ({ page }) => {
    // 子頁的主標題是頁首的 h1（#179）；#191 起審查方式在「員工」子頁
    await expect(page.getByRole("heading", { level: 1, name: ct.common.sectionEmployees, exact: true })).toBeVisible();
    await expect(page.locator(".ui-page-head__lead")).toHaveText(te.lead);
    const legend = page.getByRole("group", { name: te.legendLabel });
    await expect(legend).toContainText(te.legendWrong);
    // 規則說明收進圖例的「?」（#205），原本的說明與規則不在頁面上
    await expect(page.locator(".crew-trust__rules, .crew-trust__heading")).toHaveCount(0);
    // 圖例一行放得下
    const lines = await legend.evaluate((el) => Math.round(el.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(el).lineHeight)));
    expect(lines).toBe(1);
    // 時間軸、層級帶與建議的經過都拿掉了（#205）
    await expect(removed(page)).toHaveCount(0);
  });

  test("Rowan：抽查時做錯了依規則自動改回全部看，沒有按鈕", async ({ page }) => {
    const row = trustRow(page, "rowan", "support");
    await expect(currentWay(row)).toHaveText(ct.trust.levelItem);
    // #134：最近 10 次含 s16 的退回（其他退回）；做錯了的 s12 是抽查
    await expect(dots(row)).toHaveAttribute("aria-label", summary([[te.dotsOk, 8], [te.dotsWrongSpot, 1], [te.dotsNeutral, 1]]));
    await expect(removed(row)).toHaveCount(0);
    // #205：一句目前狀態在員工卡（s12 是抽查），沒有同意或收回的按鈕
    const card = employeeCard(page, "rowan");
    await expect(sentence(card)).toHaveText(crewFill(te.statusResetSpot, { date: "10/15" }));
    // 一句目前狀態不是建議：沒有 primary 框（卡片的框是因為新提的守則）
    await expect(status(card)).toHaveAttribute("data-kind", "reset");
    await expect(card).toHaveAttribute("data-decide", "true");
    await expect(card.getByRole("button", { name: ct.trust.agreeRelax, exact: true })).toHaveCount(0);
    await expect(card.getByRole("button", { name: ct.trust.revoke, exact: true })).toHaveCount(0);
  });

  test("Sorrel：同意改為只看標記處 →「今天 你同意」與「改回全部看」→ 收回後「今天 你改回全部看」", async ({ page }) => {
    const row = trustRow(page, "sorrel", "content");
    const card = employeeCard(page, "sorrel");
    await expect(dots(row)).toHaveAttribute("aria-label", summary([[te.dotsOk, 9], [te.dotsNeutral, 1]]));
    await expect(status(card)).toHaveAttribute("data-kind", "suggestion");
    // 建議的經過拿掉了（#205）；按鈕在員工卡的一句目前狀態旁
    await expect(removed(card)).toHaveCount(0);
    await card.getByRole("button", { name: ct.trust.agreeRelax, exact: true }).click();
    await expect(currentWay(row)).toHaveText(ct.trust.levelLight);
    await expect(sentence(card)).toHaveText(crewFill(te.statusLight, { date: ct.trust.today }));
    // 還沒有以只看標記處驗收：「?」是「今天 你同意，下一件起生效」
    await statusTip(card).click();
    await expect(tipBody(card)).toContainText(crewFill(te.tipAgreedPending, { agreed: ct.trust.today }));
    await card.getByRole("button", { name: ct.trust.revoke, exact: true }).click();
    await expect(currentWay(row)).toHaveText(ct.trust.levelItem);
    await expect(sentence(card)).toHaveText(crewFill(te.statusRevoke, { date: ct.trust.today }));
    await expect(removed(card)).toHaveCount(0);
    await expect(card.getByRole("button", { name: ct.trust.agreeRelax, exact: true })).toHaveCount(0);
  });

  test("Linden：只看標記處中，10/13 你同意・下一件抽查，有「改回全部看」", async ({ page }) => {
    const row = trustRow(page, "linden", "knowledge");
    await expect(currentWay(row)).toHaveText(ct.trust.levelLight);
    await expect(removed(row)).toHaveCount(0);
    // #205：「10/13 你同意・下一件抽查」（k17 是同意後的第 5 件，待驗收）
    const card = employeeCard(page, "linden");
    await expect(status(card)).toContainText(crewFill(te.statusLight, { date: "10/13" }) + te.statusNextSpot);
    await expect(card.getByRole("button", { name: ct.trust.revoke, exact: true })).toBeVisible();
    await expect(dots(row)).toHaveAttribute("aria-label", summary([[te.dotsOk, 8], [te.dotsNeutral, 2]]));
    // 「?」：依據＋「10/13 你同意，○○ 起生效」
    await statusTip(card).click();
    await expect(tipBody(card)).toContainText(te.tipBasis.split("{")[0]);
    await expect(tipBody(card)).toContainText(crewFill(te.tipAgreed, { agreed: "10/13", effective: "\u0000" }).split("\u0000")[0]);
    await expect(card).not.toHaveAttribute("data-decide", "true");
  });

  test("Rowan：「?」是做錯的那件（s12）；建議的經過拿掉了（#205）", async ({ page }) => {
    const card = employeeCard(page, "rowan");
    await statusTip(card).click();
    await expect(tipBody(card)).toHaveText(assignmentTitle("s12"));
    await expect(removed(card)).toHaveCount(0);
    await expect(card.getByRole("region", { name: /./ }).filter({ has: page.locator(".crew-trust__history-list") })).toHaveCount(0);
  });

  test("Juniper：10 格、你改回全部看（11/10），「?」是原本從哪天只看標記處；沒有建議，也沒有打開那件的按鈕（#205）", async ({ page }) => {
    const row = trustRow(page, "juniper", "dev");
    const card = employeeCard(page, "juniper");
    await expect(dots(row).locator(".crew-dot")).toHaveCount(10);
    await expect(dots(row)).toHaveAttribute("aria-label", summary([[te.dotsOk, 9], [te.dotsNeutral, 1], [te.dotsSpot, 1]]));
    await expect(currentWay(row)).toHaveText(ct.trust.levelItem);
    await expect(card).not.toHaveAttribute("data-decide", "true");
    // #161：同意（10/19）後第一次以只看標記處驗收是 j05（10/22）
    await expect(sentence(card)).toHaveText(crewFill(te.statusRevoke, { date: "11/10" }));
    await statusTip(card).click();
    await expect(tipBody(card)).toHaveText(crewFill(te.tipRevoke, { date: "10/22" }));
    // 沒有建議（收回後要重新累積）；原本經過裡「打開 j05」的按鈕拿掉了
    await expect(card.getByRole("button", { name: ct.trust.agreeRelax, exact: true })).toHaveCount(0);
    await expect(card.getByRole("button", { name: new RegExp(assignmentTitle("j05")) })).toHaveCount(0);
    await expect(removed(card)).toHaveCount(0);
    await expect(card.locator(".crew-trust__history-open")).toHaveCount(0);
  });

  test("Sorrel：建議的依據在「?」裡（#205：取代依據清單與「在紀錄看這幾次」）；卡片底部的「紀錄」到「紀錄」並篩選成 Sorrel", async ({ page }) => {
    const card = employeeCard(page, "sorrel");
    await expect(status(card)).toContainText(crewFill(te.statusSuggestion, { count: 10 }));
    await statusTip(card).click();
    await expect(tipBody(card)).toHaveText(crewFill(te.tipBasis, { count: 10, from: "09/09", to: "10/27" }));
    // 依據的清單、「在紀錄看這幾次」與建議的經過拿掉了
    await expect(card.locator(".crew-trust__basis")).toHaveCount(0);
    await expect(card.locator(".crew-trust__basis-list li")).toHaveCount(0);
    await expect(removed(card)).toHaveCount(0);
    await expect(card.locator(".crew-trust__history-list li")).toHaveCount(0);
    await card.getByRole("button", { name: te.linkRecords, exact: true }).click();
    await expect(crewSections(page).getByRole("button", { name: ct.common.sectionRecords, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(activeFilter(page)).toContainText(employeeName("sorrel"));
    await expect(activeFilter(page)).not.toContainText(workTypeName("content"));
    await expect(ledgerRows(page).first()).toBeVisible();
    const n = await ledgerRows(page).count();
    for (let i = 0; i < n; i++) await expect(ledgerRows(page).nth(i)).toContainText(rowMeta("sorrel", "content"));
    for (const id of ["c10", "c09"]) await expect(ledgerRows(page).filter({ hasText: assignmentTitle(id) }).first()).toBeVisible();
    await expect(ledgerRows(page).filter({ hasText: ct.ledger.kindProposed })).toHaveCount(1);
  });
});

test("staff：看得到審查方式與圓點，沒有按鈕；沒有建議，所以 Sorrel 沒有一句目前狀態", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTrustAs(page, "staff");
  const row = trustRow(page, "sorrel", "content");
  await expect(dots(row).locator(".crew-dot")).toHaveCount(10);
  await expect(status(employeeCard(page, "sorrel"))).toHaveCount(0);
  await expect(row.getByRole("button")).toHaveCount(0);
  // 建議的經過拿掉了（#205）；建議與它的按鈕只給能同意的身分
  await expect(removed(page)).toHaveCount(0);
  await expect(employeeCard(page, "sorrel").getByRole("button", { name: ct.trust.agreeRelax, exact: true })).toHaveCount(0);
  await expect(sentence(employeeCard(page, "rowan"))).toHaveText(crewFill(te.statusResetSpot, { date: "10/15" }));
  await expect(page.locator(".crew-employees__card[data-decide]")).toHaveCount(0);
  await expect(trustRow(page, "juniper", "dev")).toHaveCount(0);
});

test("手機 390：沒有水平捲動，圓點與一句目前狀態在卡片內", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openTrustAs(page, "manager");
  const row = trustRow(page, "rowan", "support");
  await expect(dots(row).locator(".crew-dot")).toHaveCount(10);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const card = (await employeeCard(page, "rowan").boundingBox())!;
  const list = (await dots(row).boundingBox())!;
  expect(list.x + list.width).toBeLessThanOrEqual(card.x + card.width);
  // 層級帶拿掉了（#205；原本 #106、#131 檢查名稱不截斷）
  await expect(page.locator(".crew-trust__band")).toHaveCount(0);
  // 一句目前狀態在卡片內（原本是建議的經過與依據，#125）
  for (const employee of ["juniper", "sorrel"]) {
    const c = employeeCard(page, employee);
    const box = (await c.boundingBox())!;
    const line = (await status(c).boundingBox())!;
    expect(line.x + line.width).toBeLessThanOrEqual(box.x + box.width);
  }
  // 一句目前狀態的「?」（#205）打開後也在畫面內
  await statusTip(employeeCard(page, "sorrel")).click();
  await expect(tipBody(employeeCard(page, "sorrel"))).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

// 原本檢查一格的「看重點」顯示短名（#131）；#205 拿掉層級帶後，改成同意後通過一件：只看標記處、最後一格是通過，生效日出現在「?」
test("手機 390：同意後通過 c11 → 只看標記處，最後一格是通過，「?」寫出今天生效；沒有層級帶（#205）", async ({ page }) => {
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
  const card = employeeCard(page, "sorrel");
  const row = trustRow(page, "sorrel", "content");
  await expect(currentWay(row)).toHaveText(ct.trust.levelLight);
  await expect(dots(row).locator(".crew-dot").last()).toHaveAttribute("data-dot", "ok");
  await statusTip(card).click();
  await expect(tipBody(card)).toContainText(crewFill(te.tipAgreed, { agreed: ct.trust.today, effective: ct.trust.today }));
  await expect(page.locator(".crew-trust__band, .crew-trust__band-short")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

// ---- 總覽報表（#121） ----
const report = (page: Page) => page.getByRole("table", { name: ct.trust.reportLabel });
const reportRows = (page: Page) => report(page).locator("tbody").getByRole("row");
const reportRow = (page: Page, employee: string, workType: string) =>
  report(page).locator(`tbody tr[data-employee="${employee}"][data-work-type="${workType}"]`);
const ledgerRows = (page: Page) => page.getByRole("table", { name: ct.ledger.listLabel }).locator("tbody").getByRole("row");
const rowMeta = (employee: string, workType: string) => crewFill(ct.ledger.eventMeta, { employee: employeeName(employee), workType: workTypeName(workType) });
// 紀錄（原本的工作帳本）頂端的「目前的篩選」
const activeFilter = (page: Page) => crewContent(page).locator(".crew-ledger__active");
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe("總覽報表（主管，桌機 1280）", () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test.beforeEach(async ({ page }) => openReportAs(page, "manager"));

  test("在「紀錄」的「看統計」；欄位與 Rowan 的數字（三種退回原因分開）", async ({ page }) => {
    const headers = [
      ct.trust.reportColumnRow,
      ct.trust.reportColumnReviews,
      ct.trust.reportColumnFirstPass,
      ct.trust.reportHeadWrong,
      ct.trust.reportHeadDifferent,
      ct.trust.reportHeadProcess,
      ct.trust.reportHeadSpot,
      ct.trust.reportHeadNotInPoints,
      ct.trust.reportColumnLevel,
      ct.trust.reportColumnChanges,
    ];
    // 退回原因的欄名前有圓點（做錯了是 ×），所以比對包含；表頭是短名，完整的名稱是無障礙名稱與 title（#131）
    await expect(report(page).locator("thead th")).toContainText(headers);
    await expect(report(page).locator("thead th")).toHaveCount(headers.length);
    for (const full of [ct.trust.reportColumnWrong, ct.trust.reportColumnDifferent, ct.trust.reportColumnProcess]) {
      await expect(report(page).getByRole("columnheader", { name: full, exact: true })).toHaveAttribute("title", full);
    }
    // 「第一次就通過」以交辦計：說明在報表上看得到，也是表頭的 title（#131）
    await expect(report(page).locator("xpath=ancestor::section[1]").getByText(ct.trust.reportFirstPassNote, { exact: true })).toBeVisible();
    await expect(report(page).getByRole("columnheader", { name: ct.trust.reportColumnFirstPass, exact: true })).toHaveAttribute("title", ct.trust.reportFirstPassNote);
    // 1280 時表頭不超過兩行，員工・工作類型欄不超過兩行（#131）
    const lines = (el: Locator) =>
      el.evaluate((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const style = getComputedStyle(node as Element);
        const line = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.2;
        return Math.round(range.getBoundingClientRect().height / line);
      });
    for (const th of await report(page).locator("thead th").all()) expect(await lines(th)).toBeLessThanOrEqual(2);
    for (const name of await report(page).locator("tbody th").all()) expect(await lines(name)).toBeLessThanOrEqual(2);
    await expect(reportRows(page)).toHaveCount(4);
    // #191：報表在「紀錄」，時間軸不在同一頁（原本比較報表在時間軸上方）
    await expect(crewSections(page).getByRole("button", { name: ct.common.sectionRecords, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(trustRow(page, "rowan", "support")).toHaveCount(0);
    const rowan = reportRow(page, "rowan", "support");
    await expect(rowan.getByRole("cell")).toHaveText([
      // #134：s16 的退回（我想要不一樣的做法）加了一次驗收；#161 加了 s17～s20 四次通過
      "20",
      crewFill(ct.trust.reportFirstPass, { percent: 83, passed: 15, total: 18 }),
      "1",
      "2",
      "0",
      // #166：s12-1 是抽查時做錯了
      crewFill(ct.trust.reportSpot, { count: 1, wrong: 1 }),
      // #168：s12-1 退回時勾了「沒被標成重點」
      "1",
      ct.trust.levelItem,
      /.+/,
    ]);
    await expect(rowan).toContainText(crewFill(ct.trust.reportLastChange, { date: "10/15", change: ct.trust.reportChangeAutoReset }));
    expect(await noHorizontalScroll(page)).toBe(true);
  });

  test("點一列 → 工作帳本篩選成該員工＋該工作類型；清除後回到全部", async ({ page }) => {
    await reportRow(page, "rowan", "support").getByRole("cell").first().click();
    await expect(crewSections(page).getByRole("button", { name: ct.common.sectionRecords, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(activeFilter(page)).toContainText(ct.ledger.activeFilter);
    await expect(activeFilter(page)).toContainText(employeeName("rowan"));
    await expect(activeFilter(page)).toContainText(workTypeName("support"));
    await expect(ledgerRows(page).first()).toBeVisible();
    const n = await ledgerRows(page).count();
    for (let i = 0; i < n; i++) await expect(ledgerRows(page).nth(i)).toContainText(rowMeta("rowan", "support"));
    await crewContent(page).getByRole("button", { name: ct.ledger.clearFilter, exact: true }).click();
    await expect(activeFilter(page)).toHaveCount(0);
    await expect(ledgerRows(page).filter({ hasNotText: rowMeta("rowan", "support") }).first()).toBeVisible();
  });

  test("點退回的數字 → 只看該員工＋該工作類型的退回，筆數與報表相同", async ({ page }) => {
    const sorrel = reportRow(page, "sorrel", "content");
    const wrong = sorrel.getByRole("cell").nth(2);
    const process = sorrel.getByRole("cell").nth(4);
    const total = Number(await wrong.innerText()) + Number(await process.innerText()) + Number(await sorrel.getByRole("cell").nth(3).innerText());
    await wrong.getByRole("button").click();
    await expect(activeFilter(page)).toContainText(ct.ledger.eventReturned);
    await expect(ledgerRows(page)).toHaveCount(total);
    for (let i = 0; i < total; i++) {
      await expect(ledgerRows(page).nth(i)).toHaveAttribute("data-kind", "returned");
      await expect(ledgerRows(page).nth(i)).toContainText(rowMeta("sorrel", "content"));
    }
  });
});

test("總覽報表：staff 只有自己專案的兩列", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openReportAs(page, "staff");
  await expect(reportRows(page)).toHaveCount(2);
  await expect(reportRow(page, "rowan", "support")).toBeVisible();
  await expect(reportRow(page, "sorrel", "content")).toBeVisible();
});

test("總覽報表：guest 是空狀態，沒有報表", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openReportAs(page, "guest");
  await expect(page.getByText(ct.trust.empty, { exact: true })).toBeVisible();
  await expect(report(page)).toHaveCount(0);
});

test("總覽報表：手機 390 每列一張卡片，沒有水平捲動；點卡片追到工作帳本", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openReportAs(page, "manager");
  await expect(reportRows(page)).toHaveCount(4);
  expect(await noHorizontalScroll(page)).toBe(true);
  const table = (await report(page).boundingBox())!;
  for (const row of await reportRows(page).all()) {
    const box = (await row.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(table.x);
    expect(box.x + box.width).toBeLessThanOrEqual(table.x + table.width + 0.5);
  }
  await reportRow(page, "linden", "knowledge").getByRole("cell").first().click();
  await expect(ledgerRows(page).first()).toContainText(rowMeta("linden", "knowledge"));
  expect(await noHorizontalScroll(page)).toBe(true);
});
