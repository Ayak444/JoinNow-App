# Neon PostgreSQL 與 Render Free 操作手冊

目前公開網址：**https://joinnow-app.onrender.com**。Live、`/readyz`、登入與加密佇列重新部署保留及兩種快速切頁競態已通過真實驗收；紀錄見 [部署結果](../app/validation/render-deployment.json)。

專案使用 `Ayak444/JoinNow-App` 私有 GitHub 儲存庫、Render 的 **JoinNow** 工作區；地區採 Singapore，與這次 Neon 的 AWS ap-southeast-1 對齊。各供應商免費配額依帳號畫面為準，不開啟付費升級、disk、worker 或 cron。

## 1. Neon：建立專案

1. 開啟 https://console.neon.tech/ ，用自己的 GitHub 或 Google 帳號登入。
2. 建立專案，名稱 `JoinNow`，方案確認 **Free**。
3. PostgreSQL 選 **17 或更新**；本次帳號實際建立的是 18。程式最低支援 16。
4. 若可選，雲端選 AWS、地區 Singapore／ap-southeast-1。地區建立後通常不能直接修改，因此建立前核對。
5. 保留自己的預設 branch、database 與 role。不要另開 Neon Auth，本專案已有會員系統。
6. 按 **Connect**，選對 branch／database／role，開啟 **Connection pooling**。
7. 複製完整 PostgreSQL URI；它必須以 `postgresql://` 開頭，包含帳號、密碼、主機與資料庫。不是 Neon Console 網頁網址，也不含前面的 `psql` 指令。
8. 保留 `sslmode=require`／`channel_binding=require` 等原始參數。應用會另外強制 `verify-full` 驗證憑證與主機名稱。

## 2. 本機私有設定

本次使用 `D:\Projects\JoinNow\deploy\.env.postgres`。它已被 Git 與 Docker build context 排除。

1. 用記事本開啟該檔。
2. 將完整 URI 貼到 `DATABASE_URL=` 後面，儲存；不要貼到聊天。
3. 保留已產生的 `JOINNOW_QUEUE_KEY`，它是 32 bytes 的隨機加密金鑰。不要每次部署重新產生。
4. 保留 Gemini、Brevo 與已驗證寄件人設定。真正上 Render 的變數只需要下表列出的項目，不需要上傳整份檔案或舊 OpenAI／SMTP Key。
5. 將這份設定及 Queue Key 另存到自己的密碼管理器。遺失 Queue Key 會失去解密待寄郵件與加密備份的能力。

| 變數 | 值／來源 |
| --- | --- |
| `JOINNOW_DATABASE_BACKEND` | `postgres`，必須明確指定 |
| `DATABASE_URL` | Neon Connect 的 pooled PostgreSQL URI |
| `JOINNOW_QUEUE_KEY` | 本次產生的私有固定加密金鑰 |
| `JOINNOW_PG_SCHEMA` | `public`，不同環境應使用不同資料庫／branch |
| `JOINNOW_SECURE_COOKIE` | `1` |
| `JOINNOW_MAIL_MODE` | `brevo`；尚未啟用寄信時可明確設 `disabled` |
| `BREVO_API_KEY` | Brevo API Key，不能用 SMTP Key |
| `JOINNOW_MAIL_FROM` | Brevo 已驗證寄件人，例如 `JoinNow <本人已驗證的信箱>` |
| `JOINNOW_AI_PROVIDER` | `gemini` |
| `GEMINI_API_KEY` | 自己的 Gemini API Key |
| `JOINNOW_GEMINI_MODEL` | `gemini-3.1-flash-lite`，依原本通過的設定 |
| `JOINNOW_PUBLIC_URL` | 最終 HTTPS 根網址；Render 未手動設定時使用平台的 `RENDER_EXTERNAL_URL` |

`JOINNOW_DB` 是本機 SQLite 路徑，不能填 PostgreSQL URI。不要把 `JOINNOW_PG_ALLOW_LOCAL=1` 放到雲端；這僅供本機隔離測試容器使用。

## 3. 連線、建表與搬移

