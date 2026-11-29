# JoinNow 目前尚未完成

2026-11-18 全站重構的實作、驗收與最新未完成項目，請見 [全站重構交付紀錄](docs/MASTER_REFACTOR.md)。

## 歷史維運與驗收紀錄

公開 HTTPS／Neon／持久郵件佇列／Gemini／GitHub CI 已完成。公開真實信箱驗證、忘記密碼與信箱變更三流程，以及獨立 Neon 分支的完整還原演練，也已驗收；不再列為待實作。

| 優先 | 尚待完成／驗收 | 目前已有與界限 |
| --- | --- | --- |
| 1 | 跨平台獨立告警啟用與持續 RPO 觀察 | 12 次定時備份、28 次定時新鮮度檢查全成功；最新定時成品下載／SHA-256／認證解密通過。最長備份間隔 27.426 小時；獨立心跳接線已備妥，但仍需建立 Healthchecks 免費 Check、設定 Secret 並確認通知。詳見 deploy/OPERATIONS_ACCEPTANCE_20261116.md |
| 2 | 500 活動隔離公網負載與休眠冷啟動 | 現有 7 活動的 Render 暖機唯讀測試：5／20 客戶共 75 次全成功，20 客戶 P95 約 0.8821 秒；500 活動／20 客戶本機測試曾通過，仍未在隔離公開 Render 上驗同等資料量；冷啟動另待適當驗收時段 |
| 2 | 實體手機、Safari 與完整跨瀏覽器活動流程 | 真實郵件三流程由使用者在 Windows Chrome／Edge 完成；公開郵件頁 Chrome／Edge／Firefox × 1440／390／320px 共 36 案例無溢出及 JS 錯誤。實體手機郵件跳轉、Safari、Firefox 完整發布→申請→核准仍待驗；密碼重設的實體跨裝置登出另待補驗 |

免費方案休眠期間不保證準時執行排程。UptimeRobot HTTP 健康監控不替代資料備份與 RPO 監測；不靠保活流量驗證冷啟動。OpenAI 已依使用者選擇由 Gemini 取代，聊天、金流與模型訓練屬原先排除範圍。

獨立還原分支暫留供檢閱，可在 Neon Console 確認名稱後刪除 `restore-qa-20261104`；正式分支與 Render DATABASE_URL 均保留。

設定：[Neon／Render 手冊](../deploy/POSTGRES_RENDER.md)、[還原驗收步驟](../deploy/RESTORE_ACCEPTANCE.md)。證據：[真實郵件](validation/email-live-acceptance.json)、[公網效能](validation/public-read-load-qa.json)、[Neon 還原](validation/neon-restore-acceptance.json)、[視覺自檢](validation/mail-design-review.json)。

備份設定、手動執行與還原步驟：[私有加密備份](../deploy/OFFSITE_BACKUP_PLAN.md)。


2026-11-05 設計盤點：目前需求內主要頁面與例外狀態已補齊，本機 288 個畫面案例與公開 108 個匿名畫面案例通過，詳見 [DESIGN_STATUS.md](DESIGN_STATUS.md)。實體手機／Safari、跨平台備份監控及公開大量資料效能仍維持上表未完成狀態；自動瀏覽器尺寸測試不替代實機。


本輪最終結果：備份補強 CI [43826199100](https://github.com/Ayak444/JoinNow-App/actions/runs/43826199100) 的四項工作均 success；新 workflow 的真實手動備份 [43826198465](https://github.com/Ayak444/JoinNow-App/actions/runs/43826198465) success 並有未過期加密成品。最新統計為 12 次定時備份、28 次定時 freshness 全成功；最新定時成品再次下載／SHA-256／認證解密通過。外部監控 Secret 尚未設定，維持待使用者操作。


四項新功能已於本輪上線，參見 [功能規則與驗收](ENGAGEMENT_FEATURES.md)。實體手機行事曆匯入仍需使用者以自己的 Apple／Google／Outlook 檢查；私人 iCal 訂閱仍是另行提案；QR 報到現已實作並上線。舊 Neon 演練分支憑證失效，後續若需再演練請更新私有 deploy/.env.restore，勿改 Render 正式 DATABASE_URL。


2026-11-17：QR 報到、活動複製與獨立系列活動已實作、部署並通過上述自動驗收，參見 [功能與證據](EVENT_TOOLS.md)。尚待使用者以實體 iPhone／Android 確認 HTTPS 相機授權、鏡頭掃碼及照片選取；Safari、實際行事曆匯入、隔離公網大量資料效能與冷啟動、獨立 Healthchecks 告警仍如上表。原還原分支過往已完成演練，但目前憑證失效，若要重做須更新私有設定。
