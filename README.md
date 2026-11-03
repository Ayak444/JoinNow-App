# JoinNow｜多時程活動與需求媒合系統

校園活動與需求媒合 Web MVP，支援活動搜尋、申請審核、名額控制、私人活動紀錄、通知與帳號安全，以及 Gemini 一句話帶入活動表單。

- **完整設定步驟：[`SETUP_GUIDE.md`](SETUP_GUIDE.md)**
- 目前狀態：[app/STATUS.md](app/STATUS.md)；尚未完成：[app/REMAINING.md](app/REMAINING.md)
- 程式與 API：[app/README.md](app/README.md)；需求／測試對照：[app/TRACEABILITY.md](app/TRACEABILITY.md)
- 驗收證據：[app/QA.md](app/QA.md)、[app/validation](app/validation)

## Render 部署狀態

此儲存庫可在 Render 授權後選取，但**目前尚未完成 Render Free 的持久資料庫及郵件 payload 適配**。程式現在使用 SQLite 與本機 spool，直接放到 Render Free，會在休眠／重啟／重新部署時遺失這些本機檔案。請先按設定手冊完成帳號與來源授權，待持久化相容版本完成後再部署，不把目前版本當成長期保存資料的雲端服務。

規劃路線：Render Free Web＋外部持久 PostgreSQL（例如 Neon Free）＋Brevo HTTPS 寄信＋Gemini。沒有上傳使用者的 DB、郵件、備份或任何 Key；目前程式、前端、部署檔、測試、文件與本機 Git 歷史納入版本管理。

## 本機啟動

需要 Python 3.12。首次建立展示資料：

```powershell
cd app
python serve.py --port 8000 --seed --local-mail
```

開啟 http://127.0.0.1:8000/ 。已有資料時移除 --seed；若要載入自己的設定，使用 --env-file，但私有 .env 不在儲存庫內，須依手冊另建。--local-mail 明確表示帳號郵件只存本機，不寄往外部。

## 回歸測試

```powershell
python -m unittest discover -s app -p "test_*.py"
```

本機 120 項測試通過。已定義 GitHub Actions 的 Windows／Linux 回歸、JS 語法及 Docker 建置；雲端實際結果以 Actions 頁面為準。

Gemini 真實 CLI 與 Chrome／Edge 表單驗收已通過，Resend SMTP 單封測試信曾確認收件；Brevo 與公開 HTTPS 帳號郵件三流程尚待設定及真實驗收。原有課堂簡報、提案檔與私人執行資料保留本機，不在此庫。
