# JoinNow 完整設定手冊

更新：2026-11-03。儲存庫：[Ayak444/JoinNow-App](https://github.com/Ayak444/JoinNow-App)，分支 main，Private。

本手冊分清楚「現在可以完成的帳號／設定」及「程式適配完成後才能部署的步驟」。目前可以讓 Render 選到本專案；PostgreSQL 相容層與雲端待寄 payload 持久化尚未完成，所以還不能把目前 SQLite 版本直接部署到 Render Free 並聲稱資料持久。

## 0. 順序與你要準備的項目

| 順序 | 平台／項目 | 目前進度 | 你需要做的事 |
| --- | --- | --- | --- |
| 1 | GitHub | 程式與版本已推送此私有庫 | 登入 Ayak444，確認能開啟此庫 |
| 2 | Render 工作區 | 使用者要求另一個工作區，尚待指定 | 建立／切換新 Hobby 工作區，回報名稱 |
| 3 | Render GitHub 授權 | 需授權新私有庫 | 將 JoinNow-App 加入 Render 可讀的儲存庫清單 |
| 4 | Neon PostgreSQL | 規劃中，程式適配尚未完成 | 可先註冊 Free 專案；連線字串保密 |
| 5 | Brevo | HTTPS 介接／回歸完成，真實寄信未驗 | Free 帳號、驗證寄件人、交易郵件權限與 API Key |
| 6 | Gemini | 本機真實驗收通過 | 保留既有 Gemini Key，雲端部署時另填環境變數 |
| 7 | Render Free Web | 等資料與佇列持久化版本完成 | 屆時套用環境變數、部署與 HTTPS 驗收 |
| 8 | 公開帳號郵件驗收 | 等公開站與 Brevo 可用 | 用自己控制的兩個地址完成驗證／重設／信箱變更 |

使用免費方案時仍需看平台畫面，勿自行升級或選取付費資源。免費配額與供應商審核可能變動，不等於永久／無限／有可用性保證。Render Free 會休眠，不能承諾休眠時仍準時送活動提醒。

## 1. GitHub：開啟與日後同步

1. 使用自己的 GitHub 帳號登入 https://github.com/ 。
2. 開啟 https://github.com/Ayak444/JoinNow-App 。
3. 左上分支確認為 main；根目錄應有 app、deploy、SETUP_GUIDE.md、compose.yaml 與 .github/workflows/ci.yml。
4. 這是 Private 儲存庫，未登入或使用另一個帳號可能看到 404，不代表程式不存在。
5. 原有同名公開 JoinNow 儲存庫保留不動，本次使用 JoinNow-App。
6. 後續我在本機提交／推送後，GitHub 會更新；你也可以在 Code → Download ZIP 下載不含私有設定的程式快照。

本機 .env、.env.brevo、SQLite、郵件、私人 spool 與備份不在 Git。換電腦時必須另外取得自己的私有設定，不能從此庫找回 Key。不要為了方便 Render 而把 Key 寫進程式碼。

## 2. Render：建立你要用的新工作區

1. 登入 https://dashboard.render.com/ 。
2. 開啟左上工作區下拉選單。
3. 選 + New Workspace；名稱可填 JoinNow。
4. 選免費 Hobby，核對畫面費用與選項後建立。不選 Pro／Scale／付費服務。
5. 若工作區已存在，直接切到該工作區，不必重複建立。
6. 把工作區「名稱」告訴我。使用者已指定不使用 Trading_bot_website，因此我不會將 JoinNow 放進或修改該工作區。

若新工作區在另一個 Render 帳號，先切換登入／重新授權 Codex 的 Render 連線，使目標可見；不要提供帳號密碼、OTP 或 Render API Key 到聊天。

## 3. Render：讓新私有儲存庫出現在清單

1. 確認已切到正確工作區，按 + New → Web Service。
2. 在 Git Provider 選 GitHub，登入／授權你自己的 Ayak444 帳號。
3. 若已連線但找不到 JoinNow-App，開啟 Render Account Settings → Git Deployment Credentials，新增／確認 GitHub credential。
4. 若 GitHub 授權畫面只允許特定儲存庫，進入 GitHub Settings → Applications → Installed GitHub Apps → Render → Configure，把 Ayak444/JoinNow-App 加入允許清單，儲存。只擴充此庫即可，不必開放所有私人庫。
5. 回 Render 重新整理儲存庫清單，搜尋 JoinNow-App。
6. 選取 Ayak444/JoinNow-App，確認分支 main。

**做到「可以選取專案」即完成本階段；先保存這個設定進度，持久資料庫適配完成後再完成部署。**若畫面沒有 Configure 項目，以 Render 的 Git Deployment Credentials 連線流程為準。

## 4. Neon：建立免費持久 PostgreSQL

1. 到 https://console.neon.tech/ 註冊／登入，可用自己的 GitHub 或 Google 帳號。
2. 選 Free，建立專案 JoinNow。不要選付費方案或自動升級。
3. 雲端供應商及地區選擇與未來 Render 接近的選項；以兩邊帳號實際可選地區為準。
4. 保留預設資料庫／角色即可。專案建立後按 Connect。
5. 選正確 branch、database、role，查看 PostgreSQL connection string。若需要池化連線，選畫面提供的 pooled connection；管理／匯入與備份可能需要 direct connection，會在程式適配時確認。
6. 連線字串包含資料庫密碼，只保存在私人密碼管理或自己的私有設定，不要貼聊天、README、GitHub Issue 或截圖。
7. 告訴我「Neon 專案已建立」即可；待 PostgreSQL 相容版本完成，我再帶你把連線字串放入確定的設定欄位。

目前程式不會因為你建立 Neon 就自動改用 PostgreSQL，也不能把 PostgreSQL URL 填進 JOINNOW_DB：JOINNOW_DB 現在是 SQLite 檔案路徑。需要完成 schema／SQL／交易／並行名額、資料匯入、外部 outbox payload 與備份還原適配後才可接雲端資料庫。Neon Free 亦有容量、運算、傳輸與復原保留限制，依官方與帳號畫面為準。

## 5. Brevo：註冊與啟用交易郵件

1. 到 https://onboarding.brevo.com/ 註冊 Free 帳號。
2. 使用自己能收信的地址完成驗證，依真實情況填寫必要帳號資訊。
3. 確認選 Free。若要求交易郵件啟用／帳戶審核，先完成；帳號註冊不等於已獲得實際寄送權限。
4. Settings → Senders, Domains, IPs → Senders，新增寄件人。
5. 名稱填 JoinNow；地址填本人能驗證的信箱，並到收件匣完成寄件人驗證。
6. 沒有自有網域時，不要嘗試驗證 gmail.com／onrender.com 的 DNS；這些不屬於你。Brevo 可能把實際顯示寄件域改為 brevosend.com 子網域，帳戶是否允許仍以平台狀態為準。
7. 若平台拒絕你的寄件人或要求審核，告訴我錯誤文字；不用購買升級，也不要把驗證信連結或密碼貼給我。

## 6. Brevo：建立 API Key 並填入本機

1. 開啟 Settings → SMTP & API → API Keys & MCP。
2. 按 Generate API key；完成由你本人操作的身分驗證。
3. 名稱填 JoinNow，設定適合的到期日。
4. Access 選 Restricted，僅允許交易郵件寄送所需資源權限。不是 SMTP Key，也不轉成 MCP 專用 Key。
5. 複製新 Key；它通常只顯示一次。
6. 用記事本開啟本機 D:\Projects\JoinNow\deploy\.env.brevo。
7. 找到 BREVO_API_KEY=''，在單引號之間貼入完整 Key。
8. JOINNOW_MAIL_FROM 必須與 Brevo 已驗證寄件人一致；格式例如 JoinNow <你驗證的信箱>。
9. Ctrl+S 儲存。不要覆蓋／刪除原本 Gemini 欄位。

```dotenv
JOINNOW_MAIL_MODE=brevo
BREVO_API_KEY='填入你的BrevoKey'
JOINNOW_MAIL_FROM='JoinNow <你已驗證的信箱>'
```

沒有這份私有檔時，先複製 deploy/brevo.env.example 並依表填寫；不要把私有值存回 example。JOINNOW_PUBLIC_URL 暫留空，公開網址產生後再填。

只預檢、不寄信：

```powershell
python app/verify_services.py --env-file deploy/.env.brevo --brevo --check-only --output app/validation/brevo-preflight.json
```

填好後告訴我「Brevo Key 已填好、寄件人已驗證」及明確的測試收件地址。我會寄一封 probe，等你確認收到才記為收件通過。供應商回傳 201／messageId 只代表接受，不代表進收件匣。

## 7. Gemini：保留現在可用的解析設定

本機真實 CLI 與 Chrome／Edge 驗收已通過，無須重新申請。若換電腦／雲端需再設定：

1. https://aistudio.google.com/apikey → 登入正確帳號／專案，取得該專案 Key。
2. 保存在自己的私有設定或 Render Environment，不能放前端或 Git。
3. 供應商明確選 gemini：

```dotenv
JOINNOW_AI_PROVIDER=gemini
GEMINI_API_KEY='你的GeminiKey'
JOINNOW_GEMINI_MODEL=gemini-3.1-flash-lite
```

4. 在 AI Studio 檢查該專案／模型的免費額度；不是所有模型免費，也不保證每個帳號都有資格。不要開啟付費計費來跳過限制，除非你之後自行決定。
5. Gemini 失敗只退回本機規則，不會自動用 OpenAI；回到本機解析不算 Gemini 真實驗收成功。

## 8. Render Web Service：適配完成後才套用

以下供你辨識欄位；**目前資料層尚未完成，不要直接將本版當成持久雲端服務部署。**完成 PostgreSQL／outbox 適配後，我會核對並提供最後啟動與 migration 指令。

| Render 欄位 | 準備值／說明 |
| --- | --- |
| Repository | Ayak444/JoinNow-App |
| Branch | main |
| Service type | Web Service |
| Runtime／Language | Docker |
| Root Directory | 留空，使用儲存庫根目錄 |
| Dockerfile Path | deploy/Dockerfile |
| Instance type | Free；不要建立付費 disk／worker／cron |
| Region | 與資料庫接近，依當時實際選項 |
| Health Check Path | /readyz |
| Auto-Deploy | 第一輪建議 Off／手動；驗收後可改 After CI Checks Pass |

Docker runtime 不需另填 pip build command；目前 Dockerfile 以非 root 使用者啟動、監聽 0.0.0.0:8000。之後的雲端入口／PORT 會隨持久資料層適配一併確認，不能改用 python server.py --seed 自動放展示帳號到公開站。

雲端部署時應在 Render 的 Environment 填入私人值，不能上傳本機 .env。準備欄位：

| 名稱 | 值 |
| --- | --- |
| JOINNOW_AI_PROVIDER | gemini |
| GEMINI_API_KEY | 自己的 Gemini Key |
| JOINNOW_GEMINI_MODEL | gemini-3.1-flash-lite |
| JOINNOW_MAIL_MODE | brevo |
| BREVO_API_KEY | 自己的 Brevo API Key |
| JOINNOW_MAIL_FROM | Brevo 已驗證寄件人 |
| JOINNOW_SECURE_COOKIE | 1 |
| JOINNOW_PUBLIC_URL | Render 最終 https://你的服務.onrender.com 根網址，不加路徑／query／fragment |
| PostgreSQL／outbox 設定 | 待相容層與持久化實作完成後提供，不使用 JOINNOW_DB 代替連線字串 |
| proxy／來源 IP 設定 | 待核對 Render 實際代理鏈後提供，不直接信任任意 X-Forwarded-For |

Render 會提供 onrender.com 網址與 TLS。取得網址後須將 JOINNOW_PUBLIC_URL 設為相同 HTTPS 根網址並重新部署，否則郵件連結可能指到錯誤位置。

## 9. 真實郵件三流程驗收

準備兩個你控制且能收信的地址及獨立驗收帳號；不要使用假的收件地址，也不改你原本正式帳號的密碼。

1. **信箱驗證**：公開站註冊／登入 → 寄驗證信 → 你確認真實收件 → 點公開 HTTPS 連結 → 按確認 → 檢查已驗證狀態 → 同一連結不可再用。
2. **忘記密碼**：登出 → 忘記密碼 → 收到重設信 → 點公開 HTTPS 連結 → 設新密碼 → 新密碼可登入、舊密碼及舊登入失效 → 連結不可再用。
3. **信箱變更**：帳號設定 → 輸入目前密碼與第二個自有地址 → 新地址收到確認信 → 確認後舊登入失效 → 新地址＋原密碼可登入、舊地址不可登入 → 原信箱實際收到異動通知。
4. 檢查信件不是本機預覽、不含 localhost，沒有把 token 回傳 API 或放進 Git。
5. Chrome／Edge 桌機與手機尺寸檢查排版、錯誤聚焦、成功及到期狀態；再用實體手機檢查郵件跳轉與操作。

一次性連結／密碼不貼聊天。由你在信箱按連結完成即可，回報畫面狀態；需要自動讀取特定測試信件時會限縮到明確授權範圍。

## 10. 上線後還要驗什麼

- Render 重啟／重新部署後，會員、活動與待寄 payload 不遺失。
- 外部備份及完整還原、告警接收目的地、備份最新時間與 RPO。
- 休眠／冷啟動與排程限制：Free 15 分鐘無流量會休眠，不承諾休眠期間準時提醒，不以保活流量假裝常駐服務。
- 雲端 500 活動／20 同時客戶負載；本機 P95 已通過不代表公網也通過。
- GitHub Actions 的 Windows／Linux／Docker 工作已在初次推送成功，後續程式變更仍需保持通過；證據見 app/validation/github-delivery.json。
- 可維護性／同儕審查與實體手機完整發布、搜尋、申請、審核流程。

完整剩餘清單見 [app/REMAINING.md](app/REMAINING.md)。OpenAI 先前的額度阻擋已由使用 Gemini 取代，無需為了本方案加值 OpenAI。

## 官方操作依據

- [Render Git Provider](https://render.com/docs/git-provider)、[工作區](https://render.com/docs/team-members)、[部署](https://render.com/docs/deploys)、[Free 限制](https://render.com/docs/free)
- [Neon 建立專案](https://neon.com/docs/get-started/signing-up)、[連線](https://neon.com/docs/connect/connect-from-any-app)、[方案限制](https://neon.com/docs/introduction/plans)
- [Brevo 建立 API Key](https://help.brevo.com/hc/en-us/articles/209467485-Create-and-manage-your-API-keys)、[寄信 API](https://developers.brevo.com/docs/send-a-transactional-email)、[寄件人代發限制](https://help.brevo.com/hc/en-us/articles/16045394674066-Troubleshooting-Domain-authentication)
- [Gemini Key](https://ai.google.dev/gemini-api/docs/api-key)、[價格／免費額度](https://ai.google.dev/gemini-api/docs/pricing)
