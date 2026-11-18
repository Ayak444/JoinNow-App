# 距離與智慧推薦增量驗證

## 登入／註冊限流與濫用防護增量（2026-11-02）

- 新增 SQLite 持久的登入來源短／長窗、信箱＋來源錯誤次數及註冊嘗試／成功建立量；回傳 429 與 Retry-After，未暴露原始 IP、信箱或密碼。來源只採直接連線位址，IPv6 /64 與 mapped IPv4 正規化。
- 90 組 Python 回歸通過。新增已知／未知信箱一致的錯誤與限制、標頭／秒數一致、固定期限不被重試延長、跨 Client／初始化保持限制、成功只清對應失敗次數、無效欄位也占來源額度、連續短窗仍受長窗限制、註冊上限、重複資料通用回覆、並行建立不超量、並行錯誤只執行五次 KDF、未知會員 dummy KDF、密碼修改／郵件重設／信箱變更解除對應失敗限制、摘要保存與註冊交易回滾。
- 既有測試資料每例仍使用全新來源計數，沒有關閉限流或增加測試專用繞過 API；測試採正式預設門檻。
- 使用獨立 SQLite 與 headless Microsoft Edge 實測真實五次失敗 → 429 倒數 → 獨立 context／偽造代理標頭仍受限 → 重開視窗與大小寫信箱仍受限 → 忘記密碼入口可用 → 另一有效帳號可登入。另測真實五個成功註冊後，第六個被限制，而登入仍可使用。
- 前端短秒數倒數以模擬 429 驗證到期可重試，真實限制期限由後端時間推進測試覆蓋，沒有等待 15 分鐘／1 小時。送出期間 Escape 不會關閉視窗，失敗密碼清空，名稱／信箱保留。
- 1440×1000 桌機、390×844 與 320×780 手機尺寸無頁面或對話框橫向溢出，pageerror 記錄為空。保留森林綠、紙白、溫和等待提示與原表單層級；秒數過長時按鈕以分鐘顯示，細部倒數仍精確。
- 截圖：preview-auth-limit-desktop.png、preview-auth-limit-mobile.png。僅代表 Edge 尺寸模擬，不宣稱所有瀏覽器或正式滲透／負載驗收。
- 原資料庫更新前已備份 data/backups/before-auth-guard-20261102.sqlite3，本機服務更新為版本 9；所有限流驗收使用隔離資料庫，不在實際展示帳號上製造鎖定或註冊資料。
- STATUS.md 已移除登入／註冊限流待辦，下一個建議切片為活動與我的活動的服務端分頁。


## 探索頁起訖時間篩選增量（2026-11-02）

- 新增常駐時段欄位、臺北時間提示、單一／雙界線、交集說明、已套用摘要、獨立清除及錯誤欄位焦點。日期按活動開始日，與時段共同篩選，不自動清除其他條件。
- 75 組 Python 回歸通過。新增活動／推薦的部分交集、嚴格首尾邊界、單一界線、UTC offset 正規化、日期／類型／名額／時程合併、跨午夜及空結果下的無效範圍驗證。邊界案例使用資料庫實際儲存的秒精度時間。
- 使用隔離 SQLite 的六筆可控時段活動與 headless Microsoft Edge，瀏覽器時區設為 America/Los_Angeles，驗證所有搜尋／推薦請求仍明確帶臺北 +08:00，結果符合預期。
- 實測 20:00～22:00 的部分重疊、相接排除、跨午夜、只填起點／終點、日期造成空結果、類型／距離／線上活動合併；清除時段保留日期、關鍵字、距離與線上開關，清除全部與頁內返回探索亦正確。
- 無效／相等區間不新增 API 請求，保留上次有效摘要及活動，按搜尋會聚焦結束欄位，修正或清除後恢復。載入新條件時顯示搜尋中，既有請求版本檢查避免舊回應覆寫。
- 1440×1000 桌機、390×844 與 320×780 手機尺寸無橫向溢出；320px 日期時間輸入均在視窗內。pageerror 紀錄為空。保留森林綠、紙白、柔色分區與原活動卡片，手機時段欄位改為單欄。
- 畫面：preview-search-time-desktop.png、preview-search-time-mobile.png。這是 Edge 尺寸與異地時區模擬，不宣稱實體手機或所有瀏覽器相容性。所有活動驗收資料僅建立在隔離資料庫，未新增或變更實際展示活動。
- STATUS.md 已將探索時段介面列為完成；下一個建議工作改為登入／註冊限流。


## 登入紀錄與裝置管理增量（2026-11-02）

