// 「員工」的員工卡（#83；#205 改為少字版，docs/crew/design/v5/screens/11-employees.html）：頁首的一句說明、圖例一行＋「?」、
// 兩欄且有事等你決定的卡排前面並加 primary 框；每張卡的標題、審查方式（兩格，不能點）、最近 10 次的圓點、一句目前狀態＋按鈕＋「?」、
// 守則的三種樣子、每張卡 80 字內；底部的「紀錄」「交辦」；拿掉的元素不存在；只能查看的身分沒有按鈕與「交辦」；手機 390 不破版。
// 每個 test 重新開頁，資料庫在瀏覽器記憶體中從 migration 與虛構資料重建。
import { expect, test, type Locator, type Page } from "@playwright/test";
import { openApp, switchIdentity } from "./support/app";
import { language } from "./support/client";
import { assignmentTitle, crewFill, crewSections, ct, demo, employeeCard as card, employeeName, gotoCrewSection, hasCrewDemo, openCrew, recordsFilter, sourceOf, workTypeName } from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 crew 頁）");

async function openEmployeesAs(page: Page, identity: string): Promise<void> {
  await openApp(page);
  await switchIdentity(page, identity);
  await openCrew(page);
  await gotoCrewSection(page, ct.common.sectionEmployees);
}

const te = ct.employees;
const dots = (c: Locator) => c.getByRole("img").filter({ has: c.page().locator(".crew-dot") });
const status = (c: Locator) => c.locator(".crew-employees__status");
// 一句目前狀態的文字（不含「?」收起的內容）
const sentence = (c: Locator) => status(c).locator(".crew-employees__sentence");
const statusTip = (c: Locator) => status(c).locator(`summary.ui-qmark[aria-label="${te.statusTipLabel}"]`);
const tipBody = (c: Locator) => status(c).locator(".ui-tip__body");
// 圓點的摘要（照 HTML 的寫法）：[鍵, 次數]，以員工卡的分隔字連接
const summary = (parts: [string, number][]) => parts.map(([key, count]) => crewFill(key, { count })).join(te.dotsSeparator);
const cardIds = (page: Page) =>
  page.locator(".crew-employees__card").evaluateAll((cards) => cards.map((c) => c.querySelector("h2")!.id.replace("crew-employee-", "")));

