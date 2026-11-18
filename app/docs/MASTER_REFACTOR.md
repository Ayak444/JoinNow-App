# JoinNow 全站重構與驗收

2026-11-18。程式與測試存放於 JoinNow 工作區。正式 Render 服務的上一版仍為 `d4cabe0`，本輪採隔離的 SQLite、PostgreSQL 與瀏覽器環境驗證。

## 功能基線

| 面向 | 原有能力與技術 | 本輪交付 |
| --- | --- | --- |
| 前端 | 無框架的 ES Modules、CSS、共用原生 dialog 與表單處理。主要入口是探索、我的活動、通知與帳號設定 | 三個主要輸入的快速揪團，進階欄位展開、發布後分享、手機操作區。探索預設呈現常用條件。 |
| 後端 | Python HTTP server、自訂路由、JSON API、同源寫入驗證。SQLite／PostgreSQL 共用參數化 SQL，沒有 ORM | 共用活動驗證新增時間待協調、直接報名、取消、改期與臨時取消紀錄。 |
| 帳號 | 具雜湊的工作階段與密碼、登入限流、信箱迴圈和裝置管理 | Guest、User、Moderator、Admin 的角色權限，檢舉、人工審查、申訴與稽核，處分由後端執行。 |
| 發布 | 單場、系列、複製、選用的一句話解析 | 私人草稿、可增刪改複製的模板、再揪、常用地點和可清除偏好。一句話解析保留沒有推導結果的已填欄位。 |
| 搜尋 | 關鍵字、日期、距離、時段、規則推薦、分頁 | 獨立地點與形式篩選、日期交集、條件摘要、同分頁延續篩選。首頁合併推薦及列表請求，推薦理由取代分數。 |
| 報名 | 待審申請、名額限制、退出、候補和保留期限 | 新快速揪團預設一步報名，進階可選主辦審核。候補可調整確認期限，取消釋出名額並通知成員、待審和候補。 |
| 出席與信任 | QR、主辦登記、參與歷程 | 活動前確認出席、改期後重確認。公開摘要使用 QR 核實出席與審查成立的缺席，尚無足夠紀錄時清楚標示。 |
| 便利與通知 | 持久化通知、個別 ICS、收藏與追蹤、分類推薦 | 成員聊天室、主辦公告與置頂、訊息檢舉、日曆、撞期提示、處分通知直達案件。 |
| 部署與測試 | Render Free／Neon／加密備份、GitHub Actions、HTTP 和 Playwright 測試 | SQLite／PostgreSQL 加法遷移、與舊版備份相容、可重跑跨瀏覽器和負載基線。 |

## 問題追溯

| 問題 | 嚴重程度 | 重現方式 | 修正與證據 | 狀態 |
| --- | --- | --- | --- | --- |
| 首頁到發布需先找完整表單，簡單活動也要填結束、截止和說明 | P0 使用阻力 | 從探索首頁找舊版發布，依序填滿必填欄位 | 首屏有快速揪團，系統建議時長、截止、名額和分類。Playwright 走完發布和分享。 | 已修復 |
| 上次草稿容易因重新整理而消失，活動複製入口離歷史較遠 | P0 資料遺失 | 填寫、重載後開啟發布。從已完成的主辦活動另建一場 | 伺服器私有草稿、修訂衝突檢查、清除與跨帳號權限測試。模板及再揪要求新日期。 | 已修復 |
| 日期只比對開始日，隔夜活動被漏掉 | P0 搜尋正確性 | 活動從 23:00 到次日 01:00，選次日查詢 | 以臺北日界計算交集，Python 自動測試含邊界和複合篩選。 | 已修復 |
| 推薦和列表可能重複，原始分數難理解 | P1 探索 | 以訪客看推薦，核對活動 ID | 合併首頁讀取，分頁排除推薦活動，保留可解釋理由。Chrome、Edge、Firefox 有同一斷言。 | 已修復 |
| 停止招募和取消活動的差別無法表達 | P0 狀態 | 主辦暫停後查看卡片、候補與活動提醒 | 終止狀態可重試，候補釋出、QR 撤銷、通知去重，活動和歷史留存。 | 已修復 |
| 多位使用者可能同時爭搶最後一席 | P0 一致性 | 兩名測試會員同時請求同一名額 | 沿用 SQLite 寫入鎖及 PostgreSQL 交易鎖，測得一個成功、一個衝突。候補保留和直接報名使用同一套容量判斷。 | 已驗證 |
| 缺席登記容易被當成已確認的違規 | P0 公平性 | 主辦單方登記或會員提交一次檢舉 | 出席、臨時取消、檢舉、處分分開記錄。處分須工作人員核實，永久限制另要求觀察期間內已有獨立重大案件，可申訴撤銷。 | 已修復 |
| 模板的 SQL 萬用字元在 PostgreSQL 驅動中被解析為其他符號 | P0 相容性 | PostgreSQL 建立第一個模板 | 萬用字元改為 SQL 參數。重跑模板權限與持久化測試。 | 已修復 |
| 新版備份測試曾誤用新表製造舊快照 | P0 還原驗收 | 以 29 表備份重現舊 19 表還原 | 用對應版本的表集合建立合成快照，並驗證新草稿、公告和確認紀錄還原。 | 已修復 |
| 手機打開快速揪團時地點要多滑一段 | P1 手機操作 | 390px 開啟空白表單 | 自訂日期才展開輸入，把一句話解析放到主要欄位之後，清除草稿只在有草稿時顯示。 | 已修復 |