- 新增目前登入、其他有效登入、成功登入歷程與游標分頁；瀏覽器／系統只作推估、網路位址遮罩、不回傳憑證或摘要。舊資料保留未知時間及裝置，不捏造登入證據。
- 71 組 Python 回歸通過。新增本人隔離與摘要隱私、單筆／批次撤銷保留目前及其他會員、越權與目前登入保護、目前密碼錯誤與限流、主動登出與密碼輪替歷程、到期及 20 筆游標分頁、舊 Session 冪等匯入、撤銷後失敗交易回滾與遮罩／代理標頭處理。
- 使用隔離 SQLite、headless Microsoft Edge／Playwright 及獨立 context 實測：辨識目前與其他登入 → 錯誤密碼不撤銷 → 單筆登出 → 歷程呈現 → 批次取消 → 批次登出保留目前及其他會員 → 原登入被撤銷後可重新登入。送出期間 Escape 不會關閉視窗。
- 桌機 1440×1000、390×844 與 320×780 手機尺寸無頁面橫向溢出；320px 確認視窗與密碼欄位不超寬。pageerror 紀錄為空。
- 視覺自檢發現 hidden 的載入更多按鈕被共用 btn display 覆寫，已補明確 hidden 樣式並實測無下一頁時不可見。確認視窗截圖等待動畫終態，沒有半透明過渡影像。保留森林綠、紙白、日期資訊層級及自製螢幕線圖。
- 畫面：preview-sessions-desktop.png、preview-sessions-mobile.png、preview-sessions-confirm-mobile.png。僅代表 Edge 尺寸模擬，不宣稱實體手機或全瀏覽器驗收。
- 實際資料庫已先以 SQLite backup API 保存 before-sessions-20261102.sqlite3，升級後會員與原 Session 均與備份一致。8000 服務已更新；撤銷驗證僅操作隔離展示帳號。
- 剩餘工作已依原始 SRS、程式與既有 QA 整理至 STATUS.md，並移除 README 把已完成密碼重設／信箱驗證仍列為待辦的過時說明。


## 電子郵件驗證與信箱變更增量（2026-11-02）

- 新增獨立信箱設定頁、未驗證／已驗證狀態、寄送倒數、目前密碼驗證、新地址雙重輸入、待確認資訊與取消確認，以及獨立連結確認／完成／失效頁。沿用森林綠、紙白、編號區段與自製信封線圖。
- 61 組 Python 回歸通過。新增本人資料隔離、驗證不自動消耗、單次使用、過期／用途隔離、重寄限流與替換、密碼及信箱格式、取消與原登入有效、確認後撤銷所有舊登入與連結、舊信箱通知、最後一刻地址衝突、密碼修改／重設撤銷未完成申請、並行單一成功、寫入後失敗完整回滾、錯誤密碼限流、未啟用郵件、驗證信內容及 CLI 類型篩選。舊資料庫重複升級至版本 7 並保留密碼及會員資料。
- 使用隔離 SQLite 展示資料庫、headless Microsoft Edge／Playwright 及獨立瀏覽器 context 實測：驗證信 → 開啟不消耗 → 明確確認 → 原登入仍有效 → 變更新信箱 → 原信箱未提前改變 → 確認後舊登入失效 → 舊地址登入拒絕／新地址原密碼登入成功。未變更實際展示會員的信箱或驗證狀態。
- 另實測兩次地址不一致、目前密碼錯誤後清空、未送出離開取消、取消待確認變更及連結失效、已使用連結失效、註冊後導向驗證頁、郵件未啟用、模擬短期限的頁內到期，以及舊登入的重新登入導引。
- 桌機 1440×1000、手機 390×844 與 320×780 無頁面橫向溢出，320px 表單欄位均在視窗內；測試記錄未出現 pageerror。畫面檢查已移除過時的「已寄送」提示，保留確認後的驗證狀態。
- 截圖：preview-email-desktop.png、preview-email-mobile.png、preview-email-confirm.png。這是 Edge 尺寸模擬，未宣稱實體手機、所有瀏覽器、完整螢幕閱讀器或正式安全稽核認證；沒有寄出外部郵件。SMTP 真實送達與持久佇列限制見 README。
- 原資料庫升級前已使用 SQLite backup API 保存 data/backups/before-email-20261102.sqlite3；8000 本機服務已更新，仍採明確標示的本機郵件模式。


## 忘記密碼與重設增量（2026-11-02）

