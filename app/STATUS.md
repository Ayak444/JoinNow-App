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
| Render | JoinNow 工作區已建立 joinnow-app Free（Singapore）；Docker 建置通過，/readyz 已確認；最新執行環境缺 DATABASE_URL、JOINNOW_QUEUE_KEY，待補值後驗收 Live |
| 測試 | SQLite 127 項（2 項 PG 專屬略過）、PG 124 項通過；新增 Render 代理檢查已通過最終 CI |
| GitHub | 私有 Ayak444/JoinNow-App；Windows／Linux／PG／Docker CI 四項真實執行全通過，程式提交 eb65b44 |

不修改 Trading_bot_website、不買網域或付費資源。Render Free 休眠期間停止排程，待寄內容保留在 Neon，喚醒後續處理；不以保活繞過限制。


Render Dashboard：https://dashboard.render.com/web/srv-dbkulhp5efls73fnp6ag 。`/readyz` 已確認設定正確；使用者已操作匯入，但新版安全診斷仍顯示 `DATABASE_URL`、`JOINNOW_QUEUE_KEY` 缺值，故尚未 Live。請確認 Environment Variables 的匯入視窗按下 Add／Import、列表出現 12 個非空欄位，再儲存部署；放在 Secret Files 不會自動成為變數。原 Queue Key 保持不變，不重新產生。

本機 Linux Docker 到 Neon 初始化已通過。Neon 兩個獨立應用程序啟動後，2 位會員、7 個活動及加密合成郵件內容均保留；測試工作零投遞且已移除。Chrome／Edge 1440／390／320px 已等待真實活動與推薦資料載入後檢查，沒有橫向溢出或 JavaScript 錯誤；這是本機連 Neon 的結果，不能代替 Render 公開站驗收。

第一份 Neon 加密離站備份已下載至本機 app/data/cloud-backups（Git 忽略）；異地自動排程仍待設定。Render 部署 eb65b44 的 Windows／Linux／PostgreSQL／Docker 四項 CI 全通過。
