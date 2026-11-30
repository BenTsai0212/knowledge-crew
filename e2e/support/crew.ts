// knowledge-crew 的 crew 頁籤（#34，ADR 0004 的修訂）：選定的客戶有 crew/demo.json 時，App 在 knowledge-kit 的頁籤之後接上 crew。
// 手機的分頁列與「更多」的斷言以此判斷；沒有 demo.json 的客戶（kestrova-demo、medsupply-demo）維持 knowledge-kit 原本的斷言。
import { existsSync } from "node:fs";
import { clientDir } from "./client";

export const hasCrewDemo = existsSync(`${clientDir}/crew/demo.json`);

// ---- crew 的 E2E 共用操作（#53）：crew-smoke.spec.ts、crew-flow.spec.ts ----
import { expect, type Locator, type Page } from "@playwright/test";
import { language, readClientJson } from "./client";
import { gotoView } from "./app";

// crew 的介面文字（client/i18n/crew/<畫面>.<語言>.json），只讀預設語言；沒有 crew 的客戶不讀（測試整個略過）
type CrewFiles = {
  common: typeof import("@client/i18n/crew/common.zh-TW.json");
  home: typeof import("@client/i18n/crew/home.zh-TW.json");
  employees: typeof import("@client/i18n/crew/employees.zh-TW.json");
  assign: typeof import("@client/i18n/crew/assign.zh-TW.json");
  review: typeof import("@client/i18n/crew/review.zh-TW.json");
  trust: typeof import("@client/i18n/crew/trust.zh-TW.json");
  ledger: typeof import("@client/i18n/crew/ledger.zh-TW.json");
  tour: typeof import("@client/i18n/crew/tour.zh-TW.json");
  overview: typeof import("@client/i18n/crew/overview.zh-TW.json");
  knowledge: typeof import("@client/i18n/crew/knowledge.zh-TW.json");
  changes: typeof import("@client/i18n/crew/changes.zh-TW.json");
  glossary: typeof import("@client/i18n/crew/glossary.zh-TW.json");
};
const crewJson = <S extends keyof CrewFiles>(screen: S): CrewFiles[S] =>
  hasCrewDemo ? readClientJson<CrewFiles[S]>(`i18n/crew/${screen}.${language}.json`) : ({} as CrewFiles[S]);
export const ct = {
  common: crewJson("common"),
  home: crewJson("home"),
  employees: crewJson("employees"),
  assign: crewJson("assign"),
  review: crewJson("review"),
  trust: crewJson("trust"),
  ledger: crewJson("ledger"),
  tour: crewJson("tour"),
  overview: crewJson("overview"),
  knowledge: crewJson("knowledge"),
  changes: crewJson("changes"),
  glossary: crewJson("glossary"),
};

// 代入 {key}（只用於沒有單複數寫法的文字）
// 單複數（{days, plural, one {# day} other {# days}}）依預設語言的 Intl.PluralRules 選寫法，與 app 的 fill() 相同（#193）
const PLURAL = /\{(\w+), plural,((?:\s*(?:=\d+|[a-z]+)\s*\{[^{}]*\})+)\s*\}/g;
export function crewFill(template: string, values: Record<string, string | number>): string {
  const plural = template.replace(PLURAL, (_, key: string, forms: string) => {
    const n = Number(values[key]);
    const byKey = new Map([...forms.matchAll(/(=\d+|[a-z]+)\s*\{([^{}]*)\}/g)].map((m) => [m[1], m[2]]));
    const form = byKey.get(`=${n}`) ?? byKey.get(new Intl.PluralRules(language).select(n)) ?? byKey.get("other");
    if (form === undefined) throw new Error(`crewFill 找不到單複數的寫法：${template}`);
    return form.replaceAll("#", String(n));
  });
  return plural.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]));
}

