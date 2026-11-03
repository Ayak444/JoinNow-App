# JoinNow 目前狀態

更新 2026-11-03。完整剩餘清單見 [REMAINING.md](REMAINING.md)，歷史紀錄見 [docs/IMPLEMENTATION_HISTORY.md](docs/IMPLEMENTATION_HISTORY.md)。

| 範圍 | 目前結果 |
| --- | --- |
| 核心活動與會員功能 | 已實作，包含限流、分頁、推薦、AI 草稿、私人紀錄與帳號安全 |
| Gemini | 真實 CLI 與 Chrome／Edge 表單帶入、還原及響應式驗收通過；網站已載入使用者的私有 Gemini 設定 |
| Resend SMTP | 單封真實寄信且使用者核對收到；測試寄件人不能任意寄其他信箱 |
| Brevo HTTPS 寄信 | 為 Render Free 新增介接與回歸；Key／寄件人驗證及真實收件尚待設定 |
| 公開 HTTPS | 本機容器 TLS 曾通過；使用者選 Render 及另一工作區，還沒有 JoinNow 公開服務 |
| 資料與佇列 | SQLite、本機私有 spool、備份／還原已驗；Render Free 的外部資料持久化仍待適配與驗收 |
| 測試 | 本機 120 項回歸通過；500 活動／20 客戶負載、Chrome／Edge 與手機尺寸已驗，實體手機與公網負載待驗 |
| Git／文件 | 本機已版本化與追溯；新私有遠端 Ayak444/JoinNow-App 已推送；Windows／Linux 回歸與 Docker 雲端 CI 全數通過 |

尚未完成：Render Free 的 PostgreSQL／私有 outbox 適配、新工作區、公開部署、Brevo 實際權限與收件、公開帳號郵件三流程、雲端安全與復原、異地備份與外部告警、實體手機及公網負載。沒有宣稱已上線或全部完成。

使用者選擇不使用 Gmail 應用程式密碼，也不使用既有 Trading_bot_website 工作區；不會變更該工作區資源。不購買網域、不建立付費資源、不以保活繞過免費休眠限制。設定順序見 [Render 免費設定](../deploy/RENDER_FREE_SETUP.md)。


GitHub：本專案使用新的私有儲存庫 https://github.com/Ayak444/JoinNow-App ，main 分支；原有公開 JoinNow 庫保留不動。完整步驟見根目錄 SETUP_GUIDE.md。Render 授權此新私有庫後即可選取專案，但還需完成外部資料持久化才能安全上線。
