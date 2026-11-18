# 需求與測試追溯

基準：SRS 0.1（抽出文字保存在 `docs/SRS-baseline.txt`）；本輪增量 R10，2026-11-03。SRS 仍含待小組確認事項，本文件不代替團隊簽核。

| UR／FR | 實作入口 | 自動驗證 |
| --- | --- | --- |
| UR-01／FR-01 身分驗證 | server.py、auth_guard.py、session_manager.py | test_server.test_authentication_and_privacy；test_auth_guard.py；test_sessions.py |
| UR-01／FR-02 個人偏好 | server.py、static/profile.js | test_profile_roundtrip_private_and_clearable；test_profile_invalid_changes_are_atomic |
| UR-02／FR-03 發布條件 | server.py、schema.sql | test_validation_capacity_search_profile；test_coordinate_validation_and_online_roundtrip |
| UR-02、05／FR-04 管理權限與狀態 | server.py | test_closed_completed_and_host_removal；test_validation_capacity_search_profile |
| UR-03／FR-05 搜尋與詳情 | matching.py、pagination.py、static/discovery.js | test_search_time.py；test_distance_filter_sort_and_unknown_locations；test_release.test_activity_pages_bounded_and_stable；validation/check-pagination.cjs |
| UR-04／FR-06 申請 | server.py | test_pending_duplicate_rejection_and_leave_history；test_authentication_and_privacy |
| UR-05／FR-07 核准 | server.py、schema.sql | test_last_seat_parallel_approval；test_deadline_rechecked_at_approval；test_approval_rolls_back_when_notification_fails |
| UR-05／FR-08 拒絕 | server.py | test_pending_duplicate_rejection_and_leave_history；test_deadline_rechecked_at_approval |
| UR-04、05／FR-09 退出移除 | server.py、schema.sql | test_pending_duplicate_rejection_and_leave_history；test_closed_completed_and_host_removal |
| UR-06／FR-10 通知提醒 | notifications.py、operations.py、static/inbox.js | test_notifications_reminders_and_csrf；test_inbox_single_read_permissions_and_snapshot_bulk_read；test_release.test_scheduler_heartbeat_backup_and_reminder |
| UR-06／FR-11 私人紀錄 | pagination.py、dashboard.py、static/workspace.js | test_release.test_workspace_sql_pages_and_scope；test_workspace_is_private_and_counts_host_reviews；test_workspace_end_time_does_not_complete_activity；test_workspace_keeps_accepted_then_left_history；瀏覽器三頁與空狀態驗收 |

表中未寫檔名的 `test_*` 方法均在 `test_server.py`；整套用 `python -m unittest discover -s app -p "test_*.py"` 執行。

| 業務規則 | 證據 |
| --- | --- |
| BR-01 名額含發起人、只計 ACTIVE | 建立活動 HOST 紀錄；test_validation_capacity_search_profile、test_last_seat_parallel_approval |
| BR-02 狀態與歷史保留 | test_pending_duplicate_rejection_and_leave_history；workspace 紀錄頁 |
| BR-03 申請／參與 0..1 關係 | schema.sql 唯一約束；test_last_seat_parallel_approval、test_pending_duplicate_rejection_and_leave_history |
| BR-04 會員及活動一致 | schema.sql 關聯／trigger 與權限檢查；test_authentication_and_privacy、test_closed_completed_and_host_removal |
| BR-05 審核時重新檢核，不自動拒絕 | test_deadline_rechecked_at_approval、test_last_seat_parallel_approval |

| 非功能需求 | 可重現證據 | 尚未驗收 |
| --- | --- | --- |
| NFR-01 一致性 | 並行最後名額、失敗回滾、自動測試 | 正式流量下長期觀察 |
| NFR-02 安全 | 限流、Cookie、權限、token 一次性；test_proxy_source.py；https-local.json | 公開受信任網域 HTTPS、真實供應商驗收 |
| NFR-03 效能 | load_test.py；validation/load-test.json：500／20，P95 1.3664s | 實際主機與網路的負載 |
| NFR-04 相容 | browser-pagination.json；Chrome／Edge 1440、390、320px，截圖與頁面錯誤檢查 | 實體手機發布→申請→核准完整流程、Safari／Firefox 非本輪涵蓋 |
| NFR-05 復原 | test_release.py；restore-drill.json 全表比對與還原啟動；每日備份排程 | 異地備份、正式環境持續 RPO 監測 |
| NFR-06 可維護 | Git 初始基準、README、此文件、schema v10 additive migration、CI 定義 | 遠端平台設定後的 CI 實際執行與同儕審查 |