test.describe("員工卡（主管，桌機 1280）", () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test.beforeEach(async ({ page }) => openEmployeesAs(page, "manager"));

  test("頁首只有一句說明；圖例一行＋「?」；有事等你決定的 Rowan、Sorrel 排前面並加 primary 框", async ({ page }) => {
    expect(demo.employees.length).toBe(4);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(ct.common.sectionEmployees);
    await expect(page.locator(".ui-page-head__lead")).toHaveText(te.lead);
    // 拿掉「4 位 AI 員工」與說明段落
    await expect(page.locator(".crew-employees__count, .crew-employees__header")).toHaveCount(0);

    const legend = page.getByRole("group", { name: te.legendLabel });
    await expect(legend).toHaveText(new RegExp([te.legendOk, te.legendWrong, te.legendNeutral, te.legendSpot].map((s) => s.replace(/[()（）]/g, ".")).join(".*")));
    await expect(legend.locator('.crew-dot[data-spot="true"]')).toHaveCount(1);
    await legend.locator(`summary.ui-qmark[aria-label="${te.legendTipLabel}"]`).click();
    await expect(legend.locator(".ui-tip__body")).toHaveText(crewFill(te.legendTip, { window: 10, every: 5 }));

    // 有事等你決定（Sorrel 的建議、Rowan 新提的守則）的卡在前，其餘照原本的順序
    const ids = await cardIds(page);
    expect(ids.slice(0, 2).sort()).toEqual(["rowan", "sorrel"]);
    expect(ids.slice(2)).toEqual(["juniper", "linden"]);
    const primary = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--color-primary").trim());
    for (const id of ["rowan", "sorrel"]) {
      await expect(card(page, id)).toHaveAttribute("data-decide", "true");
      expect(await card(page, id).evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(
        await page.evaluate((c) => {
          const probe = document.createElement("span");
          probe.style.color = c;
          document.body.append(probe);
          const value = getComputedStyle(probe).color;
          probe.remove();
          return value;
        }, primary),
      );
    }
    for (const id of ["juniper", "linden"]) await expect(card(page, id)).not.toHaveAttribute("data-decide", /.*/);
    // 兩欄（#205 PR 2）：排前面的兩張並排在第一列，第一張在左
    const [a, b] = await Promise.all([card(page, ids[0]).boundingBox(), card(page, ids[1]).boundingBox()]);
    expect(Math.round(b!.y)).toBe(Math.round(a!.y));
    expect(b!.x).toBeGreaterThan(a!.x);
  });

  test("標題與審查方式：名字是 h2、工作類型小字；兩格只是狀態顯示，不能點", async ({ page }) => {
    const sorrel = card(page, "sorrel");
    await expect(sorrel.getByRole("heading", { level: 2 })).toContainText(employeeName("sorrel"));
    await expect(sorrel.locator(".crew-employees__work-type")).toHaveText(workTypeName("content"));
    const way = sorrel.locator(".ui-way");
    await expect(way.locator(".ui-way__opt")).toHaveText([te.levelItem, te.levelLight]);
    await expect(way.locator(".ui-way__opt--all")).toHaveText(te.levelItem);
    await expect(card(page, "linden").locator(".ui-way .ui-way__opt--mark")).toHaveText(te.levelLight);
    // 不能點：裡面沒有按鈕或連結，點了也不改變
    await expect(way.locator("button, a, [role=button]")).toHaveCount(0);
    expect(await way.evaluate((el) => getComputedStyle(el.querySelector(".ui-way__opt")!).cursor)).not.toBe("pointer");
    await way.getByText(te.levelLight, { exact: true }).click();
    await expect(way.locator(".ui-way__opt--all")).toHaveText(te.levelItem);
    await expect(way.locator(".ui-way__opt--mark")).toHaveCount(0);
  });

  test("最近 10 次：大尺寸的圓點，aria-label 照 HTML（其他原因退回、抽查時做錯了、抽查 N 次）", async ({ page }) => {
    await expect(dots(card(page, "sorrel"))).toHaveAttribute("aria-label", summary([[te.dotsOk, 9], [te.dotsNeutral, 1]]));
    await expect(dots(card(page, "rowan"))).toHaveAttribute("aria-label", summary([[te.dotsOk, 8], [te.dotsWrongSpot, 1], [te.dotsNeutral, 1]]));
    await expect(dots(card(page, "juniper"))).toHaveAttribute("aria-label", summary([[te.dotsOk, 9], [te.dotsNeutral, 1], [te.dotsSpot, 1]]));
    await expect(dots(card(page, "linden"))).toHaveAttribute("aria-label", /.+/);
    for (const e of demo.employees) await expect(dots(card(page, e.id)).locator(".crew-dot")).toHaveCount(10);
    await expect(dots(card(page, "rowan")).locator('.crew-dot[data-spot="true"][data-dot="wrong"]')).toHaveCount(1);
    expect(await dots(card(page, "rowan")).locator(".crew-dot").first().evaluate((el) => el.getBoundingClientRect().width)).toBe(14);
    await expect(card(page, "rowan").locator(".crew-employees__label").nth(1)).toHaveText(crewFill(te.fieldRecent, { count: 10 }));
  });

  test("一句目前狀態＋最多一個按鈕：建議（primary 框）、你同意・下一件抽查、抽查時做錯了、你改回全部看", async ({ page }) => {
    const sorrel = card(page, "sorrel");
    await expect(status(sorrel)).toHaveAttribute("data-kind", "suggestion");
    await expect(status(sorrel)).toContainText(crewFill(te.statusSuggestion, { count: 10 }));
    await expect(status(sorrel).getByRole("button")).toHaveText([ct.trust.agreeRelax]);
    await expect(status(sorrel).getByRole("button")).toHaveClass(/ui-btn--primary/);

    const linden = card(page, "linden");
    await expect(status(linden)).toContainText(crewFill(te.statusLight, { date: "10/13" }) + te.statusNextSpot);
    await expect(status(linden).getByRole("button")).toHaveText([ct.trust.revoke]);
    await expect(status(linden).getByRole("button")).not.toHaveClass(/ui-btn--primary/);

    const rowan = card(page, "rowan");
    await expect(sentence(rowan)).toHaveText(crewFill(te.statusResetSpot, { date: "10/15" }));
    await expect(status(rowan).getByRole("button")).toHaveCount(0);

    const juniper = card(page, "juniper");
    await expect(sentence(juniper)).toHaveText(crewFill(te.statusRevoke, { date: "11/10" }));
    await expect(status(juniper).getByRole("button")).toHaveCount(0);

    // 按鈕沿用原本的行為：同意後變成「今天 你同意」＋「改回全部看」，收回後是「今天 你改回全部看」
    await status(sorrel).getByRole("button", { name: ct.trust.agreeRelax, exact: true }).click();
    await expect(status(sorrel)).toContainText(crewFill(te.statusLight, { date: ct.trust.today }));
    await expect(sorrel.locator(".ui-way__opt--mark")).toHaveText(te.levelLight);
    await status(sorrel).getByRole("button", { name: ct.trust.revoke, exact: true }).click();
    await expect(sentence(sorrel)).toHaveText(crewFill(te.statusRevoke, { date: ct.trust.today }));
  });

  test("「?」裡的依據：驗收的期間、同意與生效、做錯的那件、原本從哪天只看標記處", async ({ page }) => {
    const tip = async (id: string) => {
      await statusTip(card(page, id)).click();
      return tipBody(card(page, id));
    };
    await expect(await tip("sorrel")).toHaveText(crewFill(te.tipBasis, { count: 10, from: "09/09", to: "10/27" }));
    const linden = await tip("linden");
    await expect(linden).toContainText(te.tipAgreed.split("{agreed}")[0] + "10/13");
    await expect(linden).toContainText(te.tipSeparator.trim());
    await expect(await tip("rowan")).toHaveText(assignmentTitle("s12"));
    await expect(await tip("juniper")).toHaveText(crewFill(te.tipRevoke, { date: "10/22" }));
    // 「?」的說明 60 字內
    for (const id of ["sorrel", "linden", "rowan", "juniper"]) expect((await tipBody(card(page, id)).innerText()).length).toBeLessThanOrEqual(60);
  });

  test("底部的「交辦」切到交辦頁並預選 Linden 與平常的來源", async ({ page }) => {
    await card(page, "linden").getByRole("button", { name: te.linkAssign, exact: true }).click();
    await expect(crewSections(page).getByRole("button", { name: ct.common.sectionAssignments, exact: true })).toHaveAttribute("aria-current", "page");
    const form = page.getByRole("form", { name: ct.assign.formTitle });
    await expect(form.getByRole("radio", { name: new RegExp(employeeName("linden")) })).toBeChecked();
    // #209：來源收在「選填」，工作類型只寫在單選卡上
    await form.getByText(ct.assign.optionalSummary, { exact: true }).click();
    await expect(form.getByLabel(ct.assign.fieldSource, { exact: true })).toHaveValue(sourceOf("linden", "knowledge").id);
    await expect(form.getByRole("radio", { name: new RegExp(employeeName("linden")) })).toHaveAccessibleName(new RegExp(workTypeName("knowledge")));
  });

  test("底部的「紀錄」切到「紀錄」並篩選成該員工", async ({ page }) => {
    await card(page, "rowan").getByRole("button", { name: te.linkRecords, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: ct.common.sectionRecords, exact: true })).toBeVisible();
    await expect(recordsFilter(page, ct.ledger.filterEmployee)).toHaveValue("rowan");
  });

  test("拿掉的元素：審查方式徽章、交件、工作來源、驗收次數、一句說明、建議的依據與列下方的按鈕", async ({ page }) => {
    const rowan = card(page, "rowan");
    await expect(rowan.locator(".crew-employees__top .crew-level-badge")).toHaveCount(0);
    await expect(rowan.getByText(ct.review.deliverableReply, { exact: true })).toHaveCount(0);
    await expect(page.locator(".crew-employees__facts, .crew-employees__note, .crew-employees__mono")).toHaveCount(0);
    await expect(page.locator(".crew-trust__basis, .crew-trust__footer button")).toHaveCount(0);
    // 底部只有「紀錄」「交辦」兩個
    await expect(rowan.locator(".crew-employees__links button")).toHaveText([te.linkRecords, te.linkAssign]);
  });

  test("兩欄：Rowan、Sorrel 在第一列，Juniper、Linden 在第二列", async ({ page }) => {
    const boxes = await Promise.all(["rowan", "sorrel", "juniper", "linden"].map((id) => card(page, id).boundingBox()));
    const [rowan, sorrel, juniper, linden] = boxes.map((b) => b!);
    const firstLeft = Math.min(rowan.x, sorrel.x);
    expect(Math.round(rowan.y)).toBe(Math.round(sorrel.y));
    expect(Math.round(juniper.y)).toBe(Math.round(linden.y));
    expect(juniper.y).toBeGreaterThan(rowan.y);
    expect(Math.round(juniper.x)).toBe(Math.round(firstLeft));
    // 一張卡至少 440px（minmax(min(100%,440px),1fr)）
    for (const b of boxes) expect(b!.width).toBeGreaterThanOrEqual(440);
  });

  // 80 字是介面文字：不算守則的文字（使用者寫的內容，HTML 的 Rowan 卡含守則也超過 80 字）與只給螢幕閱讀器的文字（visually-hidden）
  test("每張卡的可見文字 80 字內（innerText，不含「?」收起的內容、守則的文字與空白）", async ({ page }) => {
    test.skip(language !== "zh-TW", "80 字是中文的字數");
    for (const id of ["rowan", "sorrel", "juniper", "linden"]) {
      const text = await card(page, id).evaluate((el) => {
        const hide = [...el.querySelectorAll<HTMLElement>(".visually-hidden, .crew-employees__guideline-text")];
        for (const h of hide) h.style.display = "none";
        const out = (el as HTMLElement).innerText.replace(/\s/g, "");
        for (const h of hide) h.style.display = "";
        return out;
      });
      expect(text.length, `${id}：${text}`).toBeLessThanOrEqual(80);
    }
  });

  test("守則的三種樣子：新提的（primary 框＋三個按鈕）、採用中的（書籤＋「?」＋收回）、沒有守則（一句說明）", async ({ page }) => {
    const guidelines = (id: string) => card(page, id).locator(".crew-employees__guidelines");
    const heading = (id: string) => guidelines(id).locator(".crew-employees__guidelines-title");
    // Rowan：守則 1 條・新提的 1 條（primary 字色）
    await expect(heading("rowan")).toHaveText(crewFill(te.guidelinesActive, { count: 1 }) + te.guidelinesSeparator + crewFill(te.guidelinesNew, { count: 1 }));
    const primary = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--color-primary").trim());
    const color = (value: string) =>
      page.evaluate((c) => {
        const probe = document.createElement("span");
        probe.style.color = c;
        document.body.append(probe);
        const out = getComputedStyle(probe).color;
        probe.remove();
        return out;
      }, value);
    await expect(heading("rowan").locator(".crew-employees__guidelines-new")).toHaveCSS("color", await color(primary));
    const pending = guidelines("rowan").locator('.crew-employees__guideline[data-status="pending"]');
    await expect(pending).toHaveCSS("border-top-color", await color(primary));
    await expect(pending.getByRole("button")).toHaveText([te.guidelineConfirm, te.guidelineEditConfirm, te.guidelineDecline]);
    // 採用中的：書籤圖示、文字、「?」（60 字內）、收回（ghost）
    const active = guidelines("rowan").locator('.crew-employees__guideline[data-status="active"]');
    await expect(active.locator("svg.crew-employees__guideline-icon")).toHaveCount(1);
    await expect(active.getByRole("button", { name: te.guidelineRetire, exact: true })).toHaveClass(/ui-btn--ghost/);
    await active.locator(`summary.ui-qmark[aria-label="${te.guidelineTipLabel}"]`).click();
    const tip = active.locator(".ui-tip__body");
    await expect(tip).toContainText(te.guidelineFollowed.split("{")[0]);
    expect(((await tip.innerText()).replace(/\s/g, "")).length).toBeLessThanOrEqual(60);
    // Sorrel：守則 1 條（沒有新提的）
    await expect(heading("sorrel")).toHaveText(crewFill(te.guidelinesActive, { count: 1 }));
    // Juniper：沒有採用中與新提的（不採用的 g06 不列出）
    await expect(heading("juniper")).toHaveText(te.guidelinesTitle);
    await expect(guidelines("juniper").getByText(te.guidelinesEmpty, { exact: true })).toBeVisible();
    await expect(guidelines("juniper").getByRole("listitem")).toHaveCount(0);
  });

  test("拿掉的元素（#205 PR 2）：時間軸、建議的經過、抽查與補記錯誤的次數、「看那次退回」、已收回與不採用的摘要", async ({ page }) => {
    await expect(page.locator(".crew-trust__row, .crew-trust__timeline, .crew-trust__history, .crew-trust__spot, .crew-trust__miss")).toHaveCount(0);
    await expect(page.locator(".crew-employees__guideline-closed, .crew-employees__guideline-meta")).toHaveCount(0);
    await expect(page.locator(".crew-employees__guidelines button.link")).toHaveCount(0);
    // Linden 收回的 g04 不列出（紀錄的「守則」事件看得到）
    await expect(card(page, "linden").locator(".crew-employees__guideline")).toHaveCount(1);
  });
});