- 專案已搬至 D:/Projects/JoinNow，變更延續既有程式；新增忘記密碼頁、郵件請求／重設 API、私有本機郵件預覽、SMTP TLS 寄送及版本 6 的 additive migration。
- 49 組 Python 回歸通過。新增統一回覆及無憑證洩漏、摘要儲存、過期／無效／已使用連結、驗證不消耗、無效密碼不消耗、撤銷多筆重設連結及所有登入、會員隔離與原資料保留、錯誤鎖解除、一般修改密碼撤銷重設連結、並行單一成功、交易回滾、申請頻率、本機模式限制、郵件內容及模擬 STARTTLS 寄信。
- 內建瀏覽器工具本次不可用，改以獨立 headless Microsoft Edge／Playwright，使用隔離 SQLite 展示資料庫、獨立瀏覽器 context，未重設實際展示帳號密碼。
- 實測登入視窗帶入信箱 → 申請 → 私有 .eml → 重設頁移除網址憑證 → 密碼規則／顯示切換／清除／離開取消 → 重設成功 → 舊獨立登入失效 → 舊密碼拒絕／新密碼登入 → 原連結不可再次使用。
- 另測郵件未啟用時停用寄送、請求失敗後恢復操作、模擬短期限的頁內到期處理，以及重整後不保留憑證並提供重新開啟信件的指引。
- 1440×1000 桌機、390×844 手機及 320×780 窄螢幕 document 沒有橫向溢出，320px 欄位與離開對話框沒有超寬。pageerror 記錄為空；視覺檢查維持紙白、森林綠、原創鑰匙線圖、分步層級與可見焦點。
- 證據：preview-forgot-desktop.png、preview-reset-desktop.png、preview-reset-mobile.png、preview-reset-invalid.png。這是 Edge 尺寸模擬，未宣稱實體手機、所有瀏覽器或正式安全稽核通過。未使用真實 SMTP 金鑰或寄出外部信件，供應商端送達尚待配置後實測。


## 帳號安全與修改密碼增量（2026-11-01）

- 從個人資料進入獨立安全頁，延續雙欄／森林綠／紙白設計；安全摘要、密碼表單、影響說明及離開確認分層呈現。側欄標題使用平衡換行，手機版改為單欄。
- 39 組 Python 回歸通過。新增舊密碼拒絕／新密碼精確空白字串登入、旋轉 Session／撤銷其他登入、其他會員與資料不變、無效／未登入／指定其他會員拒絕、錯誤計數跨 Session 保存與到期恢復、模擬失敗交易回滾，以及並行改密碼只有一筆成功。舊資料庫升級至版本 5 並保留密碼，重複初始化通過。
- 瀏覽器實測新密碼不一致時停用更新、顯示／隱藏與 aria-pressed 同步、目前密碼錯誤後清空目前密碼並聚焦錯誤。成功後所有密碼欄位清空，焦點落在成功訊息，有效登入數由 2 更新為 1。
- 展示帳號曾短暫更換密碼以驗證完整流程，隨後已改回原展示密碼，並完成登出／以原密碼重新登入確認。密碼更新時間因此留下本次實測紀錄，其他舊登入已撤銷。
- 未送出離開確認預設聚焦繼續修改；取消保留輸入，清除並離開後重新進入欄位為空且更新停用。清除工具、初始狀態、成功與錯誤狀態經實際操作。
- 1440px 桌機、390px 手機（clientWidth／scrollWidth = 375／375）及 320px 窄螢幕（305／305）無橫向溢出。320px 對話框 282／282，底部表單與按鈕均在視窗內。瀏覽器 error 記錄為空。
- 截圖：preview-security-desktop.png、preview-security-mobile.png。上述為內建瀏覽器尺寸模擬，未宣稱實體手機、全瀏覽器、完整輔助科技認證或生產安全稽核；限流計時到期及獨立 Session 撤銷由隔離資料庫 HTTP 測試驗證。

## 個人資料與偏好設定增量（2026-11-01）

- 將原彈窗改為完整頁面：名稱／唯讀信箱／私人介紹、興趣、多選工具、距離、單次空閒區間及獨立儲存列，延續紙白、森林綠與編號分區。
- 34 組 Python 回歸通過；新增資料往返與其他會員隔離、興趣去重、時區正規化、選填清空、無效資料原子拒絕、未登入拒絕，以及無 bio 舊資料庫重複升級並保留密碼。
- 瀏覽器實測介紹／六個興趣／距離儲存，離開重進保留；驗證完已還原展示會員原始空介紹、空興趣、10 公里及空時段。
- 開始／結束只填一側時顯示錯誤並聚焦；過期時段會出現提示。全選、清除、還原與未變更時停用儲存已操作確認。
- 未儲存離開視窗沿用原生 HTML dialog：初始焦點在繼續編輯，取消保留修改，放棄後重新進入仍為伺服器原值。重新整理原生 beforeunload 提示未自動化驗證。
- 1440px 桌機、390px 手機及 320px 窄螢幕無橫向溢出；320px 確認視窗 clientWidth／scrollWidth 都為 282，底部時間欄位及操作按鈕未超出視窗。桌機側欄、手機摘要與單欄時間表單經畫面檢查。
- 截圖：preview-profile-desktop.png、preview-profile-mobile.png。此為內建瀏覽器 viewport 模擬，未宣稱實體手機或完整跨瀏覽器認證。

## 我的活動與參與紀錄增量（2026-11-01）

