# Render 免費部署與真實帳號郵件：設定順序

更新 2026-11-03。使用者選擇 Render，且要求使用其他工作區；目前只有 Trading_bot_website 可見，尚未獲指定新工作區，不讀改該工作區服務。未建立雲端資源，未變更任何既有網站。這份是設定與遷移計畫，不代表目前已可在 Render 保存資料。

方案：Render Free Web（HTTPS）＋外部持久 PostgreSQL（例如 Neon Free）＋Brevo HTTPS 寄信 API＋既有 Gemini。應用目前仍採 SQLite，PostgreSQL 適配、資料遷移及佇列私有 payload 持久化尚未完成，不能直接用目前 Dockerfile 上線並聲稱資料安全持久。

## 1. 先建立你要用的 Render 工作區

1. 開啟 https://dashboard.render.com/ 並登入。
2. 在左上工作區下拉選單選「+ New Workspace」。
3. 名稱可填 JoinNow，選免費 Hobby，檢查畫面金額與方案再建立；不要選 Pro／Scale 或啟用付費資源。
4. 完成後回覆工作區名稱即可，不要提供 Render 密碼或付款資料。我會重新列出工作區並依你指定的目標操作。

如果你要用的工作區屬於另一個帳號，先切換／重新授權 Render 連線使它可見；目前不能自動假設另一個帳號的服務是目標。

## 2. 註冊 Brevo，不需要 Gmail 應用程式密碼

1. 開啟 https://onboarding.brevo.com/ ，使用自己的信箱註冊 Free 方案、驗證電子郵件，依實際情況填帳號資料。
2. 在 Settings → Senders, Domains, IPs → Senders 新增寄件人：名稱 JoinNow，地址用你本人可驗證的信箱；到收件匣完成寄件人驗證。若帳號要求交易郵件啟用／審核，先完成該流程，不能當作已獲准寄信。
3. 在 Settings → SMTP & API → API Keys & MCP 按 Generate API key，名稱 JoinNow。選 Restricted 並只給交易郵件寄送所需權限；不用建立 SMTP Key，也不要轉換成 MCP 專用 Key。若權限名稱與畫面不同，告訴我項目名稱再選。
4. Key 只顯示一次，填到本機私有 deploy/.env.brevo 的 BREVO_API_KEY 單引號內，Ctrl+S。不要貼到聊天或提交 Git。
5. JOINNOW_MAIL_FROM 已預填你的 Gmail 地址作為待驗寄件人；若 Brevo 驗證的是其他地址，改成該地址。不要直接換成不屬於你的網域。

Free 目前每日 300 封，依帳戶資格與平台政策為準；免費信件含 Brevo 標示。沒有自有寄件域時，Brevo 可能把顯示的寄件地址替換為其 brevosend.com 子網域，這是供應商代發，不代表你已驗證 gmail.com 或 Render 網域的 DNS。若帳戶不允許寄送，需先解決供應商審核，不能保證每個帳戶立即可用。

程式已新增原生 POST https://api.brevo.com/v3/smtp/email，TLS、10 秒 timeout、限制回應大小且要求 201＋messageId 才算被接受。沿用既有持久佇列、30 分鐘 token 與重試。現在只是接線／模擬回歸完成，真實 Brevo 寄信待填 Key 和寄件人驗證。

目前只預檢、不寄信：

```powershell
rtk proxy python app/verify_services.py --env-file deploy/.env.brevo --brevo --check-only --output app/validation/brevo-preflight.json
```

填好後回覆「Brevo Key 已填好、寄件人已驗證」及你明確指定的測試收件地址。我會再寄一封 probe，等你核對，供應商接受不等於收到。SMTP Resend 那次已完成的收件驗收仍保留，但不能當作 Brevo 已通過。

## 3. 建立 JoinNow 的私有 GitHub 儲存庫

GitHub 已連線為 Ayak444，本專案改使用新的私有儲存庫 Ayak444/JoinNow-App，原有公開 JoinNow 儲存庫保留不動。完整授權與選取步驟見 ../SETUP_GUIDE.md。

