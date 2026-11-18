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
| 測試／Git | 候補／報到／主辦改善已推送且 Render Live；四項 CI、新流程 147 本機／72 公開登入畫面及 243 既有畫面通過。 |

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


## 2026-11-17 QR 報到與系列活動最終上線驗收

來源 `bec8f9d6c7cdf351c1df35ad27b357241f398291` 已推送；Render 部署 `dep-dbu5ja67bikc738ccbfg` 已 Live。新增 QR 報到、活動複製、2～12 場獨立系列；使用說明見 [EVENT_TOOLS.md](EVENT_TOOLS.md)。

- [四項 CI](https://github.com/Ayak444/JoinNow-App/actions/runs/44094753251) 全 success：Linux／Windows 各執行 167 案例，161 通過、6 個 PostgreSQL 專用跳過；獨立臨時 PostgreSQL 執行 164 案例全通過，包含系列備份還原、舊 19 表相容及 QR 票券撤銷；容器建置成功。
- 本機 Chrome／Edge／Firefox × 1440／768／390／320px × 13 狀態，共 156 畫面通過；真實下載的 QR PNG 經本機 jsQR 解碼，核對姓名後才確認出席。相機拒絕與虛擬串流為受控情境，不冒充實機。照片辨識後同步正確短碼，320px 按鈕與系列設定已調整。
- 公開 HTTPS／Neon 共 23 項真實 API 檢查通過：權限、預覽不寫入、重複確認、更新／退出／手動更正撤銷、僅保存摘要、複製不帶名單、臺北日期與每週間隔、發布重試不重複、系列通知合併、單場編輯及參與狀態獨立。2 個合成帳號、5 場活動均已精確清除；未呼叫郵件或 AI，未修改既有會員。首次驗收腳本以微秒比對，已改為與 API 相同的秒精度後通過，產品日期沒有改動。
- 公開站三瀏覽器 × 四尺寸的 108 匿名畫面通過，沒有 JS 錯誤、橫向溢出或業務寫入；14 份前端資產核對一致，首頁／健康端點 GET／HEAD 正常，Python 與驗收腳本路徑 404。上線後觀察期間沒有應用程式 error 日誌。
- [部署後加密備份](https://github.com/Ayak444/JoinNow-App/actions/runs/44095769369) success：成品 SHA-256 與 GitHub 一致、記憶體認證解密成功，22 表含新增三表。未輸出明文或還原到正式庫。舊還原分支憑證仍須更新，不能以 CI 冒充該分支演練。

證據：`validation/event-tools-release.json`、`event-tools-ui.json`、`event-tools-public.json`、`event-tools-public-ui.json`、`event-tools-deployment.json`、`event-tools-backup.json`。

仍需實機確認：iPhone／Android 的相機授權、鏡頭對焦及照片選取、Safari 完整流程；既有行事曆 Apple／Google／Outlook 實際匯入亦維持待實機驗收。免費 Render 冷啟動與既有獨立告警設定不因本輪功能而變成已完成。


2026-11-18：使用者旅程優化已實作。登入接續、固定主要操作、待審摘要捷徑、組合搜尋及卡片收藏入口，見 [使用旅程檢視](USER_JOURNEY_REVIEW.md) 與 `validation/journey-ui.json`。本機 87 畫面與 168 回歸案例完成；公開部署與驗收已完成，詳見本頁最終公開驗收。


## 最終公開驗收 · 2026-11-18

來源 `2b4b1c145ab58f8d5473a285e1f0b68ff480e348`，Render `dep-dbuidbm7bikc73a212f0` 已 Live。[四項 CI](https://github.com/Ayak444/JoinNow-App/actions/runs/44150777307) 全 success：Linux／Windows 各 168 案例（162 通過、6 個 PostgreSQL 專用跳過）；PostgreSQL 165 案例全通過；容器建置成功。本機最終版 87 畫面及 9 項互動斷言通過。

公開站驗收 25 項真實 API，新增待審篩選驗證只回傳當事人活動；連同 QR、複製、系列等既有流程通過。2 個 .invalid 合成帳號、5 場專用活動均已清除，未修改既有會員，未呼叫郵件或 AI。Chrome／Edge／Firefox × 1440／768／390／320px 的 108 匿名畫面通過，沒有 JS 錯誤、橫向溢出或業務寫入。17 份前端資產與本機一致，健康端點正常；上線後觀察期間沒有應用程式 error 日誌。

本輪沒有 schema 或郵件排程調整；最新同來源的定時加密備份與 freshness 檢查 success，不額外觸發付費資源。這是 workflow 狀態核對，沒有冒充本輪重新下載備份及還原演練。原本的實體手機／Safari、行事曆實機匯入與獨立外部告警仍依 REMAINING.md 保留。

證據：`validation/journey-release.json`、`journey-ui.json`、`journey-public.json`、`journey-public-ui.json`、`journey-deployment.json`。本機 8000 已載入原私有設定並提供新版模組。


2026-11-18：發布活動、通知中心與個人設定的操作優化已實作，詳見 [使用旅程檢視](ACCOUNT_JOURNEY_REVIEW.md) 與 `validation/account-journey-ui.json`。本機 123 畫面／39 項操作及 168 回歸案例完成；公開結果已通過，詳見本頁最終驗收。


## 最終公開上線與驗收 · 2026-11-18

來源 `f1085a89c382c345a0bcfa59aa135342b13f222e` 已推送，Render `dep-dbuiom2fngtc73cu0vcg` 已 Live。[四項 CI](https://github.com/Ayak444/JoinNow-App/actions/runs/44238598541) 全 success：Linux／Windows 各執行 168 案例（162 通過、6 個 PostgreSQL 專用跳過），PostgreSQL 165 案例全通過，容器建置成功。

本機最終版 123 畫面／39 項操作通過。公開 HTTPS 以 Chrome／Edge／Firefox、1440／390px 實際登入並完成發布、保存個人資料、提醒直達／保護／保存、近期活動收合、未讀篩選及全部已讀，共 60 畫面／18 項互動通過，無回應替換、無 JS 錯誤及橫向溢出。2 個獨立 .invalid 合成帳號及 6 場活動均已精確清除，沒有修改既有會員；公開驗收未呼叫 AI 或郵件流程。

20 份相關前端資產與本機內容一致，首頁／健康端點 GET／HEAD 正常，Python 與驗收私有路徑 404；上線後觀察期間無應用程式 error 日誌。本機 8000 已先備份資料並確認無待寄郵件，再載入原私有設定重啟新版路由。沒有新增資料表、外部服務或環境變數。

證據：`validation/account-release.json`、`account-journey-ui.json`、`account-public-acceptance.json`、`account-public-ui.json`、`account-deployment.json`。仍需實體手機與 Safari 確認，既有營運未完成項目見 REMAINING.md。


2026-11-18：候補、QR 報到及主辦管理優化已實作。本機 147 畫面、24 項操作與 169 回歸案例完成，規則及重現見 [HOST_FLOW_REVIEW.md](HOST_FLOW_REVIEW.md)。公開結果已通過，見本頁最終結果。


## 最終公開部署與驗收 · 2026-11-18

來源 `c544ba4391ec6ab5a16a1c387f31813ea051a352` 已推送，Render `dep-dbuje2cipgvc7393vclg` 已 Live。[四項 CI](https://github.com/Ayak444/JoinNow-App/actions/runs/44241967091) 全 success：Linux／Windows 各執行 169 案例（163 通過、6 個 PostgreSQL 專用跳過），PostgreSQL 166 案例全通過，容器建置成功。

本機最終版 147 畫面／24 項完整流程及 6 項受控媒體清理通過；另外補跑既有 QR／複製／系列的 156 畫面與登入接續使用旅程的 87 畫面，均通過。舊腳本已改用新的模式選擇器；這是驗收腳本對齊，沒有新增業務修改。

公開 HTTPS 使用 Chrome／Edge／Firefox、1440／390px，實際完成一般申請審核、候補資格審核、退出釋位、本人確認遞補、工作台直達、私人 QR PNG 下載與解碼、短碼預覽／確認、重複掃描及出席更正，共 72 畫面／12 項完整流程通過，無 JS 錯誤或橫向溢出，也未替換 API 回應。3 個獨立 .invalid 合成帳號與 6 場活動均已精確清除，沒有修改既有會員資料或呼叫郵件／AI。

正式站原有註冊額度一度不足，已等待自然恢復才建立測試帳號；沒有放寬、重設或繞過產品限流。短期限到期 fixture 與虛擬鏡頭測試只在本機隔離資料執行，不在正式資料庫縮短邀請期限。

18 份相關前端資產與本機一致，首頁／健康端點 GET／HEAD 正常；上線後觀察期間無應用程式 error 日誌。首次部署在程式啟動訊息出現前即逾時，重試相同來源後正常 Live；未修改環境或程式來規避問題。本機 8000 已先備份、確認無待寄信，再載入原私有設定重啟新版。沒有新增資料表、外部服務或環境變數。

證據：`validation/host-flow-release.json`、`host-flow-ui.json`、`host-public-acceptance.json`、`host-public-ui.json`、`host-flow-deployment.json`、`host-legacy-events.json`、`host-legacy-journey.json`。實體手機鏡頭與 Safari 仍待實機驗收；其他營運剩餘項目見 REMAINING.md。
