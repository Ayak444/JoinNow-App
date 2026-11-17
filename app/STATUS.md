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
| 測試／Git | 新功能來源 b7c4a5e 已推送且 Render Live；Windows、Linux、PostgreSQL、容器四項 CI success，公開 API 與跨瀏覽器新功能驗收通過。 |

驗收紀錄見 [render-deployment.json](validation/render-deployment.json)，完整步驟見 [Neon／Render 手冊](../deploy/POSTGRES_RENDER.md)，剩餘事項見 [REMAINING.md](REMAINING.md)。合成帳號、合成工作與私有測試 Session 檔均已清除，沒有修改其他會員的帳號。

本機原 SQLite 與既有設計保留。不修改 Trading_bot_website、不建立付費 disk／worker／cron。Render Free 閒置休眠時背景排程停止，待寄工作仍留在 Neon，喚醒後續做；不以保活流量繞過限制。

UptimeRobot HEAD 501 已修正並部署為 Live（07a8065）；首頁及 /readyz 的 GET／HEAD 公開檢查皆為 200，使用者已確認 UptimeRobot 恢復 Up。見 [監控驗收](validation/uptime-monitor-qa.json)。

公網搜尋加入最多 8 條連線的雲端 PostgreSQL 池及交易設定合併，20 並行客戶 P95 由 4.7021 秒降至 0.8821 秒；本輪 75 次全成功，範圍為 7 個既有活動、暖機狀態。見 validation/public-read-load-qa.json。

本輪 GitHub 備份／新鮮度程式 f845023 的四項 CI 全通過；正常稽核與受控通知後恢復均 success，使用者已確認告警收件。未修改網站樣式、未重新部署 Render。見 [備份證據](validation/offsite-backup-setup.json)。


## 2026-11-05 介面補齊與公開驗收

目前需求內主要頁面與共用互動狀態已補齊；詳見 [設計盤點](DESIGN_STATUS.md)。完成草稿離開保護、品牌確認框、單次提交與忙碌狀態、載入骨架、失敗重試、未登入引導、空結果操作、密碼顯示及手機尺寸修正。同分頁開啟新的郵件連結會正確進入既有驗證流程並清除 fragment。