在專案根目錄執行，先安裝依賴：

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe app/cloud_data.py --env-file deploy/.env.postgres --check
.venv\Scripts\python.exe app/cloud_data.py --env-file deploy/.env.postgres --initialize
```

`--check` 只檢查連線、版本與加密金鑰格式，輸出不含連線字串。`--initialize` 可重複執行，不清空資料。

**只有你同意將本機會員及活動上傳到自己的 Neon 時，才做搬移。**先停止對本機網站的資料異動，再執行：

```powershell
.venv\Scripts\python.exe app/cloud_data.py --env-file deploy/.env.postgres --migrate-sqlite app/data/joinnow.sqlite3
```

目的端所有業務表必須為空，否則拒絕搬移；不合併、不覆蓋既有雲端資料。本機 SQLite 原檔保留。匯入在同一交易內完成，驗證關聯及筆數並重設自增序號；舊 Session 登出，`@joinnow.local` 展示帳號的已知密碼停用。公開網站請自行註冊真實帳號。維護 heartbeat／本機備份時間不從 SQLite 複製，避免誤報雲端健康狀態。

如果舊 spool 有待寄帳號信件，搬移前先核對來源連結與寄信方式是否適用新網址；不要把 localhost 或僅本機的寄信工作當成公開收件驗收。本次來源佇列為空。

## 4. Render：授權私有 GitHub 儲存庫

1. 登入 https://dashboard.render.com/ ，切換到 **JoinNow** 工作區。
2. 到 Git Deployment Credentials，確認連接自己的 GitHub `Ayak444`。
3. 若找不到私有庫，到 GitHub Settings → Applications → Installed GitHub Apps → Render → Configure，允許 `JoinNow-App`，儲存後回 Render 重新整理。
4. 此專案使用 `Ayak444/JoinNow-App`，不要選原有公開的 `JoinNow`，也不要操作 `Trading_bot_website` 工作區。

## 5. Render：Web Service 每個欄位

本次會由 Codex 優先透過 Render 連線建立。若需你在 Dashboard 補設定，欄位如下；服務已存在時直接開啟它，不重複建立。

| 欄位 | 設定 |
| --- | --- |
| Service type | **Web Service** |
| Repository | `https://github.com/Ayak444/JoinNow-App` |
| Branch | `main` |
| Name | `joinnow-app`，若名稱被占用，以平台實際回傳的名稱為準 |
| Region | **Singapore** |
| Language／Runtime | **Docker** |
| Root Directory | 留空 |
| Dockerfile Path | `deploy/Dockerfile` |
| Docker Build Context Directory | `.` |
| Docker Command | 留空，使用映像內的 `python cloud_start.py` |
| Compute plan | **Free** |
| Health Check Path | `/readyz` |
| Auto-Deploy | 初次 **Off**；GitHub CI 驗收後建議 **After CI Checks Pass** |
| Disk／額外 worker／cron／Render Postgres | 不建立；資料與郵件佇列使用 Neon |

Docker 會安裝 `requirements.txt`；不另填 pip build command。應用監聽 `0.0.0.0:$PORT`，Render 預設 `PORT=10000`。不要加入 `--seed`，也不要改成 `python server.py` 跳過雲端檢查。免費方案沒有 pre-deploy command，本版在啟動階段做相容且可重複的建表。

## 6. Render：Environment 與 HTTPS

1. 開啟這個服務的 **Environment → Environment Variables**，只加入第 2 節列出的變數。若用 **Add from .env**，貼入本機私有 `deploy/.env.render` 的實際內容後，先按視窗內 **Add／Import**；回到列表確認 12 個欄位都有值，再儲存部署。不是只貼入檔案路徑，也不是放在 Secret Files。
2. `DATABASE_URL`、`JOINNOW_QUEUE_KEY`、Gemini 與 Brevo Key 是私有值，只放 Render Environment。
3. `JOINNOW_PUBLIC_URL` 可先不建；應用會取平台實際 `RENDER_EXTERNAL_URL`。如果自己填，必須是最終 `https://服務.onrender.com` 根網址，不附任何路徑、`?` 或 `#`。
4. 平台自動提供 HTTPS 與 TLS，不需要 Caddy、自購網域或自行上傳憑證。
5. 儲存變數時確認選項：**Save only** 不會立即生效；**Save and deploy** 使用現有建置重新部署；**Save, rebuild, and deploy** 重新建置。
6. 檢查 Settings → Health Checks 是 `/readyz`。如果自動工具僅支援 TCP 探針，這一項需在 Dashboard 補上；不能把 Docker 的 HEALTHCHECK 當成已設定 Render HTTP 探針。
7. 不任意填 `JOINNOW_TRUSTED_PROXY_CIDRS=0.0.0.0/0`。Render 模式只在私有 ingress peer 上採 Cloudflare 覆寫的 `CF-Connecting-IP`，拒絕多值或非公網地址，不採訪客的任意 X-Forwarded-For；其他部署沿用明確 CIDR 信任設定。公開網址也用於嚴格 Host／Origin 檢查。

## 7. 部署驗收

1. 確認 GitHub Actions 中 SQLite Windows／Linux、PostgreSQL、Docker 工作通過。
2. Render Deploys 的狀態必須到 **Live**；僅建立服務或 Build succeeded 不算上線。
3. 打開公開根網址，檢查探索頁與 `/healthz`、`/readyz`；健康檢查應回 200。
4. 註冊自己的帳號，登入後檢查 Secure／HttpOnly／SameSite Cookie、活動搜尋分頁、我的活動與通知中心。
5. 建立可辨識的驗收活動，重新部署相同版本後確認會員／活動仍存在。
6. 測試一個不實際寄送的佇列工作，確認重新部署後 lease 能恢復、payload 仍存在且資料庫看不到原始信件內容；到期或完成後加密內容會刪除。
7. 真實帳號郵件另依根目錄 SETUP_GUIDE.md 第 9 節驗收。API 接受不等於收件匣收到。