第一輪實際跑舊帳號旅程時，測試活動已進 QR 時段，舊腳本等待「管理成員」而逾時。新版本機旅程依測試時間檢查正確狀態。P0 名額問題表中的風險由競態測試驗證，基線既有交易限制已能保護原本的主辦核准流程。

## 操作與驗收

最終回歸。SQLite 181 項測試中通過 175 項，跳過 6 項 PostgreSQL 專用測試。獨立 PostgreSQL 17 通過 178 項，包含新舊加密備份還原。Chrome、Edge、Firefox 各通過 10 項端對端情境。單次並行測試曾遇到 Edge 的本機連線緩衝區錯誤，單獨重跑通過。在本機 Docker 的 SQLite 隔離環境，首頁、健康檢查、首頁 API 和新靜態資產均回傳 200。負載測試使用 500 場活動和 20 個並行客戶，100 次查詢皆成功，P95 1.3498 秒。

| 旅程 | 已量測的主要操作 | 驗收方式 |
| --- | --- | --- |
| 桌面快速發布 | 3 次，點首頁快速揪團、時段選項和發布 | 截圖與後端活動詳情查詢。文字輸入和定位到欄位依需求定義另計。 |
| 手機快速發布 | 4 次，另含選擇線上或地點待協調 | 390 與 360px，其中 360px 用鍵盤開啟。 |
| 已登入直接報名 | 1 次詳情確認 | 頁面顯示已報名，活動名額與通知從實際 API 回讀。 |
| 退出 | 退出及確認，共 2 次 | 名額釋出，保留退出時間與紀錄。 |
| 取消活動 | 主辦人選擇取消並確認，共 2 次 | 後端回傳取消狀態，阻止再次開放招募。 |

本機 Playwright 會檢查 JS 例外、網路失敗、HTTP 回應、頁面與視窗橫向溢出。畫面檢查涵蓋桌機、平板和兩種手機寬度。快速表單沿用深綠與暖白色系，聚焦、停靠的發布按鈕、錯誤訊息與儲存狀態提供鍵盤及行動操作回饋。未進行完整 WCAG 2.2 AA 認證或真人計時，因此 30 秒目標仍待人體操作量測。

| 驗收證據 | 如何重跑 |
| --- | --- |
| [瀏覽器、後端、負載報告](../validation/master-acceptance.json) | 本機有 Playwright 時執行 `python app/validation/run-master-qa.py chrome`。第二參數可換為 `msedge` 或 `firefox`。 |
| SQLite 真實 HTTP 回歸、身份驗證與安全性 | `python -m unittest discover -s app -q`。資料庫與寄信皆使用隔離測試配置。 |
| PostgreSQL 交易、遷移及備份 | 在獨立資料庫環境設定 `JOINNOW_TEST_DATABASE_URL`，執行 `python app/run_postgres_tests.py`。 |
| 本機 500 活動與 20 併發讀取 | `python app/load_test.py --output <測試報告路徑>`。啟動前把資料庫後端明確設為 SQLite。 |

## 資料庫與 API

SQLite `user_version=17`，PostgreSQL `schema_version=18`。遷移新增活動／參與／會員的欄位、查詢索引及下列資料表。舊活動沿用審核制，既有參與者的取消時點沒有回填。

- `activity_composition` 儲存私人草稿、模板與偏好。`activity_creation_requests` 以會員與請求鍵防止發布重送。
- `moderation_cases`、`moderation_audit`、`moderation_policy` 儲存案件、稽核與政策。`participation_confirmations` 綁定單筆有效報名。
- `activity_messages` 寫入與同活動置頂均受交易和唯一約束保護。

| 路徑 | 權限與改動 |
| --- | --- |
| `/api/activities`、`/api/activities/{id}` | 公開可讀，發布需會員，修改需主辦。支援時間待協調、直接報名、改期、取消、地點／形式／跨日搜尋與首頁合併資料。約未定時間不進日期、ICS、提醒、撞期或報到計算。 |
| `/api/composition/*` | 目前帳號擁有的草稿、模板及預設值。以修訂碼防止不同分頁覆寫。成功發布可在同交易清除對應草稿。 |
| `/api/activities/{id}/apply`、`/api/waitlist/*` | 用同一個寫入鎖檢查已入場與保留名額。會員不可重複占位。 |
| `/api/activities/{id}/rsvp` | 有效參與者可在已定時間的活動開始前確認出席。改期需重確認。 |
| `/api/activities/{id}/chat`、`/chat/pin` | 已加入夥伴可讀寫，公告和置頂限主辦。取消活動後唯讀。 |
| `/api/calendar` | 只有當前會員的有效活動；以臺北月份查詢。 |
| `/api/activities/{id}/report`、`/api/moderation/mine` | 會員可送出檢舉及查看本人的案件摘要。檢舉他人原始留言需要同場會員資格。 |
| `/api/moderation/staff`、`/api/moderation/cases/{id}/*` | 審查只能由已登入的 Moderator 或 Admin 執行。申訴只能由當事人提交。政策與永久限制由 Admin 管理。涉及案件的工作人員須迴避。 |