- 新增四個工作區、摘要、名稱／地點搜尋、類型／狀態篩選、每批 12 筆載入、日期方塊、角色與歷程說明、錯誤重試及空結果。
- 32 組回歸通過，新增會員資料隔離與待審數量、時間已過不自動完成、核准後退出仍保留原申請及參與歷史案例。
- 瀏覽器實測參與者及發起人登入、已加入／申請／歷程切換、待審篩選、搜尋空結果、管理入口與過期活動核准停用提示。
- 1440px 桌機、390px 與 320px 手機 viewport 檢查，scrollWidth 未超過 clientWidth；手機雙位數日期不再因「日」字換行。瀏覽器 error 紀錄為空。
- 詳情現正確標示逾期活動為已截止招募，並對無法核准的待審申請說明原因，不自行拒絕或清除歷史。
- 證據：preview-workspace-desktop.png、preview-history-mobile.png。未宣稱實體手機或完整跨瀏覽器認證；大量紀錄與前端分批載入的負載尚未測試。

## 通知中心畫面複驗完成（2026-11-01）

本節取代下方歷史紀錄中「畫面工具失效、尚未完成最終複驗」的未完成狀態。Codex 重啟後工具已恢復，本機服務重新啟動，以下皆經瀏覽器實際操作。

- 1440×1000 桌機：有資料通知列表、摘要、未讀標示與下一場活動側欄，未出現橫向溢出。
- 390×844 手機：列表、篩選與提醒設定視窗可操作，頁面 scrollWidth 與 clientWidth 均為 375（扣除捲軸）；對話框沒有橫向溢出。
- 320×780 窄螢幕：設定標題、說明、兩個開關、時間選單與儲存按鈕均完整呈現，對話框 scrollWidth 與 clientWidth 均為 282。
- 單筆已讀／未讀切換會同步摘要與導覽未讀數；重新繪製後焦點保留在相同操作按鈕。未讀篩選下標讀後，項目移出列表。
- 申請類型篩選只顯示申請通知；查看活動可打開正確詳情並自動標讀。批次已讀後未讀數為 0，未讀空狀態正確。
- 關閉開始提醒會停用提前時間選單；儲存後重新開啟保留關閉狀態與 30 分鐘選項。驗證後已恢復展示會員的預設開啟／2 小時設定。
- 修正兩個提醒開關讀屏名稱都叫「開啟」的問題，現在分別為「活動開始前提醒」及「招募截止前提醒」，並經 accessibility tree 確認。
- 瀏覽器 error 紀錄為空。保留原森林綠、紙白、留白、卡片與對話框風格；本次不改動既有業務規則。
- 畫面證據：`preview-inbox-desktop.png`、`preview-reminders-mobile.png`。瀏覽器 viewport 測試完成後已還原預設尺寸。

界線：上述為內建瀏覽器的桌機／手機尺寸模擬，沒有宣稱實體手機、所有瀏覽器或完整螢幕閱讀器認證；長列表分頁由既有 API 回歸涵蓋，本次展示資料只有三則通知。

## 後續增量：通知與活動提醒（2026-11-01）

### 最後操作修正與複驗狀態

- 已修正列表重新繪製後鍵盤焦點遺失；保留原操作按鈕的焦點，若未讀項目已移出篩選結果則回到目前已讀篩選按鈕。
- 未讀摘要輪詢會同步更新批次已讀按鈕可用狀態；切換會員時清除前一會員的列表、游標及篩選快照。
- 設定儲存回應只在原設定表單仍連接且會員相符時關閉視窗，避免使用者已切到其他視窗後被舊回應干擾。
- JavaScript 語法檢查與 29 組回歸再次通過。這些測試未取代實際視覺驗收。
- 重新嘗試內建瀏覽器及依 Computer Use 技能初始化的原生畫面工具，兩者仍於啟動階段回報 `failed to write kernel assets`／指定路徑不存在。因此有資料列表、設定視窗、手機版及最後截圖仍未完成驗證；需恢復 Codex 的畫面工具執行環境後接續。

- 共 29 組回歸通過。新增單筆已讀權限、未讀回復、批次已讀快照、類型與游標分頁、提醒偏好隔離、並行去重、改期再提醒與舊提醒標示、退出停止提醒、截止缺額及待審數、關閉招募與無效設定等案例。
- 舊資料庫升級測試移除新增通知欄位後，重複初始化仍保留會員並補齊欄位；預覽升級前已用 SQLite backup API 保存備份。
- 實際本機 HTTP 驗收已產生申請通過、地點異動與開始提醒，無外部投遞。列表空狀態與既有設計已於前一輪瀏覽器確認；最終有資料列表與設定視窗尚未完成瀏覽器複驗：目前瀏覽器工具因執行環境資產路徑失效無法啟動，重設後仍失敗。
- 設計沿用紙白／森林綠，增加摘要、類型切換、日期分組、未讀標示、下一場活動側欄、提醒設定及手機重排；CSS 語法與操作邏輯已檢查，但未把未完成的最終瀏覽器複驗視為通過。

## 後續增量：一句話建立需求（2026-10-31）