1. 開啟 https://github.com/Ayak444/JoinNow-App 並確認 main 分支。
2. 依 ../SETUP_GUIDE.md 第 3 節授權 Render 讀取此私有庫。
3. 在 Render 的 GitHub 清單選 Ayak444/JoinNow-App。

DB、郵件、備份、private spool、.env、.env.brevo 都在 Git 忽略範圍，不上傳。公開或私人庫都不會含 Key。Render 之後須取得這個新庫的讀取權限。

## 4. 準備持久資料庫，先不要部署

若沒有既有可用的持久 PostgreSQL，可到 https://console.neon.tech/ 建立 Free 專案 JoinNow，選擇與未來 Render 服務接近的地區。Free 額度有限，資料可保存在外部，不會跟 Render 檔案一起消失；免費不是容量／可用性無限。

此步完成後只需告訴我「Neon 專案已建立」。連線字串含帳號密碼，不貼到聊天；等我完成相容層與私有設定入口後，再帶你放入正確欄位。不要先把連線字串硬塞進目前的 SQLite 設定，也不要覆蓋本機資料庫。

我接著要完成：PostgreSQL schema／交易／查詢相容、最後名額並行回歸、私有 outbox payload 的外部持久化、SQLite 匯入與數量／關聯驗證、備份還原改接，以及 Render 的 PORT／proxy／cookie／sleep 行為。全部檢查完成才設定 Free web service 與公開 onrender.com 網址。

Render 免費服務 15 分鐘無流量會休眠，不能保證排程在休眠期間準時提醒；不會以保活流量假裝成不休眠方案。Free 本機檔案重啟／休眠會消失，且無付費持久磁碟；Free Postgres 30 天到期，因此不把它當長期資料方案。

## 5. 公開 HTTPS 後的真實驗收

依序在獨立驗收帳號操作，不改你的正式帳號密碼。需要兩個你控制且能收到信的地址；不要用假的收件人。

| 流程 | 必須核對的實際結果 |
| --- | --- |
| 公開站基線 | 有效受信任 HTTPS、正確 Host／Origin、Secure／HttpOnly／SameSite Cookie，私人檔不可下載 |
| 信箱驗證 | 實際收到驗證信，連結是公開 HTTPS，按確認後狀態已驗證，再用同一連結失效 |
| 忘記密碼 | 實際收到重設信，新密碼可登入、舊密碼及舊 Session 失效，舊連結不能再次使用 |
| 信箱變更 | 新地址收到確認信、確認後新地址可登入、舊地址不可登入、原信箱實際收到異動通知，舊 Session 失效 |
| 畫面品質 | Chrome／Edge 桌機及 390／320px 頁面、欄位標籤、錯誤焦點、成功／到期提示不溢出；實體手機另驗 |
| 重新部署 | 會員、活動、Session、待寄工作在重啟／重新部署後仍存在，不能靠本機副本冒充 |

不要把信件中的一次性連結或密碼貼到聊天。可由你在瀏覽器按信中連結完成，回報結果；必要時再使用你明確授權的測試信件讀取方式。

## 官方依據

- [Render Free](https://render.com/docs/free)：休眠、ephemeral filesystem、SMTP 連線埠與 Free Postgres 到期限制。
- [Render 工作區](https://render.com/docs/team-members)：可建立 Hobby 工作區。
- [Neon Free](https://neon.com/docs/introduction/plans)：額度與持久外部資料方案。
- [Brevo API](https://developers.brevo.com/docs/send-a-transactional-email)、[建立 Key](https://help.brevo.com/hc/en-us/articles/209467485-Create-and-manage-your-API-keys)、[Free 限制](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan)、[代發寄件域](https://help.brevo.com/hc/en-us/articles/16045394674066-Troubleshooting-Domain-authentication)。


完整逐欄設定、Render 畫面與驗收順序統一整理於 [SETUP_GUIDE.md](../SETUP_GUIDE.md)。GitHub 可選取不代表目前的 Render Free 持久資料層已完成。
