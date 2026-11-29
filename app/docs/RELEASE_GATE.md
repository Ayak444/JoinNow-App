# JoinNow 候選版本發布與回滾

最新 SHA、驗收結果和阻礙見 [發布驗收矩陣](PRODUCTION_READINESS_V4.md)。

1. 在候選分支開 PR。GitHub 的 release-gate 必須成功，核對同一個 commit 的 SQLite、真實 PostgreSQL 17、遷移、授權、依賴掃描、Docker 啟動及三個瀏覽器引擎。GitHub 若允許分支保護，將 release-gate 列為 main 必要檢查。
2. 建立與正式環境分離的 Staging，郵件使用 disabled，帳號及活動皆為測試資料。分別確認 /healthz、/readyz 及 /versionz 的 SHA，實際完成註冊、登入、建立、投票、報名、取消、查看通知及案件審查。
3. 在專用 Neon 還原分支核對端點，建立隨機空 schema；使用最新受信任的加密備份及對應金鑰還原，驗證每表筆數、外鍵與功能操作。測試時禁止背景寄信。保留備份 ID、結果與時間，金鑰和連線字串只放私有設定。完整備份程序見 deploy/POSTGRES_RENDER.md。
4. 門檻包含實體裝置、真人測試和負載結果。記下最後一個已知正常的 Render 部署 ID、SHA、資料庫版本與可讀取的備份。正式發布須由負責人針對確切 SHA 批准。
5. 在 Render 點選該 SHA 的部署。等待 readiness 回應 200、核對 /versionz 並執行只讀搜尋與受控測試帳號的活動流程。不得將測試帳號誤當正式管理員。

## 停止條件與處理

出現 503 持續、資料庫遷移失敗、檢舉圖片可被未授權取得、重複佔位、登入或分享錯誤時停止發布。先保留部署時間及去識別化的錯誤代碼。可使用 JOINNOW_DISABLE_UPLOADS=1 暫停新增圖片，JOINNOW_DISABLE_POLLS=1 暫停新增或編輯候選時段。既有資料可供查閱。

**應用回滾**　在 Render 選擇已知正常部署的 Rollback。確認該版本能讀取已產生的待協調活動、舊活動和新資料表。一旦資料庫已有開始時間為空字串的活動，須選擇能讀取新版資料的修正版。以同一份合成 SQLite 資料演練時，現行正式版 d4cabe0 的推薦與該活動詳情回 HTTP 400，候選版均為 HTTP 200。回滾前先在隔離副本查核 `SELECT COUNT(*) FROM activities WHERE start=''`，並驗證活動詳情與推薦 API。

**Schema 20 的候選回復版本**　`48d8a15d1da6d44c8ee00a82fd366d264b1e463b`（`v3.0.0-rc.1`）已在一次性 PostgreSQL 17 上實際切換。確認待協調資料可推薦、可開啟、可報名並收到通知，切回後保留新報名。這是已驗證的相容程式版本。正式 Render 尚未部署此 SHA，因此不會出現在現有服務的 Rollback 清單；如需使用，依核准程序以指定 SHA 部署或發布已驗證的前向修復。發出新版資料前，先於 Staging 進行同版本演練。

**資料庫還原**　以 SQLite 的 PRAGMA user_version 或 PostgreSQL maintenance_state 的 schema_version 查核版本。先在獨立分支或空 schema 還原備份，核對會員、報名、活動、附件權限、投票、佇列及備份後的資料差額。涉及正式 DB 切換或捨棄新資料時須另行取得明確批准。保留原資料庫及舊連線以便切回。

恢復後以 /readyz、/versionz、既有帳號登入、活動詳情、報名與取消、隱私權限和背景工作心跳驗證，並查核 UptimeRobot 與備份排程。復原完成時間、實際 SHA、資料損失或補償結果寫入事件紀錄。
