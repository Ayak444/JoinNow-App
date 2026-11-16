# 行事曆、候補遞補、收藏追蹤與出席紀錄

## 目前功能

- **加入行事曆**：活動詳情的「加入行事曆」下載私有 `.ics`。僅發起人或有效、已核准成員可下載；待審、候補、已退出／移除者不可下載。採 RFC 5545、UTF-8 75 octet folding、CRLF、Asia/Taipei VTIMEZONE，包含開始／結束時間、集合地點、標題、說明與可開啟詳情的活動連結。不包含會員信箱或名單。單次匯入，不會自動同步活動異動。
- **候補與遞補**：額滿且尚未截止的 OPEN 活動可候補，探索頁標示「開放候補」。主辦先審核資格，已通過者依登記先後遞補；名額釋出後，系統送出站內邀請、保留席位，最多 24 小時且不晚於截止。本人確認後才正式加入；未確認不能下載行事曆。取消、逾時釋出名額，關閉招募收回邀請並保留資格與順序，恢復招募重新邀請；完成／截止結束候補。修改名額不能少於有效成員加保留名額。所有寫入沿用同一交易／PostgreSQL advisory lock，重複確認不會超收。
- **收藏與追蹤**：卡片或詳情可切換收藏，「我的活動 → 我的收藏」提供服務端分頁與篩選。「追蹤主題」立即保存，該分類的新活動發布時收到站內通知；不寄額外主題郵件、不默默更動智慧推薦偏好。收藏／追蹤只屬於目前會員，重複點選不重複資料。
- **出席紀錄**：主辦於開始前一小時起手動標記已出席／未出席／待確認；完成活動後仍可更正。未登記不等於缺席。僅主辦與當事人可見，當事人在詳情及參與紀錄查看，沒有公開缺席排行或 QR 掃描功能。

## 持久化與備份

SQLite 新版為 user_version 11；PostgreSQL schema_version 12。四個新增表皆為 CREATE IF NOT EXISTS 的增量變更，不重寫舊申請狀態。新增 waitlist_entries 序號與必要唯一索引。favorites、category_follows、waitlist_entries、attendance 全納入一致性加密備份；舊 15 表備份仍可還原，新四表初始化為空，現有已加密備份不必修改。部署前舊資料庫尚未有新表時，備份工具會以空新表輸出，確保程式先更新的短時間內排程仍可執行。

排程工作約每分鐘清理逾時邀請並遞補；申請、審核、退出、名額或招募狀態變更也會同步處理。Render Free 休眠期間無準時工作保證；過期保留不計入可用名額，恢復服務後整理，不能把此流程描述成即時保證。

## 驗收

- 隔離 HTTP 新功能 11 案例通過：權限、臺北跨日時間、中文折行／跳脫、收藏私有與冪等、主題通知、候補順序／取消／逾時／關閉恢復／名額保留與併發、出席時間及隱私。
- 完整 SQLite 初輪 154 案例執行完成：150 通過、4 個 PG 專用跳過；之後新增的探索候補案例另行通過。最後 PostgreSQL／Windows／Linux／容器以本輪 CI 為準。
- Chrome／Edge／Firefox × 1440、768、390、320px × 11 新狀態，共 132 畫面；沒有頁面 JS 錯誤或橫向溢出。真實操作候補送出、資格審核、退出釋出、遞補確認、檔案下載、收藏、追蹤與出席。
- 原 Neon 演練分支憑證登入失敗，未能用它驗 schema；不當作程式失敗或已驗收。改以 GitHub 臨時 PostgreSQL 執行全套資料庫回歸，含新資料備份還原與舊備份相容。若要重做 Neon 分支演練需更新該分支私有設定，不能拿正式庫代替。

證據：`validation/engagement-ui-acceptance.json`；本輪 CI、部署與公開驗收會另補入。

## 重現瀏覽器驗收

1. 使用已安裝 requirements.txt 的 Python 執行 `python app/design_qa_server.py --port 8013`；只會建立臨時 SQLite、清除子程序雲端／寄信／AI 設定，啟用合成帳號。
2. 安裝測試工具 `npm install --prefix app/validation --no-save --package-lock=false playwright@1.64.1`，需要既有 Chrome／Edge，並以 PLAYWRIGHT_BROWSERS_PATH=0 安裝 Firefox。
3. 另開終端，將 JOINNOW_FEATURE_QA_DB 設為伺服器輸出的 QA database；只接受名稱符合 design-qa-*／joinnow-design-qa-* 的臨時 design.sqlite3。非 Windows 環境另設 JOINNOW_QA_PYTHON 指向 Python。
4. 執行 `node app/validation/check-engagement.cjs`。腳本不覆寫 API 回應；僅在該臨時資料庫將合成活動移入報到時間。遇到登入限流遵守 Retry-After，不清除或繞過防護。截圖與 JSON 存於系統暫存 joinnow-engagement-review。

這是瀏覽器尺寸驗證，不等同實體手機／Safari 或 Apple／Google／Outlook 實際匯入驗收；仍可依下載檔案在自己的行事曆檢查一次。規格參考：[RFC 5545](https://www.rfc-editor.org/rfc/rfc5545)。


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