- 新增解析模組、模式查詢與登入後草稿 API；模型串接依 OpenAI Structured Outputs 官方文件建立，沒有金鑰時清楚標示本機解析。
- 現有回歸加上語句解析共 22 組案例：明晚中文鐘點、下週日期、明示結束時間及跨午夜、缺額／總人數、缺漏欄位、無效與過期日期、模型輸出驗證、失敗降級、模擬 HTTP 契約及解析不發布。
- 瀏覽器實測羽球範例帶入 20:00／總名額 3 人／逢甲附近；還原回原值；專題範例開始時間留空並提示。未提交展示草稿為活動。
- 保留森林綠、紙白、線條圖示與原對話框設計；390px 手機解析面板無水平溢出，瀏覽器錯誤紀錄為空。提供範例、載入、缺漏、估算說明、欄位標示與還原。
- 真實 OpenAI 請求未實測；測試使用模擬回應，不消耗 API 額度。啟用須設定後端 OPENAI_API_KEY 及 JOINNOW_AI_MODEL；設定方式與資料傳送說明見 README。

日期：2026-10-31。範圍：本機版 JoinNow，未宣稱獲獎或正式生產驗收。

## 功能

- 14 組 Python 回歸測試涵蓋原有權限、申請、並行名額、交易回滾，加上距離計算、未四捨五入邊界、半徑與排序、未知座標、線上活動、無效／非有限座標、冷啟動推薦、興趣與空閒時段、已加入／待審／時間衝突排除、完成紀錄及舊資料庫重複升級。
- 瀏覽器實測：選擇逢甲參考點 → 五公里內 → 距離排序，較遠的大坑活動排除，線上活動依勾選保留。
- 展示會員登入 → 勾選學習共創 → 儲存偏好，專題組員活動升至推薦首位，顯示興趣與距離加分理由。
- 活動表單選擇中央公園參考點後帶入緯度 24.1883；切換線上活動停用集合座標欄位。API 測試另驗證線上活動不保存集合座標。
- 修正定位視窗關閉／重新開啟後的舊回呼更新問題；相同參考座標顯示「同一參考位置」，避免暗示場館實際就在零公尺處。

## 視覺與互動自檢

| 面向 | 檢查與調整 |
| --- | --- |
| 排版與留白 | 桌機雙欄首屏、三欄活動；平板雙欄；手機單欄，表單欄位依尺寸重排。搜尋、推薦及一般探索有獨立段落節奏。 |
| 視覺層級 | 主標、探索動作、起點、篩選、推薦理由與參與人數採不同字級及字重，推薦分明示為規則分數。 |
| 色彩 | 森林綠、紙白、淡萊姆綠統一品牌；狀態有文字說明，避免僅依顏色辨識。 |
| 動效 | 首屏淡入、示意路徑、卡片及箭頭回饋；以 transform／opacity 為主，提供 reduced-motion 覆寫。 |
| 微互動 | 起點未設定時停用距離範圍及距離排序；興趣選取、載入、錯誤、空結果、儲存通知均有回饋。 |
| 響應式 | 已實測 320、390、768、1440 CSS px，document scrollWidth 未超過 clientWidth；檢查窄螢幕對話框、平板首屏及桌機構圖。 |
| 原創性 | 自製交集／等高線 SVG 示意圖與活動類型線條圖示；保留原品牌識別，沒有使用獎項標章或虛構成果數字。 |
| 鍵盤與語意 | 導覽略過連結、可見焦點、原生 dialog、表單標籤、推薦與搜尋載入／狀態語意。 |

## 驗證界線

定位成功／拒絕處理已實作；本次瀏覽器測試採區域參考點，未授權讀取使用者真實位置，未實測裝置 GPS。未做正式跨瀏覽器、螢幕閱讀器、WCAG 對比全面稽核或效能負載驗收。展示座標為區域中心，距離不代表步行／行車路程。正式部署仍需 HTTPS、部署伺服器與既有 README 所列上線工作。


## R10 交付驗證（2026-11-03）

- 後端原 98 項回歸全數通過；新增可信代理 2 項與 release 8 項再測通過（最終整套共 100 項）。
- Chrome 156.0.8078.79／Edge 156.0.4314.58，實際安裝瀏覽器的 headless 模式。1440、390、320px；探索與私人活動 12→24→25 筆追加、末頁隱藏、篩選回首、舊慢回應不覆蓋、新按鈕保持可用、無重複與頁面 JS 錯誤。手機尺寸模擬不等同實體手機。
- 自檢保留奶白與深綠、細描邊、日期卡片、桌機橫列／手機堆疊。標題加入平衡換行，避免手機末行只剩一字；新增載入按鈕沿用既有間距、hover／focus 及 reduced-motion 規則。桌機、手機頂部與載入按鈕區均已目視檢查，未發現本輪明顯溢出與層級問題。沒有宣稱取得設計獎項。
- load-test.json：500 活動、20 並行、100 搜尋；P95 1.3664s。僅本機隔離測試，不代表公網與多節點效能。
- https-local.json：獨立 Docker／Caddy 私有 CA 明確信任、健康端點與 Secure Cookie；沒有跳過 TLS 驗證，沒有宣稱公開部署。
- restore-drill.json：目前使用資料完整 snapshot＋spool checksum／foreign key／逐表數量一致；隔離服務成功登入及載入我的活動。原 DB 未被取代。佇列含待寄信的恢復另由 test_release.py 驗證。
- live-services.json：SMTP／OpenAI blocked，尚缺服務設定與明確收件人。公開網域、實體手機與異地備份／外部告警亦尚未驗收。
- `.github/workflows/ci.yml` 已定義 Windows／Linux Python 回歸、JS 語法與容器 build；尚未推送遠端，因此無雲端 CI 成功紀錄。