// 虛構資料（client/crew/demo.json）：員工、工作類型與工作來源以 id 指定，名稱從資料讀
interface DemoSource {
  id: string;
  kind: string;
  name: string;
  label?: Record<string, string>;
  project: string;
}
interface Demo {
  sources: DemoSource[];
  employees: { id: string; displayName: string }[];
  assignments: { id: string; employee: string; workType: string; source: string; title: Record<string, string> }[];
  simulations: { employee: string; workType: string; replies: { body: Record<string, string> }[] }[];
}
export const demo: Demo = hasCrewDemo
  ? readClientJson<Demo>("crew/demo.json")
  : { sources: [], employees: [], assignments: [], simulations: [] };
// 畫面的短日期 MM/DD（UTC；與 app/src/crew/ui/trust.ts 的 shortDate() 相同的格式，#151）
export function shortDay(iso: string): string {
  const parts = new Intl.DateTimeFormat(language, { month: "2-digit", day: "2-digit", timeZone: "UTC" }).formatToParts(new Date(iso));
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("month")}/${part("day")}`;
}
export const employeeName = (id: string) => demo.employees.find((e) => e.id === id)!.displayName;
export const workTypeName = (id: string) => (ct.common as Record<string, string>)[`workType${id.charAt(0).toUpperCase()}${id.slice(1)}`];
// 專案的工作來源；畫面上的名稱是目前語言的 label，沒有時是 name（#60 的 `## 決定` 2）
export const sourcesOf = (project: string) => demo.sources.filter((s) => s.project === project);
export const sourceLabel = (s: DemoSource) => s.label?.[language] ?? s.name;
// 員工 × 工作類型在虛構資料中交辦時用的來源
export const sourceOf = (employee: string, workType: string) => {
  const id = demo.assignments.find((a) => a.employee === employee && a.workType === workType)!.source;
  return demo.sources.find((s) => s.id === id)!;
};
// 交辦的標題（目前語言）
export const assignmentTitle = (id: string) => demo.assignments.find((a) => a.id === id)!.title[language];
// 模擬交件第一輪的全文
export const firstReplyBody = (employee: string, workType: string) =>
  demo.simulations.find((x) => x.employee === employee && x.workType === workType)!.replies[0].body[language];

// crew 頁：子導覽與目前子頁的內容（不含頁首與子導覽）
export const crewSections = (page: Page) => page.getByRole("navigation", { name: ct.common.sectionsLabel });
export const crewContent = (page: Page) => page.locator(".crew-page > .ui-page-head ~ *");

// 進入 crew 頁（桌機是左側欄，手機是「更多」）
export async function openCrew(page: Page): Promise<void> {
  expect(await gotoView(page, "crew")).toBe(true);
  await expect(crewSections(page)).toBeVisible();
}

