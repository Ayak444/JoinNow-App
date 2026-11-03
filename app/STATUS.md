# JoinNow 目前狀態

更新 2026-11-03。完整剩餘清單見 [REMAINING.md](REMAINING.md)，操作步驟見 [Neon／Render 手冊](../deploy/POSTGRES_RENDER.md)。

| 範圍 | 結果 |
| --- | --- |
| 核心活動與會員功能 | 已實作，包含限流、分頁、推薦、AI 草稿、私人紀錄與帳號安全 |
| PostgreSQL | 明確 backend、schema 11、Neon pooler 相容；Neon PostgreSQL 18（Singapore）verify-full 連線及建表通過 |
| 真實資料搬移 | 使用者明確授權後，2 位會員、7 個活動及關聯資料匯入 Neon；本機保留，雲端舊 Session 失效、示範已知密碼停用 |
| 持久郵件佇列 | job 與 AES-GCM payload 同交易保存 PG；lease／重試／到期與終止刪除內容已驗，Render 不依賴本機 spool |
| 備份工具 | PG 一致性加密匯出、空目的端還原與 SQLite 搬移已在隔離 PG 演練；異地自動排程及 Neon 分支還原另待驗收 |
| Gemini | 真實 CLI 與 Chrome／Edge 表單帶入、還原及響應式驗收已通過 |
| 郵件 | Resend SMTP 單封收件曾確認；Brevo HTTPS 介接已驗，設定存在但真實權限與收件仍待核對 |
| Render | 使用者已確認 JoinNow 工作區；Docker 的 PORT／非 root／啟動防護與 health endpoint 已完成，公開 Live 與重啟驗收待記錄 |
| 測試 | SQLite 126 項（2 項 PG 專屬略過）、PG 123 項通過；新增 Render 代理檢查後須核對最終 CI |
| GitHub | 私有 Ayak444/JoinNow-App；Windows／Linux／PG／Docker CI 已配置，遠端最新結果以 Actions 為準 |

不修改 Trading_bot_website、不買網域或付費資源。Render Free 休眠期間停止排程，待寄內容保留在 Neon，喚醒後續處理；不以保活繞過限制。
