# 異地自動備份提案（尚未啟用）

建議使用目前的私有 GitHub `Ayak444/JoinNow-App`，透過 GitHub Actions 將一致性快照加密後保存為私有 artifact；草稿在 `offsite-backup.workflow.example`，目前位於 deploy，不會觸發排程，也未上傳任何備份。

## 草稿的具體行為

- 排程為每日臺北時間 02:17，另可手動執行；GitHub 排程可能延遲，不能保證精確時間或 24 小時 RPO。
- 使用既有 Free 方案額度前，先確認個人帳號的 Actions 分鐘數與 artifact 儲存用量，不開啟付費用量。
- 只配置來源 Neon URL 與加密 Key；不配置寄信或 AI Key，不啟動網站／郵件工作者，不初始化或寫入正式庫。
- 匯出使用 REPEATABLE READ READ ONLY，一份一致快照經既有 AES-GCM 加密及認證解密確認後，僅上傳 snapshot.encrypted。
- artifact 保留 7 天；保留期限不是永久備份。加密 Key 必須另行安全保存，不上傳至 artifact；遺失 Key 無法還原。
- 失敗只輸出錯誤類別，工作標成失敗。GitHub 失敗通知需確認使用者通知偏好並實際收件；另需獨立新鮮度監控，才能補足持續 RPO，UptimeRobot 網站 Up 無法代表備份成功。

## 選定保存位置後才做

1. 確認同意將加密資料備份保存於此私有 GitHub 專案。
2. 在該 repo → Settings → Secrets and variables → Actions 設定 `JOINNOW_BACKUP_DATABASE_URL` 與 `JOINNOW_BACKUP_QUEUE_KEY`，值取自本機私有設定，不貼聊天。
3. 將草稿移入 `.github/workflows/offsite-backup.yml` 並審核後啟用，先跑一次手動工作。
4. 下載成品到本機私有目錄，使用另存 Key 認證解密，並在獨立 Neon 分支做一次實際還原；不以 workflow success 代替還原測試。
5. 驗收失敗通知實際送達，再配置獨立的新鮮度告警與保留政策，觀察第一次排程實際執行。這些完成前，REMAINING 仍保留此項。

若你已有其他私有雲端儲存目的地，可改用該位置；在選定前不把會員資料備份傳往新位置。

官方參考：https://docs.github.com/en/actions/tutorials/store-and-share-data 、https://docs.github.com/en/actions/reference/workflow-syntax-for-github-actions#onschedule 。