本輪新增 R10-PAGE（分頁）、R10-MAIL（持久郵件）、R10-OPS（部署／備份／監控）、R10-QA（實測與追溯）對應原 FR-05、FR-10、FR-11、NFR-02～06。SMTP 只到供應商接受不等於收件，驗收須保存收件者確認；OpenAI 必須 mode=openai 才通過，離線 fallback 不算真實驗收。

Git 工作方式：從基準分支建立 `feature/<項目>`，變更時更新相對需求、測試與 STATUS，測試通過後提交；多人整合透過遠端 PR 審查。初始提交記錄現有基準，不重建過往不存在的歷史。


Gemini 擴充：test_gemini.py 驗證供應商隔離、私有設定優先與輸出／失敗契約。2026-11-03 的 gemini-live.json、gemini-browser-live.json 已完成真實服務及表單帶入，不以本機 fallback 計為成功；替代原本待驗的 OpenAI 生成服務。SMTP 真實收件已確認，公開 HTTPS 帳號郵件與實體手機仍待外部環境。


| 需求 | 實作 | 驗證 |
| --- | --- | --- |
| PostgreSQL／Neon 持久資料 | database.py、schema_postgres.sql、cloud_start.py | run_postgres_tests.py：122 項 HTTP／交易回歸 |
| 雲端私有郵件 payload | mail_queue.py、queue_crypto.py | test_cloud.PostgresPersistenceTests；test_release 的重試／lease／rollback |
| 搬移、加密備份與空目的端復原 | cloud_data.py | test_sqlite_migration_encrypted_export_restore_and_empty_target_guard |
| Render 防止 ephemeral SQLite | cloud_start.py、deploy/Dockerfile | test_cloud_refuses_ephemeral_sqlite_and_forces_secure_cookie；Docker 建置 |


| 增補需求（2026-11-04） | 實作 | 驗證／界限 |
| --- | --- | --- |
| NFR-05 外部 HTTP 監控相容 | server.Handler.do_HEAD、無本文回應、API HEAD 拒絕交易 | test_http_monitor.py；validation/uptime-monitor-qa.json：公開修正前 501／修正後 200，真正失敗保留 404／503；後台 Up 與告警收件另待確認 |
| NFR-02 公開真實帳號郵件 | email_account.py、recovery.py、Brevo 持久佇列 | validation/email-live-acceptance.json：使用者收信確認與 Neon 狀態分別記錄，未完成流程不算通過 |


| 本輪完成項目（2026-11-04） | 實作／操作 | 驗收證據 |
| --- | --- | --- |
| 公開帳號郵件 E2E | Brevo、email_account、recovery、人工真實收信 | validation/email-live-acceptance.json：三流程、新舊憑證與重用拒絕；Windows Chrome／Edge |
| 郵件頁響應式與視覺品質 | 既有 CSS／插圖／品牌、鍵盤與 reduced motion | validation/mail-public-ui-qa.json：3 瀏覽器 × 3 尺寸 × 4 畫面；validation/mail-design-review.json 八項自檢，實體手機另待驗 |
| NFR-03 公網暖機效能 | database.py 交易設定合併與雲端有上限連線池；server.py 斷線處理 | test_cloud 的池重用／回滾／斷線恢復／SET LOCAL 隔離；test_http_monitor 斷線不重複回應；validation/public-read-load-qa.json |
| NFR-05 Neon 真實還原 | cloud_data.py、獨立空 schema、無外寄回呼 | validation/neon-restore-acceptance.json：15 表內容、Session、序號、HTTP、非空拒絕、跨程序佇列；非完整 RTO 或持續 RPO |