## 真實服務設定準備增量

新增 service_env.py 的 literal env-file 讀取（先驗整檔才套用、既有環境優先、錯誤不列值）、verify_services.py 無網路預檢、SMTP 與 account_links 分開判斷及 OpenAI 五項欄位驗證。新增 test_service_setup.py 8 項回歸，涵蓋私有值不展開、不洩漏、無網路、無網域先測傳輸及郵件 Date／Message-ID。使用者尚未建立帳號，真實驗收仍待 key／收件人。頁面 HTML／CSS／互動未修改。

## 2026-11-03 真實服務結果

Resend SMTP 真實信已由指定收件人確認收到且 probe 相符，未使用供應商事件模擬地址代替。OpenAI 模型清單可讀，補齊 gpt-5.4-mini；真實草稿生成失敗，HTTP 429／insufficient_quota，fallback 明確未計為通過。診斷只保存安全分類，不保存原始供應商訊息、金鑰或收件地址。沒有付款、加值或自動寄第二封。公開 HTTPS 帳號連結未配置，尚未驗完整帳號郵件流程。程式與畫面沒有變更，本輪為真實服務檢查，未重跑先前已通過的 108 項回歸。

## Gemini 供應商增量（2026-11-03）

已接原生 Gemini JSON 結構輸出、明確供應商隔離、共用欄位正規化、私有 Key、後端超時與回應大小上限、拒絕／截斷退回本機、前端 Google 資料傳送提示與 Gemini 成功標籤、Compose 設定及 --gemini 驗收工具。指定 env-file 時其宣告欄位優先，避免使用同名全域憑證。測試不呼叫外部模型。本專案 GEMINI_API_KEY 尚空白，未進行 Gemini 真實驗收；OpenAI 額度受阻與 SMTP 真實收件的既有結果仍保留。原有排版、樣式與表單互動保留。

Gemini 最終完整回歸：116 項，40.051 秒，全數通過；JavaScript 語法及 Compose 設定通過。沒有執行 Gemini 真實呼叫。

## Gemini 真實網頁驗收（2026-11-03）

CLI 原生 Gemini 生成通過五項條件；載入私有 env-file 後重啟網站，健康與供應商顯示正常。Chrome 156.0.8078.79、Edge 156.0.4314.58 的真實 API 流程通過，不使用 mocked 回應或本機 fallback 代替；兩次表單帶入後皆能還原，發佈按鈕與重新解析恢復可用。活動總數前後一致，沒有發布活動。1440／390／320px 檢查無文件或對話框橫向溢出、無 JS 錯誤。桌機／手機截圖已目視檢查，沿用奶白深綠、既有留白、細描邊、提示與欄位標示，未發現本輪明顯排版問題。手機為視窗尺寸模擬，非實體手機。

證據：validation/gemini-live.json、gemini-browser-live.json、preview-gemini-desktop.png、preview-gemini-mobile.png。重跑 check-gemini-live.cjs 會使用本機站的展示帳號並呼叫 Gemini 兩次，應在確認模型額度後執行；會登出測試 Session，不發布活動。

## Render Free／Brevo 準備（2026-11-03）

加入 Brevo 原生 HTTPS 投遞、TLS／timeout／201＋messageId 契約、設定預檢及 4 項回歸；完整 120 項測試通過（41.505 秒）。本輪不發送真實郵件、未建立雲端資源、未改既有 Render 網站。頁面 HTML／CSS 保留；PostgreSQL 與雲端 payload 持久化尚未完成，不假稱可直接上線。

## GitHub 發佈與雲端 CI（2026-11-03）

專案推送至私有 Ayak444/JoinNow-App，main 的初次程式提交 cf79b52 已完成 Windows／Linux 回歸及 Docker 建置，三個 jobs 皆 success。掃描 177 個歷史 blob，沒有私有 runtime 路徑或目前設定的實際 Key，遠端 tree 也未含 DB／郵件／.env。GitHub run：https://github.com/Ayak444/JoinNow-App/actions/runs/41643695566 。證據見 validation/github-delivery.json；後續僅補記驗證文件的提交使用 skip ci，不重跑相同程式測試。


### 2026-11-03 PostgreSQL／持久郵件佇列

