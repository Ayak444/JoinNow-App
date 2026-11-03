# 從零準備真實寄信與 AI（2026-11-03）

已替你建立私有 `deploy/.env`，預填 Resend SMTP 主機、587／STARTTLS、使用者 resend 與測試寄件人。檔案已排除 Git；兩把金鑰仍為空，尚未建立帳號、付費、寄信或呼叫模型。現有頁面版型與樣式不需變動。

## 你先完成兩件事

1. 到 [Resend](https://resend.com/signup) 註冊並完成信箱驗證，建立有寄送權限的 API Key。把它填到私有 `deploy/.env` 的 `JOINNOW_SMTP_PASSWORD` 單引號內；這裡的 SMTP 密碼就是 Resend API Key，不是你的信箱密碼。測試收件地址用你註冊 Resend 的信箱。
2. 到 [OpenAI API Dashboard](https://platform.openai.com/) 登入／建立專案，確認有可用 API 額度與存取權限，再建立該專案的 API Key。把它填到同一檔案 `OPENAI_API_KEY` 單引號內。`JOINNOW_AI_MODEL` 先留空也可以，後續我會依專案可用模型協助設定，並確認支援 Responses／Structured Outputs。驗收會產生 API 用量；不會替你購買額度或開啟自動加值。

完成後只需告訴我「兩把 Key 已填好」及 Resend 註冊信箱；不要把 Key 貼到聊天室。帳號註冊、驗證碼、身分或付款資料必須由你本人操作，我可以接續處理設定與測試。

Resend 目前有免費方案，Free 每日上限 100 封，限制以供應商當時頁面為準。`onboarding@resend.dev` 只能寄到該 Resend 帳號自己的信箱；正式寄其他會員需要可控制 DNS 的自有寄件網域並驗證。此處不建立付費服務、不購買網域。

## 沒有網域時能先驗什麼

可以先使用 SMTP TLS 真實寄一封不含帳號連結的驗收信給你自己，也可以獨立測試 OpenAI。沒有公開 HTTPS 網址時，重設密碼／信箱驗證／變更信箱的端到端流程仍未完成，不能用隨便填的網址假裝完成。

工具把 `smtp`（傳輸設定）與 `account_links`（公開 HTTPS 根網址）分開報告；SMTP ready 只表示本機設定齊全，不代表供應商已接受或信件已送達。Resend 的 delivered@resend.dev 是供應商事件模擬信箱，不是你的實際收件匣，本次收件驗收不用它冒充真人收到。

正式上線時還要準備可管理的寄件網域 DNS（依 Resend 提供的值設定 SPF／DKIM 等）、公開 HTTPS 站點，並把 JOINNOW_MAIL_FROM 換成驗證網域地址、JOINNOW_PUBLIC_URL 填入網站根網址。網站網域與寄件網域可以不同；免費主機子網域不代表你可控制它的寄件 DNS。未驗收前保留目前本機模式。

## 設定格式

私有檔是每行 KEY=VALUE；範本見 `deploy/resend.env.example`。密鑰可用成對單引號包住；值不執行、不展開 $，不使用多行值或跳脫序列，不在值後面加註解。明確指定 --env-file 時，檔案內宣告的欄位優先於同名環境變數，含空白值；未宣告欄位仍取自環境。這可避免誤用其他專案的 Key。工具報告只列缺少的名稱，不列金鑰／收件地址。

## 驗收命令（專案根目錄）

只檢查、不連外、不花 API 用量：

```powershell
rtk proxy python app/verify_services.py --env-file deploy/.env --check-only --output app/validation/service-preflight.json
```

SMTP 單獨寄測試信，替換成你註冊 Resend 的真實信箱：

```powershell
rtk proxy python app/verify_services.py --env-file deploy/.env --smtp-recipient "你的Resend註冊信箱" --output app/validation/smtp-live.json
```

驗收信含 probe 碼。工具回傳 accepted_by_smtp 後，請檢查收件匣／垃圾郵件並回覆實際收到的 probe；工具不會把 SMTP 接受當成收件完成。

OpenAI（先由我確認並填好 JOINNOW_AI_MODEL）：

```powershell
rtk proxy python app/verify_services.py --env-file deploy/.env --openai --output app/validation/openai-live.json
```

固定測試「明天晚上八點在逢甲附近打羽球，缺兩個人。」：必須 mode=openai、類型運動健身、地點含逢甲、臺北明天 20:00、總名額 3。退回本機解析即判失敗。測試不會發布活動、不傳會員資料；之後再驗證登入後一句話帶入表單與人工確認流程。

直接 Python 啟動支援 `python app/serve.py --env-file deploy/.env --port 8000`，需重啟才能載入新設定。設定檔僅供後端讀取，不會放到前端；正式站透過既有 Compose env-file 及 HTTPS 部署。本機仍用 HTTP 8000 時不宣稱帳號連結已驗收。

## 常見失敗

| 報告 | 處理 |
| --- | --- |
| blocked／missing | 填妥列出的設定；未開通不會假裝寄信成功 |
| smtp_authentication_failed | 確認 Resend SMTP user 為 resend、password 是有寄送權限的 API Key |
| smtp_sender_rejected／smtp_recipient_rejected | 測試寄件人搭配帳號自己的信箱；正式地址須完成寄件域驗證 |
| tls_verification_failed／network_timeout | 檢查系統時間、憑證信任、網路能否連外 587；不關閉 TLS 驗證 |
| fallback_or_field_validation_failed | 不能算 OpenAI 驗收成功；確認金鑰、模型、額度與權限，再檢查模型輸出 |
| account_links blocked | 尚無合法公開 HTTPS 根網址；可先驗寄信傳輸與 AI |

## 官方依據

- [Resend SMTP 設定](https://resend.com/docs/send-with-smtp)：主機 smtp.resend.com、使用者 resend、密碼 API Key、587 STARTTLS。
- [Resend 測試網域限制](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)：測試寄件人只寄帳號自己的信箱；其他收件人需驗證網域。
- [Resend 方案](https://resend.com/pricing)：免費方案與限額。
- [OpenAI Docs Quickstart](https://developers.openai.com/api/docs/quickstart)、[API 憑證管理](https://developers.openai.com/api/reference/overview)、[Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses)。

## 目前實測結果（2026-11-03）

SMTP 已真實寄出，使用者確認收到且驗收碼相符。模型 gpt-5.4-mini 已填妥，但 OpenAI 回應 429 insufficient_quota，還需要由使用者登入 API 平台，檢查此 Key 所屬組織的 Billing／額度及組織、專案限制。確認可用後再重試生成；不必因這項錯誤先重建金鑰。本輪未替使用者購買額度或改付款設定。公開 HTTPS 網址仍空白，所以帳號連結端到端驗收待部署。相關報告位於 validation/smtp-live.json、openai-live.json 與 live-services.json。


## 改用 Gemini

程式已支援 Gemini 原生 generateContent／JSON Schema，與 OpenAI 分別保存 Key 及模型。保留 SMTP 設定，在私有 `deploy/.env` 填寫：

```dotenv
JOINNOW_AI_PROVIDER=gemini
GEMINI_API_KEY='填入你的GeminiKey'
JOINNOW_GEMINI_MODEL=gemini-3.1-flash-lite
```

前往 [Google AI Studio](https://aistudio.google.com/apikey)，登入 Google 帳號、接受條款，建立或選擇專案並取得 Key，再填入上述欄位。不要把 Gemini Key 填進 OPENAI_API_KEY；已有的 OpenAI Key 可保留，選 Gemini 時不會使用它。不要把 Key 貼到聊天。

使用免費方案時，先在 AI Studio 確認該專案的免費資格、模型與可用額度；不是所有模型都有免費額度，也不保證帳號一定符合。此程式不會替你開啟計費、不會切換其他付費模型；若已有付費專案，API 請求仍依 Google 的計費設定處理，單靠程式無法保證免費。免費方案的輸入／輸出可能用於改善 Google 產品，介面會在送出前顯示提示。

預檢：`python app/verify_services.py --env-file deploy/.env --gemini --check-only --output app/validation/gemini-preflight.json`。

填妥 Key 並確認使用額度後，真實驗收：`python app/verify_services.py --env-file deploy/.env --gemini --output app/validation/gemini-live.json`。必須是 Gemini 真實回應及全部欄位正確才通過；拒絕、逾時、截斷與無效輸出退回本機規則，不會自動呼叫 OpenAI。

網站需重啟讀取新設定。尚未填妥本專案 Gemini Key，不會把回歸測試或本機規則當成 Gemini 真實驗收。

官方依據：[Gemini Key](https://ai.google.dev/gemini-api/docs/api-key)、[模型](https://aistudio.google.com/docs/models/gemini-3.1-flash-lite)、[API](https://ai.google.dev/api/generate-content)、[免費方案與價格](https://ai.google.dev/gemini-api/docs/pricing)。

## 最新進度：Gemini 已可使用（2026-11-03）

本專案 Gemini Key 已由使用者填好，CLI 與重啟後的真實網頁驗收都通過，現在 8000 網站的發佈表單可使用「Gemini 輔助解析」。Key 僅在私有設定及後端，不在前端或驗收報告。OpenAI 先前的額度阻擋不影響目前 Gemini 流程，無需繼續加值 OpenAI。尚未配置公開 HTTPS 網址，因此網站帳號郵件仍以 --local-mail 預覽，與先前完成的 SMTP 單獨真實寄信驗收區別。


使用者改選 Render 免費部署，且不使用 Gmail 應用程式密碼。Brevo HTTPS 介接已完成；新的私有設定在 deploy/.env.brevo。不要覆蓋原本的 Resend／Gemini 設定。後續步驟見 ../deploy/RENDER_FREE_SETUP.md；公開 HTTPS 帳號郵件尚未驗收。
