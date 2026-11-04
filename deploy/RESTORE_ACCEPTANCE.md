# Neon 獨立分支還原驗收

正式來源為既有 Render／Neon，目的端必須是同一個 JoinNow 專案中新建的獨立演練分支。正式網站的 DATABASE_URL 不變。建立分支仍受你的 Neon 方案與額度限制，看到付費／超額提示時停止，不升級方案。

## 一次性的設定

1. 開啟 https://console.neon.tech，選 JoinNow 專案。
2. Branches → New branch，命名 `restore-qa-20261104`，選既有正式分支為 Parent；其餘使用目前 Free 可用設定。
3. 在新分支按 Connect，確認 branch 是 `restore-qa-20261104`，開啟 Connection pooling。
4. 將完整 PostgreSQL 連線字串填入本機 `deploy/.env.restore` 的 `DATABASE_URL=`。不要貼聊天，也不要修改 `deploy/.env.postgres`、`.env.render` 或 Render Environment。
5. `.env.restore` 已準備相同備份加密 Key 與獨立 schema `restore_qa_20261104`；保持其餘欄位原樣。此檔被 Git 忽略，不得提交。

官方設定說明：https://neon.com/docs/manage/branches 、https://neon.com/docs/connect/connect-from-any-app 。子分支會複製父分支；演練另用空的 `restore_qa_20261104` schema，不能將父分支複本直接視為「已從備份還原」。

## 執行前必須核對

- 新分支 endpoint 與正式來源不同；同一 endpoint 的 pooled／direct URL 視為相同，禁止作為目的端。
- 目的 schema 必須是明確的演練 schema，且所有資料表為空。禁止清空、覆蓋或借用正式 `public` schema。
- 備份為正式資料的一致性唯讀快照，先加密保存於本機忽略目錄，再驗證可認證解密。密碼雜湊、Session、token、連線字串、郵件內容均不輸出。
- 目的端不配置寄信及 AI Key，不啟動寄信工作者；測試合成佇列只能注入記憶體投遞回呼，不能寄出真實郵件。

## 完整演練通過條件

1. 備份認證解密成功；空目的端防護通過。
2. 15 個資料表逐一比對筆數及內容；還原預設清除 Session，並標記舊紀錄為 restored，這是預期的差異。
3. 活動、申請、參與紀錄、偏好及密碼雜湊完整保留；序號能接續新增，沒有外鍵錯誤。
4. 在獨立分支啟動隔離應用，驗證活動可讀、舊 Session 無法登入；不使用使用者密碼。
5. 合成加密佇列跨新連線／程序仍可驗證處理，零外部郵件，完成後清除合成工作。
6. 再次對非空目的端還原會拒絕；正式來源與公開網站保持正常。
7. 記錄不含私密資料的結果與耗時，未實測不標成完成。演練不等於異地自動備份排程或持續 RPO 監測。

驗收後可在 Neon Console 刪除本次新建的演練分支，先再次確認分支名稱，保留正式分支。不要重設正式分支或替換 Render 連線字串。
