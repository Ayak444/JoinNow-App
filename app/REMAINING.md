# JoinNow 目前尚未完成

公開 HTTPS／Neon／持久郵件佇列／Gemini／GitHub CI 已完成。公開真實信箱驗證、忘記密碼與信箱變更三流程，以及獨立 Neon 分支的完整還原演練，也已驗收；不再列為待實作。

| 優先 | 尚待完成／驗收 | 目前已有與界限 |
| --- | --- | --- |
| 1 | 首次定時備份、跨平台獨立告警與持續 RPO 觀察 | GitHub 私有加密備份每日 02:17／保留 7 天已啟用，首次手動成品下載、認證解密及獨立 Neon 還原已驗；每六小時新鮮度檢查與真實失敗通知收件已驗。首個定時觸發尚待發生；兩份 workflow 同在 GitHub，跨平台獨立故障偵測仍待設定 |
| 2 | 500 活動隔離公網負載與休眠冷啟動 | 現有 7 活動的 Render 暖機唯讀測試：5／20 客戶共 75 次全成功，20 客戶 P95 約 0.8821 秒；500 活動／20 客戶本機測試曾通過，仍未在隔離公開 Render 上驗同等資料量；冷啟動另待適當驗收時段 |
| 2 | 實體手機、Safari 與完整跨瀏覽器活動流程 | 真實郵件三流程由使用者在 Windows Chrome／Edge 完成；公開郵件頁 Chrome／Edge／Firefox × 1440／390／320px 共 36 案例無溢出及 JS 錯誤。實體手機郵件跳轉、Safari、Firefox 完整發布→申請→核准仍待驗；密碼重設的實體跨裝置登出另待補驗 |

免費方案休眠期間不保證準時執行排程。UptimeRobot HTTP 健康監控不替代資料備份與 RPO 監測；不靠保活流量驗證冷啟動。OpenAI 已依使用者選擇由 Gemini 取代，聊天、金流與模型訓練屬原先排除範圍。

獨立還原分支暫留供檢閱，可在 Neon Console 確認名稱後刪除 `restore-qa-20261104`；正式分支與 Render DATABASE_URL 均保留。

設定：[Neon／Render 手冊](../deploy/POSTGRES_RENDER.md)、[還原驗收步驟](../deploy/RESTORE_ACCEPTANCE.md)。證據：[真實郵件](validation/email-live-acceptance.json)、[公網效能](validation/public-read-load-qa.json)、[Neon 還原](validation/neon-restore-acceptance.json)、[視覺自檢](validation/mail-design-review.json)。

備份設定、手動執行與還原步驟：[私有加密備份](../deploy/OFFSITE_BACKUP_PLAN.md)。


2026-11-05 設計盤點：目前需求內主要頁面與例外狀態已補齊，本機 288 個畫面案例與公開 108 個匿名畫面案例通過，詳見 [DESIGN_STATUS.md](DESIGN_STATUS.md)。實體手機／Safari、跨平台備份監控及公開大量資料效能仍維持上表未完成狀態；自動瀏覽器尺寸測試不替代實機。
