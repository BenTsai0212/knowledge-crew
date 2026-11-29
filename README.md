# knowledge-crew

knowledge-crew 是**有知識庫的 AI 員工工作平台**（[RFC 0001](docs/crew/rfcs/0001-project-charter.md) 2026-11-22 修訂）。主軸是「交辦、驗收，信任隨驗收長出來」，同一個產品包含三部分：

- **知識管理**：knowledge-kit 的首頁、問答、圖譜。AI 員工做事時查的知識在這裡。
- **工作管理**：首頁的「今天的工作」，一眼看到今天要驗收、要決定的事。
- **AI 派工**：交辦、驗收，信任隨驗收長出來。

AI 員工的工作成果驗收通過後會回流到知識庫與圖譜。

本專案的主張是**把人的每一次判斷當成資產，而不是成本**：一次驗收同時留下信任紀錄、守則、知識的來歷與監督的證據。哪些已經做到、哪些還沒，以及依據的研究，見[研究主張](docs/crew/research/README.md)。

本 repo **以公開展示為主**：以虛構資料展示概念、畫面與做法，真實運作（資料庫、登入、連 GitHub 的寫入、真實紀錄）由另外的專案負責（[RFC 0001](docs/crew/rfcs/0001-project-charter.md) 2026-11-23 修訂）。

