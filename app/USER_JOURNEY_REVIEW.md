# 使用者旅程檢視與優化 · 2026-11-18

範圍：探索 → 收藏／申請 → 登入接續 → 我的活動 → 主辦審核 → 報到。保留原有森林綠、米白、插圖與審核規則。以下是實際程式與本機瀏覽器檢視發現的問題，並非外部真人受測研究。

| 原本的阻力 | 已實作調整 |
| --- | --- |
| 匿名申請跳到登入，成功後回探索頁，活動與留言消失 | 回到原活動並保留本次留言；切換登入／註冊也保留活動脈絡。仍需再次確認送出，不自動申請 |
| 長說明下方才有申請；退出、完成等動作顯眼 | 固定顯示當下主要操作與參與狀態；申請／候補／報到／審核依角色變化，完成活動降低為次要樣式 |
| 日期地點被收藏、行事曆和報到工具推到下方 | 先顯示何時、何地、名額，再顯示工具；申請留言收為選填展開 |
| 數字卡不能操作；待審活動需逐場尋找 | 四張摘要卡可直接篩選對應紀錄；待處理卡直達服務端分頁的有待審活動，再按審核操作直達申請區 |
| 更換分類會遺失剛輸入的關鍵字；參與紀錄列出 API 不接受的候補選項 | 保留關鍵字組合篩選、恢復非同步更新後的焦點、移除錯誤狀態選項；未篩選時隱藏清除條件 |
| 每張卡片收藏獨占一列，增加重複資訊與捲動 | 右上角 44px 收藏鍵，具可辨識圖示、文字替代、鍵盤焦點、已收藏狀態及儲存回饋 |

參考原則來自官方資料，不複製其畫面：

- [Luma Event Registration Process](https://help.luma.com/p/event-registration-process)：減少重複輸入，區分待審與已確認；JoinNow 仍保留現有登入與主辦審核，不移植免登入報名規則。
- [Eventbrite App](https://www.eventbrite.com/consumer/eventbrite-app/) 與 [Find your tickets](https://www.eventbrite.com/help/en-us/articles/319355/where-are-my-tickets/)：將活動資訊和票券入口放在容易到達的位置。

驗收：完整 SQLite 回歸執行 168 案例，162 通過、6 個 PostgreSQL 專用跳過。新增待審篩選涵蓋私有權限、搜尋組合、分頁與核准後移出清單。Chrome／Edge／Firefox × 1440／768／390／320px，加上登入接續與主辦實際核准，共 87 畫面案例、9 項互動斷言通過，沒有 JS 錯誤或橫向溢出。固定操作列同時檢查在 dialog 邊界內可見。所有 API 使用隔離本機資料，沒有回應替換。

重現：啟動 `python app/design_qa_server.py --port 8013`，準備既有 Playwright 與三個瀏覽器後執行 `node app/validation/check-journey.cjs`；可設定 PLAYWRIGHT_BROWSERS_PATH。只允許 127.0.0.1 的隔離資料；不對正式站執行。私人 QR 圖不提交 Git。

視覺自檢：檢視桌機及 320px 實際截圖，修正操作列邊距與底部裁切，將日期地點提前、輔助工具改次要色，維持按鈕觸控尺寸與 reduced-motion。自動瀏覽器尺寸不等於實體手機／Safari，仍待實機確認。

探索補強：原本搜尋完成後要捲過推薦區才看到結果；現在按搜尋會在結果載入後直接抵達清單，首頁主按鈕也直接到活動結果。三個瀏覽器均驗證焦點抵達結果標題，實際關鍵字搜尋回傳指定活動；推薦仍可瀏覽，篩選規則未變。


## 最終公開驗收 · 2026-11-18

來源 `2b4b1c145ab58f8d5473a285e1f0b68ff480e348`，Render `dep-dbuidbm7bikc73a212f0` 已 Live。[四項 CI](https://github.com/Ayak444/JoinNow-App/actions/runs/44150777307) 全 success：Linux／Windows 各 168 案例（162 通過、6 個 PostgreSQL 專用跳過）；PostgreSQL 165 案例全通過；容器建置成功。本機最終版 87 畫面及 9 項互動斷言通過。

公開站驗收 25 項真實 API，新增待審篩選驗證只回傳當事人活動；連同 QR、複製、系列等既有流程通過。2 個 .invalid 合成帳號、5 場專用活動均已清除，未修改既有會員，未呼叫郵件或 AI。Chrome／Edge／Firefox × 1440／768／390／320px 的 108 匿名畫面通過，沒有 JS 錯誤、橫向溢出或業務寫入。17 份前端資產與本機一致，健康端點正常；上線後觀察期間沒有應用程式 error 日誌。

本輪沒有 schema 或郵件排程調整；最新同來源的定時加密備份與 freshness 檢查 success，不額外觸發付費資源。這是 workflow 狀態核對，沒有冒充本輪重新下載備份及還原演練。原本的實體手機／Safari、行事曆實機匯入與獨立外部告警仍依 REMAINING.md 保留。

證據：`validation/journey-release.json`、`journey-ui.json`、`journey-public.json`、`journey-public-ui.json`、`journey-deployment.json`。本機 8000 已載入原私有設定並提供新版模組。
