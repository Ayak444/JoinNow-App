# JoinNow｜多時程活動與需求媒合系統

校園活動與需求媒合 Web MVP，支援活動搜尋、申請審核、名額控制、私人活動紀錄、通知與帳號安全，以及 Gemini 一句話帶入活動表單。

- **完整設定步驟：[`SETUP_GUIDE.md`](SETUP_GUIDE.md)**
- 目前狀態：[app/STATUS.md](app/STATUS.md)；尚未完成：[app/REMAINING.md](app/REMAINING.md)
- 程式與 API：[app/README.md](app/README.md)；需求／測試對照：[app/TRACEABILITY.md](app/TRACEABILITY.md)
- v3 候選版的檢查與發布門檻見 [實作與驗收追蹤](app/docs/IMPLEMENTATION_STATUS.md)。
- 驗收證據：[app/QA.md](app/QA.md)、[app/validation](app/validation)

## Render 部署狀態

**公開網站：[立即使用 JoinNow](https://joinnow-app.onrender.com)**。Neon、加密佇列及重新部署後資料／登入保留已完成真實驗收；詳細證據見 [部署紀錄](app/validation/render-deployment.json)。

已完成明確選用的 PostgreSQL backend 與加密郵件佇列，支援 Neon＋Render Free。SQLite 仍供本機使用；Render 啟動會拒絕 SQLite，避免把資料存進 ephemeral filesystem。詳細步驟見 [Neon／Render 手冊](deploy/POSTGRES_RENDER.md)。

部署路線：Render Free Web（Singapore）＋Neon PostgreSQL＋Brevo HTTPS 寄信＋Gemini。Queue Key 固定保存在私有設定／Render Environment；程式庫不含私有設定、會員資料、郵件或備份。Render Free 休眠期間背景工作停止，喚醒後續做。異地加密備份與備份檢查採[手動執行](deploy/OFFSITE_BACKUP_PLAN.md)；真實郵件收件需個別驗收。

## 本機啟動

需要 Python 3.12；先執行 `python -m pip install -r requirements.txt`。首次建立展示資料：

```powershell
cd app
python serve.py --port 8000 --seed --local-mail
```

開啟 http://127.0.0.1:8000/ 。已有資料時移除 --seed；若要載入自己的設定，使用 --env-file，但私有 .env 不在儲存庫內，須依手冊另建。--local-mail 明確表示帳號郵件只存本機，不寄往外部。

## 回歸測試

```powershell
python -m unittest discover -s app -p "test_*.py"
```

PostgreSQL 使用 `python app/run_postgres_tests.py`，對 `JOINNOW_TEST_DATABASE_URL` 下的隨機隔離 schema 執行。GitHub Actions 驗證 SQLite、PostgreSQL 17、三個 Playwright 引擎、依賴稽核與 Docker 啟動。候選結果見 [v3 驗收證據](app/validation/production-readiness-v3.json)。

Gemini 真實 CLI 與 Chrome／Edge 表單驗收已通過，Resend SMTP 單封測試信曾確認收件；Brevo 已在公開站啟用，三個帳號郵件流程的實際收件仍待完整驗收。原有課堂簡報、提案檔與私人執行資料保留本機，不在此庫。