| 本輪備份需求 | 實作 | 真實驗收 |
| --- | --- | --- |
| 異地定時加密保存 | .github/workflows/offsite-backup.yml；cloud_data.export 唯讀快照，專用 Secrets，7 日私有 artifact | validation/offsite-backup-setup.json：首次手動備份、下載摘要、認證解密；首次定時觸發另待觀察 |
| 真正從異地成品復原 | 下載 GitHub ZIP → 認證解密 → 獨立 Neon 分支新空 schema | validation/offsite-backup-restore.json：15 表、Session、安全差異、序號、HTTP、非空拒絕、跨程序佇列 |
| 備份新鮮度與失敗通知 | backup-watchdog.yml、backup_watchdog.py、test_backup_watchdog.py | 正常／受控失敗／恢復 run 均已驗，使用者確認實際通知；同 GitHub 平台的界限與持續 RPO 明記待驗 |


## 2026-11-05 介面補齊與公開驗收

目前需求內主要頁面與共用互動狀態已補齊；詳見 [設計盤點](DESIGN_STATUS.md)。完成草稿離開保護、品牌確認框、單次提交與忙碌狀態、載入骨架、失敗重試、未登入引導、空結果操作、密碼顯示及手機尺寸修正。同分頁開啟新的郵件連結會正確進入既有驗證流程並清除 fragment。

