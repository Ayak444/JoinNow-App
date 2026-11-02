# JoinNow｜多時程活動與需求媒合系統

程式實作位於 [`app/`](app/README.md)，依現有 SRS 建立。

```powershell
cd app
python server.py --seed
```

開啟 <http://127.0.0.1:8000>。完整功能、展示帳號、API、測試與備份操作請見 [`app/README.md`](app/README.md)。

原有提案、UML、課堂簡報與需求規格保留原目錄。這一版提供帳號、發布、條件搜尋、距離篩選、可解釋智慧推薦、申請審核與名額控制，包含通知、偏好與參與歷史。一句話建立需求已有離線解析與可選 OpenAI 串接；帳號安全、郵件流程與登入裝置管理亦已實作。正式部署及外部服務驗收仍待完成，詳見 [剩餘工作清單](app/STATUS.md)。


## JoinNow Web MVP（R10）

可執行程式位於 app/，啟動與 API 見 [app/README.md](app/README.md)，目前完成／待驗項目見 [app/STATUS.md](app/STATUS.md)，部署與復原見 [deploy/README.md](deploy/README.md)，需求測試對照見 [app/TRACEABILITY.md](app/TRACEABILITY.md)。Git 僅納入應用程式與交付文件，既有課堂素材留在本機。