- SQLite：125 項測試，124 通過、2 項 PG 專屬略過；PostgreSQL 17：123 項全數通過（排除 3 項 SQLite 專屬升級／檔案備份案例，新增 PG 對應驗證）。
- 覆蓋：HTTP 登入／註冊限流、查詢分頁、通知、帳號流程、單一名額併發、通知失敗的完整交易回滾。
- 持久化：AES-GCM payload 不含明文、交易 rollback 不投遞、lease 重試／到期、初始化後續寄、錯 Key 拒絕啟動。
- 搬移與復原：隔離 SQLite → 空 PG → 加密一致性匯出 → 新 PG schema 還原 → 待寄工作可處理；禁止覆蓋、拒絕竄改、序號銜接通過。
- Docker Linux 映像建置通過；Neon 真實 PostgreSQL 18 verify-full 連線與建表通過。公開 Render 與實際收件需另記錄，不能用這些本機結果代替。


### Neon 程序與畫面驗收、Render 設定核對

- 新增安全診斷與啟動階段標記；例外文字內含連線字串時也不輸出，回歸測試通過。eb65b44 真實 CI：SQLite 127 項（2 項 PG 專屬略過）、PG 124 項、Windows／Linux／Docker 全通過。
- 本機 Linux Docker 使用同一 Neon 設定初始化通過；兩個獨立應用程序先後啟動，合成加密工作密文雜湊不變、可驗證解密、零投遞，2 位會員與 7 個活動保留；已清除合成工作。見 validation/neon-process-persistence.json。
- Chrome／Edge 1440／390／320px：等待 Neon 活動及推薦查詢完成、再擷取畫面，探索／登入視窗／未登入私人頁面提示無溢出、無 JS 錯誤。見 validation/neon-local-visual-qa.json；PNG 保留本機。
- Render /readyz 已確認設定；一次更新逾時後清除快取重建，新版已輸出安全診斷，明確缺 DATABASE_URL 與 JOINNOW_QUEUE_KEY。尚未 Live，公開 TLS／帳號功能／Render 重新部署持久化仍未算通過。


### Render 公開部署最終驗收

- 程式 b616565：Windows／Linux／PostgreSQL／Docker 四項 CI 全通過；SQLite 128 項（2 PG 專屬略過）、PG 125 項。
- Render Free（Singapore）多次 Live，公開 HTTPS、/healthz、/readyz 200；7 個既有活動可查詢，私有檔案路徑 404、跨來源寫入 403。
- 真實重新部署後測試登入 Session 仍有效，Cookie 為 Secure／HttpOnly／SameSite Strict；合成加密 payload 密文與認證解密不變，零投遞；合成帳號與工作已清除。
- Chrome／Edge 1440／390／320px 公開探索及登入、登入後我的活動及通知無溢出或 JS 錯誤；等待實際資料完成後才擷取。
- 快速導航原先可重現被探索頁覆寫；修正初始會員 refresh 與 places lookup 兩個來源。公開站分別延遲兩者 1.5 秒，仍留在我的活動。並非本機腳本覆寫結果。
- Gemini 雲端真實回應 mode=gemini，沒有發布活動；最初回退後重試成功。Brevo 已啟用且有既有供應商接受紀錄，收件及三流程完整驗收不在本次通過項目。
- Neon 初次與上線後加密離站備份均已下載本機私人目錄；尚非異地自動備份排程。見 validation/render-deployment.json 及各分項 JSON。


### 分頁與手機收藏 Logo

- 將既有深綠／淺綠 j. 標誌轉為不依賴外部字型的 SVG，加入 16／32／48px ICO、32px PNG 與 180px Apple touch icon。
- 以獨立暫存資料庫檢查四種靜態路徑、HTTP MIME、位元組長度、PNG 尺寸與 ICO 格式；不觸碰正式資料。
- Render aca3c4b 已 Live，Chrome／Edge 均驗證四種圖示宣告與圖片解碼，/readyz 200。既有頁面排版與導覽 Logo 保留。
- Windows／Linux／PostgreSQL／Docker CI 全通過。證據：validation/favicon-qa.json。


### UptimeRobot HEAD 501 修正與公開郵件驗收進度（2026-11-04）

- 以 UptimeRobot User-Agent 重現公開首頁及 /readyz：GET 200、HEAD 501。原因為 BaseHTTPRequestHandler 尚無 do_HEAD。
- 加入首頁、靜態資產及健康探針 HEAD 回應，保留 GET 的狀態／標頭而不傳本文；API HEAD 405 且不進入帳號交易；不存在路徑仍為 404，健康異常仍為 503。
- test_http_monitor.py 的三項真實 HTTP 回歸涵蓋上述成功、失敗與無副作用；本機完整 131 項（2 項 PG 專屬略過），Windows／Linux／PG／Docker CI 全通過。
- 07a8065 已在 Render 部署為 Live。公開首頁、/readyz、favicon.svg 的 GET／HEAD 200，不存在路徑 GET／HEAD 404，HEAD 本文均為空。部署後查詢期間無 error 級 app log。證據：validation/uptime-monitor-qa.json。UptimeRobot 後台恢復及告警實際收件仍待使用者確認，不以我們的 HTTP 探測替代。
- 獨立測試帳號已由使用者確認收到驗證信並完成確認；Neon email_verified_at 非空、verify token 已消耗。重開驗證連結、忘記密碼、新舊密碼、信箱變更／舊信箱通知的真實操作結果仍待核對。證據：validation/email-live-acceptance.json；真實地址只留本機忽略目錄。