Free 閒置約 15 分鐘會休眠。排程與 worker 在休眠期間停止，待寄工作保存在 Neon，喚醒後繼續；過期帳號連結會標為失敗，不寄送過期連結。郵件採至少一次投遞，若供應商已收件但回應中斷，重試仍可能產生重複信；一次性連結仍只能成功使用一次。

## 8. 加密備份與完整還原

PostgreSQL 模式不再假裝把 Render 本機每日副本視為持久備份。維護狀態明確標示 `backup_mode=external_required`；GitHub 已配置加密排程及 freshness 檢查。最新結果、獨立告警及 RPO／RTO 見 [發布驗收矩陣](../app/docs/PRODUCTION_READINESS_V4.md)。下列是手動離站備份工具。

1. 在自己的電腦建立一個 Git 忽略的私人資料夾，例如 `app/data/cloud-backups`。
2. 匯出一致性快照，內容包含會員、活動、權限、安全狀態與加密郵件 payload；整份再以 Queue Key 驗證加密。

```powershell
.venv\Scripts\python.exe app/cloud_data.py --env-file deploy/.env.postgres --export app/data/cloud-backups/backup-20261103.encrypted
```

輸出檔不可已存在，避免覆蓋舊復原點。自行將加密檔保存在另一個受控位置，Queue Key 另存；不要把 Key 放在備份旁或上 GitHub。

3. 在 Neon Console 分別核對正式與已授權的隔離分支。將隔離分支 Direct URI 填入私有 `.env.restore` 的 `DATABASE_URL`，保留 SSL 參數及原 Queue Key。應用服務可繼續使用 pooled URI。
4. 在同一私有檔填入 `JOINNOW_RESTORE_DIRECT_HOST`（隔離分支 Direct hostname）、`JOINNOW_PRODUCTION_DIRECT_HOST`（正式分支 Direct hostname）與 `JOINNOW_PG_SCHEMA=restore_自訂後綴`（後綴使用小寫英數及底線）。從 Neon Console 分別取得這兩個主機名。CLI 會比對 URI 與指定的隔離主機、拒絕正式主機或 pooled 連線，並拒絕任何已存在的目的 Schema。

```powershell
.venv\Scripts\python.exe app/cloud_data.py --env-file deploy/.env.restore --restore app/data/cloud-backups/backup-20261103.encrypted
```

5. 檢查回傳筆數、登入失效及活動資料。還原預設使舊 Session、密碼重設、信箱驗證／變更與 QR 報到憑證失效。歷史 Session 保留終止時間，sending 工作回 queued，待寄 payload 同步恢復。驗收環境必須先設定 `JOINNOW_MAIL_MODE=disabled`。
6. 本機 PG17 與真實 Neon PG18 隔離還原均已演練。舊備份的來源與新 Schema 筆數差異見 [對帳結果](../app/docs/PRODUCTION_READINESS_V4.md)。

## 官方說明

- [Neon Connect](https://neon.com/docs/connect/connect-from-any-app)、[Connection pooling](https://neon.com/docs/connect/connection-pooling)
- [Render Free](https://render.com/docs/free)、[Web Services](https://render.com/docs/web-services)
- [Render Environment](https://render.com/docs/configure-environment-variables)、[Health checks](https://render.com/docs/health-checks)
- [Render Deploy／CI](https://render.com/docs/deploys)


## 啟動錯誤：missing DATABASE_URL／JOINNOW_QUEUE_KEY

若安全日誌顯示 `missing: ["DATABASE_URL", "JOINNOW_QUEUE_KEY"]`、`queue_key_valid: false`，表示程式尚未進入 Neon 連線，不能判定為資料庫故障。

1. 確認正在操作 `JoinNow` 工作區的 `joinnow-app`，服務 ID `srv-dbkulhp5efls73fnp6ag`。
2. Environment → Environment Variables 中逐列核對 `DATABASE_URL`、`JOINNOW_QUEUE_KEY` 的 Value；空白列不算設定完成。
3. 若只看到原本 7 個非私有欄位，重新匯入本機 `deploy/.env.render` 的 12 列實值，按 Add／Import 後核對。
4. Gemini、Brevo 與寄件人也應有值；不要把範例佔位文字當成實際金鑰。
5. Queue Key 使用原檔既有值，不能重新生成來跳過錯誤。不要貼到聊天或截圖。
6. 選 Save, rebuild, and deploy。安全日誌應依序顯示 configuring environment、importing application、initializing database，最後是 JoinNow running；部署達 Live 且 /readyz 回 200 才算完成。