test("staff：沒有「交辦」與審查方式的按鈕，也沒有等你決定的框；有「紀錄」", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openEmployeesAs(page, "staff");
  const rowan = card(page, "rowan");
  await expect(rowan.getByRole("button", { name: te.linkRecords, exact: true })).toBeVisible();
  await expect(rowan.getByRole("button", { name: te.linkAssign, exact: true })).toHaveCount(0);
  for (const name of [ct.trust.agreeRelax, ct.trust.revoke]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  await expect(page.locator(".crew-employees__card[data-decide]")).toHaveCount(0);
  // 抽查時做錯了的狀態照樣看得到（沒有按鈕）
  await expect(sentence(rowan)).toHaveText(crewFill(te.statusResetSpot, { date: "10/15" }));
});

test("手機 390：一欄、沒有水平捲動，圓點與一句目前狀態在卡片內", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openEmployeesAs(page, "manager");
  const sorrel = card(page, "sorrel");
  await expect(dots(sorrel)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const box = (await sorrel.boundingBox())!;
  for (const inner of [dots(sorrel), status(sorrel)]) {
    const b = (await inner.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width);
  }
  const [a, b] = await Promise.all([card(page, "juniper").boundingBox(), card(page, "linden").boundingBox()]);
  expect(b!.y).toBeGreaterThan(a!.y);
  expect(Math.round(b!.x)).toBe(Math.round(a!.x));
});