// 切到 crew 的子頁（label 是 common 的 section* 文字）
export async function gotoCrewSection(page: Page, label: string): Promise<void> {
  const button = crewSections(page).getByRole("button", { name: label, exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-current", "page");
}

// 「工作」的「清單｜看板」切換（#191：看板＝原本的「總覽」；#202 起清單時在清單卡的標題列）；切到「工作」子頁後按下
export const worksViewSwitch = (page: Page) => crewContent(page).getByRole("group", { name: ct.common.viewLabel, exact: true });
// 窄螢幕打開面板時只顯示面板（#202）：「← 待驗收」回到清單
export const backToList = (page: Page) => crewContent(page).getByRole("button", { name: ct.review.backToList, exact: true });
export async function gotoWorksBoard(page: Page): Promise<void> {
  await gotoCrewSection(page, ct.common.sectionWorks);
  if (await backToList(page).isVisible()) await backToList(page).click();
  const board = worksViewSwitch(page).getByRole("button", { name: ct.common.viewBoard, exact: true });
  await board.click();
  await expect(board).toHaveAttribute("aria-pressed", "true");
}

// 打開一件工作（#202）：待驗收的從清單點；已驗收的不在清單上，從看板打開（openReviewedWork）。窄螢幕先回到清單
export const workListRow = (page: Page, id: string) =>
  page.getByRole("navigation", { name: ct.review.listLabel }).getByRole("listitem").getByRole("button").filter({ hasText: assignmentTitle(id) });
export async function openWork(page: Page, id: string): Promise<Locator> {
  await gotoCrewSection(page, ct.common.sectionWorks);
  if (await backToList(page).isVisible()) await backToList(page).click();
  await expect(page.getByRole("navigation", { name: ct.review.listLabel })).toBeVisible();
  if ((await workListRow(page, id).count()) === 0) return openReviewedWork(page, id);
  await workListRow(page, id).click();
  const panel = reviewPanel(page, assignmentTitle(id));
  await expect(panel).toBeVisible();
  return panel;
}

// 已驗收的工作不在清單上（#202）：從看板的「退回，等重交」或「已通過」欄點進去，面板照常打開；
// 已通過只列最近 2 件（「全部」到「紀錄」），不在看板上時從「紀錄」的工作名稱打開（openFromRecords）
const escapeRe = (s: string) => s.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&");
export async function openReviewedWork(page: Page, id: string): Promise<Locator> {
  await gotoWorksBoard(page);
  const board = crewContent(page).getByRole("region", { name: ct.overview.boardLabel, exact: true });
  const picker = board.getByRole("group", { name: ct.overview.statusPicker });
  const showAll = new RegExp(`^${escapeRe(ct.overview.showAll.split(/[（(]/)[0].trim())}`);
  // 依序找兩欄（窄螢幕一次一欄，以分段按鈕切換）
  for (const status of [ct.overview.statusRevising, ct.overview.statusDone]) {
    const label = new RegExp(`^${escapeRe(status)}`);
    if (await picker.isVisible()) await picker.getByRole("button", { name: label }).click();
    const column = board.getByRole("region", { name: label });
    await expect(column).toBeVisible();
    const card = column.getByRole("button").filter({ hasText: assignmentTitle(id) });
    const all = column.getByRole("button", { name: showAll });
    if ((await card.count()) === 0 && (await all.count()) > 0) await all.click();
    if ((await card.count()) === 0) continue;
    await card.click();
    const panel = reviewPanel(page, assignmentTitle(id));
    await expect(panel).toBeVisible();
    return panel;
  }
  return openFromRecords(page, id);
}

// 「紀錄」的事件表：工作名稱連到那一件（#202）；不在前幾頁時按「載入更早的紀錄」
export async function openFromRecords(page: Page, id: string): Promise<Locator> {
  await gotoCrewSection(page, ct.common.sectionRecords);
  const rows = page.getByRole("table", { name: ct.ledger.listLabel }).locator("tbody").getByRole("row");
  await expect(rows.first()).toBeVisible();
  const link = rows.getByRole("button", { name: assignmentTitle(id), exact: true }).first();
  const more = crewContent(page).getByRole("button", { name: ct.ledger.loadMore, exact: true });
  while ((await link.count()) === 0 && (await more.count()) > 0) {
    const shown = await rows.count();
    await more.click();
    await expect(rows).not.toHaveCount(shown);
  }
  await link.click();
  const panel = reviewPanel(page, assignmentTitle(id));
  await expect(panel).toBeVisible();
  return panel;
}

// 「紀錄」的「看統計」（#191：統計＝原本信任頁上方的總表）
// 紀錄的事件「退回・{原因}」（#210：交件不寫第幾輪，退回與原因以「・」接起來）
export const returnedText = (reason: string): string => `${ct.ledger.kindReturned}${ct.ledger.separator}${reason}`;

// 紀錄的工具列（#210）：員工選單與事件選單（名稱只給輔助技術）
export const recordsFilter = (page: Page, label: string): Locator => crewContent(page).getByRole("combobox", { name: label, exact: true });

export async function gotoRecordsStats(page: Page): Promise<void> {
  await gotoCrewSection(page, ct.common.sectionRecords);
  await crewContent(page).getByRole("button", { name: ct.common.viewStats, exact: true }).click();
  await expect(crewContent(page).getByRole("button", { name: ct.common.viewEvents, exact: true })).toBeVisible();
}

// 員工卡（#83；#205 起審查方式、一句目前狀態與按鈕在卡內）；卡內「守則」的區塊名稱也含員工名稱（#153），以卡的頂端區分
export const employeeCard = (page: Page, id: string): Locator =>
  page.getByRole("region", { name: employeeName(id) }).filter({ has: page.locator(".crew-employees__top") });

// 審查方式的一段（員工 × 工作類型）：#191 起在「員工」子頁的員工卡內；#205 起是卡內的審查方式、最近 10 次與一句目前狀態
// （原本「信任頁的一列」，時間軸與「建議的經過」照 v5 拿掉）
export const trustRow = (page: Page, employee: string, workType: string): Locator =>
  employeeCard(page, employee).locator(`.crew-employees__work[data-work-type="${workType}"]`);

// 審查方式兩格的目前一格（#205：取代原本的審查方式徽章）
export const currentWay = (row: Locator): Locator => row.locator(".ui-way__opt--all, .ui-way__opt--mark");

// 「交辦」的最近交辦中標題是 title 的列（#209：最近 3 件，剛交辦的在最上面）
export const assignListItem = (page: Page, title: string): Locator =>
  page.getByRole("region", { name: ct.assign.listTitle }).getByRole("listitem").filter({ hasText: title });

// 交辦 → 模擬交件 → 在「工作與驗收」選這一筆並以 reason（review 的 reason* 文字）退回；beforeReturn 在退回前檢查面板。
// 結束時停在「工作與驗收」
export async function assignSimulateReturn(
  page: Page,
  input: { title: string; employee: string; workType: string; reason: string; beforeReturn?: (panel: Locator) => Promise<void> },
): Promise<void> {
  const { title, employee, workType, reason, beforeReturn } = input;
  await gotoCrewSection(page, ct.common.sectionAssignments);
  const form = page.getByRole("form", { name: ct.assign.formTitle });
  await form.getByRole("textbox", { name: ct.assign.fieldTitle, exact: true }).fill(title);
  // 交給誰是單選卡（#76）：#209 起卡上只有名字與工作類型，工作類型不再是表單欄位
  const radio = form.getByRole("group", { name: ct.assign.fieldEmployee }).getByRole("radio", { name: new RegExp(employeeName(employee)) });
  await radio.check();
  await expect(radio).toHaveAccessibleName(new RegExp(workTypeName(workType)));
  // 來源收在「選填」（#209）：展開後選這個員工 × 工作類型在虛構資料中用的來源
  await form.getByText(ct.assign.optionalSummary, { exact: true }).click();
  const source = form.getByLabel(ct.assign.fieldSource, { exact: true });
  await source.selectOption(sourceOf(employee, workType).id);
  await expect(source).toHaveValue(sourceOf(employee, workType).id);
  await form.getByRole("button", { name: ct.assign.submit, exact: true }).click();

  const item = assignListItem(page, title);
  await expect(item.getByText(ct.assign.statusNotSubmitted, { exact: true })).toBeVisible();
  await item.getByRole("button", { name: ct.assign.simulate, exact: true }).click();
  await expect(item.getByText(ct.assign.statusAwaitingReview, { exact: true })).toBeVisible();

  await gotoCrewSection(page, ct.common.sectionWorks);
  await page.getByRole("navigation", { name: ct.review.listLabel }).getByRole("button").filter({ hasText: title }).click();
  const panel = reviewPanel(page, title);
  await expect(panel).toBeVisible();
  if (beforeReturn) await beforeReturn(panel);
  await panel.getByRole("button", { name: ct.review.return, exact: true }).click();
  const dialog = returnDialog(page);
  await dialog.getByRole("radio", { name: reason, exact: true }).check();
  await dialog.getByRole("button", { name: ct.review.confirmReturn, exact: true }).click();
  // #202：退回後不在清單上（只列待驗收），面板照常顯示「已退回」
  await expect(page.getByRole("navigation", { name: ct.review.listLabel }).getByRole("button").filter({ hasText: title })).toHaveCount(0);
  await expect(panel.getByText(ct.review.verdictReturned, { exact: true }).first()).toBeVisible();
}

// 首頁的「今天的工作」（#96）
export const homeToday = (page: Page) => page.getByRole("region", { name: ct.home.title, exact: true });
// 首頁（#217）：「今天的工作」第一列的「驗收」（整列是按鈕，名稱以「驗收」結尾）、「等你決定」、「最近的變化」
export const homeReviewRow = (page: Page) => homeToday(page).getByRole("button", { name: new RegExp(`${ct.home.actionReview}$`) });
export const homeDecide = (page: Page) => page.getByRole("region", { name: ct.home.decideTitle, exact: true });
export const homeChanges = (page: Page) => page.getByRole("region", { name: ct.changes.title, exact: true });
// 首頁（#217 PR 2）：兩欄下方的「問知識庫」
export const homeAsk = (page: Page) => page.getByRole("region", { name: ct.home.askTitle, exact: true });

// ---- 第一個畫面的字數（#195 驗收面板、#217 首頁）：以可見文字計算，只算在視窗內、顯示中的文字；不含 exclude 選到的區塊與 hidden 選到的文字。
// hidden 預設是只給輔助技術的文字（.visually-hidden）與 aria-hidden（#195 的算法）；首頁照 #217 停止回報的算法只排除 .visually-hidden（畫面上的「AI」標記是 aria-hidden，仍算）。
// 中文以不含空白的字元數計，英文以字數計 ----
export function firstScreenText(root: Locator, { exclude, hidden = ".visually-hidden, [aria-hidden='true']" }: { exclude?: string; hidden?: string } = {}): Promise<string> {
  return root.evaluate(
    (el, { excludeSelector, hiddenSelector }) => {
      window.scrollTo(0, 0);
      const excluded = excludeSelector ? [...el.querySelectorAll(excludeSelector)] : [];
      const parts: string[] = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (!parent || excluded.some((x) => x.contains(parent)) || !parent.checkVisibility({ visibilityProperty: true })) continue;
        if (parent.closest(hiddenSelector)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const box = range.getBoundingClientRect();
        if (box.width === 0 || box.height === 0 || box.top >= window.innerHeight || box.bottom <= 0) continue;
        parts.push(node.textContent ?? "");
      }
      return parts.join(" ");
    },
    { excludeSelector: exclude, hiddenSelector: hidden },
  );
}
export const wordCount = (text: string) => (language === "en" ? text.split(/\s+/).filter(Boolean).length : text.replace(/\s/g, "").length);

// ---- 第一次來的導覽（#122）：首頁頁首的入口按鈕（#217）與導覽對話框；walkTour() 走完 5 步（#220），每一步確認切到的畫面與標出的區塊 ----
export const tourButton = (page: Page) => page.getByRole("button", { name: ct.tour.homeButton, exact: true });
export const tourDialog = (page: Page) => page.getByRole("dialog").filter({ has: page.locator(".crew-tour__title") });

// 每一步：id、標題、應在的畫面（首頁或 crew 的子頁）、標出的區塊（#220：5 步）
export const TOUR = [
  { id: "today", title: () => ct.tour.todayTitle, section: null, target: ".crew-home" },
  { id: "review", title: () => ct.tour.reviewTitle, section: () => ct.common.sectionWorks, target: ".crew-review__pane" },
  { id: "return", title: () => ct.tour.returnTitle, section: () => ct.common.sectionWorks, target: ".crew-review__decision" },
  { id: "trust", title: () => ct.tour.trustTitle, section: () => ct.common.sectionEmployees, target: ".crew-employees__work" },
  { id: "flowback", title: () => ct.tour.flowbackTitle, section: () => ct.common.sectionWorks, target: ".crew-review__knowledge" },
] as const;
/** #220 拿掉的三步：守則、抽查、補記錯誤 */
export const REMOVED_TOUR_STEPS = ["guidelines", "spot", "correction"] as const;

// 外框包住目標，對話框在畫面內（不被裁掉），沒有橫向捲動
async function expectSpotOn(page: Page, target: string): Promise<void> {
  const spot = page.locator(".crew-tour__spot");
  await expect(spot).toBeVisible();
  await expect
    .poll(async () => {
      const [a, b] = [await spot.boundingBox(), await page.locator(target).first().boundingBox()];
      return a !== null && b !== null && a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;
    })
    .toBe(true);
  const box = (await tourDialog(page).boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  if (viewport.width <= 600) await expectTargetMostlyVisible(page, target);
}

// 手機（#131）：標出的區塊不被對話框、頂端列與底部分頁列蓋住的部分，至少是「放得下的高度」的九成
// （放得下的高度：目標的高度與頂端列到分頁列之間扣掉對話框的空間，取較小者）
async function expectTargetMostlyVisible(page: Page, target: string): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate((selector) => {
        const box = (el: Element | null) => (el === null ? null : el.getBoundingClientRect());
        const t = box(document.querySelector(selector))!;
        const d = box(document.querySelector(".crew-tour"))!;
        const top = box(document.querySelector(".mobile-topbar"))?.bottom ?? 0;
        const bottom = box(document.querySelector(".mobile-tabbar"))?.top ?? window.innerHeight;
        const span = (a: number, b: number) => Math.max(0, b - a);
        const shown = span(Math.max(t.top, top), Math.min(t.bottom, bottom));
        const covered = span(Math.max(t.top, top, d.top), Math.min(t.bottom, bottom, d.bottom));
        const room = Math.min(t.height, bottom - top - d.height);
        return (shown - covered) / room >= 0.9;
      }, target),
    )
    .toBe(true);
}

// 從首頁的入口開始走完 5 步；keyboard 時以 Enter 按「下一步」（開始時焦點在「下一步」）。結束後回到首頁不必要：停在最後一步的畫面
// 回傳走過的步驟 id（對話框的 data-step）
export async function walkTour(page: Page, opts: { keyboard?: boolean } = {}): Promise<string[]> {
  await tourButton(page).click();
  const walked: string[] = [];
  for (const [i, step] of TOUR.entries()) {
    const dialog = tourDialog(page);
    await expect(dialog.getByRole("heading", { level: 2 })).toHaveText(step.title());
    await expect(dialog).toHaveAttribute("data-step", step.id);
    walked.push((await dialog.getAttribute("data-step"))!);
    // 進度：畫面上只寫「N / 5」，輔助技術讀「導覽，第 N 步，共 5 步」（#220）
    const progress = { current: i + 1, total: TOUR.length };
    await expect(dialog.locator('.crew-tour__progress [aria-hidden="true"]')).toHaveText(crewFill(ct.tour.progress, progress));
    await expect(dialog.locator(".crew-tour__progress .visually-hidden")).toHaveText(crewFill(ct.tour.progressLabel, progress));
    // 沒有 Esc 的提示（#220）
    await expect(dialog.locator(".crew-tour__hint")).toHaveCount(0);
    await expect(dialog).not.toContainText("Esc");
    if (step.section === null) await expect(page.locator('[data-view="home"][aria-current="page"]').first()).toBeVisible();
    else await expect(crewSections(page).getByRole("button", { name: step.section(), exact: true })).toHaveAttribute("aria-current", "page");
    await expectSpotOn(page, step.target);
    const last = i === TOUR.length - 1;
    // 左邊「結束」（ghost），右邊「下一步」或「完成」（primary）
    const end = dialog.getByRole("button", { name: ct.tour.end, exact: true });
    const button = dialog.getByRole("button", { name: last ? ct.tour.finish : ct.tour.next, exact: true });
    await expect(end).toHaveClass(/ui-btn--ghost/);
    await expect(button).toHaveClass(/ui-btn--primary/);
    expect((await end.boundingBox())!.x).toBeLessThan((await button.boundingBox())!.x);
    if (opts.keyboard) {
      await expect(button).toBeFocused();
      await page.keyboard.press("Enter");
    } else await button.click();
  }
  await expect(tourDialog(page)).toHaveCount(0);
  await expect(page.locator(".crew-tour__spot")).toHaveCount(0);
  return walked;
}


// 「工作與驗收」的驗收面板（名稱是工作的標題）
export const reviewPanel = (page: Page, title: string) => page.getByRole("article", { name: title });
// 退回對話框（#195，13a 的 #s=return）
export const returnDialog = (page: Page) => page.getByRole("dialog", { name: ct.review.returnTitle, exact: true });

// ---- 知識庫條目的回流（#92）：seed 時回流的部門。依資料集算圖譜預期的 E2E 以此補上 ----
import type { DemoFile } from "../../app/src/crew/demo/types";
import { OWNER_ENTITY_TYPE, flowbackOwnerPendingId, toFlowbackDocument } from "../../app/src/crew/knowledge/flowback";
import { demoWorkId } from "../../app/src/crew/demo/types";
import { nameKeys } from "../../app/src/extraction/merge";
import type { Graph } from "../../app/src/graph/read";
import type { RoleId } from "./app";
import { access, knowledgeModel } from "./client";

// demo.json 已通過的知識庫條目在 seed 時新建的部門（crew/demo/seed.ts 與 db/store.ts 的 writeFlowback() 的規則），
// 加在 graph（資料集算出的預期）之後。同名的部門已在 graph 中時是合併，不新增節點
export function withCrewFlowback(graph: Graph, role: RoleId): Graph {
  const r = access.roles.find((x) => x.id === role);
  if (!hasCrewDemo || !r || !knowledgeModel.entityTypes.some((t) => t.id === OWNER_ENTITY_TYPE)) return graph;
  const demo = readClientJson<DemoFile>("crew/demo.json");
  const rank = new Map(access.visibilityLevels.map((l) => [l.id, l.rank]));
  const uploaders = new Set(access.roles.filter((x) => x.canUpload).map((x) => x.id));
  // nameKeys() 只讀 aliasRules；檔案的型別（icon 可省略）與 app 的型別不同，所以轉型
  const keysOf = (names: string[]) => nameKeys(OWNER_ENTITY_TYPE, names, knowledgeModel.entityTypes as Parameters<typeof nameKeys>[2]);
  const added: Graph["entities"] = [];
  for (const a of demo.assignments) {
    const source = demo.sources.find((x) => x.id === a.source)!;
    const level = source.knowledgeVisibility;
    if (!level || rank.get(level)! > rank.get(r.visibility)! || !r.projects.includes(source.project)) continue;
    for (const w of a.works) {
      if (w.review?.verdict !== "accepted" || !uploaders.has(w.review.decidedBy)) continue;
      const owner = toFlowbackDocument(w.body[language])?.owner;
      if (!owner) continue;
      const keys = keysOf([owner.name]);
      const same = [...graph.entities, ...added].filter((e) => e.type === OWNER_ENTITY_TYPE && [...keysOf([e.name, ...Object.values(e.names)])].some((k) => keys.has(k)));
      if (same.length > 0) continue;
      added.push({ id: flowbackOwnerPendingId(demoWorkId(a.id, w.round)), type: OWNER_ENTITY_TYPE, name: owner.name, names: { [language]: owner.name }, sources: [] });
    }
  }
  return { entities: [...graph.entities, ...added], relations: graph.relations };
}
