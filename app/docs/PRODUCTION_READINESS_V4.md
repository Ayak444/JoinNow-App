# JoinNow 發布驗收矩陣

核對時間為 2026-11-19 臺北時間。歷史候選版、雲端環境與工作區修正各自記錄。雲端唯一通過下列公開 smoke 的 SHA 為 `48d8a15d1da6d44c8ee00a82fd366d264b1e463b`。

|項目|狀態|驗證與適用範圍|
|---|---|---|
|Git、PR、候選標籤|VERIFIED|遠端 main `d4cabe0df4bddd52ba1d0ff57dd0f9fa93da68f8`，v3 分支核對時為 `6d0aeae825426a092878ccc6d2140a50824a6fe0`。[PR #1](https://github.com/Ayak444/JoinNow-App/pull/1) 仍開啟且為草稿。標籤 `v3.0.0-rc.1` 解參照為 `48d8a15`。|
|正式 Render 版本與設定|VERIFIED|正式站 live `d4cabe0`，部署 `dep-dbulisoae00c73etljl0`，JoinNow 工作區，手動部署，`/readyz`。原始程式初始化版本為 PostgreSQL 13。正式資料庫即時版本未執行 SQL 查核。|
|本輪本機回歸|VERIFIED|SQLite 191 通過、7 項 PostgreSQL 專用跳過；PostgreSQL 17 區隔環境 195 通過、零跳過。Chrome／Edge／Firefox／WebKit 各 15 個情境通過，新下載功能在 1440／360px 完成下載及內容驗證。axe 9 組檢查無違規。|
|候選標籤 GitHub release-gate|VERIFIED|[Run 44386708708](https://github.com/Ayak444/JoinNow-App/actions/runs/44386708708) 的 SQLite、PostgreSQL 17、瀏覽器、容器、稽核與 release-gate 都屬於 `48d8a15`。|
|公開 Staging|VERIFIED|[版本](https://joinnow-v3-staging.onrender.com/versionz) 與 [readiness](https://joinnow-v3-staging.onrender.com/readyz) 再查皆正常。Render live `dep-dbv0o18m7kps739sukrg`，自動部署關閉，平台健康檢查 `/readyz`。HTTPS、註冊、登入、安全 Cookie、發布、報名、投票、通知、出席確認與登出重放已在此 SHA 演練。|
|Staging 獨立 Neon 分支|BLOCKED|現有 Staging 使用同一隔離分支上的另一個空白資料庫、專用角色與金鑰。已測試 Staging 角色無權存取真實還原 Schema。已在獨立 Neon Free 專案 JoinNow Staging 建好空白 `staging` 分支並讀取表清單。待填入私有 Direct URI 並取得明確切換核准。|
|真實備份還原與對帳|VERIFIED|[備份 44212214720](https://github.com/Ayak444/JoinNow-App/actions/runs/44212214720)，Artifact 14386167764。PostgreSQL 18 隔離分支 `restore-qa-20261104`，私人 Schema `restore_v3_962ecf103f01`，版本 20。首次還原採 Direct TLS verify-full，本輪以唯讀交易複核。|
|舊版回滾相容性|FAILED|在同一合成資料上，`d4cabe0` 的推薦與待協調活動詳情回 400。健康檢查回 200。|
|候選回滾演練|VERIFIED|用一次性 PostgreSQL 17 與 18.3 在版本 20 先發布待協調資料，再切入由 Git 封存的 `48d8a15`。推薦、詳情、報名及通知通過，切回較新程式後仍讀得到新報名。|
|本輪 GitHub CI 首跑|FAILED|[Run 44399479636](https://github.com/Ayak444/JoinNow-App/actions/runs/44399479636) 的 SQLite、PostgreSQL、容器、Chrome、稽核通過。Firefox 安裝 Ubuntu 系統套件逾時。後續把 Firefox 和 WebKit 移到 Windows runner，保留原有測試與 release-gate。|
|可信審核、憑證撤銷、資料下載|VERIFIED|本機回歸涵蓋加入限制、私人附件、申訴撤銷、稽核、審查者本人案件、同案並行處分、備份還原憑證清除與會員範圍匯出。|
|距離查詢|VERIFIED|相同合成資料 5,000 場、5 並行、200 次 HTTP 查詢，SQLite P95 1.6513 → 0.6754 秒。兩次皆零錯誤。日期線、四捨五入邊界、無座標、線上及待定活動組合與既有慢路徑一致。10,000 場、5 並行、200 請求 P95 0.8866 秒、零錯誤。|
|備份排程與 GitHub freshness|VERIFIED|[備份](https://github.com/Ayak444/JoinNow-App/actions/runs/44212214720) 和 [freshness](https://github.com/Ayak444/JoinNow-App/actions/runs/44395882980) 最新排程完成。查核時 Artifact 約 20.11 小時。|
|獨立備份告警|BLOCKED|[真實備份 Run 44399946205](https://github.com/Ayak444/JoinNow-App/actions/runs/44399946205) 已認證加密檔並收到 Healthchecks 成功確認。獨立 Email 測試依使用者安排稍後測。既有 GitHub 失敗 Email 曾確認送達。|
|RPO 24 小時|FAILED|最近八次成功排程的最長間隔約 27 小時。30 小時 freshness 門檻可偵測延遲，24 小時目標需實際持續達成。|
|目標 RTO 60 分鐘|NOT_RUN|Neon 私有 Schema 還原步驟實測 25.39 秒。完整 RTO 從通報到服務可用，還包括取回加密檔、準備金鑰、核對端點、應用切換與 smoke。本機 PostgreSQL 18.3 合成演練自已取得的加密檔到應用可讀為 0.91 秒。|
|實體裝置與讀屏|BLOCKED|[實機驗收表](DEVICE_ACCEPTANCE.md)。模擬手機、WebKit 與 axe 的範圍各自記錄。|
|真人 30 秒|BLOCKED|待 5～10 位測試者按 [真人試驗](USABILITY_TRIAL.md) 計時。|
|個資刪除|NOT_RUN|資料下載已建立。帳號刪除須完整處理進行中活動、稽核留存、登入撤銷和備份再還原後的匿名化。目前尚未實作刪除。|
|產品指標|VERIFIED|v3 的選擇加入、每日彙整、管理員權限已有回歸。不含正式使用者成效、留存或 30 秒研究結果。|
|正式發布|BLOCKED|本輪未部署正式站或變更正式資料庫。新 SHA 須通過同版本 CI 與隔離 Staging，經明確批准後才能部署。|

## 還原來源與資料差異

來源快照為臺北時間 2026-11-18 08:59:11，請見 [對帳證據](../validation/production-readiness-v4.json)。Artifact ZIP 的 SHA-256 已與 GitHub Metadata 比對。還原時與本輪均以 AES-256-GCM 驗證解密。此舊格式的來源清冊有 22 張表，未記錄來源 PostgreSQL 大版本與遷移版號。新版匯出現在於加密清冊內附上 PostgreSQL 大版本、遷移版號及逐表筆數。

|資料表|隔離分支原始快照|驗證的來源備份|私有還原|
|---|---:|---:|---:|
|members|5|4|4|
|mail_jobs|7|5|5|
|session_records|13|11|11|
|sessions|1|0|0|
|activities|8|8|8|
|participations|9|9|9|
|notifications|21|21|21|

隔離分支原始快照取自較晚的分支建立時間。39 張可備份業務表與來源或遷移預設逐表相符。另有 `maintenance_state`，所以物理 Schema 共 40 張表。確認 40 個主鍵、50 個有效外鍵、10 個 Unique 約束、31 個 Check 約束、69 個有效索引及自增序列。雜湊、活動、報名及會員偏好用同值比對；只記錄布林與筆數。來源實際有 0 筆 Session 與帳號連結 token，另以正向與負向合成 HTTP 流程驗證舊 Session 和連結失效，且 6 筆登入歷史在還原時標記 `restored`。實際備份無待寄加密 payload，既有 PostgreSQL 合成加密佇列回歸驗證有內容時可認證解密。演練沒有外寄郵件。

## 維護手續

- 將候選 SHA 與 `/versionz`、GitHub run、Schema 版本和回滾證據一併記錄。正式版舊 SHA 的 Schema 13 是程式預期值。候選版 SQLite 19、PostgreSQL 20。這輪功能修正沒有新增 Migration。
- 每日備份按 02:17 Asia/Taipei 排程，Artifact 保留 7 天。GitHub 偵測排程成功及可下載檔，Healthchecks 另走 Email 通報。檢查時只用「建立成功、認證解密通過、上傳完成」後的 Ping。[Healthchecks 設定](https://healthchecks.io/docs/configuring_checks/)
- Render Free 可能休眠，worker 有機會延後處理。Staging 和正式站共用免費時數，不透過額外保活流量校正備份指標。[Render Free 限制](https://render.com/docs/free)
- 個資下載只回傳本人個人設定、偏好、主辦及參與紀錄。處分證據、第三人敏感資料、Session 和密碼雜湊排除在匯出欄位之外。帳號刪除前需定義稽核與案件的最小保留內容、保留理由、供應商備份期限以及還原後重套匿名化流程。[個人資料保護法第 3、11 條](https://law.moj.gov.tw/LawClass/LawAll.aspx?Pcode=I0050021)
