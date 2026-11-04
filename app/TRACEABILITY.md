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
