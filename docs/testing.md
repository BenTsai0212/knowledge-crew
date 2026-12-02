# 測試與 CI 的檢查

單元測試、型別檢查與 build 的指令見 [AGENTS.md](../AGENTS.md) 第 2 節。本文件說明 CI 的 job、#66 加入的敏感資料檢查與 Playwright；套件與執行檔的來源見 [ADR 0004](adr/0004-e2e-and-secret-scanning.md)。

## CI 的 job

| workflow | job | 內容 | 什麼時候執行 |
| --- | --- | --- | --- |
| `workflows/ci.yml` | `checks` | 依序執行 `npm ci` → 確認沒有下載 CUDA → `npm run check:client` → `npm run typecheck` → `npm test` → `npm run build` → workflow 工具測試（`npm test --prefix tools/workflow`） | 每個 PR 與 push 到 `main` |
| `workflows/ci.yml` | `clients` | `npm run check:clients`（[docs/client-config.md](client-config.md)「客戶檢查」） | 每個 PR 與 push 到 `main` |
| `workflows/pr-body.yml` | `pr-body` | PR 描述要連到 Issue（`tools/workflow/check-pr-body.mjs`，見 [tools/workflow/README.md](../tools/workflow/README.md)） | PR 開啟、編輯、更新與標籤變更 |
| `workflows/sensitive.yml` | `sensitive-names`、`gitleaks` | 見下方[敏感資料檢查](#敏感資料檢查) | 每個 PR 與 push 到 `main`；手動觸發時掃描整段歷史 |
| `workflows/e2e.yml` | `list`、`playwright`、`demo`、`crew-only` | 見下方 [Playwright](#playwright) 的「CI」 | 每個 PR（目標 `main`）與 push 到 `main`，另可手動執行；不是必要檢查 |

`ci.yml` 與 `e2e.yml` 設定 `ONNXRUNTIME_NODE_INSTALL=skip`：`@huggingface/transformers` 帶進的 `onnxruntime-node` 在 linux/x64 安裝時會從 NuGet 下載 CUDA，app 用不到它（#163）。

main 的分支保護（必要檢查）見 [agent-workflow.md](workflow/agent-workflow.md)「Agent 不做的事」。

## 敏感資料檢查

`.github/workflows/sensitive.yml` 在每個 PR 與 push 到 `main` 時執行，分成兩個 job，任何一個失敗就擋下：

| job | 檢查 | 工具 |
| --- | --- | --- |
| `sensitive-names` | 個人 email、禁用名稱（客戶、合作夥伴等） | `scripts/check-sensitive.mjs`（自寫，不用套件） |
| `gitleaks` | 金鑰、token | gitleaks（固定版本＋SHA-256） |

repo 預計公開，CI 紀錄也會公開，所以兩者的輸出都**不包含命中的內容本身**：腳本只輸出檔案、行號（整段歷史模式是 commit 短 SHA）與清單第幾項，gitleaks 以 `--redact` 遮蔽金鑰。

三種模式（#99、#111）：

| 模式 | 範圍 | 什麼時候執行 |
| --- | --- | --- |
| 目前的檔案 | 腳本：`git ls-files` 列出的檔案；gitleaks：PR 或 push 新增的 commit | 每個 PR 與 push 到 `main`（自動） |
| 整段歷史 | 所有 ref 的每個 commit：腳本掃描新增的行、commit 訊息與作者名稱，gitleaks 掃描每個 commit 的變更 | 手動；**公開 repo 前本機與 CI 各跑一次** |
| GitHub | 只有腳本：所有 Issue 與 PR 的文字與編輯紀錄 | 手動；**公開 repo 前由人在本機執行**，不在 CI 執行 |

### `scripts/check-sensitive.mjs`

本機執行：`npm run check:sensitive`。

- 只掃 `git ls-files` 列出的檔案（尚未 `git add` 的新檔不在範圍內），略過含 NUL 位元組的二進位檔。
- **email**：以下放行，其他一律失敗。
  1. 帳號是 `noreply` 的地址，以及 `noreply.github.com` 與其子網域（GitHub 的 noreply 地址）。帳號是 `git` 的地址（`git@<主機>`，SSH 的 clone 網址，例如 `git@github.com:<owner>/<name>.git`；與 template 相同，#149）。
  2. `example.com`、`example.org`、`example.net` 與其子網域（RFC 2606）。
  3. 頂級網域 `.test`、`.example`、`.invalid`、`.localhost`（RFC 2606／6761），以及文件說明格式時常用的 `.tld`（例如 `local@domain.tld`；不是實際存在的頂級網域，#113）。目前的檔案、整段歷史與 GitHub 三種模式都適用。
  4. 資料集使用的虛構網域：腳本中的 `FICTIONAL_DOMAINS`，目前是空的。資料集加入虛構網域的 email 時一起修改。

  頂級網域不是英文字母的不算 email（例如 `pkg@1.2.3` 這類套件版本）。文件或範例需要 email 時，使用 `example.com` 等保留網域。
- **禁用名稱**：清單一行一項，`#` 開頭的行是註解。檔案的每一行與清單的每一項都先做 NFKC、轉小寫、去掉所有空白，再比對子字串，所以全形、大小寫不同、中間夾空白的寫法也會被擋。「第幾項」只算有效的項目（不含註解與空行）。

### 整段歷史模式

本機執行：`npm run check:sensitive -- --history`（名單與比對規則和目前的模式相同）。

- 範圍是 `git log --all` 的每個 commit，所以只含本機有的 ref；遠端分支先 `git fetch`。後來刪掉的檔案、改掉的行也會掃到。
  - **新增的行**：每個 commit 與第一個 parent 的差異中 `+` 開頭的行（第一個 commit 與空白比較，合併 commit 與第一個 parent 比較）。二進位檔沒有內容，略過。
  - **commit 訊息**與**作者、提交者名稱**：比對 email 與禁用名稱。
  - **作者、提交者的 email**：不在放行清單內的不逐筆列出，只依地址分組統計 commit 數量（「第 1 個地址，N 個 commit」，不輸出地址本身）。帳號的主要 email 屬於這一類。
  - **已知保留**：依 RFC 0002 待決問題 1 的決定（A1，Epic #93 的 `## 決定`），歷史中的這些 email 保留、不改寫歷史。PR #94 的合併 commit（`19a2cbc`，腳本中的 `KNOWN_EMAIL_BOUNDARY`）之前（它的祖先，不含它本身）的 commit，作者與提交者 email 另外列出數量（「已知保留的作者或提交者 email……：N 個地址，M 個 commit」），不算失敗；這個 commit 本身與之後的照常算失敗（#113）。repo 中沒有這個 commit 時（例如 fork 後重新開始的歷史）沒有已知保留。
- 輸出：`<短 SHA> <檔案路徑、「commit 訊息」或「作者名稱」> 命中禁用名稱清單第 N 項`（或「有不在放行清單內的 email」），同一個 commit 的同一處每一項只列一次，不輸出行號與命中的文字。最後一行列出掃描的 commit 數。
- 有任何命中、分界之後的作者 email 或錯誤時結束碼為 1；只有已知保留的 email 時結束碼為 0。
- 只掃 git 的內容，不掃 Issue 與 PR 的文字（見下方「GitHub 模式」）。

**CI**：Actions → Sensitive data → Run workflow，`full_history` 勾選（預設），或 `gh workflow run sensitive.yml -f full_history=true`。

- 兩個 job 都先以 `fetch-depth: 0` 取得所有分支與 tag，再 `git fetch` 所有 PR 的 head（`refs/pull/*/head`，分支刪除後仍在 GitHub 上，公開後看得到）。
- `sensitive-names` 以 secret `SENSITIVE_NAMES` 執行 `--history`；`gitleaks` 執行 `gitleaks git --redact`，不帶 `--log-opts`，掃描所有 ref。
- 手動觸發但不勾 `full_history` 時，腳本掃描目前的檔案，gitleaks 掃描所選分支的整段歷史。
- `workflow_dispatch` 只對預設分支上已有的 workflow 有效，所以這個模式在 #99 合併到 `main` 後才能執行。

### GitHub 模式

公開現有 repo（RFC 0002 待決問題 1 的決定 A1）時，Issue 與 PR 的文字也會公開，GitHub 還保留每段文字的編輯紀錄（#111）。

本機執行：`npm run check:sensitive -- --github`（名單與比對規則和目前的模式相同）。

- 需要 `gh` 已登入（由人執行 `gh auth login`）；沒有登入時以錯誤停止。對象是 `gh repo view` 的 repo，可用環境變數 `GH_REPO` 指定。
- 以 `gh api graphql` 讀取**所有** Issue 與 PR（含已關閉），每一層都讀完全部分頁：
  - 標題、描述、留言，PR 的 review 內文與 review comment
  - 以上每一段的**編輯紀錄**（`userContentEdits`；已刪除的版本沒有內容，不掃描）與改名前的標題
- 比對：禁用名稱、email 與目前的模式相同；另外檢查個人路徑（`/Users/<名稱>`、`/home/<名稱>`；規則 `PERSONAL_PATH` 由 `tools/workflow/personal-paths.test.mjs` 與貼出前的檢查 `tools/workflow/check-post-body.mjs` 匯入共用，#124）。GitHub Actions 的執行環境 `/home/runner` 不算個人路徑（#113），`/home/runner2` 等其他名稱與 `/Users/runner` 照常命中。
- 輸出：`<Issue 或 PR #編號> <標題、描述、留言 <網址>、review <網址> 或 review comment <網址>>`，命中編輯紀錄時加上「編輯紀錄第 N 版（時間）」（第 1 版最舊），再接清單第幾項、「有不在放行清單內的 email」或「有個人路徑」；不輸出命中的文字。最後一行列出讀取的 Issue、PR 與文字段數。
- 有任何命中或錯誤時結束碼為 1。遇到 API 速率限制時等待 60 秒後重試，重試 3 次仍受限時停止並說明，以 `gh api rate_limit` 查看重置時間後重新執行。
- 不加進 CI，不修改 GitHub 上的任何內容。

**公開前**由人在本機以 `.sensitive-names.local` 執行一次。命中時由人在 GitHub 網頁處理：修改現在的內容，或在編輯紀錄（「edited」選單）中刪除該版本；再執行到 0，結果（只有數字與位置）貼回 #111。改名前的標題是時間軸上的事件，網頁上無法刪除；命中時由人決定處理方式。

### 單一檔案模式

送出 Issue 或留言前的自我檢查（例如決策中心，`docs/workflow/decision-center.md` 第 5 節）：`npm run check:sensitive -- --file <檔案>`（#136）。

- 檢查一個檔案，不必在 git 中；相對路徑以目前目錄為準（經 `npm run` 執行時是 repo 根目錄）。
- 比對：禁用名稱、email 與目前的模式相同，另外檢查個人路徑（規則與 GitHub 模式相同）。
- 輸出：`<檔案>:<行號>` 接清單第幾項、「有不在放行清單內的 email」或「有個人路徑」，依行號排列，不輸出命中的文字。
- 有任何命中或讀不到檔案時結束碼為 1；`--file` 後面沒有路徑時結束碼為 2。
- 貼出 PR 描述與留言前的檢查是 `tools/workflow/check-post-body.mjs`（另檢查開頭與檔案是否為舊檔，不比對禁用名稱）。

### 禁用名稱清單的設定

清單內容由人設定，agent 不讀取、不建立、不猜測內容。

- **CI**：repo secret `SENSITIVE_NAMES`（Settings → Secrets and variables → Actions），內容與本機清單檔相同的格式，一行一項。只在 `sensitive-names` job 執行腳本的 step 以環境變數傳入。
  - CI 中（`CI=true`）讀不到 secret 或內容沒有任何有效項目時，job 失敗並說明原因，不會默默通過。
  - GitHub 不提供 secret 給 fork 來的 PR，這類 PR 的 `sensitive-names` job 會失敗（ADR 0004）。
- **本機**：repo 根目錄的 `.sensitive-names.local`（已加進 `.gitignore`）。沒有這個檔案時，腳本顯示警告、略過名稱檢查，email 照常檢查。設定了環境變數 `SENSITIVE_NAMES` 時以環境變數為準。

### gitleaks

- 版本與 SHA-256 寫在 `sensitive.yml` 的 `GITLEAKS_VERSION`、`GITLEAKS_SHA256`。升級時依 ADR 0004 重新查證版本、檢查碼與 CVE，同時修改兩者與 ADR。
- 掃描範圍：PR 是 `base..head` 之間新增的 commit，push 到 `main` 是 `before..after`；手動觸發整段歷史模式時是所有 ref（見上方「整段歷史模式」）。不加自訂規則檔，也不加 allowlist。
- 每次執行前，先在 `$RUNNER_TEMP` 產生假的 GitHub token 與 AWS access key，確認 `gitleaks dir` 會擋下（反向驗證）；沒擋下時 job 失敗。假金鑰不寫進 repo。
- 整段 git 歷史的掃描：CI 的手動觸發（見上方）。在本機執行時由人執行（安裝 gitleaks 是人的決定，見 AGENTS.md 第 6 節）：`gitleaks git --redact --exit-code 1`，在 repo 根目錄執行；第一次的結果記錄在 #66。

## Playwright

畫面層的端對端測試（`@playwright/test`，只用 Chromium）。測試在 `e2e/`，不在 Vitest 的範圍內，`npm test` 不會執行；型別檢查包含在 `npm run typecheck`（`e2e/tsconfig.json`）。

- 對 `npm run build` 產生的 `dist/` 執行：`playwright.config.ts` 的 `webServer` 以 `vite preview`（port 4173）提供預覽頁。
- `/api/ask` 一律由測試以 `page.route` 回傳假的 SSE（`e2e/support/fake-ask.ts`），依 `system` 的開頭分辨問答、萃取、比對與評分；不使用真實金鑰，也不啟動 Worker。不認得的請求回錯誤，測試因而失敗。
- 萃取的假回應（`FAKE_ENTITY_NAME`）帶 `unsure`：`review.mode` 是 `seams`（參考情境）時它是接縫、留在待審，`item` 時只記錄，所以「上傳 → 審核者決定」的測試在兩種模式下走同一條路；收錄的按鈕以 `e2e/support/app.ts` 的 `acceptButton()` 取得（`item` 是「核准這份文件的全部」，`seams` 是「我覺得沒問題」）。只在其中一種模式成立的檢查依 `seams` 分支，不以 `test.skip` 略過（參考情境不得略過）。
- 畫面文字一律從選定客戶的 `i18n/` 讀取（`e2e/support/app.ts`），只用預設語言；身分以左側導覽的選單切換。
- 不使用固定的等待時間，只靠 Playwright 的自動等待與會重試的斷言；資料庫是否載入完成，以預設問題的按鈕可以按為準。
- `workers: 1`（每個頁面在瀏覽器內建一個 PGlite）；CI 中失敗時重試 2 次，第一次重試時記錄 trace，失敗時保留截圖。
- `e2e/tsconfig.json` 加入 `vite/client` 的型別，因為測試匯入的 `app/src/evals/oracle.ts` 會連帶檢查使用 `import.meta.glob` 的檔案；沒有 `@types/node`，用到的 `node:fs` 與 `process.env` 在 `e2e/support/node-fs.d.ts` 自行宣告。

### 客戶（#77）

測試不寫死角色、等級、專案或實體類型，對參考情境 `client/` 與 `clients/<名稱>/` 都能執行。

- **選定客戶**：與 build 相同，以 `KK_CLIENT` 選擇（`scripts/client-dir.mjs` 的 `resolveClientDir()`）；`e2e/support/client.ts` 在 Node 端以 `fs` 讀取該客戶的 JSON。build 與測試要用同一個 `KK_CLIENT`。
- **身分**由 `access.json` 推算，都取可見等級 rank 最高者（同分時取較前面的）：能審查的身分（參考情境是 `manager`）、不能審查的身分（`staff`）、能上傳的身分、能上傳也能審查的身分。假萃取的實體類型是 `knowledge-model.json` 的第一個，名稱在 `client.languages` 的每種語言都相同。
- **語意模型不下載**（#175）：`openApp()` 與 `demo.spec.ts` 以 `blockModelDownload()` 擋下 `huggingface.co` 的請求（`e2e/support/app.ts`）。選用語意向量的客戶在頁面上降級到 `keyword-hash`，並顯示降級提示；預設問題與其他測試只靠預設語言的同語言檢索。用到的預設問題是第一個情境的第一題（`presetQuestions[0]`）與第一個角色不是 `access.json` 第一個角色的題目（`access.spec.ts`），這兩題要有預設語言的答案段落；其他預設問題的答案可以只在其他語言（`clients/kestrova-demo/`）。`keyword-hash` 的客戶不會發出這類請求，不受影響。
- **前提不成立時略過**：例如沒有不能審查的身分、資料集中沒有某身分完全看不到的文件，該測試以 `test.skip(條件, 原因)` 略過。`e2e/support/skip-reporter.ts` 在輸出與 CI 的 job summary 列出略過的測試與原因；**參考情境不得有任何略過**，有的話整次執行算失敗（#77 決定 4）。

### 測試內容

| 檔案 | 內容 |
| --- | --- |
| `smoke.spec.ts` | 冒煙（以 `?tools=evals` 打開）：問答附出處、圖譜、時間軸、上傳與待審、評測台能打開並完成基本操作；上傳的可見等級預設為各身分最嚴格的等級，等級較低的身分不在「誰看得到」 |
| `access.spec.ts` | 越權：打開原文後切換身分，原文面板與時間軸不殘留看不到的段落；串流回答中切換身分；待審只給 `canReview` 的身分；沒有 `?tools=evals` 時所有身分都看不到評測台，帶參數時只給 `canReview` 的身分；在評測台切換成沒有 `canReview` 的身分；查不到時，同一身分問「資料沒寫」與「看不到的段落」、選同一個選項（三個選項與略過各一次）時，拒答區塊（含選項與選後的下一步）完全相同，能上傳的身分可以從「到上傳頁」切到上傳頁籤（#192、#377） |
| `interactions.spec.ts` | 互動邊角：上傳寫入中按 Esc；評測執行中離開頁籤再回來顯示「已停止」；深色模式（`emulateMedia`） |
| `review.spec.ts` | 待審頁的只審接縫（ADR 0011，#378 PR 4c，畫板 `S-Review`）：參考情境的 `review.mode` 是 `seams`。上傳只審接縫的試用紀錄（`fixtures/seam-notice.md`），桌機 1440 與手機 390 各一次：林志明（兩個候選）與張雅亭（只差一個字）是「問你」的卡片，跟著林志明的關係只有文字、沒有按鈕，選項至少 44px、14px 一般字重，「都不是，我來說明」是 `textMuted`，說明欄的標題靠左；其餘 3 項在預設收合的「已直接收錄」，展開全部有 3 列與撤回；另走一次選候選、寫說明並確認複述後接縫消失，抽查 3 項、撤回關係時理由必選，撤回後標示「已撤回：〈理由〉」、標題的數字跟著變。沒有橫向捲動，截圖附在報告（`seam-*.png`）；依參考情境的圖譜，其他客戶略過 |
| `review-desktop.spec.ts` | 桌機的待審頁（#345，畫板 `F-Review`、`F-Empty`）：1440×900 時有 h1（28px）、空狀態是虛線框且第一個下一步是 `primary` 按鈕；上傳後文件卡片比 960px 寬、標頭有上傳者的膠囊，萃取結果列至少 56px、`surfaceRaised` 底，「確認」是 `primary`、「退回」是 `border` 外框，「編輯名稱」「出處」是外框按鈕（沒有底線）；只審接縫的客戶（參考情境）改為檢查上傳的項目是「問你」的卡片，「我覺得沒問題」至少 44px、14px 一般字重，「都不是，我來說明」是 `textMuted`；沒有橫向捲動，英文介面也不破版；平板（900px）不套用桌機版面；截圖附在報告（`review-empty-1440px.png`、`review-1440px.png`、`review-en-1440px.png`） |
| `retract.spec.ts` | 撤回（ADR 0007，#209）：核准整份文件（只審接縫時是卡片的「我覺得沒問題」）後按提示的「撤銷」，項目回到待審、圖譜搜尋不到；從圖譜面板「撤回此文件對它的核准」，確認前列出會消失的實體、取消時不撤回，確認後圖譜搜尋不到、項目回到待審；需要同時能上傳與審查的身分 |
| `reports.spec.ts` | 回答錯誤回報（ADR 0007，#209）：沒有 `canReview` 的身分回報回答（預設原因、改原因、填說明），送出後沒有待審頁籤；看得最多的審核者在「回報」分頁看到回報者、原因、說明與回答，引用編號打開原文，附給回報的人的說明（含 HTML 標籤）標示為不是錯誤後顯示處理結果與說明；回報的人在首頁「有更新」以「看處理結果」看到不是錯誤、處理者的角色與說明（以文字顯示），「仍有疑問，再回報一次」展開表單（#286）；拒答的回報預設原因是「資料中有答案，卻拒答了」，只含問題文字、只能標示為不是錯誤，審核者自己回報並處理後，回到問答頁時原本的回答下方顯示處理結果（#286）。「送出的段落中有一段看不到時看不到該回報」由 RLS 測試驗證（每個客戶都只有一個能審核的身分） |
| `layout.spec.ts` | 問答頁的三欄版面（#195）：1280×720 的第一個畫面看得到輸入框、最新一題的回答與右側的原文面板，整頁不捲動；問答往下累積、輸入框位置不變、同一題問兩次送出的內容相同（不帶上一題），切換身分時清除；串流中停用送出與預設問題；手機寬度（390×844）頂端列在對話上方、分頁列在視窗底部、沒有橫向捲動、可以提問並看到原文 |
| `mobile.spec.ts` | 手機的共同結構（#255，`docs/design.md`「手機與平板」）：390×844 時頂端列 60px（客戶名稱、身分徽章、兩個標示）、底部分頁列 72px、不顯示左側導覽；一般員工是首頁、問答、圖譜、時間軸、上傳，主管是首頁、問答、圖譜、上傳、更多（時間軸、待審，`tools=evals` 時加評測台）；底部面板的關閉按鈕、Esc、往下拖曳都會關閉，開啟時焦點在面板內、關閉後回到觸發的元件；展示模式登入後只有展示模式頂端列的分段切換；身分與語言面板的身分單選卡（附 `access.json` 的 `roles[].scope`）、語言的分段切換與「更換邀請碼」，帳號登入時只顯示帳號與角色、按鈕是「登出」；600／601／1024／1025px 的斷點（手機、平板、桌機）；觸控目標至少 44px、沒有橫向捲動 |
| `tablet.spec.ts` | 平板（#255，`docs/design.md`「平板」）：820×1180 時左側導覽列 72px、頁籤 60×56px、`nav` 有 `aria-label`，不顯示左側導覽與手機的分頁列；主管的所有頁籤（含待審與評測台）都在導覽列；身分的頭像打開身分與語言面板，原文（點引用標號）與圖譜的實體從右側滑出（貼齊右緣、全高、最寬 420px／400px），開啟時焦點在面板內，Esc 與關閉按鈕關閉、焦點回到觸發的元件；問答的「這次的問題（N）」（#333）在 3 題後打開滑出面板、選第 3 題後面板關閉、焦點回到按鈕、該題在可見範圍內，截圖附在測試報告；沒有橫向捲動。向右滑的手感與 safe area 由人在實機確認 |
| `entry-touch.spec.ts` | 入口（手機）與觸控目標（#255 PR 4，`docs/design.md`「入口（手機）」）：390×844 與 820×1180 的登入頁一欄、登入卡片在上（有 AI 員工的客戶標語在下，knowledge-crew #222），沒有停用的密碼欄；手機頂端列有語言選單、平板有圖示導覽列；兩種寬度的輸入框與按鈕高 52px、文字連結 44px；頂端列、分頁列、「更多」、平板導覽列與身分與語言面板的按鈕與欄位高至少 44px；沒有橫向捲動。safe area 由人在實機確認 |
| `mobile-qa.spec.ts` | 手機的問答與原文面板（#256，`docs/design.md`「問答（手機）」）：390×844 時依序以預設問題的身分提問，找到檢索到至少 2 段的一題（假的回答引用 prompt 中的每一段，共 M 段；三份資料都找不到時 skip）；點引用標號後原文從底部面板升起（高 74%、貼齊視窗底部），標題是「原文 · 出處 1／M」，原文紙面與螢光的計算後顏色等於 `reading`、`markReading`；上一個、下一個至少 44px，第一個停用；按下一個後標題變成「原文 · 出處 2／M」、第二個標號為選取狀態、螢光換段；按關閉（焦點回到標號）與往下拖都會關閉；「回報有錯」關閉面板並展開該題的回報表單；每一步都沒有橫向捲動 |
| `mobile-entry-design.spec.ts` | 手機的登入與「只用邀請碼」（#355；少字版 knowledge-crew #222，`docs/crew/design/v5/screens/00-signin.html`）：390×844 時登入前沒有分頁列與身分徽章（展示模式也一樣），頂端列是產品名稱、「虛構資料」與語言選單（客戶名稱只給輔助技術，沒有「展示用權限」），登入後（帳號登入、只用邀請碼）照舊；登入卡片在上、有 AI 員工的客戶標語在下；卡片標題 24px、單選卡（身分名稱粗體、展示帳號 mono，選中的卡 `text` 色框），沒有密碼欄、「SIGN IN」、「或」與說明段落；只用邀請碼是「ACCESS」、標題 24px（切換後取得焦點）、mono 的邀請碼欄，「開始使用」與「返回帳號登入」在下方、第一個畫面內；輸入框與按鈕高 52px、文字按鈕 44px；英文介面不破版；沒有橫向捲動，截圖附在測試報告 |
| `mobile-qa-design.spec.ts` | 手機的問答與原文面板對齊設計稿（#354，畫板 `G-Mobile-QA`）：390×844 時以 `support/citing-answer.ts` 找到檢索到至少 2 段的一題（找不到時 skip）；問題是右緣與回答卡片對齊的泡泡（`text` 底、`surface` 字），卡片是 `surface` 底、有「根據 N 段原文回答」、本文 16px、引用標號 `markSoft` 底；輸入列是單行的 `input`、「提問」在框內、底邊貼齊分頁列、Enter 送出後清空，預設問題一行、沒有情境角色的標籤；「這次的問題（N）」與頂部的說明保留；輸入區、「回答提到」與原文面板的按鈕至少 44px；超過 500 字時邊線是 `danger`；原文面板的標題是 `textMuted` 的「原文 · 出處 1／M」、關閉在標題列、未引用的段落是 `textMuted`（Dark 是 `readingText`；只看得到引用段落時略過）、下方按鈕並排且高 48px、Esc 關閉；英文介面不破版；每一步沒有橫向捲動，截圖附在測試報告 |
| `sidebar.spec.ts` | 桌機的左側欄（#330，畫板 `K-Home`）：1440×900 時左側欄寬 220px、頁面項目高 44px、選中項目的背景色與文字色等於 `text`／`surface` token、沒有橫向捲動、「這次的問題」不在左側欄；邀請碼體驗的使用者卡（角色、「看得到：…」）打開身分與語言選單（身分單選卡、語言、「更換邀請碼」，在左側欄旁），Esc 關閉後焦點回到使用者卡；頁面項目與使用者卡都能用 Tab 到達；帳號登入的使用者卡（帳號、角色、「看得到：…」、「登出」），選單只有語言與「登出」；登入頁沒有使用者卡；英文介面左側欄不破版 |
| `role-cards.spec.ts` | 身分與語言的身分卡片（#415）：桌機 1136×747（左側欄使用者卡的選單）、平板 820×1180（右側滑出的面板）、手機 390×844（底部面板），中文與英文（客戶沒有英文時只測預設語言）；每張卡片的文字區塊在圓點右側、頂端與圓點的差距小於名稱的一行高（全域 `label` 是 `flex-wrap: wrap`，卡片覆寫為 `nowrap`），截圖附在報告（`role-cards-<寬度名稱>-<語言>.png`） |
| `qa-desktop.spec.ts` | 桌機的問答頁（#335，畫板 `QA`）：1440×900 時以 `support/citing-answer.ts` 找到檢索到至少 2 段的一題（找不到時 skip）；頁首 h1 28px 與說明、回答卡片最寬 760px、問題是右緣與卡片對齊的泡泡（`text` 底、`surface` 字）、「根據 N 段原文回答」的 N、本文 17px；輸入列是單行的 `input`、「提問」在框內、Enter 送出後清空；超過 500 字時邊線是 `danger`、停用提問；點引用標號後原文欄貼齊右緣與上下緣、寬 360～440px，「原文 · 出處 1」、`¶1`、「這次回答的出處」有 M 列（至少 44px），點第二列換成「出處 2」；✕ 關閉後焦點回到引用標號；英文介面不破版；每一步沒有橫向捲動，截圖附在測試報告 |
| `qa-desktop-states.spec.ts` | 桌機問答頁的狀態（#335 PR 2，畫板 `K-Answer`、`I-States`）：1440×900；拒答在回答卡片內、沒有虛線框，略過提問（#377）後「可以試試」的下一步（上傳以外）是 `surfaceRaised` 底、有小標的卡片，三張以內在同一列；連不到伺服器時錯誤在回答卡片內，有圖示與「問題已保留…」，「重新提問」與訊息左緣對齊；今天用完了的說明條是 `surfaceRaised` 底、在輸入列上方；需要管理者的說明是 `conflictSoft` 底、`conflictText` 字；「回報有錯」高 36px、圓角 8px、`surface` 底；沒有橫向捲動，截圖附在測試報告 |
| `refusal-clarify.spec.ts` | 拒答時先確認要找的是哪一種（#377，`docs/design.md`「先確認要找的是哪一種」）：桌機 1440×900、手機 390×844、平板 820×1180 各走一次「拒答 → 選一項 → 右側的深色泡泡（`text` 底、`background` 字）與一句下一步，焦點移到下一步」與「略過 → 現行的『可以試試』」；提問卡片左側 `mark` 色粗邊、`surface` 底，選項與略過至少 44px 高，手機是膠囊；回答、未附出處的回答與錯誤沒有選項；每一步沒有橫向捲動，截圖附在測試報告 |
| `same-name.spec.ts` | 同名的反問（ADR 0012 決定 1，`docs/qa.md`「同名」，畫板 `S-QA`）：桌機 1440×900、手機 390×844 各走一次「問同名 → 反問（還沒呼叫模型）→ 選一位 → 送出的問題中名稱換成選項、泡泡下方灰字」與「都想知道 → 照原問題送出」；選項至少 44px 高、沒有橫向捲動，截圖附在測試報告。`qa.dialogue` 為 `false` 的客戶走「直接回答」的分支。其他問到同名的測試以 `support/app.ts` 的 `passSameName()` 選「都想知道」 |
| `seam-dialogue.spec.ts` | 說法不同的提問與人的理解（ADR 0012 決定 3–6，`docs/qa.md`「說法不同的提問」，畫板 `S-QA` 的 ③～⑧）：桌機 1440×900、手機 390×844 各走一次（上傳與待審在 1440 寬操作）「主管上傳 `fixtures/seam-conflict.md` → 比對（假回應回一組，假設與證據取自新段落）→ 處理為並存 → 問一題同時引用兩段 → 提問（不顯示證據）→ 選和證據不合的假設 → 另一種讀法先說出證據支持的假設 → 維持原本的想法 → 記錄」；再以不能審查的身分問同一題：作答前原文欄只說明先作答、不透露主管的選擇，選證據支持的假設後補一句證據，回答卡片與原文欄的記錄都有自己的與主管的理解。沒有橫向捲動，截圖附在測試報告。fixture 是中文，只在參考情境執行 |
| `source-confirmation.spec.ts` | 原文面板的來源確認（ADR 0013，#417 PR 3，`docs/design.md`「來源確認」）：1440×900、390×844 各走一次「能審查的身分在標示的出處段落下方按『確認這段』→ 確認紀錄與『撤銷確認』（焦點移過去）→ 撤銷 → 再確認」；不能審查的身分看不到按鈕。截圖附在測試報告 |
| `citation-confirmation.spec.ts` | 回答的引用標號的確認標記（ADR 0013 決定 8，#417 PR 4）：1440×900、390×844 各走一次「確認引用的段落 → 標號有 5px 圓點與『引用 N，這段原文已確認』→ 選取時仍看得到 → 新的回答也有 → 撤銷後消失」。截圖附在測試報告 |
| `source-confirmation-flow.spec.ts` | 來源確認的完整流程（ADR 0013，#417 PR 5）：1440×900、390×844 各走一次（上傳與待審在 1440 寬操作）「主管確認種子文件『青翼專案進度更新』的一段 → 一般員工的回答標號有標記、原文面板看到主管的確認（只有角色與日期，沒有按鈕）→ 主管上傳 `fixtures/seam-conflict.md` 並處理為並存 → 一般員工再問：標記消失，原文面板是『這段原文已確認，但有不同說法』，『看另一種說法』打開新的一段 → 看不到那段的身分（訪客）的回答、標號與原文面板都沒有確認的痕跡」。沒有橫向捲動，截圖附在測試報告。fixture 是中文，只在參考情境執行 |
| `english-layout.spec.ts` | 英文版面（#288，`docs/design.md`「英文版面」）：以能審查的身分切到英文，375px 與 1440px 寬度下首頁、問答、圖譜、時間軸、上傳、待審都沒有橫向捲動，截圖附在測試報告；圖譜節點名稱最多兩行；待審頁分頁列超出時才有右側漸層提示（`has-more`）；客戶沒有英文時略過 |
| `mentions.spec.ts` | 「回答提到」與實體面板（#195）：假的回答寫出所有實體的名稱並引用 prompt 中每一段；點列出的實體後，右側面板顯示名稱、鄰近圖的畫布、關係清單（點了切換中心），「接著問」填進輸入框而不送出，「在圖譜中查看」切到圖譜頁並從該實體開始展開（#199）；以鄰近圖上的位置點一次相連的節點（不重試），面板改以它為中心，在新的面板再點一次；同一題在看得最多的身分與另一個身分下列出的實體不同，且都只列該身分看得到的實體（以 `oracle.ts` 算出） |
| `graph.spec.ts` | 圖譜的逐步展開（#199）：以看得最多的身分點一個節點，只有它與直接相連的節點不變灰；再點相連的節點，路徑累積（「已展開：A → B」）、聚焦集合擴大；點路徑的一段回到該層；「只看它」；「回到全部」後沒有變灰與選取。另一項不捲動：點第一個節點、等畫面移動結束，再點一次相連的節點，確認「已展開」那一列出現後畫布沒有移動、選取的是該節點。節點以 cytoscape 的實例取得位置後以滑鼠點一次，不重試（重試會遮住座標偏移，`support/graph.ts`） |
| `graph-scale.spec.ts` | 大量節點時的圖譜（#254）：E2E 只用客戶自己的資料（#254 決定 4）。每個身分以 oracle 算出看得到的圖，再套用與 app 相同的 `scaleMode()`／`clusterGraph()`：門檻以下畫出看得到的全部節點、沒有層級麵包屑（門檻以上從全覽開始）；清單模式的群組（`h3`）依序等於分群的群組名稱（同名的消歧名稱不比對，「其他」用 `client/i18n/`），每個看得到的實體正好列一次，看不到的實體名稱不成為群組名稱（#247）。門檻以上的三層導覽以單元測試與 `app/tests/fixtures/large-graph.ts` 驗證 |
| `upload-desktop.spec.ts` | 桌機的上傳頁（#344，畫板 `K-Uploads`、`B-Ingest`）：1440×900 時 h1 28px 與分段切換在同一列、內容寬於 960px；少字版（knowledge-crew #222 PR 3）上方沒有提示條，標題、語言、可見等級在同一列，送出的按鈕是「上傳」；貼上含假萃取實體的文字送出後，進度卡「已送出〈標題〉」有四步（目前「等主管審核」是 `primary`，之前是 `success`）；「我的上傳 1」；列是 `surfaceRaised` 底、圓角 12px、日期 12px、審核中的膠囊是 `primary` 字；點一列在右側打開上傳詳情（貼齊右緣），「看原文」的實體有類型色的 3px 底線；英文介面不破版；沒有橫向捲動，截圖附在測試報告 |
| `graph-desktop.spec.ts` | 桌機的圖譜（#336，畫板 `Graph`、`G-Scale`）：1440×900 時畫布至少 720px 高、沒有選取時沒有實體欄、以搜尋選取後實體欄貼齊右緣且是整個高度、相關實體的列至少 52px、點列的右端也從它展開、放大／縮小按鈕改變縮放、沒有橫向捲動；英文介面不破版；截圖附在報告（`graph-1440px.png`、`graph-en-1440px.png`） |
| `evals-desktop.spec.ts` | 桌機的評測台與品質報告（#347，畫板 `F-Evals`、`J-Report`）：1440×900 時有 h1，設定卡片只有「開始評測」，「下載 JSON」「下載品質報告」在頁首右側的同一列（knowledge-crew #222 PR 3），評測前只有開始評測能按；跑完評測後總覽是表格（四項指標）、不留進度格，點一列在下方展開；「下載品質報告」直接用這次的結果產生，HTML 有兩個以上的 `section.page` 與每頁的「第 N／M 頁」；截圖附在報告（`evals-1440px.png`、`quality-report.png`） |
| `timeline-desktop.spec.ts` | 桌機的時間軸（#346，畫板 `F-Timeline`）：1440×900 時有 h1 與範圍（文件數等於畫面上的文件數），日期欄是 `MM-DD`、年份是分組標題，每一列都是卡片、頁面中沒有虛線框（鎖頭框不實作，#247）；篩選是一列，依實體篩選後不相關的卡片 45% 不透明、不移除；卡片預設精簡，展開後才有「打開原文」；沒有橫向捲動，截圖附在報告（`timeline-1440px.png`、`timeline-filtered-1440px.png`）。平板（820px）沒有頁首與展開按鈕，段落照舊直接列出。英文的 1440px 在 `english-layout.spec.ts` |
| `graph-search.spec.ts` | 圖譜的找起點與右側面板（#199）：沒有選取時桌機沒有實體欄（畫布佔滿寬度，#336）；以搜尋框選一個實體開始展開，在面板的關係清單點相連的實體展開第二層，「回到全部」後沒有變灰；一般身分搜尋不到只有能審查的身分看得到的實體，切回能審查的身分後搜得到；「在問答中問」切到問答頁、問句填進輸入框且沒有送出；實體面板有類型徽章，「在問答中問」是主要按鈕、「只看它」是次要按鈕，桌機的出現的文件是 `surfaceRaised` 卡片（#336），片段中出現的實體名稱以 `<mark>` 標出（#240）；類型篩選取消勾選後該類型變灰、搜尋不到；頁首的「找路徑」打開面板（`aria-expanded`），多跳路徑的起點預設為選取的實體、終點以搜尋選擇；手機寬度可以搜尋與展開、沒有橫向捲動。不點畫布 |
| `home.spec.ts` | 首頁（#283）：登入後先到首頁，問候是三種之一且不含身分名稱，常見問題只列目前身分的情境；從首頁提問切到問答頁，問過的問題列在首頁，「再問一次」成為新的一題；「等你處理」只給能審核的身分；「有更新」（#284）：能上傳、不能審核的身分上傳後是審核中，「查看進度」到我的上傳並選取該份，能審核的身分核准後是已核准，「在圖譜中查看」打開核准的實體；桌機 1440×900（#331，畫板 `K-Home`）：一般員工與主管各一張截圖附在報告，卡片兩欄、提問框與「提問」高 52px、卡片的列至少 52px、沒有橫向捲動、可見範圍不在首頁，提問框按 Enter 送出到問答頁，問過的問題顯示相對的提問時間。有 AI 員工的客戶（knowledge-crew #217）：首頁沒有常見問題、從「問知識庫」的輸入框提問，沒有內容的區塊不顯示、不檢查卡片兩欄（見 `crew-home.spec.ts`）。回報已處理的「看處理結果」見 `reports.spec.ts`。其他測試的 `openApp()` 登入後切到問答頁 |
| `home-recheck.spec.ts` | 首頁「以前答不出來，現在可能答得出來了」（#408）：1440×900 與 390×844 各走一次。一般員工從首頁問一題被拒答（本機找不到段落，或假的 `/api/ask` 在核准前回拒答）→ 首頁還不提示 → 主管（桌機寬度）上傳 `fixtures/parking-note.md` 並核准 → 一般員工回首頁看到 A2（一句話、三點時間線、文件標題），問過的問題中同一題只有小標示、沒有「那時候」與「知道了」（#413），沒有橫向捲動，截圖附在報告 → A2 的「再問一次」得到回答，之後不再提示；另一題按頂端的「知道了」，頂端與小標示一起消失，回到首頁也不再提示 |
| `mobile-timeline-uploads.spec.ts` | 手機的時間軸與上傳（#358，畫板 `G-Mobile-Pages`、`K-Mobile`）：390×844 時時間軸有 h1 與文件數、日期是 MM-DD（年份是分組標題）、卡片預設沒有段落清單與「打開原文」，展開按鈕至少 44px、展開後才有；上傳頁有 h1 與分段切換、頁面不包卡片、提示是 `surfaceRaised` 底的說明列（不是外框）、確認視窗只有五段進度列（沒有四步進度與萃取的進度條）；我的上傳每份一列、狀態膠囊，點一列打開底部面板，內容是摘要句與萃取結果；「更多」在 0 時沒有徽章；沒有橫向捲動、觸控目標至少 44px，截圖附在報告 |
| `home-mobile.spec.ts` | 手機的首頁（#356，畫板 `K-Mobile`）：390×844 時一般員工與主管各一張截圖附在報告；提問框是單行的 `input`、「提問」在框內、常見問題在下方，提問框與常見問題的左緣和「最近新增的文件」標題相同（左右留白 16px），不顯示可見範圍；主管有兩張數字卡與在提問框上方的「開始審核」（沒有待審時是空狀態），一般員工有「有更新」；首頁的按鈕至少 44px、沒有橫向捲動；Enter 送出到問答頁，回到首頁後問過的問題整行是「再問一次」；英文介面不破版（截圖附在報告）；有 AI 員工的客戶（#217）以「問知識庫」的標題對齊，沒有最近新增的文件，「等你處理」「有更新」有內容時才顯示 |
| `presentation.spec.ts` | 客戶展示模式（#129，`/?mode=presentation`）：每個身分都只有問答與圖譜兩個頁籤（同時帶 `?tools=evals` 也一樣）；問答附出處並打開原文、圖譜畫出畫布；1920×1080 時照畫板 `H-QA`、`H-Graph`（#349：問題泡泡是 `text` 底、劇本有編號、原文是浮動卡片且 Esc 關閉後焦點回到引用標號、圖譜沒有搜尋框與找路徑、右側卡片的關聯列、`/` 不作用、沒有橫向捲動，截圖附在報告） |
| `compare.spec.ts` | 展示模式的身分對照（#261，需要 `VITE_DEMO_COMPARE=1` 的 build，見下方「本機執行」）：頂端列的按鈕開關對照，沒有題目時是說明；對照打開時點劇本中只有一個身分看得到答案段落的題目（以 `oracle.ts` 算出；沒有時略過），每個身分一欄、依 `access.json` 的順序，只有目前身分的欄是 `is-current`；假的 `/api/ask` 只在送出的段落含答案段落時回答（比對答案段落中第一段其他段落都不含的 20 字，不用開頭：開頭可能與看得到的段落相同；另有不需要瀏覽器與開關的測試確認比對文字只出現在一個答案段落），所以看得到的身分的欄有引用，其他欄是一般的拒答與「先確認要找的是哪一種」的提問（#377），每一欄都不出現該身分看不到的段落；`C` 打開與關閉、`Esc` 關閉，焦點在輸入框時 `C` 是文字；1920×1080 時照畫板 `H-QA`（#349：題目泡泡、欄內的回答不是卡片、各欄等高、對照時沒有輸入區、沒有橫向捲動，截圖附在報告）；減少動態效果時欄的動畫時間是 0 |
| `demo.spec.ts` | 線上 demo 的設定（#100，只在 `VITE_ONLINE_DEMO=1` 的 build 執行，見下方「線上 demo」）：公開試用碼預先填入並以它提問、問答與上傳頁的提醒、評測台隱藏（帶 `?tools=evals` 也一樣）而待審保留、上傳後萃取的實體出現在待審；以 `VITE_DEMO_COMPARE=1` build 時，展示模式也沒有身分對照（#261） |
| `crew-only.spec.ts` | 只展示 AI 員工的設定（#84，只在 `VITE_CREW_ONLY=1` 的 build 執行，見下方「只展示 AI 員工」）：登入頁不要求邀請碼、「直接體驗」以主管進入首頁的今天的工作（#96；側欄有待驗收件數，手機點一列到「工作」）、導覽是首頁、問答、圖譜、時間軸、上傳、待審、AI 員工（#91、#207；訪客沒有待審，手機的時間軸、上傳與待審在「更多」；帶 `?tools=evals`、`?mode=presentation` 也一樣）、四個子頁都能開啟（#191；#100：沒有「今天」）、問答的示意版（#207：頁首的說明、點預設問題出現有引用的回答並打開原文、切到訪客變成拒答、自由輸入不送出、首頁的常見問題切到問答；#217：首頁的問知識庫下方是常見問題與「示意版只回答預設問題。」，首頁的自由輸入也不送出，沒有最近新增的文件）、上傳與待審的示意版（#207 PR 2：「用範例文件試試」從上傳走到待審，選了林志明的候選後接縫消失、圖譜出現直接收錄的人；其他文件只顯示「只對範例文件」、不進待審）、待審能開、圖譜沒有「在問答中問」、三個頁在桌機 1280 與手機 390 能開且不破版、切換身分後內容改變、帳號登入不要求邀請碼；整個流程沒有任何 `/api/*` 請求 |
| `crew-a11y.spec.ts` | crew 畫面的 axe 可近用性檢查（knowledge-crew #155，只在 `VITE_CREW_ONLY=1` 的 build 執行，`@axe-core/playwright`）：標籤 `wcag2a`、`wcag2aa`、`wcag21a`、`wcag21aa`、`wcag22aa`，違規數要是 0，失敗時列出規則 id 與節點選擇器；範圍是登入面板、首頁的主標題與「今天的工作」、AI 員工 4 個子頁（#191：「工作」的看板與清單、「紀錄」的事件與統計各掃一次；清單打開一筆，退回對話框打開（選「做錯了」）與關閉各掃一次，#195；已通過的 k12 與打開的補記錯誤對話框各掃一次、已補記錯誤的 k01（從「紀錄」點進去）掃一次，#164、#197；k17 的「抽查：這次全部看」、k13 按下「逐條標記」與「這次全部看」後各掃一次，#166、#195）的 `.crew-page` 之內，以及問答（#207：還沒提問與預錄的回答出現後各一次，`.qa-center`）、上傳（#207 PR 2：還沒選文件與範例文件萃取完成後的確認視窗各一次）與待審（`.review-page`，範例文件的接縫），每次掃描前等進場動畫播完，不含側欄、頁首與底部分頁列；桌機 1280×800 與手機 390×844 各一個 test 依序走完，每次掃描的違規數與時間印在 log |
| `crew-home.spec.ts` | 首頁的 crew 區塊（#96、#217，只在有 `crew/demo.json` 的客戶執行）：桌機 1280 與手機 390 時主管看到頁首的一行與導覽按鈕、今天的工作 5 件（順序與工作清單相同、只有第一列是「驗收」、「全部 N 件」）、等你決定兩列到員工頁、最近的變化 3 則（與鈴鐺面板是同樣的事，首頁是不附原因的短句）、第一個畫面 `main` 裡可見的文字 280 字內（1280×900、zh-TW；不含空白與只給輔助技術的文字，畫面上的「AI」標記算；算到的文字附在報告 `words-home.txt`）、拿掉的元素不存在、兩欄下方的問知識庫（沒有常見問題，提問到問答頁）、knowledge-kit 的區塊沒有內容時不顯示（問過問題後在問知識庫下方）、沒有最近新增的文件，側欄與手機分頁列有 AI 員工的待驗收件數；一般員工沒有「驗收」、等你決定與件數；訪客不顯示；不破版 |
| `crew-sections.spec.ts` | AI 員工的 4 個子頁（#191，只在有 `crew/demo.json` 的客戶執行）：桌機 1280 與手機 390 時工作的「清單｜看板」切換（`aria-pressed`、焦點留在按鈕上、點看板的工作切回清單並選取）、員工頁的審查方式（同意與收回）、紀錄的「事件｜統計」與統計表的「做錯了」到篩選後的事件（員工＋退回）、首頁「等你決定」與驗收面板的「看審查方式的紀錄」到員工頁並捲到、聚焦該員工卡（#205） |
| `crew-correction.spec.ts` | 補記錯誤的畫面（#164，crew ADR 0008，只在有 `crew/demo.json` 的客戶執行）：已更正的 k01-2 從「紀錄」事件「補記錯誤」的那一列連到驗收面板，面板是經過的三列（#197，最後一列是補記錯誤與「錯在沒標記的地方・算一次做錯了・不能撤回」）、沒有按鈕，原文面板的來歷多一行補記錯誤；桌機 1280 與手機 390 各走一次「k12 打開補記錯誤對話框（焦點在文字框，取消後回到按鈕；沒寫就送出時顯示錯誤）→ 勾選錯在沒標記的地方並送出 → 面板換成經過、焦點在新一列、沒有審查方式徽章 → 原文面板 → 紀錄最新兩筆是補記錯誤後自動改回與補記錯誤（不列備註） → 員工卡 Linden 改回全部看、那一格中空、有圖例」；沒有橫向捲動，截圖附在測試報告（`correction-*.png`） |
| `crew-spot-check.spec.ts` | 抽查的畫面（#166，crew ADR 0008 第 7～11 點，只在有 `crew/demo.json` 的客戶執行）：桌機 1280 與手機 390 各跑一次。k17 在清單有「抽查」標籤，面板是虛線框徽章「抽查：這次全部看」＋「?」（第 5 件；#195 起標題列沒有關閉或收起的按鈕、內容逐項列出）；k13 以鍵盤按「只看標記處｜這次全部看」的「這次全部看」後展開全部、再按「只看標記處」回到原本，換一件後回到預設，紀錄沒有新增事件；員工卡 Rowan、Juniper 的抽查格（primary 外框、圓點的名稱寫出「抽查」），Linden 沒有，抽查次數的說明不存在（#205）；統計表的抽查欄；對 k17 按「通過」後 Linden 出現抽查格。沒有橫向捲動，截圖附在測試報告（`spot-*.png`） |
| `crew-miss-stats.spec.ts` | 「錯在沒標記的地方」與補記錯誤的統計（#168，crew ADR 0008 第 14、15 點，只在有 `crew/demo.json` 的客戶執行）：桌機 1280 與手機 390 各跑一次。員工頁 Rowan 的 g01 的「?」有「被標沒做到 1 次」；員工卡的次數說明（`missSummary`）不存在（#205）；紀錄統計表的「補記錯誤」欄（0、1、0、0）與欄名旁「?」裡的「其中錯在沒標記的地方 2 次」（#210，「?」只在桌機檢查）。k13 對守則選「沒做到」後退回（做錯了、勾「錯在沒標記的地方」），員工頁 g05 與統計各加 1；k12 補記錯誤後，統計的補記錯誤是 2，點了切到事件「補記錯誤」，「審查方式改變」最新一筆是補記錯誤後自動改回。沒有橫向捲動，截圖附在測試報告（`miss-*.png`） |
| `crew-ledger.spec.ts` | 「紀錄」（#210，v5 的 15-records.html，只在有 `crew/demo.json` 的客戶執行）：工具列一行（「看統計｜看事件」、員工選單、事件選單，標籤只給輔助技術）；事件表四欄、各種事件的寫法（交件・抽查、退回・原因、做錯了整段 danger 粗體、改為只看標記處・你、自動改回全部看、提了守則、補記錯誤）、灰底列、員工與事件篩選、「更早的紀錄」；統計表七欄與 demo 的數字、只看標記處是 success 粗體、數字右對齊等寬、「?」的定義、做錯了／抽查／補記錯誤的連結切回事件並篩選（0 不是連結）、員工選單也篩統計；staff 兩列、guest 空狀態；手機 390 兩個表都改成堆疊、頁面不橫向捲動；拿掉的說明句、欄與「目前的篩選」不存在 |
| `crew-review-words.spec.ts` | 驗收面板的字數（#195，只在有 `crew/demo.json` 的客戶執行）：桌機 1280×900 時全部看（s14）、抽查（k17）、只看標記處（k13），以及已通過（j15）、已補記錯誤（k01，#197）第一個畫面的面板文字 200 字內；只算視窗內顯示中的文字（不含交件區、收起的「?」與「詳細」、只給輔助技術的文字），中文以不含空白的字元數、英文以字數計，算到的文字附在測試報告（`words-*.txt`）；算法在 `e2e/support/crew.ts` 的 `firstScreenText()`，與首頁的字數（`crew-home.spec.ts`）共用 |
| `crew-review-done.spec.ts` | 已驗收的工作（#197，設計規格 v5 的 13d、13e，只在有 `crew/demo.json` 的客戶執行）：桌機 1280 與手機 390 各一次。j15：「已通過」徽章、沒有審查方式徽章與兩格、結論與決定列，一行說明「{日期} 通過・當時抽查」，當時的請你確認與系統檢查，有「通過後發現錯誤？」、沒有經過；k01（從「紀錄」點進去）：經過三列依時間排列、沒有「通過後發現錯誤？」、交件是「知識庫條目通過的版本」；j15 補記錯誤（對話框的欄位、後果與墨色按鈕）→ 面板換成經過、焦點在新一列 → 員工頁 Juniper × 程式修改是全部看；一般員工（不能驗收）打開已通過的工作時沒有「通過後發現錯誤？」；截圖附在測試報告（`review-done-*.png`） |
| `crew-smoke.spec.ts` | crew 的冒煙、權限與手機（#53，只在有 `crew/demo.json` 的客戶執行）：員工、交辦、工作、審查方式與紀錄都能進入並列出內容；staff 沒有寫入按鈕、guest 看到空狀態；手機從「更多」進入後在「工作」選一件，面板標題在畫面上 |
| `crew-flow.spec.ts` | crew 的門檻流程（#53）：交辦 → 模擬交件 → 退回（做錯了）→ 員工卡的審查方式改回全部看 → 紀錄記下四筆；對照：退回選「我想要不一樣的做法」時審查方式不變、改為只看標記處後再改回全部看 |
| `crew-assign.spec.ts` | 「交辦」少字版（#209，v5 的 12-assign.html）：缺欄位時的錯誤摘要與焦點、交辦成功後出現在最近交辦、模擬交件、待驗收的列打開驗收面板、「全部」到紀錄；最近交辦的列不顯示日期、來源、編號與工作類型；手機 390 不破版 |
| `crew-due.spec.ts` | 到期日與優先順序（#133）：交辦表單的「選填」可以填到期日與優先，「工作」顯示相對期限（逾期 N 天、明天到期、N 天後到期，demo 的今天固定）與「高」優先；1280 與 390 都不橫向捲動 |
| `crew-works-list.spec.ts` | 「工作」的清單（#202，v5 的 13-works.html）：標題列「待驗收」＋件數＋「清單｜看板」，每列是標題、AI 員工與最多兩個狀態，有問題的排在前面，沒有「最近驗收過」，底部連到「紀錄」 |
| `crew-overview.spec.ts` | 「工作」的看板（#134 的「總覽」，#202 起照 v5 的 10-board.html）：一行篩選列（清單｜看板、專案、只看需要注意的、專案進度）、四欄的標題與件數上限、「另 N 件」與「全部」的去處、點工作到清單（還沒交件到「交辦」）、員工只看自己專案、訪客是空狀態；390 時改成依狀態切換的一欄 |
| `crew-review.spec.ts` | 驗收面板（#72、#195 的少字版）：結論、請你確認的標記與點選、系統檢查的標籤、決定列與「為什麼退回？」（選項下寫後果）、只看標記處的「這次全部看」、焦點；四種交件（回信、貼文、知識庫條目、程式修改）各自的畫面；手機 390 不破版 |
| `crew-feedback.spec.ts` | 「請你確認」「系統檢查」兩區（#195）與逐條回饋（#168）：k13 按「逐條標記」後對標記處選「有問題」、守則選「沒做到」（鍵盤操作）後退回，重新打開那一輪看到唯讀標籤；桌機 1280 與手機 390 各跑一次，截圖附在測試報告（`feedback-*.png`） |
| `crew-employees.spec.ts` | 「員工」的員工卡（#83；#205 照 v5 的 11-employees.html）：頁首一句說明與圖例一行＋「?」、有事等你決定的卡排前面並加 `primary` 框、審查方式兩格、最近 10 次的圓點、一句目前狀態＋按鈕＋「?」、守則的三種樣子、每張卡 80 字內；只能查看的身分沒有按鈕；手機 390 不破版 |
| `crew-trust.spec.ts` | 審查方式（#75；#191 起在員工卡內）：四位員工 demo 開始時的狀態（抽查時做錯了自動改回全部看、改為只看標記處與改回全部看、建議的依據在「?」裡）、staff 看到的文字，與手機 390 不破版；統計表在 `crew-ledger.spec.ts` |
| `crew-guidelines.spec.ts` | 守則（#145，ADR 0007）：首頁的等你決定 → 員工頁採用 → 子導覽的數字改變 → 紀錄的「採用守則」；退回時記成守則；收回；staff 只看得到內容。1280 與 390 各跑一次主要流程 |
| `crew-guideline-documents.spec.ts` | 守則收進知識庫（#149，ADR 0007 決定 7）：員工頁採用 g02 → 知識庫出現這份文件 → 原文面板的「這條守則的來歷」→「到員工頁」捲到 Rowan；已收回的 g04 的文件標出已收回。1280 與 390 各跑一次 |
| `crew-provenance.spec.ts` | 驗收面板的「照守則：…」與原文面板的來歷（#147，ADR 0007 決定 5、8）：s14 的守則列與「?」、等採用的提示到員工頁；驗收 k13 後打開原文看到來歷與「看這次驗收」。1280 與 390 各跑一次 |
| `crew-flowback.spec.ts` | 知識庫條目收進知識庫（#92）：主管驗收 k13 →「已收進知識庫」→ 圖譜出現負責部門 → 原文的來歷（Linden 整理）→ 回到「工作」的 k13；問答的出處同樣看得到來歷；一般員工看不到收進的文件 |
| `crew-mobile.spec.ts` | AI 員工的手機版（#103）：子頁是可橫向滑動的按鈕列（數字只給能驗收的身分），手機先看清單、點一件只顯示面板；驗收的決定列固定在底部分頁列之上、不蓋住最後一段，退回原因可以選擇；桌機的子導覽仍是頁籤 |
| `crew-shell.spec.ts` | 外框（#182，設計規格 v4 第 4 節、ADR 0009 第四節）：桌機 1280 的 232px 側欄、900 寬的 72px 圖示側欄、手機 390 的頂端列與底部分頁列（有 AI 員工時第 4 格是 AI 員工）；「最近的變化」的鈴鐺（不顯示數字）在三種寬度打開面板、Esc 關閉後焦點回到鈴鐺；沒有 AI 員工的客戶沒有鈴鐺 |
| `crew-tour.spec.ts` | 第一次來的導覽（#122、#217、#220）：首頁頁首的「第一次來？看導覽」，5 步（今天的工作、驗收、退回、審查方式、收進知識庫）都切到對應的畫面並標出區塊；鍵盤與 Esc；導覽結束後入口不再顯示；不自動彈出；桌機 1280 與手機 390 |
| `page-header.spec.ts` | 頁首與分頁元件（#179，設計規格 v4 第 4 節）：AI 員工的每個子頁、待審、上傳、首頁、問答、圖譜、時間軸、評測台在桌機 1280 與手機 390 都剛好一個 h1，切換畫面後焦點在 h1；AI 員工子頁上方小字「AI 員工」 |
| `less-text-pages.spec.ts` | 少字版的 knowledge-kit 畫面（knowledge-crew #222 PR 2、PR 3，v5 的 02-qa.html～07-evals.html）：問答的預設問題在輸入框上方、沒有空狀態卡；圖譜的工具列（類型膠囊、「至少幾條關係」「改用清單」）；時間軸的卡片只有標題、專案與「原文 N 段」，有 AI 員工時守則的文件有書籤、補記錯誤的文件有徽章；上傳的步驟三格；待審有 AI 員工時清單下方一行；評測台的副標題與頁首的下載。桌機 1280 與手機 390 的截圖附在測試報告 |
| `sign-in.spec.ts` | 登入頁的兩條路（#287）：沒有身分選單；帳號登入身分固定、不能切換；邀請碼與展示模式進入後可以切換 |
| `qa-errors.spec.ts` | 問答的錯誤與額度（#280）：依使用者可以做什麼，出現在不同的位置（`/api/ask` 的假回應回錯誤） |
| `request-uploader.spec.ts` | 請上傳者確認（ADR 0011 決定 6，#378 PR 5b）：主管在接縫選「我不確定，請上傳者確認」→ 一般員工在首頁作答 → 主管的卡片附上回答；依參考情境的圖譜，其他客戶略過；截圖附在測試報告（`request-*.png`） |
| `motion.spec.ts` | 動態（#227、#246）：原文的螢光在動畫結束時留著；邀請碼錯誤時保留已輸入的碼、說明展開到完整高度（減少動態效果時直接到位） |
| `mobile-pages.spec.ts` | 手機的時間軸、上傳、待審、評測台與更多（#282）：375×812 沒有橫向捲動、新增的可點元件至少 44px |
| `mobile-qa-layout.spec.ts` | 手機的問答版面（#256 PR 2）：390×844 時預設問題一行、輸入框固定在分頁列上方、引用標號的觸控範圍 44px、「這次的問題（N）」的底部面板 |
| `graph-keyboard.spec.ts` | 圖譜的鍵盤操作與報讀（#289）：Tab 進入、方向鍵移動、Enter 前往、Backspace、?、/、報讀區的文字；減少動態效果時平移直接到位；「圖譜｜清單」的清單模式 |
| `graph-mobile.spec.ts` | 手機的圖譜（#257）：390×844 時圖譜佔滿頂端列與分頁列之間；搜尋、「篩選與找路徑」的底部面板、「圖譜｜清單」；實體面板的高度、選取節點的位置與內容 |
| `mobile-graph-design.spec.ts` | 手機的圖譜與實體面板對齊設計稿（#357）：搜尋框＋篩選圖示、「圖譜｜清單」、畫布填滿到分頁列上方、實體面板的排列；觸控目標至少 44px；截圖附在測試報告 |

- **看不到的段落**以 `app/src/evals/oracle.ts` 的 `expectedVisible()` 從選定客戶的 `data/` 算出（`e2e/support/dataset.ts`），不以畫面或資料庫的結果為準；畫面文字以每段開頭 20 個字元比對（空白先合併）。切換前先確認畫面上確實有看不到的段落，比對本身才有效。
- **串流中的回答**：`route.fulfill` 一次送出整個 body，做不出串流到一半的狀態，所以 `holdAskStream()` 在頁面內替換 `fetch`，由測試以 `pushAskStream()` 逐段送出。
- **上傳寫入中按 Esc**：PGlite 在主執行緒執行，寫入期間瀏覽器不處理按鍵，也無法從外部看到「上傳中」的狀態（放慢 CPU 或上傳 400 段的文字都試過，仍看不到）。所以測試在按下上傳後立刻按 Esc，確認寫入不中斷、時間軸只有一份上傳的文件，完成後 Esc 可以關閉視窗。

### 本機執行

第一次執行前先安裝 Chromium（macOS 不加 `--with-deps`），之後 build 再執行測試（`npm run test:e2e` 即 `npx playwright test`）：

```bash
npx playwright install chromium
VITE_DEMO_COMPARE=1 npm run build
VITE_DEMO_COMPARE=1 npm run test:e2e
```

`VITE_DEMO_COMPARE=1` 開啟展示模式的身分對照（#261，營運開關，預設關閉）：`compare.spec.ts` 的畫面測試只在 build 與測試都帶這個變數時執行，沒有時略過（參考情境不得略過，整次執行算失敗）。已有在 port 4173 執行中的預覽頁時直接使用（CI 中一律自己啟動）。修改 `app/` 或 `client/` 後要重新 `npm run build`。對客戶執行時，build 與測試都加上同一個 `KK_CLIENT=<名稱>`（由人執行）。

### 線上 demo

`playwright.config.ts` 依 `VITE_ONLINE_DEMO` 決定範圍：`1` 時只執行 `demo.spec.ts`，其他情況不執行它（一般 build 沒有 demo 的畫面，demo build 沒有評測台）。build 與測試要用同一組環境變數，`VITE_PUBLIC_ACCESS_CODE` 用任意虛構字串（沒有設定時 `demo.spec.ts` 直接失敗）：

```bash
VITE_ONLINE_DEMO=1 VITE_PUBLIC_ACCESS_CODE=e2e-public-code VITE_DEMO_COMPARE=1 npm run build
VITE_ONLINE_DEMO=1 VITE_PUBLIC_ACCESS_CODE=e2e-public-code VITE_DEMO_COMPARE=1 npm run test:e2e
```

測試後要跑一般的 e2e 時，先不帶 `VITE_ONLINE_DEMO` 與 `VITE_PUBLIC_ACCESS_CODE` 重新 `npm run build`。只用參考情境 `client/`（線上 demo 不放客戶）。

### 只展示 AI 員工

`VITE_CREW_ONLY=1` 時只執行 `crew-only.spec.ts` 與 `crew-a11y.spec.ts`，其他情況不執行它們（優先於 `VITE_ONLINE_DEMO`；部署方式見 [docs/deploy.md](deploy.md)「只展示 AI 員工的線上 demo」）。build 與測試用同一個變數，只用參考情境 `client/`：

```bash
VITE_CREW_ONLY=1 npm run build
VITE_CREW_ONLY=1 npm run test:e2e
```

測試以 `page.route` 讓 `/api/*` 一被呼叫就失敗，並記錄所有 `/api/` 請求，每個測試結束時要是空的。測試後要跑一般的 e2e 時，先不帶 `VITE_CREW_ONLY` 重新 `npm run build`。

### CI

`.github/workflows/e2e.yml` 在每個 PR（目標 `main`）與 push 到 `main` 時執行（ADR 0010，取代 ADR 0004 的「只在 push 到 `main` 後執行」）；不列為分支保護的必要檢查。PR 的 E2E 結果就是審查時的判準：runner 不在本機啟動瀏覽器，PR 描述的「驗證」寫「E2E 以 PR 上的 `E2E` 結果為準」。要對其他分支執行時，用 `workflow_dispatch`：Actions → E2E → Run workflow，或 `gh workflow run e2e.yml --ref <分支>`。

- `concurrency`：同一個 PR 推新的 commit 時取消舊的執行；push 到 `main` 與手動執行每次各自一個群組（`run_id`），不會被取消。
- 觸發是 `pull_request`（不是 `pull_request_target`），fork 來的 PR 也只以唯讀的 token 執行，拿不到 secret；workflow 本來就不用 secret，所以 fork 的 PR 也能照常執行。

- `list` job 列出參考情境（`""`）與 `clients/` 底下的客戶（`scripts/check-clients.mjs` 的 `listClients()`），`playwright` job 以 matrix 對每一個各執行一格（`KK_CLIENT` 設為該名稱，build 後執行測試；`fail-fast: false`）。job 名稱是 `playwright (<客戶>)`，例如 `playwright (kestrova-demo)`。
- **參考情境分組執行**（#215）：參考情境的測試最多，單一 worker 約 35 分鐘，所以用 Playwright 的 `--shard` 分成 2 組平行執行，job 名稱是 `playwright (client 1/2)`、`playwright (client 2/2)`；每一組各自 build、各自 `timeout-minutes: 45`，`workers: 1` 不變。`skip-reporter` 在每一組照常執行，任一組有略過就失敗。客戶與 `demo`、`crew-only` 不分組。
  - **調整組數**：改 `e2e.yml` 的 `list` job 的環境變數 `CLIENT_SHARDS`（1 以上的整數；1 表示不分組，job 名稱回到 `playwright (client)`、artifact 回到 `playwright-client` 與 `playwright-report-client`）。`list` job 依它產生 matrix，其他地方不用改。
  - 本機重現 CI 的某一組：build 後執行 `npx playwright test --shard=1/2`（各組加起來就是完整的參考情境）。`playwright` 與 `demo` 兩個 job 都設 `VITE_DEMO_COMPARE=1`（#261）：一般 build 執行 `compare.spec.ts`，線上 demo 的 build 確認身分對照仍然關閉。
- `demo` job 以線上 demo 的設定（`VITE_ONLINE_DEMO=1`、虛構的 `VITE_PUBLIC_ACCESS_CODE`）build 參考情境，執行 `demo.spec.ts`；失敗時的 artifact 是 `playwright-online-demo`，成功時是 `playwright-report-online-demo`。
- `crew-only` job 以 `VITE_CREW_ONLY=1` build 參考情境，以 `npx wrangler deploy -c wrangler.crew-demo.jsonc --dry-run` 確認設定檔有效（不需登入、不上傳），再執行 `crew-only.spec.ts` 與 `crew-a11y.spec.ts`；失敗時的 artifact 是 `playwright-crew-only`，成功時是 `playwright-report-crew-only`。
- 權限只有 `contents: read`，不使用任何 secret。
- PR 上失敗時：程式造成的失敗由決策中心貼修正要求；GitHub 端異常造成的失敗由決策中心重跑（[decision-center.md](workflow/decision-center.md) 第 4 節）。main 上失敗時由決策中心另開修正 Issue（workflow 不會自動開 Issue）。

### 查看 artifact

成功時 workflow 上傳名為 `playwright-report-<客戶>` 的 artifact（參考情境每一組各一個，例如 `playwright-report-client-1of2`、`playwright-report-client-2of2`；內容是 `playwright-report/`，保留 7 天）。附截圖的測試（例如 `english-layout.spec.ts`）不論成敗都能在 PR 上下載報告，以 `npx playwright show-report playwright-report` 查看截圖。

失敗時 workflow 上傳名為 `playwright-<客戶>` 的 artifact（參考情境每一組各一個，例如 `playwright-client-1of2`；內容是 `test-results/` 與 `playwright-report/`，保留 14 天）：

1. 在 Actions 的該次執行頁面最下方的 Artifacts 下載 `playwright-<客戶>`，解壓縮。
2. trace：`npx playwright show-trace test-results/<測試>/trace.zip`（逐步的畫面、網路與主控台紀錄）。
3. 報告：`npx playwright show-report playwright-report`；失敗的截圖也在 `test-results/<測試>/` 中。

### README 的截圖

`README.md` 與 `README.zh-TW.md` 的截圖（`docs/images/<名稱>-<語言>.png`）由 `e2e/readme-shots.spec.ts` 產生（#369）。它不是測試，預設不執行：`KK_README_SHOTS=1` 時 `playwright.config.ts` 只執行這個檔案，其他時候（含 CI 的一般執行）排除它。

- 內容：參考情境（`client/`）、主管身分，介面語言（`client.json` 的 `languages`）各一套。桌機 1440×900 是首頁、問答（打開原文）、圖譜（選取關聯最多的實體）、時間軸、我的上傳（打開詳情）、待審、評測台（`?tools=evals`，跑完題庫後展開一題）、品質報告與展示模式（`?mode=presentation`）；手機 390×844 是首頁、問答與圖譜。
- 不需要 API 金鑰、不呼叫模型：`/api/ask` 是 `routeFakeAsk` 的假回應，問答的回答改為引用 prompt 中與介面同語言的前兩段原文，讓回答與出處對得上。
- 只出現虛構資料：以邀請碼登入，截圖中沒有登入頁、邀請碼與帳號；Light 模式（`colorScheme: "light"`）、減少動態效果。

重新產生：

- **CI**（建議）：手動執行 E2E（`gh workflow run e2e.yml --ref <分支>`，或 Actions → E2E → Run workflow）時，參考情境的第 1 組（`playwright (client 1/2)`，不分組時是 `playwright (client)`）在一般的測試之後產生截圖，只產生一次，上傳為 `readme-shots` artifact（保留 7 天）。下載後覆蓋 `docs/images/`，確認畫面再 commit：

  ```bash
  gh run download <run-id> --name readme-shots --dir docs/images
  ```

- **本機**：

  ```bash
  npm run build
  KK_README_SHOTS=1 npx playwright test
  ```

畫面改版、或 README 的段落改變時重新產生；新增或刪除截圖時，兩份 README 一起改。

### AI 員工的 README 截圖

knowledge-crew 的 `README.md`「AI 員工」一節的截圖（`docs/crew/images/<名稱>.png`）由 `e2e/crew-readme-shots.spec.ts` 產生（#106）。它不是測試，預設不執行：`KC_README_SHOTS=1` 時 `playwright.config.ts` 只執行這個檔案，其他時候排除它。CI 不產生這組截圖。

- 內容：參考情境（`client/`）的虛構資料、預設語言、主管身分（#226 起照設計規格 v5 的畫面）：

  | 檔名 | 畫面 |
  | --- | --- |
  | `home.png` | 首頁（桌機 1440×900） |
  | `works.png` | 「工作」的清單＋驗收面板（s14，Rowan 的回信） |
  | `spot-check.png` | k17 的抽查（「抽查：這次全部看」） |
  | `correction.png` | k01 的補記錯誤（經過的三列） |
  | `employees.png` | 員工頁 Rowan 的卡（審查方式、最近 10 次與守則；只截卡片） |
  | `records.png` | 「紀錄」的統計 |
  | `provenance.png` | 守則文件的原文面板的來歷（只截原文面板） |
  | `mobile-home.png` | 手機 390×844 的首頁 |
  | `mobile-review.png` | 手機 390×844 的驗收面板（s14，決定列固定在底部） |
- 不需要 API 金鑰、不呼叫模型：`/api/ask` 是 `openApp()` 的假回應。
- 只出現虛構資料：以邀請碼登入後才截圖，截圖中沒有登入頁與邀請碼；Light 模式（`colorScheme: "light"`）、減少動態效果。

重新產生（本機）：

```bash
npm run build
KC_README_SHOTS=1 npx playwright test
```

AI 員工的畫面改版、或 README 的「AI 員工」一節改變時重新產生，確認畫面再 commit。`README.zh-TW.md` 是 knowledge-kit 的檔案，不放這組截圖。
