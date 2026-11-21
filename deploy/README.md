# 部署與維運手冊

目前已完成容器建置與隔離本機 HTTPS 驗證，未部署公開網域。正式環境採單台主機、單一 web 寫入者與 SQLite 持久卷。Docker image digest 鎖定本次實際建置版本；後續安全更新需重建與回歸。

## 正式 HTTPS

1. 準備可管理的主機、Docker Compose、公開網域；DNS A／AAAA 指向主機，允許 80／443。確認 `172.30.240.0/24` 未與現有網路衝突，若修改須同步可信代理設定。
2. 複製 `deploy/.env.example` 成 `deploy/.env`，填網域與服務金鑰；保留檔案私有權限，不要貼到聊天或提交。SMTP 使用 TLS，寄件域須完成供應商要求的驗證。
3. 專案根目錄執行 `docker compose --env-file deploy/.env --profile operations config --quiet`，接著 `docker compose --env-file deploy/.env --profile operations up --build -d --wait`。正式服務不自動植入測試帳號，請從註冊建立使用者。
4. 檢查公開 `https://網域/healthz`、`/readyz`、憑證鏈、HTTP 轉 HTTPS 與登入 Cookie Secure／HttpOnly／SameSite。先完整外部驗收再宣布上線。

Caddy 自動申請及更新憑證，`caddy-data`／`caddy-config` 不可在更新時刪除。web 不公開 8000；只信任固定代理 IP 的單一 X-Real-IP，忽略其他來源偽造值。非 root、唯讀程式、私有資料卷，最多 32 個請求執行緒／15 秒 socket timeout。這是單機小型系統基線，不宣稱具網路層 DDoS 防護或多節點容錯。`docker compose down` 保留卷；正式環境不可使用 `down -v`。

## 佇列、排程與監控

安全郵件先與 token 交易共同入列。DB 只存 opaque job ID／狀態；私有 `/data/mail-spool` 含收件人與一次性連結，和 DB 一樣必須限制存取並納入備份。工作 lease 60 秒，中斷後可恢復；最多 6 次退避（15～900 秒）、驗證信 30 分鐘到期、異動通知 24 小時到期。成功或終止後刪除 spool。投遞為 at-least-once，極端中斷可能重複信件，但 token 只能用一次；SMTP 接受不等於送達，未整合供應商 bounce webhook。

SQLite 本機模式每分鐘判斷站內提醒，每日備份，worker 每 2 秒更新心跳。`/healthz` 查資料庫，`/readyz` 檢查最近 90 秒維運心跳；不暴露私人佇列。`docker compose --env-file deploy/.env exec web python ops.py health` 會在郵件終止失敗、備份超過 26 小時或 worker 失聯時回傳非零。`--profile operations` 啟用獨立 monitor，30 秒檢查、只在健康狀態變更時輸出不含信箱的 JSON；用 `docker compose --env-file deploy/.env logs monitor` 查看。

容器健康檢查不是外部告警投遞，也不會自動重啟仍存活但 unhealthy 的程序；正式環境需把 probe／monitor 接到既有主機監控與告警目的地。目前沒有指定外部告警收件人。服務關閉時無法提醒；恢復後只補仍有效事件。

### Render 與 Neon 免費方案

PostgreSQL 郵件 worker 會在啟動時復原既有工作，在新郵件交易提交後喚醒。重試只等已知的下一個時間，空佇列不定期連線。登入後讀取通知、我的活動或活動詳情會更新應到期的站內提醒與候補。

PostgreSQL 模式的 `/healthz` 和 `/readyz` 檢查 HTTP 程序。啟動程序會在開放 HTTP 前驗證資料庫。要查資料庫實際可用性，按需要檢查活動 API，避免使用高頻率探針。每日加密備份由 GitHub Actions 獨立執行。

## 備份與完整還原

每日自動產生 `/data/backups/auto-*`，保留最近 7 份完成的 bundle，包含一致性 SQLite snapshot、待寄信 spool、逐檔 SHA-256、逐表數量。這是同機備份，必須另由正式主機的備份系統加密複製到異地主機／儲存空間，才能抵抗磁碟或整台主機遺失。

部署前執行：

```sh
docker compose --env-file deploy/.env exec web python ops.py backup --destination /data/backups/pre-release-UNIQUE
docker compose --env-file deploy/.env cp web:/data/backups/pre-release-UNIQUE ./private-backup-UNIQUE
```

還原演練要用全新目錄：`python app/ops.py restore --backup <bundle> --destination <new-private-directory> --revoke-sessions`。不覆蓋現有目錄；驗證 checksum、DB integrity、foreign keys 及全部表數，再釋放過期 lease。`--revoke-sessions` 會撤銷原登入，正式災難復原建議啟用。將 JOINNOW_DB 指向還原的 database.sqlite3，在隔離埠啟動 serve.py，再檢查登入、活動、申請、參與與佇列。確認後停止正式服務，由維運者備份現況並把整個還原 DB＋mail-spool 裝入新持久卷，更新部署指向新卷再啟動；不要直接覆寫仍開啟的 SQLite 檔。

本次 `app/validation/restore-drill.json` 已完成現有資料的隔離還原、全部表數一致與 HTTP 登入／我的活動驗證。queued/sending 郵件、lease 重啟與防竄改另有 test_release.py 測試。目標 RPO 24 小時需要監看最近成功備份及異地複製時間，未完成異地部署前不宣稱達標。

## 真實 SMTP／OpenAI 驗收

在私有環境設定後執行 `python app/verify_services.py --smtp-recipient <明確指定的測試信箱> --openai --output app/validation/live-services.json`。工具不會把金鑰寫進報告。SMTP 顯示 accepted_by_smtp 後仍須收件人核對 probe；再操作忘記密碼、信箱驗證與信箱變更的真實信件流程。OpenAI 必須真實 Responses API＋Structured Outputs 成功並符合人數條件，fallback 視為未通過。不要把真實信件或連結提交到 Git。

無收件人時用 `--smtp --openai` 只會記錄 blocked，不寄信。本次未配置憑證／收件人，報告明確標示 blocked。

## 本機 TLS QA

`docker compose -p joinnow-release-qa -f compose.qa.yaml up --build -d --wait` 使用獨立測試卷與 8443，Caddy 私有 CA 僅供測試，不代表公開受信任憑證。不停用憑證驗證、不安裝系統 CA；測試客戶端明確指定匯出的 CA。使用 `docker compose -p joinnow-release-qa -f compose.qa.yaml cp proxy:/data/caddy/pki/authorities/local/root.crt app/validation/local-qa-root.crt` 匯出測試 CA，再執行 `python app/validation/check-tls.py`。結束時可用同一 project 的 `down --volumes` 清理這個隔離測試環境，勿套用到正式 project。

設定依據：[Caddy Automatic HTTPS](https://caddyserver.com/docs/automatic-https)、[Compose interpolation](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/)、[OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses)。


SMTP／OpenAI 從零設定、私有設定檔與無網域先驗收方式見 [app/SERVICE_SETUP.md](../app/SERVICE_SETUP.md)。新版 verify_services.py 支援 --env-file 與 --check-only；SMTP 測試不含帳號連結，可獨立於 HTTPS 網站先驗傳輸，account_links 會另列未完成狀態。


使用 Render Free 的新路線與限制見 [RENDER_FREE_SETUP.md](RENDER_FREE_SETUP.md)。目前的 SQLite＋私有本機 spool 不適合直接用在免費 ephemeral filesystem；須先完成持久外部資料適配。