- **建立在 knowledge-kit 之上**：本 repo 以 [knowledge-kit](https://github.com/BenTsai0212/knowledge-kit) 為上游，連同 git 歷史匯入，保留它的全部功能與 CI，之後持續同步（[ADR 0002](docs/crew/adr/0002-knowledge-kit-upstream.md)）。
- **與 CrewAI 框架無關**：名稱中的 crew 指「帶領一群 AI 員工」，本 repo 不使用、也不衍生自 CrewAI。
- **線上 demo**：AI 員工，加上問答、上傳與待審的示意版（預設問題的回答與範例文件的萃取是預先準備的；虛構資料，不呼叫模型、不需要邀請碼）；網址：<https://knowledge-crew-demo.bentsai0212.workers.dev>，部署方式見 [docs/deploy.md](docs/deploy.md#只展示-ai-員工的線上-demo)「只展示 AI 員工的線上 demo」。
- 專案章程與決策紀錄：[docs/crew/rfcs/](docs/crew/rfcs/)、[docs/crew/adr/](docs/crew/adr/README.md)。knowledge-kit 的 [docs/rfcs/](docs/rfcs/)、[docs/adr/](docs/adr/README.md) 同樣有效，除非 knowledge-crew 的 ADR 另有決定。

## AI 員工

AI 員工（虛構的 Rowan、Sorrel、Linden、Juniper）各負責一種工作：客戶回覆、貼文與商品介紹、知識庫整理、網站與工具開發。截圖使用參考情境（`client/`）的虛構資料，身分為主管，由腳本產生（[docs/testing.md](docs/testing.md#ai-員工的-readme-截圖)「AI 員工的 README 截圖」）。畫面的整體方向見[設計規格 v3](docs/crew/design/v3/knowledge-crew-design-v3.md)（以下的「第 N 節」都指這份規格）。

- **首頁今天的工作**：首頁加入今天的工作，依「先處理（有檢查沒通過）、待驗收、等你決定、進行中」分組，點一列直接到該件或信任頁；側欄的 AI 員工顯示待驗收件數（第 6.1 節、[ADR 0004](docs/crew/adr/0004-crew-data-and-extension-points.md) 2026-11-22 修訂）。
- **總覽**：AI 員工頁的預設分頁。每個專案一張卡（完成進度、四種狀態的件數、逾期／3 天內到期／停滯的件數、回流知識的筆數），下方的看板依「待交件、等驗收、修正中、已完成」分欄，可依專案、員工、工作類型與「只看需注意」篩選，點工作直接到驗收面板；不排名員工、不比較產量（#134）。
- **員工**：每位 AI 員工一張卡，列出負責的工作、工作來源、目前的層級與驗收紀錄；名字只是方便稱呼，放不放手看的是驗收紀錄（第 6.5 節）。
- **交辦**：一句話交辦，選員工後帶入他平常的工作來源與工作類型；示範時以「模擬交件」產生交件，不會真的寄信、發文或開 Issue（第 6.6 節）。
- **工作與驗收**：驗收面板由上到下是結論列、員工自己說的（標的重點、依照的守則）、獨立檢查（自動檢查）、交件本身與決定列。四種交件（回信、貼文、知識庫條目、程式修改）各以原本的樣子呈現；退回時從三種原因（做錯了、我想要不一樣的做法、流程上的小問題）擇一，只有「做錯了」影響信任；可以對每個重點與每條守則個別標記，不影響信任（第 6.2 節、[ADR 0008](docs/crew/adr/0008-letting-go.md)、[交件全文的格式](docs/crew/work-body-format.md)）。
- **看重點與「為什麼是看重點」**：連續驗收沒有做錯、且主管同意後，該類工作改為「看重點」：重點、自動檢查與空白欄位照樣顯示，沒標重點的欄位與變更收起，面板上方說明為什麼是看重點（第 6.3 節）。
- **信任時間軸**：每類工作一條時間軸，顯示最近 10 次驗收、當時的層級與層級改變的事件；「看重點」要主管同意才生效、可隨時收回，一次「做錯了」就依規則自動改回逐項看（第 6.4 節）。
- **抽查**：看重點期間每 5 件抽 1 件逐項看，驗收面板標出「這次抽查」與原因；抽查時做錯了一樣改回逐項看，信任頁與報表列出抽查次數與結果。抽查不能關掉；驗收的人也可以自己按「這次逐項看」，不算抽查（[ADR 0008](docs/crew/adr/0008-letting-go.md)）。
- **事後更正**：已通過的工作之後發現有錯，可以補記「通過後發現有錯」，並標出錯在不在重點裡；算一次「做錯了」，該類工作改回逐項看，工作帳本與信任時間軸（空心圓點）留下紀錄，不能撤回；這件工作回流的知識，原文標出已更正（[ADR 0008](docs/crew/adr/0008-letting-go.md)）。
- **守則**：退回時的意見可以記成守則，或由員工整理後等主管確認；員工頁列出每條守則的來歷與「之後依照 n 次」，可以收回；驗收面板標出這次依照了哪些守則（員工自述），工作帳本記下每一次變化（[ADR 0007](docs/crew/adr/0007-guidelines.md)）。
- **知識的來歷**：回流的知識與確認的守則都進入知識庫；原文顯示「經過什麼把關」：誰整理、誰驗收、當時審查多深、退回幾次、自動檢查與依照的守則；收回的守則標出已收回（[ADR 0007](docs/crew/adr/0007-guidelines.md)）。
- **工作帳本**：誰在什麼時候做了什麼、為什麼，可依員工與事件篩選，層級改變的紀錄另外標出（第 6.7 節）。
- **回流知識庫**：驗收通過的知識庫條目與確認的守則成為知識庫的內容，問答可以引用；原文標出經過什麼把關（見上方「知識的來歷」），條目的負責部門成為圖譜中的部門（[RFC 0001](docs/crew/rfcs/0001-project-charter.md) 2026-11-22 修訂、[ADR 0004](docs/crew/adr/0004-crew-data-and-extension-points.md) 2026-11-22 修訂）。
- **手機版**：子頁改為可橫向滑動的按鈕列，驗收面板的決定列固定在底部分頁列之上（第 5 節）。
- **第一次來的導覽**：首頁「今天的工作」上方的小卡「第一次來？90 秒看懂」，8 步走過今天的工作、驗收面板、退回原因、守則、信任、抽查、事後更正與回流知識庫；不自動彈出，關掉後可以重新看（#122、#151、第 5 階段收尾）。

![首頁今天的工作（主管）](docs/crew/images/home-today.png)

![總覽：專案卡片與工作看板](docs/crew/images/overview.png)

![驗收面板：Rowan 的回信草稿](docs/crew/images/review.png)

![信任時間軸](docs/crew/images/trust.png)

![抽查：k17 的驗收面板標出「這次抽查」](docs/crew/images/spot-check.png)

![事後更正：k01 的驗收面板留下「通過後發現有錯」的紀錄](docs/crew/images/correction.png)

![員工頁 Rowan 的守則：一條等確認、一條生效](docs/crew/images/guidelines.png)

![原文面板：這條守則的來歷](docs/crew/images/provenance.png)

<img src="docs/crew/images/mobile-review.png" alt="手機的驗收面板：決定列固定在底部" width="390">

## 設計與決策過程

- **怎麼做決定**：方向寫在 RFC（專案章程 [RFC 0001](docs/crew/rfcs/0001-project-charter.md)），難以反悔或曾經猶豫的選擇寫成 [ADR](docs/crew/adr/README.md)，畫面依[設計規格 v3](docs/crew/design/v3/knowledge-crew-design-v3.md)。每件工作是一張 Issue，寫明驗收條件；coding agent 實作時遇到不清楚或要取捨的地方就停下來回報，由決定者以 `## 決定` 留言回覆，agent 只依決定繼續（[agent 的工作流程](docs/workflow/agent-workflow.md)、[憲法](docs/workflow/constitution.md)）。

代表性的取捨：

- **「看重點」一定要人同意，可以隨時收回**：信任建議錯了（讓人漏看了該看的東西）是最嚴重的後果，所以平台只提出建議，放不放手由人決定；這是 [RFC 0001](docs/crew/rfcs/0001-project-charter.md)「必要功能」的一項，不能拿掉。
- **一次「做錯了」就改回逐項看**：出過錯的工作寧可多看幾次。退回原因分三種，只有「做錯了」影響信任，「我想要不一樣的做法」這類偏好不算錯（[RFC 0001](docs/crew/rfcs/0001-project-charter.md)「必要功能」、設計規格第 6.2、6.4 節）。
- **放手之後仍有退路**：看重點期間的抽查列為必要功能，不能關掉；通過後才發現的錯也算進信任。信任建議錯了是最嚴重的後果，所以放手要有持續的檢驗（[RFC 0001](docs/crew/rfcs/0001-project-charter.md)「必要功能」、[ADR 0008](docs/crew/adr/0008-letting-go.md)、[專家檢視](docs/crew/research/expert-review.md)）。
- **建立在 knowledge-kit 之上**：知識庫、問答、圖譜與 CI 直接沿用，以 merge commit 持續同步上游；AI 員工的程式放在自己的目錄，減少同步時的衝突（[ADR 0002](docs/crew/adr/0002-knowledge-kit-upstream.md)）。
- **線上 demo 不呼叫模型**：AI 員工全部在瀏覽器內以虛構資料執行，不需要 Worker、secret 與邀請碼，任何人都能直接體驗；問答是示意版，預設問題的回答預先準備、仍依身分檢查看得到的段落；上傳的範例文件用預先準備的萃取結果，照常走過去重、待審與圖譜（[ADR 0005](docs/crew/adr/0005-crew-only-demo.md)）。

品質怎麼把關：

- **測試**：單元測試（Vitest）與 Playwright 端對端測試；端對端測試對參考情境與兩個虛構客戶共三個 client 各跑一次，另外跑線上 demo 與只展示 AI 員工的 build（[docs/testing.md](docs/testing.md#playwright)「Playwright」）。
- **敏感資料檢查**：每個 PR 檢查客戶名稱、個人路徑與 secret（[docs/testing.md](docs/testing.md#敏感資料檢查)「敏感資料檢查」）。
- **審查**：每個 PR 都經人審查才合併；agent 不能合併、也不能推送 `main`（[AGENTS.md](AGENTS.md) 第 5 節）。
- **設計有研究依據，也寫明限制**：信任規則與之後的階段對應到人機互動的研究議題；沒有做真人研究，所以寫成設計假設（[研究主張](docs/crew/research/README.md)、[文獻與產業整理](docs/crew/research/literature.md)）。

## 從 knowledge-kit 繼承的功能

knowledge-kit 是用虛構資料、快速為一個組織建立「第二大腦」知識平台 demo 的範本：換一個組織只改設定（`client/` 或 `clients/<名稱>/`），不改程式。demo 是展示用的原型，不是正式系統。

截圖使用虛構的參考情境（`client/`），身分為主管，由腳本產生（[docs/testing.md](docs/testing.md#readme-的截圖)「README 的截圖」）。

- **首頁**：問候、依角色的常見問題、問過的問題；主管看到「等你處理」，員工看到上傳與回報的動態。清單與數字只計算目前角色看得到的內容（[docs/design.md](docs/design.md#首頁)）。
- **問答**：回答附上依據的段落，點引用在右側開啟原文；「回答中提到的」列出實體、小型關係圖與「接著問」。看得到的文件中沒有答案時拒答並提供下一步（[docs/qa.md](docs/qa.md)）。
- **關係圖**：從文件抽取的實體與關係；搜尋或點選實體、逐步展開、依類型篩選、「找路徑」找兩個實體間的最短路徑（[docs/graph.md](docs/graph.md)）。
- **時間軸**：看得到的文件依日期、按年份分組，可依實體篩選（[docs/graph.md](docs/graph.md#時間軸readtimeline)）。
- **上傳與我的上傳**：上傳檔案或貼上文字，文件切成段落，可見層級預設為角色能選的最嚴格層級；實體與關係在背景抽取，審查通過才加入（[docs/upload.md](docs/upload.md)、[docs/design.md](docs/design.md#我的上傳)）。
- **審查**：可審查的角色核准或退回抽取結果；系統先整理（同名單一候選建議合併、已存在的關係不重建），與既有段落說法不同的上傳標為衝突資訊（[docs/extraction.md](docs/extraction.md)、[docs/conflicts.md](docs/conflicts.md)）。
- **評估頁與品質報告**：網址加 `?tools=evals`、且角色可審查時才出現；執行題庫並評分引用、要點、拒答與洩漏，可下載可列印的 HTML 報告（[docs/evals.md](docs/evals.md)）。
- **展示模式**：網址加 `?mode=presentation`，只保留問答與關係圖、放大文字，頂列切換身分（[docs/qa.md](docs/qa.md#展示模式)）。
- **手機與平板**：手機用底部分頁列與底部面板，平板用左側圖示列與右側滑入面板（[docs/design.md](docs/design.md#手機與平板)）。
- **每一頁**：依可見層級與專案權限顯示文件，由 PGlite 的 row-level security 執行（[docs/data-model.md](docs/data-model.md)）；多語介面與檢索，可選用瀏覽器內的語意向量（`multilingual-e5-small`）做跨語言檢索（[docs/client-config.md](docs/client-config.md)、[docs/retrieval.md](docs/retrieval.md#語意向量multilingual-e5-small)）；主題色與深色模式。

![首頁（主管）](docs/images/home-en.png)

## 快速開始

需要 Node 22 以上。

```bash
npm install
npm run dev
```

以 Vite 開發伺服器啟動參考情境（`client/`）。瀏覽關係圖、時間軸與文件不需要金鑰。要提問時，以自己的 Anthropic API key 在本機執行 Worker：

```bash
cp .dev.vars.example .dev.vars
npm run build
npx wrangler dev
```

執行 `npx wrangler dev` 前，在 `.dev.vars` 填入 `ANTHROPIC_API_KEY` 與自己的 `ACCESS_CODES`；`.dev.vars` 不進版本控制。細節見 [worker/README.md](worker/README.md)；其他指令（型別檢查、測試、客戶設定檢查、Playwright）見 [AGENTS.md](AGENTS.md) 第 2 節。

## 架構

| 部分 | 內容 |
| --- | --- |
| `app/` | 前端：Vite、React、TypeScript。資料都在瀏覽器內的記憶體 PGlite 資料庫，載入時從 migration 與資料集重建 |
| `worker/` | Cloudflare Worker：把 `/api/ask` 轉給 Claude Messages API 並提供 `dist/`；檢查試用碼、每日上限與來源（[worker/README.md](worker/README.md)） |
| `client/`、`clients/` | 參考情境的設定、翻譯檔、虛構資料集與題庫；每個組織一個資料夾 |
| `docs/workflow/`、`tools/workflow/` | 開發流程（憲法 v0.39）與工具，見 [AGENTS.md](AGENTS.md) |

技術選型見 knowledge-kit 的 [ADR 0001](docs/adr/0001-tech-stack.md)，其他決定見 [docs/adr/README.md](docs/adr/README.md)。

## 開發方式

本 repo 由 coding agent 依 GitHub Issue 開發：規則在 [AGENTS.md](AGENTS.md)，流程在 [docs/workflow/](docs/workflow/)。knowledge-crew 新增的程式放在自己的目錄；從 knowledge-kit 同步時以 merge commit 合併，不可 squash（[ADR 0002](docs/crew/adr/0002-knowledge-kit-upstream.md)）。

## 資料與安全

- repo 中的資料都是虛構的。
- 權限是展示用：資料都在瀏覽器內，不是真正的存取控制（[資料安全](docs/playbook/data-security.md)）。
- API key 只存為 Worker secret，不在 repo 或瀏覽器中。

## 授權

[MIT](LICENSE)
