// 驗收面板的字數（#195 驗收條件 3）：桌機 1280×900 的第一個畫面，面板內可見文字（不含交件本文、左側清單與分頁）200 字內。
// 三種狀態：全部看（s14）、抽查（k17）、只看標記處（k13）；已驗收的兩種（#197）：已通過（j15）、已補記錯誤（k01，從工作帳本點進去）。以 innerText 的可見文字計算：只算在視窗內、顯示中的文字（收起的「?」「詳細」不算），
// 排除交件區（.crew-review__body-card）；中文以不含空白的字元數計，英文以字數計。
// 只在有 crew/demo.json 的客戶執行；/api/ask 一律是 page.route 的假回應（openApp）。
import { expect, test, type Locator, type Page } from "@playwright/test";
import { openApp, switchIdentity } from "./support/app";
import { language } from "./support/client";
import { assignmentTitle, crewContent, ct, gotoCrewSection, hasCrewDemo, openCrew, reviewPanel } from "./support/crew";

test.skip(!hasCrewDemo, "這個客戶沒有 crew/demo.json（沒有 crew 頁）");
test.use({ viewport: { width: 1280, height: 900 } });

const LIMIT = 200;

test.beforeEach(async ({ page }) => {
  await openApp(page);
  await switchIdentity(page, "manager");
  await openCrew(page);
  await gotoCrewSection(page, ct.common.sectionWorks);
});

async function openWork(page: Page, id: string): Promise<Locator> {
  const title = assignmentTitle(id);
  await page.getByRole("navigation", { name: ct.review.listLabel }).getByRole("button").filter({ hasText: title }).click();
  const panel = reviewPanel(page, title);
  await expect(panel).toBeVisible();
  return panel;
}

/** 面板內、第一個畫面看得到的文字（不含交件區），依文件順序接起來 */
function firstScreenText(panel: Locator): Promise<string> {
  return panel.evaluate((root) => {
    window.scrollTo(0, 0);
    const excluded = root.querySelector(".crew-review__body-card");
    const parts: string[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (!el || (excluded && excluded.contains(el)) || !el.checkVisibility({ visibilityProperty: true })) continue;
      // 只給輔助技術的文字（.visually-hidden）與 aria-hidden 不是畫面上的字
      if (el.closest(".visually-hidden, [aria-hidden='true']")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      if (box.width === 0 || box.height === 0 || box.top >= window.innerHeight || box.bottom <= 0) continue;
      parts.push(node.textContent ?? "");
    }
    return parts.join(" ");
  });
}

/** k01 較早驗收、不在最近驗收過的清單：從工作帳本「只看退回」的「事後更正」點進去（與 crew-correction.spec.ts 相同） */
async function openFromLedger(page: Page, id: string): Promise<Locator> {
  await gotoCrewSection(page, ct.common.sectionRecords);
  await crewContent(page).getByRole("combobox", { name: new RegExp(`^${ct.ledger.filterEvent}`) }).selectOption({ label: ct.ledger.eventReturned });
  const row = page.getByRole("table", { name: ct.ledger.listLabel }).locator("tbody").getByRole("row").filter({ hasText: ct.ledger.kindCorrected });
  await row.getByRole("button", { name: assignmentTitle(id), exact: true }).click();
  const panel = reviewPanel(page, assignmentTitle(id));
  await expect(panel).toBeVisible();
  return panel;
}

const count = (text: string) => (language === "en" ? text.split(/\s+/).filter(Boolean).length : text.replace(/\s/g, "").length);

for (const [id, state] of [
  ["s14", "全部看"],
  ["k17", "抽查"],
  ["k13", "只看標記處"],
] as const) {
  test(`${state}（${id}）：第一個畫面的面板文字在 ${LIMIT} 字內（不含交件本文）`, async ({ page }, testInfo) => {
    const panel = await openWork(page, id);
    await expect(panel.locator(".crew-review__decision")).toBeVisible();
    const text = await firstScreenText(panel);
    console.log(`字數 ${id}：${count(text)}`);
    await testInfo.attach(`words-${id}.txt`, { body: `${count(text)}\n${text}`, contentType: "text/plain" });
    // 有算到標題、結論區與決定列（沒有算漏整個面板）
    expect(text).toContain(assignmentTitle(id));
    expect(text).toContain(ct.review.return);
    expect(count(text)).toBeGreaterThan(20);
    expect(count(text), text).toBeLessThanOrEqual(LIMIT);
  });
}

for (const [id, state] of [
  ["j15", "已通過"],
  ["k01", "已補記錯誤"],
] as const) {
  test(`${state}（${id}）：第一個畫面的面板文字在 ${LIMIT} 字內（不含交件本文）`, async ({ page }, testInfo) => {
    const panel = id === "k01" ? await openFromLedger(page, id) : await openWork(page, id);
    await expect(panel.locator(".ui-badge--ok")).toHaveText(ct.review.verdictAccepted);
    const text = await firstScreenText(panel);
    console.log(`字數 ${id}：${count(text)}`);
    await testInfo.attach(`words-${id}.txt`, { body: `${count(text)}\n${text}`, contentType: "text/plain" });
    expect(text).toContain(assignmentTitle(id));
    expect(text).toContain(ct.review.verdictAccepted);
    expect(count(text)).toBeGreaterThan(20);
    expect(count(text), text).toBeLessThanOrEqual(LIMIT);
  });
}