2026-11-04 使用者後續確認：UptimeRobot 已恢復 Up；測試帳號收到重設信、成功改密碼並用新密碼登入。Neon password_changed_at 已更新、重設 token 為零。使用者按指引先登出後才重設，本次歷史紀錄中 password_reset 結束的活躍 session 為零，不能將其宣稱為真實跨裝置強制登出驗收。重設連結重用／舊密碼拒絕與信箱變更／舊信箱通知仍待操作。


### 公開郵件完成、視覺自檢、公網效能與 Neon 真實還原（2026-11-04）

- 使用者確認三流程實際收信、重用驗證／重設／變更連結失效、舊地址／舊密碼登入拒絕；Neon 新信箱屬同會員、已驗證、所有帳號 token 清空，email_changed 結束 1 個舊登入。人工操作 Windows Chrome／Edge；未拿取密碼／連結。
- Chrome／Edge／Playwright Firefox：公開忘記密碼、失效重設／驗證／信箱變更，1440／390／320px 共 36 案例；沒有水平溢出及 JS 錯誤，鍵盤與 reduced-motion 設定已檢查。五張代表性截圖人工看過，排版、留白、層級、配色、動效、微互動、響應式及既有品牌識別結果記入 mail-design-review.json；截圖只留本機。不宣稱獎項認證或實體手機通過。
- 公網唯讀基準 20 客戶 P95 4.7021s。先合併 SET LOCAL 往返，5 客戶改善、20 客戶仍 4.7014s；再加入雲端專用 8 連線上限的官方 Psycopg pool、回滾歸還、閒置斷線檢查與連線中斷處理。fdcded3 四項 CI 通過並 Live，最後 20 客戶 P95 0.8821s／最慢 0.905s，本輪 75 次全成功；部署後 error 級 app log 查詢為零。7 活動／暖機結果不可代替 500 活動及冷啟動。
- 使用者提供新 Neon 分支連線後，先核對 endpoint 相異、TLS verify-full、獨立空 restore_qa_20261104 schema。備份認證解密與 15 表內容全數核對，預期移除還原 Session 並標記 restored；序號接續、非空目標拒絕、隔離 HTTP 健康／活動／匿名狀態、合成佇列跨新程序回呼與清理通過，零真實外寄，正式 /readyz 200。
- 還原腳本首輪誤將內部 job_id 當成重建 MailJob 的欄位驗證，已改查持久工作狀態；未重新匯入，重新核對全部資料後接續驗收並移除前後合成工作。elapsed_seconds 僅為接續驗證耗時，不宣稱完整 RTO。正式資料未寫入；演練分支暫留供檢閱。
- 證據：email-live-acceptance.json、mail-public-ui-qa.json、mail-design-review.json、public-read-load-qa.json、neon-post-mail-backup.json、neon-restore-acceptance.json；均在 validation，無私密地址、token、連線字串或密碼。


### GitHub 私有定時備份與真實告警（2026-11-04）

- 使用者選定私有 Actions artifact，現有管理權限確認；兩個 Secrets 以 LibSodium sealed box 寫入，實際值不輸出／提交。Actions 0 元停止超額由使用者確認，本月 API 驗收前後淨計費皆 0；未變更原有方案。
- 正式庫唯讀一致性匯出，認證解密後僅上傳加密成品，保留 7 天；真實備份 run 41784671571 success。下載 ZIP SHA-256 核對與認證解密成功，在獨立分支新空 schema 對此成品完成 15 表還原驗收、Session 清除、序號、HTTP 與跨程序零外寄佇列測試。合成工作已移除，正式 /readyz 200。
- 每日臺北時間 02:17 排程、獨立 workflow 每六小時以 30 小時門檻檢查成品；4 項離線稽核測試涵蓋新鮮／過期／空或缺失成品、最新失敗、下一輪尚在跑、錯誤／公開 repo 及未來時間戳。Windows／Linux／PG／Docker 四項 CI 全通過。
- 正常稽核 41785432024 success；經使用者同意的受控通知 41785560709 僅最後一步刻意 failure，正常稽核步驟均 success，使用者確認實際收信；之後正常稽核 41785795315 success，一次性測試許可已消耗。
- 手動備份、下載、還原與通知完成；首次排程尚未實際發生。兩份 workflow 都在 GitHub，跨平台獨立監控與持續 RPO 仍待驗，不把此結果當成保證 RPO。網站 HTML／CSS／互動未修改，無需重跑相同畫面驗收或部署。
- 證據：validation/offsite-backup-setup.json、offsite-backup-restore.json；使用者手冊 deploy/OFFSITE_BACKUP_PLAN.md。私有成品與所有 .env 均未入 Git。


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
