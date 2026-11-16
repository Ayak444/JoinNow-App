# 2026-11-16 CI 與自動備份驗收

## 已核對結果（本輪完成時）

| 項目 | 結果 |
| --- | --- |
| 上輪設計版本 CI | [41877164298](https://github.com/Ayak444/JoinNow-App/actions/runs/41877164298) 已 success；Windows、Linux、PostgreSQL、Docker 四項通過 |
| 本輪備份補強 CI | [43826199100](https://github.com/Ayak444/JoinNow-App/actions/runs/43826199100) 四項均 success；來源 e8886352caaec31581f246fb98521c5bc0c84c0b |
| 定時備份 | 11 月 5～16 日共 12 次 schedule，全成功；最新 [43771659719](https://github.com/Ayak444/JoinNow-App/actions/runs/43771659719) |
| 定時新鮮度監控 | 共 28 次 schedule，全成功；最新 [43822989421](https://github.com/Ayak444/JoinNow-App/actions/runs/43822989421)；歷史紅色 41785560709 是已獲同意且已收信的受控測試 |
| 最新定時成品 | 臺北時間 2026-11-16T06:52:22+08:00 建立、2026-11-23T06:52:21+08:00 到期；下載 SHA-256 與 GitHub digest 相符，記憶體認證解密成功，15 表完整，沒有輸出明文或連正式資料庫 |
| 新程式真實備份 | [43826198465](https://github.com/Ayak444/JoinNow-App/actions/runs/43826198465) 手動驗收 success；快照認證、成品上傳、缺少心跳 Secret 的明確狀態均通過；不拿這次手動備份冒充定時備份 |
| 新鮮度 | 最新已解密定時快照於驗收時約 8.932 小時；之後的手動成品也通過 live freshness audit；皆在既有 30 小時門檻內 |
| 排程延遲 | 設定每天 02:17，但觀察到的執行落在 05:54～09:35；最長兩備份間隔 27.426 小時；六小時監控最長實際間隔 15.5 小時 |
| 網站 | 既有設計來源 1282f31 仍 Live，Free、/readyz、自動部署 Off；首頁、/readyz、/healthz 的 GET／HEAD 六項均 200。這次只調整備份工具與文件，不需部署網站 |

GitHub 官方說明 schedule 可能延遲，繁忙時也可能丟棄工作，不能靠 cron 字面時間保證 RPO。這次不將延遲誤寫為程式執行失敗，也不調高 30 小時門檻掩蓋風險。

## 已補強的部分

- 修正「CI 還在排隊」「第一個定時備份尚未發生」的過期狀態紀錄。
- 備份 workflow 增加可選的 `app/backup_heartbeat.py`，只在加密快照通過認證且 upload-artifact 成功後執行；檢查定時工作本身沒執行的問題，需由 GitHub 外部服務計時。
- 只向 `https://hc-ping.com/<uuid>` 傳送空白 POST，不帶 DB、Key、備份內容、使用者資料或日誌；不跟隨重導向，最多三次、每次十秒，錯誤不輸出 URL。
- 未填 Secret 時明確顯示 independent_monitor_not_configured；已填但無法送達時 workflow 失敗並保留原有備份，不能把未通知當成成功。
- 本機六項心跳測試及四項既有新鮮度測試通過。此次沒有實際送出外部心跳或故障通知，尚未宣稱獨立監控已啟用。

## 你需要操作：啟用免費獨立告警

1. 開啟 [Healthchecks](https://healthchecks.io/)，註冊並驗證收件信箱，選 **Hobbyist $0**；只需要一個 Check，不需付費方案或信用卡。官方目前提供 20 個免費 checks。
2. 建立專案 JoinNow，新增 Check，名稱 `JoinNow encrypted backup`。
3. Schedule 選 **Simple**，Period 設 **1 day / 24 hours**，Grace Time 設 **6 hours**。因此距離最後一次成功心跳超過 30 小時才告警。請勿把 Grace 設為 24 小時，也不要啟用會延長期限的 start ping。
4. Check 的 Integrations 選你的 Email，確認啟用。使用服務的 Send Test Notification，確認收到測試通知；這是 Healthchecks 的通知，與 GitHub 既有通知不同。
5. 在 Check 頁複製標準 **Ping URL**，格式必須是 `https://hc-ping.com/<uuid>`，不帶 `/start`、`/fail`、參數或 slug。它具有更新監控狀態的權限，請勿貼到聊天或提交 Git。
6. 開啟 [GitHub Actions Secrets](https://github.com/Ayak444/JoinNow-App/settings/secrets/actions) → New repository secret。Name 填 `JOINNOW_BACKUP_PING_URL`，Secret 貼剛才 URL → Add secret。**不用放到 Render 或 Neon，也不用改資料庫金鑰。**
7. 到 [JoinNow encrypted backup](https://github.com/Ayak444/JoinNow-App/actions/workflows/offsite-backup.yml) → Run workflow → main，只按一次。等待整個 run 綠色，最後一步應顯示 backup_heartbeat_acknowledged。
8. 回 Healthchecks 確認 Check 為 Up、Last Ping 是剛才；確認測試通知有收到。可以回覆「Secret 已加入、Check Up、測試通知已收到」，不需提供 URL。

這會補上 GitHub 沒有執行時的外部告警，不會讓 GitHub 排程變準時。真正 30 小時以上無成功備份時應告警；不要用 UptimeRobot 定時打心跳來假裝備份成功。也不要為驗收故意停用正式備份；要驗 missed-ping 告警，可在同一免費帳號另建短週期的獨立測試 Check，驗完刪除，不動正式 Check。

## 其他仍需你或隔離環境完成

1. 實體手機：開公開網站，記錄裝置、系統、瀏覽器；以測試帳號完成探索、登入、我的活動與通知設定，檢查鍵盤彈出、按鈕可觸控、無橫向溢出。iPhone 需 Safari；沒有 iPhone 時先列待驗，不以模擬尺寸代替。
2. 跨裝置密碼重設：兩個裝置登入同一測試帳號，在其中一個重設密碼，另一個嘗試需要登入的操作，確認舊 Session 被撤銷。勿提供密碼或連結。
3. 完整 Firefox 活動發布→另一測試帳號申請→主辦核准：使用專門 QA 活動，避免影響既有真實活動；自動化測試不替代手機郵件跳轉。
4. 500 活動公網負載與休眠冷啟動：需獨立公開服務／隔離資料庫才能安全製造同等資料量。先核對免費服務和 Neon 分支額度，再建立隔離環境；不往正式網站塞入 500 活動。冷啟動須等自然休眠，不以保活流量繞過限制。
5. 備份演練分支可在確認後刪除 `restore-qa-20261104`，但它也承載既有驗收證據的還原資料；不要刪正式分支或改 Render DATABASE_URL。

## 參考與證據

- [GitHub schedule 限制](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
- [Healthchecks 免費方案](https://healthchecks.io/pricing/)、[GitHub Actions 接線](https://healthchecks.io/docs/github_actions/)、[Ping API](https://healthchecks.io/docs/http_api/)
- `app/validation/operations-acceptance-20261116.json`；本輪新程式 CI 結果會另外補入。
