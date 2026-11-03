# JoinNow 目前尚未完成

更新 2026-11-03。PostgreSQL 與雲端加密郵件持久化已實作、隔離測試及真實 Neon 搬移已完成，不再列為未實作。

| 優先 | 尚待完成／驗收 | 目前已具備 |
| --- | --- | --- |
| 1 | Render 公開 Live、平台 HTTP health path 與重新部署保存驗收 | joinnow-app Free 已建立；/readyz 已設定；執行環境仍缺 DATABASE_URL、JOINNOW_QUEUE_KEY，補值後驗收 Live；Neon／Docker／PORT／Cookie／Host／Origin 已適配 |
| 1 | Brevo 真實寄信與收件 | HTTPS API、私有設定與單元回歸已具備；仍需確認帳號／寄件人權限及真實收件 |
| 1 | 公開 HTTPS 三個帳號郵件流程 | 驗證、忘記密碼與信箱變更程式／PG 交易回歸通過；還需公開連結＋兩個自有收件地址＋舊信箱通知 |
| 2 | 雲端外部告警、異地自動備份與 Neon 還原演練 | 有健康探針、PG 加密匯出／只允許空目的端還原、隔離 PG 完整演練；還缺外部目的地／持續 RPO 證據 |
| 2 | 公網負載與冷啟動 | 本機 500 活動／20 客戶、P95 1.3664 秒曾通過；不能代替 Render 公網結果 |
| 2 | 實體手機與同儕審查 | Chrome／Edge 桌機及 390／320px 已驗，需實體手機完整互動與郵件跳轉、同儕審查 |
| 2 | 後續 CI 維持通過 | 本次 Windows／Linux／PostgreSQL／Docker 四項 CI 全通過；後續變更持續維護 |

核心功能、Gemini 真實表單驗收與 GitHub 私有版本管理已完成。Free 休眠期間無準時排程保證；待寄郵件持久保存不代表已寄達，也不等於異地備份已排程。OpenAI 舊 quota 問題已由 Gemini 取代。
