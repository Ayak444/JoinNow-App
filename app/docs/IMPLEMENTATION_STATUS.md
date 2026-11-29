# JoinNow v3 實作與驗收追蹤

這是 v3 候選版的歷史紀錄。最新環境、備份與發布驗收見 [發布驗收矩陣](PRODUCTION_READINESS_V4.md)。

候選分支為 `rc/production-readiness-v3`，草稿 [PR #1](https://github.com/Ayak444/JoinNow-App/pull/1)。盤點時正式 Render 為 `d4cabe0`，部署 ID `dep-dbulisoae00c73etljl0`，Docker Free Singapore、`/readyz`、手動部署。2026-11-19 公開 readiness HTTP 200。本機瀏覽器使用 `1ab0f82`，更新 CI 後的候選 commit `48d8a15` 使用相同應用程式碼。核心架構與上一版流程詳見 [全站重構盤點](MASTER_REFACTOR.md)。

|工作|優先|現況與修改|檔案與驗證|狀態|
|---|---|---|---|---|
|BASE-01|P0|重跑 SQLite、PG17、Chrome、Edge、Firefox 與 500 場查詢|SQLite 175 PASS、6 SKIP。PG17 178 PASS。三瀏覽器各 10 項 PASS。500 / 20 / 100 基線 P95 1.6812 秒|VERIFIED|
|REL-01|P0|擴充 PR 檢查，加入 Linux／Windows、真實 PG17、三引擎、依賴稽核及 Docker 版本閘門|.github/workflows/ci.yml。GitHub 首輪抓出跨日與提早拒絕超大請求的測試問題，第二輪抓出每日聚合的 PostgreSQL 欄位別名。修正後 GitHub Linux／Windows、PG17、Chrome、Firefox、WebKit、依賴稽核、容器、release-gate 均通過。SQLite 188 PASS／6 SKIP，PG17 191 PASS。[候選版 CI](https://github.com/Ayak444/JoinNow-App/actions/runs/44386708708)|VERIFIED|
|REL-02|P0|加法遷移及加密匯出／還原新資料，保留歷史備份格式|schema.sql、schema_postgres.sql、cloud_data.py、test_cloud.py。SQLite 版本 19，PostgreSQL 版本 20。真實本機 PG17 全數 190 項通過，含舊格式與新表加密還原|VERIFIED|
|REL-03|P0|以獨立 Neon 分支真實還原與相容性演練|隔離連線更新後已以 Direct 還原並唯讀核對 22 張來源資料表、40 張實體表與 50 個有效外鍵。見發布驗收矩陣|VERIFIED|
|REL-04|P0|版本端點、TLS Staging、發布與回滾手冊|/versionz、staging_smoke.py、RELEASE_GATE.md。本機 Docker／Caddy 已跑 8 個真實流程檢查。公開 Render Staging 已核對 `48d8a15` 及 `/readyz`，核心 smoke 通過|VERIFIED|
|REL-05|P0|正式部署與生產 Smoke|待候選 SHA 明確批准、雲端 Staging 及還原門檻|BLOCKED|
|UX-01|P0|快速表單維持名稱、時間、地點。加入最近名稱、選填進階、發布成功捷徑及 AI 人數確認|app.js、quick_create.js、drafting.py、drafting.js。保留快速建立 3–4 次主要操作及 Gemini 降級測試|VERIFIED|
|UX-02|P0|真人 30 秒驗收|USABILITY_TRIAL.md 可直接執行。需招募實際測試者|BLOCKED|
|POL-01|P1|手機候選時段、多時段可／可能／不可、逾期和主辦定案。定案通知成員，出席獨立確認|polls.py、coordination.js、test_coordination.py。測重複／互斥定案、改票、時區、權限|VERIFIED|
|MED-01|P1|每場一張封面，新增、預覽、替換與移除。JPEG／PNG／WebP 經解碼轉 JPEG、移除 EXIF|media.py、coordination.js、test_coordination.py。2 MB、1200 萬畫素、12 次／日，32 MiB 全站及 4 MiB 每會員配額|VERIFIED|
|TRUST-01|P0|既有審查及申訴保留，案件利害關係人不列入自己的管理員審查清單|moderation.py、test_server.py。候選版自動化涵蓋出席、稽核、申訴、撤銷|VERIFIED|
|SOC-01|P1|雙向隱藏聊天、搜尋與推薦，禁止新增相關報名，既有合資格參與保留|interactions.py、community.py、engagement.py、test_coordination.py。可從個人設定解除|VERIFIED|
|SOC-02|P1|活動結束且標記完成後，主辦人和有效參與者可在 14 天內提交／更新私人回饋。滿 5 項且期滿公布彙整|interactions.py、coordination.js。評價不參與違規處分；逐項的主辦履約及資訊準確度仍可擴充|VERIFIED|
|MED-02|P1|檢舉圖片僅供無利害關係的審查人員讀取。讀取有 Audit Log，90 天到期後背景清除|media.py、moderation.py、test_coordination.py。私有附件和公開封面分表，備份整體加密。歷史備份依排程保留期清除|VERIFIED|
|CON-01|P1|我的活動聚合候選時段、出席和保留候補的待辦|dashboard.py、workspace.js、test_coordination.py。草稿、模板沿用快速揪團工具|VERIFIED|
|CON-02|P1|共用連結支援 LINE、裝置分享與複製到 Discord。預覽顯示公開招募狀態，ICS 外增加 Google Calendar|server.py、coordination.js、test_http_monitor.py。Apple Calendar 匯入沿用 ICS。預覽隱私與狀態有後端案例|VERIFIED|
|OPS-01|P1|會員可選擇分享基本統計，管理員可讀 30 天彙整及狀態指標|product_metrics.py、coordination.js、test_coordination.py。SQLite 與 PostgreSQL 均驗證預設關閉、拒收自由文字及限制管理員讀取|VERIFIED|
|PERF-01|P0|一般訪客分類查詢先由資料庫分頁。提醒只處理接近觸發的活動|pagination.py、notifications.py、load_test.py。下表列出非正式站的實測|VERIFIED|
|DEV-01|P0|Chrome／Edge／Firefox／WebKit，桌面、平板及兩個手機寬度，驗證鍵盤開關與主要操作|validation/check-master-flow.cjs。本機四引擎共 52 項通過。iPhone 13、iPad Mini 和 Pixel 7 三種模擬觸控設定均完成自訂日期、草稿復原及發布|VERIFIED|
|DEV-02|P0|axe WCAG 規則、對比、可存取名稱、鍵盤焦點|validation/check-accessibility.cjs。桌機／390px／360px 的首頁、快速揪團與候選時間輸入共 9 組零 axe 違規。讀屏及完整 WCAG 人工評估待執行|VERIFIED|
|DEV-03|P0|iPhone Safari、Android Chrome、實機平板與觸控鍵盤|未取得設備，不能由桌面 WebKit 代替硬體驗收|BLOCKED|
|P2-01|P2|略過式新手引導，完整個人資料匯出與帳號刪除|目前可管理個人資料、偏好、通知、裝置、封鎖。刪除與證據／參與歷史的資料保留仍需完成|NOT_STARTED|

[完整測試、效能與變更檔案清單](../validation/production-readiness-v3.json)

## 回滾演練

現行 Render 版本 `d4cabe0` 用含待協調活動的合成資料啟動測試服務後，推薦與待協調活動詳情 HTTP 400。候選版均回 200。兩版的健康檢查均回 200，業務端點須另外驗證。正式站應用回滾請遵循 [發布手冊](RELEASE_GATE.md)。

## 效能

所有結果為本機隔離 SQLite HTTP，不能用作正式站容量推估。首次請求為本機啟動後第一次查詢。100 或 50 筆樣本的 P99 信度有限。

|場數|並行|樣本|類型|P50|P95|P99|每秒請求|錯誤|
|---:|---:|---:|---|---:|---:|---:|---:|---:|
|500|20|100|分類|0.0234|0.0534|0.5152|169.30|0|
|5,000|10|300|分類|0.0197|0.0306|0.0420|460.02|0|
|10,000|20|600|分類|0.0271|0.0416|0.5348|506.90|0|
|5,000|5|50|距離＋分類|1.3806|1.4853|1.5654|3.96|0|

距離路徑目前仍須取得符合分類的候選資料並計算實際距離。5,000 場距離測試的目錄查詢與轉換 P95 為 1.4662 秒，為主要耗時。正式冷啟動、連線池峰值、記憶體及多地區網路延遲尚未做長時間量測。

混合參與壓測共有 500 筆請求，10 並行，0 錯誤及超收，50 則投票與 50 個候補遞補均保留。報名 P95 0.7367 秒，投票 P95 0.1873 秒，封面讀取 P95 0.0872 秒。以 `python app/validation/load-participation.py --output 混合壓測.json` 重現。

## 操作與維護

- 主辦人可在「更多設定」加入兩到五個候選時段或封面。投票可從活動詳情開啟。修改既有候選時段會清除受影響的舊票。定案後可改期並重新提醒出席。
- 審查人員從「案件審查」進入案件並開啟私人圖片。一般會員可從自己的未審案件補上圖片。證據僅接受靜態圖片，採解碼後重編碼、限額及分離授權。[OWASP 檔案上傳指引](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
- API 新增 `/versionz`、`/api/dashboard/actions`、`/api/activities/{id}/poll[/vote|/finalize]`、`/api/activities/{id}/cover`、`/api/activities/{id}/feedback`、`/api/blocks`、`/api/moderation/cases/{id}/attachment` 與 `/api/metrics/{settings|event|admin}`。寫入走既有 Session、同源驗證與資料庫交易。證據讀取與營運報表各自檢查角色。
- 圖片選用現有 PostgreSQL／SQLite 儲存免額外部署，單場單圖。既有活動可隨時更換，失敗保留活動資料。HEIC、自訂裁切和外部物件儲存尚未提供。
- 事故回復、核對 SHA 與功能旗標見 [發布手冊](RELEASE_GATE.md)。GitHub 私有專案之強制分支保護需要相應方案，Free 維持草稿 PR、release-gate 及手動 Render 核准。[GitHub 分支保護說明](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches)
- 本機稽核可用 `python app/validation/run-master-qa.py chrome --accessibility`。需事先安裝 Playwright 及 axe-core，並使用實際被驗收的瀏覽器。完整報告包含需人工判斷項目。用 `python app/validation/run-master-qa.py chrome --mobile` 重現加做的觸控模擬。
