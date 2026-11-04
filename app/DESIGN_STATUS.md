# JoinNow 設計完成度（2026-11-05）

以目前需求與既有 JoinNow 品牌為範圍，主要頁面已具備設計；本輪補齊盤點發現的互動及例外狀態。採使用者選定的本機程式／瀏覽器驗證方式，沒有使用外部設計生成或新增品牌模板。

## 原先尚未補齊、現在已完成

| 原缺口 | 完成後的行為 |
| --- | --- |
| 完成／退出／移除仍用原生視窗、婉拒直接執行 | 同品牌確認視窗說明後果，預設焦點在取消；取消保留狀態，確認才執行 |
| 活動草稿及提醒設定關閉即遺失 | 關閉／Escape 先詢問；繼續編輯保留值，明確放棄才離開，尚未解析的 AI 一句話構想也受保護 |
| 彈窗換內容保留舊捲動位置 | 新表單／詳情回到頂端並聚焦標題；關閉後的遲到回應不會重新打開視窗 |
| 無一致的載入／離線／重試設計 | 切頁骨架、詳情載入、完整連線錯誤畫面與重試，搜尋／推薦及快取過的我的活動也可恢復 |
| 未登入只顯示簡單文字 | 品牌引導、隱私說明、直接登入或返回探索，手機先顯示主要操作 |
| 表單層級與送出狀態不完整 | 活動四個區段、底部操作列、清楚的忙碌狀態；送出時不重複操作，錯誤保留輸入 |
| 手機小按鈕、字級及長名稱 | 主要控制項至少 44px、輸入 16px、長名稱截斷但保留可存取文字，平板與手機不溢出 |
| 登入／註冊缺少密碼顯示控制 | 可顯示／遮蔽並更新 aria-pressed，名稱與信箱欄位上限對齊後端 |
| 同分頁的新郵件連結未重新進入流程 | 識別新的驗證／信箱變更／重設 fragment，沿用會清除 token 的既有啟動流程 |

## 目前畫面盤點

| 範圍 | 設計狀態 |
| --- | --- |
| 探索、距離、時間、分類、推薦及推薦說明 | 完成；包含載入、無結果、失敗重試 |
| 活動詳情、申請、審核、退出、移除、完成 | 完成；包含確認、取消、忙碌及狀態更新 |
| AI 輔助建立、手動建立、編輯活動 | 完成；包含四區段、草稿保護與失敗保留 |
| 我的活動、已加入、申請進度、參與紀錄 | 完成；包含搜尋、篩選、空狀態、重試及分頁 |
| 通知中心、提醒設定 | 完成；包含讀取狀態、分類、空狀態與設定保護 |
| 個人資料、偏好、帳號安全、密碼、登入紀錄及裝置 | 完成；保留既有設定與私人資料邊界 |
| 登入、註冊、忘記密碼、信箱驗證／變更 | 完成；包含密碼顯示、限流提示與失效連結恢復 |
| 共用導航、對話框、未登入、離線、載入及錯誤 | 完成；鍵盤焦點、Escape、減少動態效果與手機尺寸均納入 |

## 驗證與範圍

- Chrome／Edge／Firefox × 1440／768／390／320px × 24 個主要畫面狀態，共 288 案例，實際 viewport 逐項核對，無水平溢出或 JavaScript page error。
- 三瀏覽器在桌機／320px 的 6 組互動，涵蓋草稿／未解析構想、忙碌狀態、唯一送出、斷線恢復、晚回應、提示取消、長名稱及無結果清除。
- 另有 12 組最新登入／註冊控制項與尺寸補驗、3 組手機審核／退出／移除確認及單次請求補驗，均通過。
- 本機 138 項 Python 回歸通過（4 項隔離 PG 專屬略過），所有前端 ES module 語法檢查通過；雲端 CI 與部署結果另外記錄。
- 排版、留白、視覺層級、配色、短動效／reduced motion、鍵盤／點擊回饋、響應式與原有 j. 品牌辨識均自檢。這是目前範圍的品質檢查，並非獎項或全裝置認證。六組主要文字配色抽樣對比 4.63～9.31，側欄說明由 4.40 改善至 5.08；不宣稱全站 WCAG 認證。

