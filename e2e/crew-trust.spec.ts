// 審查方式（#75；#191 起在「員工」子頁的員工卡內；#205 時間軸與「建議的經過」照 v5 拿掉）：四位員工 demo 開始時的狀態、staff 看到的文字，與手機 390 不破版。
// 紀錄的統計表（#121；#210 起 7 欄）的測試在 crew-ledger.spec.ts。
// 每個 test 重新開頁，資料庫在瀏覽器記憶體中從 migration 與虛構資料重建。只在有 crew/demo.json 的客戶執行。
import { expect, test, type Locator, type Page } from "@playwright/test";
import { openApp, switchIdentity } from "./support/app";
import {
  assignmentTitle,
  crewFill,
  crewSections,
  ct,
  currentWay,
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

// 紀錄的事件表（統計表的測試在 crew-ledger.spec.ts，#210）
const ledgerRows = (page: Page) => page.getByRole("table", { name: ct.ledger.listLabel }).locator("tbody").getByRole("row");
