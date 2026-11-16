# GitHub 私有加密備份與告警（已啟用）

保存位置：私有 `Ayak444/JoinNow-App` 的 Actions artifact。使用者已選定此目的地，兩個專用 Secrets 已以 LibSodium sealed box 寫入，沒有提交金鑰或資料庫連線字串。

## 現在的設定

| 項目 | 設定 |
| --- | --- |
| 備份 workflow | `.github/workflows/offsite-backup.yml`，名稱 JoinNow encrypted backup |
| 頻率 | UTC `17 18 * * *`，每天臺北時間 02:17，GitHub 可能延遲排程 |
| 保存 | 每次獨立的 `joinnow-encrypted-<run_id>` 私有成品，僅含 snapshot.encrypted，保留 7 天 |
| 來源 Secret | JOINNOW_BACKUP_DATABASE_URL，來自本機 deploy/.env.postgres 的正式 Neon URL |
| 加密 Secret | JOINNOW_BACKUP_QUEUE_KEY；原本的 32-byte Key，仍另存本機私有設定，不隨備份上傳 |
| 來源讀取 | REPEATABLE READ READ ONLY；不初始化／寫入正式庫，不啟動網站／寄信工作者，不配置 AI 或寄信 Key |
| 新鮮度 workflow | `.github/workflows/backup-watchdog.yml`，名稱 JoinNow backup freshness |
| 檢查時間 | 臺北時間 02:47、08:47、14:47、20:47；只讀 GitHub metadata，使用唯讀 actions 權限 |
| 告警條件 | 最新備份失敗、沒有成功備份、成品缺失／過期／空檔，或最新有效成品超過 30 小時 |
| 通知 | 使用者已啟用 GitHub Actions Email／Only notify for failed workflows，且確認收到受控失敗通知 |
| 費用 | 未改既有方案，使用者已確認 Actions US$0＋Stop usage；驗收後 API 的本月 Actions 淨計費仍為 0 |

## 本次真正做過的驗收

1. [首次備份](https://github.com/Ayak444/JoinNow-App/actions/runs/41784671571) success，產出約 20 KB 加密成品。
2. 下載原始 ZIP、核對 GitHub 提供的 SHA-256，只接受唯一的 snapshot.encrypted；本機以另存 Key 認證解密，沒有解出明文檔案。
3. 在既有獨立 Neon 演練分支的新空 schema `restore_offsite_41784671571` 還原此下載成品；15 表內容、預期的 Session 清除、序號、隔離 HTTP、跨程序合成佇列及非空目的端拒絕通過，零外寄，正式 /readyz 正常。
4. [正常新鮮度檢查](https://github.com/Ayak444/JoinNow-App/actions/runs/41785432024) success。
5. 經使用者明確同意，[受控通知測試](https://github.com/Ayak444/JoinNow-App/actions/runs/41785560709) 僅最後測試步驟刻意失敗，使用者確認收到信。
6. [測試後恢復檢查](https://github.com/Ayak444/JoinNow-App/actions/runs/41785795315) success。不要把受控測試紅色結果視為正式備份故障。
7. [Windows／Linux／PostgreSQL／Docker 回歸](https://github.com/Ayak444/JoinNow-App/actions/runs/41785284254) 全通過。

## 平常如何操作

1. GitHub repo → Actions → JoinNow encrypted backup；平常等待排程，需要立即備份時選 Run workflow → main，只按一次。
2. 開啟成功 run，在 Artifacts 下載該次 joinnow-encrypted 成品。記住 7 天到期會刪除成品，並非永久保留。
3. 需要確認備份狀態時，Actions → JoinNow backup freshness → Run workflow；`test_alert` 保持 false。只有刻意驗收通知時才選 true，會產生一封 GitHub 失敗通知，不會傷及資料或備份。
4. 更換來源 URL／Key 時，先核對本機私有設定，再到 repo Settings → Secrets and variables → Actions 更新對應 Secret。金鑰輪替會影響舊備份可讀性，保留舊 Key 的安全副本，不要將 Key 放到 artifact 或聊天。
5. 真正復原前，建立獨立 Neon 分支與新空 schema，先查 endpoint 與正式不同；不能直接把正式 Render URL 換成還原目標，也不能覆蓋非空資料。詳見 RESTORE_ACCEPTANCE.md。
6. 需要停用時，在 Actions 的該 workflow 選單選 Disable workflow；備份與 freshness 是兩份 workflow，停用任何一份前應確認監控與保存需求。

## 仍未算完成的部分

2026-11-16 已確認 12 次真正 schedule 備份全成功、28 次 schedule 新鮮度檢查全成功。最新定時成品下載、SHA-256 與認證解密通過；觀察到備份最長間隔 27.426 小時、監控最長間隔 15.5 小時，不保證 cron 準時。詳見 [本輪驗收與獨立監控設定](OPERATIONS_ACCEPTANCE_20261116.md)。

兩份 workflow 都在 GitHub，GitHub 本身不可用時可能無法檢查或通知。已補可選的 Healthchecks 成功心跳，但需使用者完成免費帳號、Email 通知與 JOINNOW_BACKUP_PING_URL Secret，尚未啟用／真實驗收；30 小時門檻、六小時間隔及可能延遲的排程，不代表精確或保證的 RPO。US$0 上限耗盡額度後會停止執行，需留意額度與告警，不能靠增加付費用量解決。

證據：app/validation/offsite-backup-setup.json、offsite-backup-restore.json。私有下載成品及設定只在被 Git 忽略的本機目錄；演練分支暫留供檢閱，可確認名稱後刪除，不刪正式分支。

官方參考：[成品保存](https://docs.github.com/en/actions/tutorials/store-and-share-data)、[Actions 通知](https://docs.github.com/en/subscriptions-and-notifications/how-tos/managing-github-actions-notifications)、[預算](https://docs.github.com/en/billing/concepts/budgets-and-alerts)。


本輪最終結果：備份補強 CI [43826199100](https://github.com/Ayak444/JoinNow-App/actions/runs/43826199100) 的四項工作均 success；新 workflow 的真實手動備份 [43826198465](https://github.com/Ayak444/JoinNow-App/actions/runs/43826198465) success 並有未過期加密成品。最新統計為 12 次定時備份、28 次定時 freshness 全成功；最新定時成品再次下載／SHA-256／認證解密通過。外部監控 Secret 尚未設定，維持待使用者操作。