實體手機／Safari、500 活動公網／冷啟動，以及跨平台備份告警仍屬外部環境驗收，不代表畫面未設計，也不應用模擬尺寸代替實機。後續見 REMAINING.md。

## 重現本機設計驗收

1. 啟用專案 Python 虛擬環境並安裝 requirements.txt。執行 `python app/design_qa_server.py`；固定測試 127.0.0.1:8013，建立臨時 SQLite 並清除子程序中的雲端／AI／寄信設定，不讀正式資料。
2. 另開終端機，執行 `npm install --prefix app/validation --no-save --package-lock=false playwright@1.64.1`，僅安裝測試工具；需已安裝 Chrome、Edge。
3. PowerShell 設 `$env:PLAYWRIGHT_BROWSERS_PATH='0'`，執行 `node app/validation/node_modules/playwright/cli.js install firefox`。
4. 依序執行 `node app/validation/check-design-matrix.cjs`、`node app/validation/check-design-interactions.cjs`、`node app/validation/check-design-supplemental.cjs`。測試只用本機合成帳號；不要改成公開網站或真實帳號。
5. 結果與截圖在系統暫存目錄 joinnow-design-review；結束後 Ctrl+C 停止 QA 服務。截圖不進 Git，追溯 JSON 在 validation/design-completion-*.json。


## 2026-11-05 介面補齊與公開驗收

目前需求內主要頁面與共用互動狀態已補齊；詳見 [設計盤點](DESIGN_STATUS.md)。完成草稿離開保護、品牌確認框、單次提交與忙碌狀態、載入骨架、失敗重試、未登入引導、空結果操作、密碼顯示及手機尺寸修正。同分頁開啟新的郵件連結會正確進入既有驗證流程並清除 fragment。

- 本機 Chrome／Edge／Firefox × 1440、768、390、320px × 24 狀態，共 288 個畫面案例；另有 6 組核心互動、12 組登入控制項與 3 組管理操作驗證。沒有頁面 JavaScript 錯誤或橫向溢出。
- 公開網站同三瀏覽器、四寬度，共 108 個匿名畫面案例通過；直接使用上線程式，未覆寫回應內容，未建立帳號、修改活動或寄信。
- 本機 Python 共執行 138 案例，134 通過、4 個 PG 專用案例因隔離環境未提供 PostgreSQL 而跳過；前端 ES module 語法檢查通過。
- Render 版本 `1282f317fda9e864d7e5f07e8864057e321eac2e` 已 Live，部署 `dep-dblmp9ijnfac73a5ff70`。9 份公開前端檔案內容核對一致；首頁與兩個健康端點 GET／HEAD 均 200；私有 QA 路徑回 404。
- GitHub CI run [41877164298](https://github.com/Ayak444/JoinNow-App/actions/runs/41877164298) 的最終狀態以 GitHub／github-delivery.json 為準。本次部署依本機驗證手動觸發，未把排隊當作通過，未調高付費額度。

證據：`validation/design-completion-matrix.json`、`design-completion-interactions.json`、`design-completion-supplemental.json`、`design-completion-colors.json`、`design-completion-public.json`、`design-completion-deployment.json`。

這些是目前需求與可測環境的設計驗證，不是獎項、全站 WCAG 或實體手機認證。仍需使用者實體手機／Safari 的完整操作確認；500 活動公開負載／冷啟動、首次自動備份排程與獨立平台告警屬營運驗收，維持 REMAINING.md 的未完成狀態。

公開匿名檢查可執行 `node app/validation/check-design-public.cjs`。它固定檢查正式 JoinNow 網址、只允許讀取與無效格式 token 驗證，阻擋其他寫入；結果存入系統暫存目錄。腳本會等待同分頁重載清除 fragment，避免誤讀前一個驗證頁的共同返回按鈕。
