# 線上 demo 的部署

以參考情境 `client/` 運作、不用安裝就能試用的線上 demo（#100，RFC 0002 提案 5）。決策與取捨見 [ADR 0005](adr/0005-online-demo.md)。

> **knowledge-crew**：本 repo 目前只部署只展示 AI 員工的版本（`knowledge-crew-demo`，見文末[只展示 AI 員工的線上 demo](#只展示-ai-員工的線上-demo)）。以下各節是含問答的版本，Worker 名稱已改為 `knowledge-crew-qa-demo`（#84），與 knowledge-kit 的線上 demo 在同一個 Cloudflare 帳號時不會覆蓋它。

- **部署、secret 的設定與回退一律由人執行**；agent 不部署、不設定 secret，也不保存任何帳號的登入狀態。
- merge 不會改變線上版本：沒有部署 workflow，線上版本只在人執行 `wrangler deploy` 時更新。

## 架構

| 項目 | 內容 |
| --- | --- |
| Worker | 一個 Worker 同時提供 `dist/` 的靜態檔與 `/api/*`（同站，不設 `ALLOWED_ORIGINS`） |
| 設定 | `wrangler.jsonc` 的 `env.demo`：Worker 名稱 `knowledge-crew-qa-demo`、`workers_dev: true`、計數用的 Durable Object、非機密的變數 |
| 網址 | `https://knowledge-crew-qa-demo.<帳號子網域>.workers.dev`（Cloudflare 提供的子網域，不買網域） |
| secret | `ANTHROPIC_API_KEY`、`ACCESS_CODES`（以 `wrangler secret put --env demo` 設定，不進 repo） |
| 網頁的 build | `VITE_ONLINE_DEMO=1`、`VITE_PUBLIC_ACCESS_CODE=<公開碼>`，只用 `client/`（[docs/qa.md](qa.md)「線上 demo」） |

本機 `npx wrangler dev`（不加 `--env`）照舊使用頂層設定與 `.dev.vars`，不受 `env.demo` 影響。

## 事前準備（第一次）

1. **Cloudflare 帳號**：免費方案即可。第一次使用 `workers.dev` 時，在主控台的 Workers & Pages 設定帳號子網域。
2. **Claude Console**：
   - 建立 demo 專用的 workspace 與 API 金鑰，與本機開發的金鑰分開。
   - 在該 workspace 設定**每月花費上限**（金額由人決定，算法見下方「費用上限」）。超過時上游回錯誤，Worker 回 `upstream_quota`，畫面顯示「模型服務的額度已用完」。
3. **邀請碼**（[worker/README.md](../worker/README.md)「secret 與變數」的格式；碼至少 8 個英數字元）：
   - `public` 組：一個公開碼，build 時預先填入畫面，等於公開。所有訪客共用這一個碼的 `DAILY_LIMIT`。
   - `invited` 組：給潛在客戶與夥伴的碼，向作者索取；需要時可再分組，以便個別停用。
   - 不得沿用 `.dev.vars.example` 的 `demo:EXAMPLE1`。
4. **次數上限**：確認 `wrangler.jsonc` 的 `env.demo.vars`（`DAILY_LIMIT`、`GLOBAL_DAILY_LIMIT`）。要改數值時先開 PR 修改，部署以 repo 的值為準。

## 部署步驟

指令區塊內不加 `#` 註解（macOS 的 zsh 預設不把互動輸入的 `#` 當註解，照著複製會出錯），說明一律寫在區塊外。

在乾淨的 `main`（與 `origin/main` 一致、沒有未 commit 的變更）上執行：

```bash
git switch main && git pull
npm ci
```

選用：執行與 CI 相同的檢查（CI 已在 main 上跑過）。

```bash
npm run check:client && npm test
```

1. build：只用 `client/`，所以清掉 `KK_CLIENT`。

   ```bash
   env -u KK_CLIENT VITE_ONLINE_DEMO=1 VITE_PUBLIC_ACCESS_CODE=<公開碼> npm run build
   ```

2. 登入並部署（第一次會建立 Worker 與 Durable Object）。

   ```bash
   npx wrangler login
   npx wrangler deploy --env demo
   ```

3. secret（第一次，或要更換時）：值由人在提示中輸入，不寫進指令列或檔案。`ACCESS_CODES` 的格式例如 `public:<公開碼>;invited:<碼>,<碼>`。

   ```bash
   npx wrangler secret put ANTHROPIC_API_KEY --env demo
   npx wrangler secret put ACCESS_CODES --env demo
   ```

- 第一次部署到設定 secret 之間，`/api/ask` 回 500 `misconfigured`，不會呼叫上游。
- `wrangler secret put` 會立即產生新版本，不需要再 deploy。
- 部署前可用 `npx wrangler deploy --env demo --dry-run` 確認綁定與變數（不需登入、不會上傳）。
- build 時忘了 `VITE_ONLINE_DEMO=1` 會部署出網址帶 `?tools=evals` 就有評測台、沒有預先填碼的版本：用下方的驗收清單確認，錯了就重新 build 與部署。

## 部署後的驗收清單

以訪客的身分（無痕視窗、桌機寬度）確認。引號內是畫面上的文字（`client/i18n/zh-TW.json`）：

- [ ] `https://knowledge-crew-qa-demo.<帳號子網域>.workers.dev/api/health` 回 `{"ok":true}`
- [ ] 登入頁：頂端列有「虛構資料」「展示用權限」兩個標籤
- [ ] 登入頁的面板按「使用邀請碼體驗」：「輸入邀請碼」的邀請碼欄已填入公開碼，下方說明「線上 demo 已填入公開的試用碼，所有訪客共用每日的提問次數。」；按「開始使用」進入
- [ ] 登入後：左側欄底部的虛線框是「虛構資料 · 展示用權限」
- [ ] 左側欄點「問答」：頁首下方有「請勿輸入個人或機密資料：問題會傳給模型供應商。」；點一題預設問題（輸入框上方），得到附出處的回答，點出處在右側開啟「原文」欄
- [ ] 點左側欄底部的身分卡（「訪客」），在「身分與語言」切換為「主管」：左側欄沒有「評測台」；網址加上 `?tools=evals` 重新載入（需要時再按「使用邀請碼體驗」進入），以「主管」身分也沒有（評測台只給能審核的身分，所以用「主管」確認）
- [ ] 「上傳」「待審」：以「主管」身分，左側欄有「上傳」「待審」且都能開啟；上傳頁有「上傳的內容會傳給模型供應商進行萃取，請勿上傳個人或機密資料；上傳的文件只存在你的瀏覽器，重新整理即消失。」（「訪客」沒有「待審」，上傳頁是「目前的身分沒有上傳文件的權限。」）
- [ ] 全站上限的畫面：在 Cloudflare 主控台把 `GLOBAL_DAILY_LIMIT` 暫時改為 `1`（Workers & Pages → `knowledge-crew-qa-demo` → Settings → Variables and Secrets），再問一題，輸入框上方出現「今天的線上試用額度已用完（所有使用者共用），請明天（台灣時間早上 8 點後）再試，或在本機執行。」，輸入框與預設問題停用；之後以 `npx wrangler deploy --env demo` 恢復 repo 的值（計數不會歸零，當天已用的次數照算）
- [ ] Claude Console 的用量出現在 demo 專用的 workspace

## 更新

- **新版本**：重複「部署步驟」的 1、2（secret 沿用）。部署後再跑一次驗收清單。
- **更換公開碼**：先 `wrangler secret put ACCESS_CODES --env demo`，再用新碼重新 build 與部署。兩步之間，舊畫面的訪客會收到 `invalid_access_code`，回到邀請碼表單（輸入框保留被拒的舊碼並說明原因），改成新碼即可。
- **調整次數上限**：開 PR 修改 `env.demo.vars`，合併後部署。

## 回退與緊急停止

依影響由小到大：

| 情況 | 做法 | 生效 |
| --- | --- | --- |
| 新版本有問題 | `npx wrangler deployments list --env demo` 找到前一版，`npx wrangler rollback <版本 id> --env demo -m "<理由>"`（不給 id 時回到前一版） | 立即 |
| 公開碼被濫用 | 主控台把 `DISABLED_GROUPS` 改為 `public`：公開碼回 401，不呼叫上游；`invited` 照常 | 立即 |
| 要停止所有模型呼叫 | `DISABLED_GROUPS` 改為 `public,invited`（列出所有組） | 立即 |
| 要整個下線 | 主控台關閉 `workers.dev` 的路由，或 `npx wrangler delete --env demo`（刪除 Worker、secret 與計數） | 立即 |
| 以上都做不到 | 在 Claude Console 停用 demo 的 API 金鑰 | 立即；之後 `/api/ask` 回 `upstream_error` |

- 在主控台改的變數會被下一次 `wrangler deploy` 換回 repo 的值。要長期停用某組時，開 PR 修改 `env.demo.vars.DISABLED_GROUPS`。
- 回退後重新跑一次驗收清單。演練一次 `wrangler rollback` 列在 #100 的人工待辦。

## 費用上限

兩層上限，任一層擋住就不再產生費用：

1. **Worker 的次數上限**（`env.demo.vars`）：每個碼每日 `DAILY_LIMIT` 次，全站（所有碼合計）每日 `GLOBAL_DAILY_LIMIT` 次，以 UTC 換日。超過時回 429，不呼叫上游（[worker/README.md](../worker/README.md)）。
2. **Claude Console 的每月花費上限**：即使 Worker 的設定錯誤，費用也不會超過這個金額。

### 會呼叫模型的操作

每次呼叫都計入一次每個碼與全站的次數，所以每日的呼叫次數不會超過 `GLOBAL_DAILY_LIMIT`，與操作的組合無關。

| 操作 | 呼叫次數 |
| --- | --- |
| 問答一題 | 1；本機拒答（找不到段落）時 0 |
| 上傳一份文件 | 萃取每批 1 次，最多 `client/client.json` 的 `upload.extractMaxBatches` 批（參考情境為 3）＋說法不同的比對 1 次（`conflicts.enabled`；沒有要比對的段落時 0）。參考情境最多 4 次 |
| 重試萃取、重試比對 | 只重送失敗或未執行的批次，每批 1 次 |
| 評測台 | 線上 demo 隱藏 |

### 估算方式

金額由人代入 Claude Console 的價格（每 token 的輸入單價 `P_in`、輸出單價 `P_out`）計算：

- **單次最壞**：`C_max ≈ MAX_PROMPT_CHARS × P_in + 8,000 × P_out`
  - 輸入以「1 字元 ≈ 1 token」估算（中文約 1 字 1 token，英文約 4 字元 1 token，取較大者）。
  - 輸出是 `standard` 的 `max_tokens`（8,000，含 thinking；[worker/README.md](../worker/README.md)「模型白名單」）。
- **每日最壞**：`GLOBAL_DAILY_LIMIT × C_max`；**每月最壞**：每日 × 31。
- **一般情況**：各操作的 token 數見 [docs/qa.md](qa.md)「費用估算」、[docs/extraction.md](extraction.md)「費用估算」、[docs/conflicts.md](conflicts.md)「費用估算」；上線後以 Console 的實際用量修正。
- Console 的每月上限設在人可以接受的金額。低於「每月最壞」時，月底前可能先碰到 Console 的上限（訪客看到 `upstream_quota`），這是預期的行為。

Cloudflare 端以免費方案運作；Workers 與 Durable Objects 的免費額度用完時，`/api/ask` 回 503 `limit_unavailable`（[worker/README.md](../worker/README.md)「已知限制」）。

## 監控

不加外部監控（ADR 0005）。需要時由人查看：

- **Cloudflare 主控台**：`knowledge-crew-qa-demo` 的請求數與錯誤率。
- **即時 log**：`npx wrangler tail --env demo`。每次請求一行 JSON（`event`、`status`、`error`、`group` 等），不含金鑰、邀請碼與提示全文。
- **Claude Console**：demo workspace 的用量與花費。

## 限制

- 拿到碼的人可以用 curl 偽造 `Origin` 直接呼叫 `/api/ask`，也能把呼叫用在問答以外的用途；費用由上面的兩層上限擋住。
- 公開碼等於公開：任何人都能在一天內用完公開碼的 `DAILY_LIMIT`，或全站的 `GLOBAL_DAILY_LIMIT`，其他訪客當天就不能用。不以 IP 計數；需要時由人在 Cloudflare 加 rate limiting 規則（選用）。
- 上傳的文件與核准結果只存在訪客的瀏覽器（記憶體資料庫），重新整理即消失；伺服器端不保存資料。

## 只展示 AI 員工的線上 demo

knowledge-crew 的線上 demo（#84、#91、#207，決策見 [crew ADR 0005](crew/adr/0005-crew-only-demo.md)）：AI 員工，加上 knowledge-kit 的首頁、問答（示意版：預設問題的回答是預先準備的，`client/crew/recorded-answers.json`）、圖譜、時間軸、上傳（示意版：範例文件的萃取是預先準備的，`client/crew/sample-upload.json`）與待審，全部在瀏覽器內執行（PGlite＋`client/crew/demo.json`），不呼叫模型、不需要 API 金鑰與 secret、不產生模型費用。部署與 Cloudflare 的設定同樣一律由人執行。

### 架構

| 項目 | 內容 |
| --- | --- |
| Worker | Workers 的 assets-only：只提供 `dist/` 的靜態檔，沒有 Worker 程式與 Durable Object |
| 設定 | `wrangler.crew-demo.jsonc`：Worker 名稱 `knowledge-crew-demo`、`workers_dev: true`、`assets`（`single-page-application`） |
| 網址 | `https://knowledge-crew-demo.<帳號子網域>.workers.dev` |
| secret | 不需要 |
| 網頁的 build | `VITE_CREW_ONLY=1`，只用 `client/`；不設 `VITE_ONLINE_DEMO` |

### 與含問答的線上 demo 的區別

| | 只展示 AI 員工（本 repo 部署的版本） | 含問答（上方各節、knowledge-kit 的線上 demo） |
| --- | --- | --- |
| Worker 名稱 | `knowledge-crew-demo` | `knowledge-crew-qa-demo`（knowledge-kit 是 `knowledge-kit-demo`） |
| 設定檔 | `wrangler.crew-demo.jsonc` | `wrangler.jsonc` 的 `env.demo` |
| `/api/*` | 沒有（沒有 Worker 程式處理） | 問答、上傳萃取、說法比對 |
| secret | 不需要 | `ANTHROPIC_API_KEY`、`ACCESS_CODES` |
| 費用 | Cloudflare 免費方案；不呼叫模型 | 模型費用，以兩層上限控制（「費用上限」） |
| 登入 | 不要求邀請碼，「直接體驗」以主管身分進入 | 邀請碼（公開碼預先填入） |
| 可用的頁 | 首頁、問答、圖譜、時間軸、上傳、待審（能驗收的身分），以及 AI 員工（工作、員工、交辦、紀錄）；沒有評測台 | 首頁、問答、圖譜、時間軸、上傳、待審，以及 AI 員工 |
| 問答 | 示意版：只回答預設問題，回答是預先準備的（每一句附引用）；被引用的段落目前身分看不到時是拒答；自由輸入不送出，圖譜的實體面板沒有「在問答中問」 | 模型以看得到的段落回答任何問題；首頁的提問框與預設問題、圖譜的「在問答中問」 |
| 上傳與待審 | 示意版：「用範例文件試試」載入虛構的範例文件，萃取與說法不同的比對用預先準備的結果（照常去重、直接收錄與合併建議），系統沒把握的項目進待審；其他文件照常上傳與切段，不萃取、不進待審；核准、退回、合併只寫瀏覽器內的資料庫 | 模型萃取任何上傳的文件 |

### 部署步驟

事前準備只需要 Cloudflare 帳號（免費方案；第一次使用 `workers.dev` 時在主控台設定帳號子網域）。在乾淨的 `main` 上執行：

```bash
git switch main && git pull
npm ci
```

1. build：只用 `client/`，所以清掉 `KK_CLIENT`。

   ```bash
   env -u KK_CLIENT VITE_CREW_ONLY=1 npm run build
   ```

2. 確認設定（不需登入、不會上傳）：輸出列出 `dist/` 的檔案、沒有任何綁定（`No bindings found.`）。

   ```bash
   npx wrangler deploy -c wrangler.crew-demo.jsonc --dry-run
   ```

3. 登入並部署（第一次會建立 Worker）。

   ```bash
   npx wrangler login
   npx wrangler deploy -c wrangler.crew-demo.jsonc
   ```

- build 時忘了 `VITE_CREW_ONLY=1` 會部署出問答與上傳會呼叫 `/api/*`、但沒有 `/api/*` 的版本（提問與萃取時出錯）：用下方的驗收清單確認，錯了就重新 build 與部署。
- 不要以 `npx wrangler deploy`（不加 `-c`）或 `--env demo` 部署這個 build：那是含問答的 Worker。

### 部署後的驗收清單

以訪客的身分（無痕視窗）在桌機寬度與手機寬度各確認一次。引號內是畫面上的文字（`client/i18n/zh-TW.json`、`client/i18n/crew/`）：

- [ ] 登入頁：頂端列有「虛構資料」「展示用權限」兩個標籤；沒有邀請碼欄，也沒有「使用邀請碼體驗」，改為「直接體驗」
- [ ] 按「直接體驗」：進入「首頁」，身分是「主管」，問候下方一行「N 件等你驗收・M 件等你決定」，右側是「第一次來？看導覽」；「今天的工作」列出 5 件（第一列是「驗收」，底部是「全部 N 件」），右側是「等你決定」與「最近的變化」（3 則）
- [ ] 左側欄依序是「首頁」「問答」「圖譜」「時間軸」「上傳」「待審」「AI 員工」（手機的底部分頁列是「首頁」「問答」「圖譜」「AI 員工」「更多」，「更多」裡是「時間軸」「上傳」「待審」）：沒有評測台；左側欄底部的虛線框是「虛構資料 · 展示用權限」，沒有「更換邀請碼」
- [ ] 「首頁」能開：兩欄下方是「問知識庫」，一行輸入框與「提問」，下方是「常見問題」與一行「示意版只回答預設問題。」；沒有「最近新增的文件」，「等你處理」「最近看過」有內容時才顯示
- [ ] 「問答」的頁首說明是「示意：回答是預先準備的，線上展示不呼叫模型。」；點「長堤專案目前的進度如何？」出現有引用標號的回答，點標號打開右側原文
- [ ] 切換為「訪客」再點同一題：顯示拒答（「只答你看得到的」）；切回「主管」後恢復
- [ ] 在輸入框打一段自己的問題：「提問」按鈕不能按，按 Enter 也不會送出
- [ ] 「上傳」：按「用範例文件試試」，貼上的文字與標題「長堤專案第二階段啟動通知」帶入表單；「預覽」→「確認上傳」後，步驟列與確認視窗的萃取每批一格依序完成，顯示送審的實體與關係數
- [ ] 「待審」：範例文件的卡片有「需要你判斷」（圖譜裡有 2 個「林志明」）與「已直接收錄」；選一個林志明後卡片消失，「圖譜」出現「陳柏翰」
- [ ] 「上傳」貼上一段自己的文字再上傳：確認視窗顯示「示意版只對範例文件抽取人、部門、專案。」，「待審」沒有這份文件；「我的上傳」有這份文件
- [ ] 「圖譜」能開：點一個節點，實體面板有「只看它」，沒有「在問答中問」；按 `?` 的按鍵表沒有 A
- [ ] 「時間軸」能開：列出文件，點段落能打開原文
- [ ] 「AI 員工」一進去是「工作」；「工作」「員工」「交辦」「紀錄」四個子頁都能開啟，沒有錯誤訊息（#191）
- [ ] 點身分卡切換為「訪客」：首頁沒有「今天的工作」，「工作與驗收」是「目前沒有可以查看的工作。」；切回「主管」後恢復
- [ ] 以「主管」交辦一件、按模擬交件，在「工作與驗收」驗收或退回（重新整理後回到初始資料，這是預期的行為）
- [ ] 改用帳號登入（重新整理後在登入頁選一個帳號）：沒有邀請碼欄，按「登入」直接進入 AI 員工
- [ ] 網址加上 `?mode=presentation` 或 `?tools=evals` 重新載入：畫面不變，頁籤仍是首頁、問答、圖譜、時間軸、上傳、待審、AI 員工
- [ ] DevTools 的 Network：整個流程沒有 `/api/` 的請求

### 更新、回退與下線

- **新版本**：重複「部署步驟」的 1～3，部署後再跑一次驗收清單。
- **回退**：`npx wrangler deployments list -c wrangler.crew-demo.jsonc` 找到前一版，`npx wrangler rollback <版本 id> -c wrangler.crew-demo.jsonc -m "<理由>"`（不給 id 時回到前一版）；回退後重新跑一次驗收清單。
- **下線**：主控台關閉 `knowledge-crew-demo` 的 `workers.dev` 路由，或 `npx wrangler delete -c wrangler.crew-demo.jsonc`（刪除 Worker）。
- **監控**：不加外部監控；需要時在 Cloudflare 主控台查看 `knowledge-crew-demo` 的請求數。沒有 Worker 程式，所以沒有 `wrangler tail` 的 log。

### 限制

- 資料只存在訪客的瀏覽器（記憶體資料庫），交辦與驗收的結果重新整理即消失；伺服器端不保存資料。
- 權限是展示用，不是真正的存取控制：所有虛構資料都在 `dist/` 裡，任何人都能下載。