- 本機 Chrome／Edge／Firefox × 1440、768、390、320px × 24 狀態，共 288 個畫面案例；另有 6 組核心互動、12 組登入控制項與 3 組管理操作驗證。沒有頁面 JavaScript 錯誤或橫向溢出。
- 公開網站同三瀏覽器、四寬度，共 108 個匿名畫面案例通過；直接使用上線程式，未覆寫回應內容，未建立帳號、修改活動或寄信。
- 本機 Python 共執行 138 案例，134 通過、4 個 PG 專用案例因隔離環境未提供 PostgreSQL 而跳過；前端 ES module 語法檢查通過。
- Render 版本 `1282f317fda9e864d7e5f07e8864057e321eac2e` 已 Live，部署 `dep-dblmp9ijnfac73a5ff70`。9 份公開前端檔案內容核對一致；首頁與兩個健康端點 GET／HEAD 均 200；私有 QA 路徑回 404。
- GitHub CI run [41877164298](https://github.com/Ayak444/JoinNow-App/actions/runs/41877164298) 的最終狀態以 GitHub／github-delivery.json 為準。本次部署依本機驗證手動觸發，未把排隊當作通過，未調高付費額度。

證據：`validation/design-completion-matrix.json`、`design-completion-interactions.json`、`design-completion-supplemental.json`、`design-completion-colors.json`、`design-completion-public.json`、`design-completion-deployment.json`。

這些是目前需求與可測環境的設計驗證，不是獎項、全站 WCAG 或實體手機認證。仍需使用者實體手機／Safari 的完整操作確認；500 活動公開負載／冷啟動、首次自動備份排程與獨立平台告警屬營運驗收，維持 REMAINING.md 的未完成狀態。


## 2026-11-16 CI 與自動備份追核

上輪設計來源 1282f31 的四項 CI 已 success，不再是排隊。12 次真正 schedule 備份及 28 次 schedule freshness 全成功；最新定時成品已下載、核對 GitHub SHA-256 並在記憶體認證解密，15 表完整。實際備份最長間隔 27.426 小時、監控最長間隔 15.5 小時，不能宣稱準時或保證 RPO。

新增只在快照認證與成品上傳完成後執行的 Healthchecks 可選心跳，本機 6 項新測試及 4 項既有監控測試通過。尚未設定外部帳號／Secret，未送心跳、不宣稱外部告警已啟用。UI 沒有修改，Render 仍為既有設計來源。

操作：[逐步啟用獨立監控與剩餘驗收](../deploy/OPERATIONS_ACCEPTANCE_20261116.md)；證據：[operations-acceptance-20261116.json](validation/operations-acceptance-20261116.json)；新功能建議：[FEATURE_ROADMAP.md](FEATURE_ROADMAP.md)。本輪新程式 CI 結果另行補記，不能以舊來源 CI 成功代替。


本輪最終結果：備份補強 CI [43826199100](https://github.com/Ayak444/JoinNow-App/actions/runs/43826199100) 的四項工作均 success；新 workflow 的真實手動備份 [43826198465](https://github.com/Ayak444/JoinNow-App/actions/runs/43826198465) success 並有未過期加密成品。最新統計為 12 次定時備份、28 次定時 freshness 全成功；最新定時成品再次下載／SHA-256／認證解密通過。外部監控 Secret 尚未設定，維持待使用者操作。


## 四項活動功能增量

新增核准後私有行事曆、候補與遞補、收藏與主題追蹤、私人出席紀錄。詳見 [功能與驗收](ENGAGEMENT_FEATURES.md)。132 個畫面及隔離 HTTP 案例通過；CI／部署結論另行補記，不能沿用前版成功狀態。


## 本輪最終驗收與上線

來源 `b7c4a5e368ab9240fdd858fb78163bf172030fb9` 已推送，Render 部署 `dep-dbtbs7hsrm7s73ar4kog` 已 Live。首頁與健康端點 GET／HEAD 均正常；11 份前端資產內容核對一致，Python 與驗收腳本私有路徑回 404。上線後觀察期間沒有應用程式 error 日誌。

- [四項 CI](https://github.com/Ayak444/JoinNow-App/actions/runs/43830810553) 全 success：Linux／Windows 各執行 156 案例，其中 151 通過、5 個 PG 專用跳過；獨立臨時 PostgreSQL 執行 153 案例全通過，涵蓋四個新表的加密備份還原與舊 15 表備份相容；容器建置成功。
- 本機三瀏覽器 × 四寬度 × 11 新狀態 = 132 畫面通過；公開站同樣三瀏覽器、四寬度的 108 匿名畫面通過，沒有頁面 JS 錯誤或橫向溢出。
- 公開 HTTPS／Neon 的 20 項真實 API 檢查通過：核准前／退出後下載拒絕、私有 .ics、實際候補遞補與席位保留、重複確認拒絕、收藏與追蹤通知、主辦出席登記與個人紀錄。使用 3 個 .invalid 合成帳號及 2 個專用活動；均已精確清除，未呼叫寄信或 AI、未修改既有會員資料。
- [部署後備份](https://github.com/Ayak444/JoinNow-App/actions/runs/43831691112) success；下載成品 SHA-256 與 GitHub 相符、記憶體認證解密成功，全部 19 表包含新四表，沒有輸出明文或還原到正式庫。
- 本機 8000 原本未啟動，已先備份既有 SQLite、確認沒有待寄郵件，載入原本私有設定啟動新版。專用 8013 設計驗收服務於完成後關閉。

證據：`validation/engagement-release.json`、`engagement-ui-acceptance.json`、`engagement-public-ui.json`、`engagement-public-acceptance.json`、`engagement-deployment.json`、`engagement-backup-acceptance.json`。

使用入口：核准活動詳情 → 加入行事曆；我的活動 → 我的收藏／候補進度／追蹤主題；發起人活動詳情下方 → 候補審核／出席紀錄。

仍未宣稱完成：實體手機／Safari、Apple／Google／Outlook 的實際檔案匯入、私人 iCal 訂閱、QR 掃描。原 Neon 還原分支的憑證需更新才能重做該分支演練；本輪 PostgreSQL CI 不冒充該分支驗收。


## QR 報到、複製與系列活動增量

新增私人短效 QR、主辦核對後報到、明確確認的活動複製、每週／每兩週／每四週 2～12 場系列；預覽所有日期，每場獨立招募與報到。詳見 [功能與驗收](EVENT_TOOLS.md)。本機 167 案例與 156 個畫面結果已記錄；CI／部署不沿用前版結論。


## 2026-11-17 QR 報到與系列活動最終上線驗收

來源 `bec8f9d6c7cdf351c1df35ad27b357241f398291` 已推送；Render 部署 `dep-dbu5ja67bikc738ccbfg` 已 Live。新增 QR 報到、活動複製、2～12 場獨立系列；使用說明見 [EVENT_TOOLS.md](EVENT_TOOLS.md)。

- [四項 CI](https://github.com/Ayak444/JoinNow-App/actions/runs/44094753251) 全 success：Linux／Windows 各執行 167 案例，161 通過、6 個 PostgreSQL 專用跳過；獨立臨時 PostgreSQL 執行 164 案例全通過，包含系列備份還原、舊 19 表相容及 QR 票券撤銷；容器建置成功。
- 本機 Chrome／Edge／Firefox × 1440／768／390／320px × 13 狀態，共 156 畫面通過；真實下載的 QR PNG 經本機 jsQR 解碼，核對姓名後才確認出席。相機拒絕與虛擬串流為受控情境，不冒充實機。照片辨識後同步正確短碼，320px 按鈕與系列設定已調整。
- 公開 HTTPS／Neon 共 23 項真實 API 檢查通過：權限、預覽不寫入、重複確認、更新／退出／手動更正撤銷、僅保存摘要、複製不帶名單、臺北日期與每週間隔、發布重試不重複、系列通知合併、單場編輯及參與狀態獨立。2 個合成帳號、5 場活動均已精確清除；未呼叫郵件或 AI，未修改既有會員。首次驗收腳本以微秒比對，已改為與 API 相同的秒精度後通過，產品日期沒有改動。
- 公開站三瀏覽器 × 四尺寸的 108 匿名畫面通過，沒有 JS 錯誤、橫向溢出或業務寫入；14 份前端資產核對一致，首頁／健康端點 GET／HEAD 正常，Python 與驗收腳本路徑 404。上線後觀察期間沒有應用程式 error 日誌。
- [部署後加密備份](https://github.com/Ayak444/JoinNow-App/actions/runs/44095769369) success：成品 SHA-256 與 GitHub 一致、記憶體認證解密成功，22 表含新增三表。未輸出明文或還原到正式庫。舊還原分支憑證仍須更新，不能以 CI 冒充該分支演練。

證據：`validation/event-tools-release.json`、`event-tools-ui.json`、`event-tools-public.json`、`event-tools-public-ui.json`、`event-tools-deployment.json`、`event-tools-backup.json`。

仍需實機確認：iPhone／Android 的相機授權、鏡頭對焦及照片選取、Safari 完整流程；既有行事曆 Apple／Google／Outlook 實際匯入亦維持待實機驗收。免費 Render 冷啟動與既有獨立告警設定不因本輪功能而變成已完成。


2026-11-18：使用者旅程優化已實作。登入接續、固定主要操作、待審摘要捷徑、組合搜尋及卡片收藏入口，見 [使用旅程檢視](USER_JOURNEY_REVIEW.md) 與 `validation/journey-ui.json`。本機 87 畫面與 168 回歸案例完成；公開部署與驗收已完成，詳見本頁最終公開驗收。


## 最終公開驗收 · 2026-11-18

來源 `2b4b1c145ab58f8d5473a285e1f0b68ff480e348`，Render `dep-dbuidbm7bikc73a212f0` 已 Live。[四項 CI](https://github.com/Ayak444/JoinNow-App/actions/runs/44150777307) 全 success：Linux／Windows 各 168 案例（162 通過、6 個 PostgreSQL 專用跳過）；PostgreSQL 165 案例全通過；容器建置成功。本機最終版 87 畫面及 9 項互動斷言通過。

公開站驗收 25 項真實 API，新增待審篩選驗證只回傳當事人活動；連同 QR、複製、系列等既有流程通過。2 個 .invalid 合成帳號、5 場專用活動均已清除，未修改既有會員，未呼叫郵件或 AI。Chrome／Edge／Firefox × 1440／768／390／320px 的 108 匿名畫面通過，沒有 JS 錯誤、橫向溢出或業務寫入。17 份前端資產與本機一致，健康端點正常；上線後觀察期間沒有應用程式 error 日誌。

本輪沒有 schema 或郵件排程調整；最新同來源的定時加密備份與 freshness 檢查 success，不額外觸發付費資源。這是 workflow 狀態核對，沒有冒充本輪重新下載備份及還原演練。原本的實體手機／Safari、行事曆實機匯入與獨立外部告警仍依 REMAINING.md 保留。

證據：`validation/journey-release.json`、`journey-ui.json`、`journey-public.json`、`journey-public-ui.json`、`journey-deployment.json`。本機 8000 已載入原私有設定並提供新版模組。


2026-11-18：發布活動、通知中心與個人設定的操作優化已實作，詳見 [使用旅程檢視](ACCOUNT_JOURNEY_REVIEW.md) 與 `validation/account-journey-ui.json`。本機 123 畫面／39 項操作及 168 回歸案例完成；公開結果已通過，詳見本頁最終驗收。


## 最終公開上線與驗收 · 2026-11-18

來源 `f1085a89c382c345a0bcfa59aa135342b13f222e` 已推送，Render `dep-dbuiom2fngtc73cu0vcg` 已 Live。[四項 CI](https://github.com/Ayak444/JoinNow-App/actions/runs/44238598541) 全 success：Linux／Windows 各執行 168 案例（162 通過、6 個 PostgreSQL 專用跳過），PostgreSQL 165 案例全通過，容器建置成功。

本機最終版 123 畫面／39 項操作通過。公開 HTTPS 以 Chrome／Edge／Firefox、1440／390px 實際登入並完成發布、保存個人資料、提醒直達／保護／保存、近期活動收合、未讀篩選及全部已讀，共 60 畫面／18 項互動通過，無回應替換、無 JS 錯誤及橫向溢出。2 個獨立 .invalid 合成帳號及 6 場活動均已精確清除，沒有修改既有會員；公開驗收未呼叫 AI 或郵件流程。

20 份相關前端資產與本機內容一致，首頁／健康端點 GET／HEAD 正常，Python 與驗收私有路徑 404；上線後觀察期間無應用程式 error 日誌。本機 8000 已先備份資料並確認無待寄郵件，再載入原私有設定重啟新版路由。沒有新增資料表、外部服務或環境變數。

證據：`validation/account-release.json`、`account-journey-ui.json`、`account-public-acceptance.json`、`account-public-ui.json`、`account-deployment.json`。仍需實體手機與 Safari 確認，既有營運未完成項目見 REMAINING.md。


2026-11-18：候補、QR 報到及主辦管理優化已實作。本機 147 畫面、24 項操作與 169 回歸案例完成，規則及重現見 [HOST_FLOW_REVIEW.md](HOST_FLOW_REVIEW.md)。公開結果已通過，見本頁最終結果。


## 最終公開部署與驗收 · 2026-11-18

來源 `c544ba4391ec6ab5a16a1c387f31813ea051a352` 已推送，Render `dep-dbuje2cipgvc7393vclg` 已 Live。[四項 CI](https://github.com/Ayak444/JoinNow-App/actions/runs/44241967091) 全 success：Linux／Windows 各執行 169 案例（163 通過、6 個 PostgreSQL 專用跳過），PostgreSQL 166 案例全通過，容器建置成功。

本機最終版 147 畫面／24 項完整流程及 6 項受控媒體清理通過；另外補跑既有 QR／複製／系列的 156 畫面與登入接續使用旅程的 87 畫面，均通過。舊腳本已改用新的模式選擇器；這是驗收腳本對齊，沒有新增業務修改。

公開 HTTPS 使用 Chrome／Edge／Firefox、1440／390px，實際完成一般申請審核、候補資格審核、退出釋位、本人確認遞補、工作台直達、私人 QR PNG 下載與解碼、短碼預覽／確認、重複掃描及出席更正，共 72 畫面／12 項完整流程通過，無 JS 錯誤或橫向溢出，也未替換 API 回應。3 個獨立 .invalid 合成帳號與 6 場活動均已精確清除，沒有修改既有會員資料或呼叫郵件／AI。

正式站原有註冊額度一度不足，已等待自然恢復才建立測試帳號；沒有放寬、重設或繞過產品限流。短期限到期 fixture 與虛擬鏡頭測試只在本機隔離資料執行，不在正式資料庫縮短邀請期限。

18 份相關前端資產與本機一致，首頁／健康端點 GET／HEAD 正常；上線後觀察期間無應用程式 error 日誌。首次部署在程式啟動訊息出現前即逾時，重試相同來源後正常 Live；未修改環境或程式來規避問題。本機 8000 已先備份、確認無待寄信，再載入原私有設定重啟新版。沒有新增資料表、外部服務或環境變數。

證據：`validation/host-flow-release.json`、`host-flow-ui.json`、`host-public-acceptance.json`、`host-public-ui.json`、`host-flow-deployment.json`、`host-legacy-events.json`、`host-legacy-journey.json`。實體手機鏡頭與 Safari 仍待實機驗收；其他營運剩餘項目見 REMAINING.md。
