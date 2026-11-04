# JoinNow 目前狀態

公開網站：[https://joinnow-app.onrender.com](https://joinnow-app.onrender.com)。Render 的 **JoinNow** 工作區、Singapore、Free Web Service；健康檢查 `/readyz`。目前採手動部署（Auto-Deploy Off）。

| 範圍 | 已驗證結果 |
| --- | --- |
| PostgreSQL／Neon | PostgreSQL 18、verify-full TLS、資料搬移與原檔保留；公開查詢可讀既有活動 |
| 持久郵件佇列 | job／AES-GCM payload 同交易保存在 Neon；真實 Render 重新部署後密文與驗證解密不變、零合成投遞；測試工作已清除 |
| 公開 HTTPS／重啟 | 多次部署到 Live；`/healthz`、`/readyz` 回 200，會員／活動／登入 Session 均保留 |
| 來源與私有資料保護 | 嚴格 Host／Origin、跨來源寫入拒絕、Secure／HttpOnly／SameSite Cookie；私有設定與 DB 路徑均 404 |
| 桌機與手機尺寸 | Chrome／Edge 的 1440／390／320px 探索、登入、我的活動與通知已驗；無溢出或 JS 錯誤 |
| 快速切頁 | 修正會員初始化與區域查詢兩種延遲覆寫；公開站各延遲 1.5 秒後仍留在使用者選擇的頁面 |
| Gemini | 公開 Render 真實回應為 gemini，非本機回退；沒有發布活動。首次暫時回退後重試成功，保留透明回退提示與安全診斷 |
| Brevo | HTTPS 寄信模式已啟用；獨立帳號驗證信已真實收件並確認，Neon 已驗證且 token 消耗；密碼重設已真實收信並可用新密碼登入，重設 token 清空；連結重用／舊密碼拒絕與信箱變更等完整驗收進行中 |
| 備份／還原 | 兩份 Neon 一致性加密備份已下載本機私人目錄；隔離 PG 搬移／還原已驗，異地自動排程與 Neon 分支還原演練另待完成 |
| 測試／Git | SQLite 131 項（2 項 PG 專屬略過）；Windows／Linux／PostgreSQL／Docker 四項真實 CI 全通過；私有 GitHub 已同步 |

驗收紀錄見 [render-deployment.json](validation/render-deployment.json)，完整步驟見 [Neon／Render 手冊](../deploy/POSTGRES_RENDER.md)，剩餘事項見 [REMAINING.md](REMAINING.md)。合成帳號、合成工作與私有測試 Session 檔均已清除，沒有修改其他會員的帳號。

本機原 SQLite 與既有設計保留。不修改 Trading_bot_website、不建立付費 disk／worker／cron。Render Free 閒置休眠時背景排程停止，待寄工作仍留在 Neon，喚醒後續做；不以保活流量繞過限制。

UptimeRobot HEAD 501 已修正並部署為 Live（07a8065）；首頁及 /readyz 的 GET／HEAD 公開檢查皆為 200，使用者已確認 UptimeRobot 恢復 Up。見 [監控驗收](validation/uptime-monitor-qa.json)。
