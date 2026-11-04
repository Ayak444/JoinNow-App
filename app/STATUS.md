# JoinNow 目前狀態

公開網站：[https://joinnow-app.onrender.com](https://joinnow-app.onrender.com)。Render 的 **JoinNow** 工作區、Singapore、Free Web Service；健康檢查 `/readyz`。目前採手動部署（Auto-Deploy Off）。

| 範圍 | 已驗證結果 |
| --- | --- |
| PostgreSQL／Neon | PostgreSQL 18、verify-full TLS、資料搬移與原檔保留；公開查詢可讀既有活動 |
| 持久郵件佇列 | job／AES-GCM payload 同交易保存在 Neon；真實 Render 重新部署後密文與驗證解密不變、零合成投遞；測試工作已清除 |
| 公開 HTTPS／重啟 | 多次部署到 Live；`/healthz`、`/readyz` 回 200，會員／活動／登入 Session 均保留 |
| 來源與私有資料保護 | 嚴格 Host／Origin、跨來源寫入拒絕、Secure／HttpOnly／SameSite Cookie；私有設定與 DB 路徑均 404 |
| 桌機與手機尺寸 | Chrome／Edge 的 1440／390／320px 探索、登入、我的活動與通知已驗；公開郵件頁另完成 Chrome／Edge／Firefox 36 個尺寸案例，無溢出及 JS 錯誤；非實體手機驗收 |
| 快速切頁 | 修正會員初始化與區域查詢兩種延遲覆寫；公開站各延遲 1.5 秒後仍留在使用者選擇的頁面 |
| Gemini | 公開 Render 真實回應為 gemini，非本機回退；沒有發布活動。首次暫時回退後重試成功，保留透明回退提示與安全診斷 |
| Brevo／公開郵件 | 信箱驗證、密碼重設、信箱變更與舊信箱通知均已真實收件；新登入成功、舊憑證及重用連結拒絕；Neon 核對同會員與 token 消耗。人工平台為 Windows Chrome／Edge |
| 備份／還原 | 驗收後一致性加密備份與認證解密完成；獨立 Neon 分支空 schema 還原、15 表內容核對、Session 清除、序號、隔離 HTTP、跨程序合成佇列與非空拒絕均通過；GitHub 私有每日加密備份及六小時新鮮度檢查已啟用，實際 GitHub 成品下載／獨立 Neon 還原及告警收件通過；首個定時觸發與跨平台監控另待觀察 |
| 測試／Git | 最新連線池與斷線處理已通過 Windows／Linux／PostgreSQL／Docker 四項 CI；私有 GitHub 同步，Render fdcded3 已 Live |

驗收紀錄見 [render-deployment.json](validation/render-deployment.json)，完整步驟見 [Neon／Render 手冊](../deploy/POSTGRES_RENDER.md)，剩餘事項見 [REMAINING.md](REMAINING.md)。合成帳號、合成工作與私有測試 Session 檔均已清除，沒有修改其他會員的帳號。

本機原 SQLite 與既有設計保留。不修改 Trading_bot_website、不建立付費 disk／worker／cron。Render Free 閒置休眠時背景排程停止，待寄工作仍留在 Neon，喚醒後續做；不以保活流量繞過限制。

UptimeRobot HEAD 501 已修正並部署為 Live（07a8065）；首頁及 /readyz 的 GET／HEAD 公開檢查皆為 200，使用者已確認 UptimeRobot 恢復 Up。見 [監控驗收](validation/uptime-monitor-qa.json)。

公網搜尋加入最多 8 條連線的雲端 PostgreSQL 池及交易設定合併，20 並行客戶 P95 由 4.7021 秒降至 0.8821 秒；本輪 75 次全成功，範圍為 7 個既有活動、暖機狀態。見 validation/public-read-load-qa.json。

本輪 GitHub 備份／新鮮度程式 f845023 的四項 CI 全通過；正常稽核與受控通知後恢復均 success，使用者已確認告警收件。未修改網站樣式、未重新部署 Render。見 [備份證據](validation/offsite-backup-setup.json)。
