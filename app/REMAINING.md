# JoinNow 目前尚未完成

Render Free 公開 HTTPS、Neon PostgreSQL、加密持久郵件佇列、真實重新部署後資料及登入保留、Gemini 雲端解析、桌機／手機尺寸及 GitHub CI 均已完成，不再列為待實作。

| 優先 | 尚待完成／驗收 | 目前已有 |
| --- | --- | --- |
| 1 | 公開 HTTPS 真實郵件三流程 | Brevo HTTPS 已啟用，驗證信實際收件與帳號已驗證已核對；仍需驗證連結重用拒絕、忘記密碼／重設、信箱變更與舊信箱通知，以及新舊憑證與單次連結核對 |
| 2 | 異地自動備份、外部告警與持續 RPO | 有公開健康探針、Render 預設失敗通知、加密匯出／空目的端還原與兩份本機離站備份；UptimeRobot HEAD 501 已修正上線，後台恢復及告警收件待核對；仍缺固定異地保存目的地、獨立備份排程與持續 RPO |
| 2 | Neon 真實分支完整還原演練 | 隔離 PostgreSQL 的搬移→加密匯出→新 schema 還原→佇列處理已通過；仍需在獨立 Neon 空 branch／資料庫做一次完整雲端復原 |
| 2 | 公網負載、冷啟動與容量邊界 | 本機 500 活動／20 客戶曾通過，公開功能與重新部署已驗；尚未對 Render 做等量隔離負載與休眠喚醒計時 |
| 2 | 實體手機與其他瀏覽器 | Chrome／Edge 1440／390／320px 已驗；實體手機郵件跳轉及 Safari／Firefox 的完整活動流程待驗 |

免費方案休眠期間不保證準時執行排程；資料持久化與寄信佇列不代表已完成異地自動備份或實際收件。OpenAI 舊 quota 問題已由 Gemini 取代，不需為目前方案加值 OpenAI。聊天、金流與模型訓練屬原先排除範圍。

設定步驟：[Neon／Render 手冊](../deploy/POSTGRES_RENDER.md)；驗收證據：[render-deployment.json](validation/render-deployment.json)。