備份輸出 29 表，接受既有 15／19／22／24／28 表備份。還原前須驗證加密檔及金鑰，並使用空目標資料庫。還原會撤銷既有活動報到憑證和登入工作階段。每次正式部署前，先取得備份、確認可以在隔離環境讀取、再升級。在有新版寫入後，僅切換回能理解待協調時間與取消狀態的版本。如果需用舊程式讀資料，先以副本驗證相容性；實際還原另行核對可接受的資料回溯時間。

## 管理員與審查人員操作

1. 由能存取目標資料庫的維運人員確認會員編號。在準備好的目標環境執行 `python app/manage_roles.py <會員編號> MODERATOR` 或 `ADMIN`。角色切換會記錄稽核。開發端可先對獨立資料庫執行。
2. 審查人員登入後按「案件審查」，開啟案件和原始證據。查核不足可結案或補查。判定成立需要核實內容和可給當事人閱讀的原因。對當事人說明時，保護檢舉人的身分與私人資訊。
3. Admin 可設定建立限制、報名限制、暫停與重複觀察期間。新政策適用之後的審查。先核對是否需要永久處分的獨立案件條件。
4. 當事人從上方「檢舉與申訴」查看處分與期限。審查人員可維持或撤銷，兩種都會留下稽核並通知當事人。撤銷後停止執行該案件的限制。
5. 目前證據是限長文字與站內原始訊息快照。日常審查從這裡進行，資料保留與正式案件封存期限需依平台政策確認後設定。

## 正式部署前

- 確認新版 GitHub CI 的 Linux、Windows、PostgreSQL 與 Docker 工作通過。候選版封存與正式部署需對準同一 commit。
- 在 SQLite 與 PostgreSQL 以合成資料重跑遷移與還原，另外核對正式備份的最新成功時間、可解密性與獨立 restore 分支的連線。
- 確認 Render 的 `DATABASE_URL`、`JOINNOW_PUBLIC_URL`、`JOINNOW_QUEUE_KEY`、郵件與 Gemini 設定可用。記錄環境變數的存在性，避免記錄值。
- 檢查 HTTPS `/readyz`、目標 commit、第一輪公開匿名閱讀，以及第二輪隔離測試帳號的發布、報名、取消與公告。核對備份和提醒排程。
- 用實體手機、Safari 和真人發布操作時間補驗，再安排正式冷啟動與公開隔離負載測試。

## 未完成範圍

進階圖片與檢舉附件、候選時段投票、較完整的公開使用者頁面、個人封鎖、最近瀏覽、可命名搜尋、活動後回饋、自動證據保留清理及完整管理角色分工仍待補。條件欄可說明費用及支付方式，付款處理未接入。人數包含主辦人，最低成行閾值與主辦是否占名額仍待擴充。活動時間待協調已可發布並在之後確認，沒有投票機制。

公開正式環境維持上一版，這輪沒有上傳候選版本或修改 Render、Neon 正式資料。獨立 Neon 還原分支拒絕既有憑證；本機 PostgreSQL 取代此輪雲端資料庫驗收。真實手機、Safari、全部無障礙準則與正式新版本冷啟動仍待實測。

## 變更檔案

- **後端與資料庫** `app/server.py`、`app/database.py`、`app/schema.sql`、`app/schema_postgres.sql`、`app/cloud_data.py`、`app/composition.py`、`app/dashboard.py`、`app/engagement.py`、`app/event_tools.py`、`app/matching.py`、`app/notifications.py`、`app/pagination.py`、`app/moderation.py`、`app/manage_roles.py`、`app/community.py`。
- **介面** `app/static/app.js`、`app/static/index.html`、`app/static/discovery.js`、`app/static/drafting.js`、`app/static/engagement.js`、`app/static/event_tools.js`、`app/static/inbox.js`、`app/static/interface.js`、`app/static/journey.js`、`app/static/publishing.js`、`app/static/search_time.js`、`app/static/workspace.js`、`app/static/quick_create.js`、`app/static/quick_create.css`、`app/static/moderation.js`、`app/static/community.js`。
- **測試** `app/test_cloud.py`、`app/test_search_time.py`、`app/test_server.py`、`app/validation/check-master-flow.cjs`、`app/validation/run-master-qa.py`、`app/validation/master-acceptance.json`。
- **需求追溯與未完成** `app/docs/MASTER_REFACTOR.md`、`app/REMAINING.md`。