- 本機 Chrome／Edge／Firefox × 1440、768、390、320px × 24 狀態，共 288 個畫面案例；另有 6 組核心互動、12 組登入控制項與 3 組管理操作驗證。沒有頁面 JavaScript 錯誤或橫向溢出。
- 公開網站同三瀏覽器、四寬度，共 108 個匿名畫面案例通過；直接使用上線程式，未覆寫回應內容，未建立帳號、修改活動或寄信。
- 本機 Python 共執行 138 案例，134 通過、4 個 PG 專用案例因隔離環境未提供 PostgreSQL 而跳過；前端 ES module 語法檢查通過。
- Render 版本 `1282f317fda9e864d7e5f07e8864057e321eac2e` 已 Live，部署 `dep-dblmp9ijnfac73a5ff70`。9 份公開前端檔案內容核對一致；首頁與兩個健康端點 GET／HEAD 均 200；私有 QA 路徑回 404。
- GitHub CI run [41877164298](https://github.com/Ayak444/JoinNow-App/actions/runs/41877164298) 的最終狀態以 GitHub／github-delivery.json 為準。本次部署依本機驗證手動觸發，未把排隊當作通過，未調高付費額度。

證據：`validation/design-completion-matrix.json`、`design-completion-interactions.json`、`design-completion-supplemental.json`、`design-completion-colors.json`、`design-completion-public.json`、`design-completion-deployment.json`。

這些是目前需求與可測環境的設計驗證，不是獎項、全站 WCAG 或實體手機認證。仍需使用者實體手機／Safari 的完整操作確認；500 活動公開負載／冷啟動、首次自動備份排程與獨立平台告警屬營運驗收，維持 REMAINING.md 的未完成狀態。


## 2026-11-16 CI 與自動備份追核

上輪設計來源 1282f31 的四項 CI 已 success，不再是排隊。12 次真正 schedule 備份及 28 次 schedule freshness 全成功；最新定時成品已下載、核對 GitHub SHA-256 並在記憶體認證解密，15 表完整。實際備份最長間隔 27.426 小時、監控最長間隔 15.5 小時，不能宣稱準時或保證 RPO。

新增只在快照認證與成品上傳完成後執行的 Healthchecks 可選心跳，本機 6 項新測試及 4 項既有監控測試通過。尚未設定外部帳號／Secret，未送心跳、不宣稱外部告警已啟用。UI 沒有修改，Render 仍為既有設計來源。

操作：[逐步啟用獨立監控與剩餘驗收](../deploy/OPERATIONS_ACCEPTANCE_20261116.md)；證據：[operations-acceptance-20261116.json](validation/operations-acceptance-20261116.json)；新功能建議：[FEATURE_ROADMAP.md](FEATURE_ROADMAP.md)。本輪新程式 CI 結果另行補記，不能以舊來源 CI 成功代替。


本輪最終結果：備份補強 CI [43826199100](https://github.com/Ayak444/JoinNow-App/actions/runs/43826199100) 的四項工作均 success；新 workflow 的真實手動備份 [43826198465](https://github.com/Ayak444/JoinNow-App/actions/runs/43826198465) success 並有未過期加密成品。最新統計為 12 次定時備份、28 次定時 freshness 全成功；最新定時成品再次下載／SHA-256／認證解密通過。外部監控 Secret 尚未設定，維持待使用者操作。


## 四項活動功能增量

新增核准後私有行事曆、候補與遞補、收藏與主題追蹤、私人出席紀錄。詳見 [功能與驗收](ENGAGEMENT_FEATURES.md)。132 個畫面及隔離 HTTP 案例通過；CI／部署結論另行補記，不能沿用前版成功狀態。


## 本輪最終驗收與上線

來源 `b7c4a5e368ab9240fdd858fb78163bf172030fb9` 已推送，Render 部署 `dep-dbtbs7hsrm7s73ar4kog` 已 Live。首頁與健康端點 GET／HEAD 均正常；11 份前端資產內容核對一致，Python 與驗收腳本私有路徑回 404。上線後觀察期間沒有應用程式 error 日誌。

- [四項 CI](https://github.com/Ayak444/JoinNow-App/actions/runs/43830810553) 全 success：Linux／Windows 各執行 156 案例，其中 151 通過、5 個 PG 專用跳過；獨立臨時 PostgreSQL 執行 153 案例全通過，涵蓋四個新表的加密備份還原與舊 15 表備份相容；容器建置成功。
- 本機三瀏覽器 × 四寬度 × 11 新狀態 = 132 畫面通過；公開站同樣三瀏覽器、四寬度的 108 匿名畫面通過，沒有頁面 JS 錯誤或橫向溢出。
- 公開 HTTPS／Neon 的 20 項真實 API 檢查通過：核准前／退出後下載拒絕、私有 .ics、實際候補遞補與席位保留、重複確認拒絕、收藏與追蹤通知、主辦出席登記與個人紀錄。使用 3 個 .invalid 合成帳號及 2 個專用活動；均已精確清除，未呼叫寄信或 AI、未修改既有會員資料。
- [部署後備份](https://github.com/Ayak444/JoinNow-App/actions/runs/43831691112) success；下載成品 SHA-256 與 GitHub 相符、記憶體認證解密成功，全部 19 表包含新四表，沒有輸出明文或還原到正式庫。
- 本機 8000 原本未啟動，已先備份既有 SQLite、確認沒有待寄郵件，載入原本私有設定啟動新版。專用 8013 設計驗收服務於完成後關閉。

證據：`validation/engagement-release.json`、`engagement-ui-acceptance.json`、`engagement-public-ui.json`、`engagement-public-acceptance.json`、`engagement-deployment.json`、`engagement-backup-acceptance.json`。

使用入口：核准活動詳情 → 加入行事曆；我的活動 → 我的收藏／候補進度／追蹤主題；發起人活動詳情下方 → 候補審核／出席紀錄。

仍未宣稱完成：實體手機／Safari、Apple／Google／Outlook 的實際檔案匯入、私人 iCal 訂閱、QR 掃描。原 Neon 還原分支的憑證需更新才能重做該分支演練；本輪 PostgreSQL CI 不冒充該分支驗收。


## QR 報到、複製與系列活動增量

新增私人短效 QR、主辦核對後報到、明確確認的活動複製、每週／每兩週／每四週 2～12 場系列；預覽所有日期，每場獨立招募與報到。詳見 [功能與驗收](EVENT_TOOLS.md)。本機 167 案例與 156 個畫面結果已記錄；CI／部署不沿用前版結論。
