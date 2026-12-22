# 貢獻指南（Contributing）

感謝你願意一起改善台灣學校行政老師的公文處理體驗！無論是回報公文格式問題、提出新功能想法、修正 Bug，或協助整理其他縣市公文系統的適配經驗，都非常歡迎。

## 1. 最重要的鐵律：個資與公文去識別化

學校公文與系統畫面常包含承辦人、主管、教師、學生姓名、電話、身分證字號或非公開校務資訊。**提交 Issue、截圖、測試案例或 Pull Request 前，請務必確認**：

- **嚴禁提交任何真實公文 PDF、真實人名、真實信箱或憑證相關截圖**。
- 測試檔案與文件範例請一律使用**虛構姓名**（如「王小明」「陳小華」）與**虛構文號**（如 `1159900001`）。
- 絕不提交 `.env`、服務帳戶金鑰或任何帳號密碼。

## 2. 四條專案安全底線（PR 必守）

1. **純本機運行**：不將公文內容或附件上傳至任何第三方伺服器或外部 AI API。
2. **絕不碰憑證 PIN 碼**：不讀取、不儲存、不自動填入自然人憑證 PIN 碼或任何系統密碼。
3. **保護使用者手動把關**：校網公告表單不自動按「儲存／發布」；批次歸檔核對視窗開啟時預設全部不勾選；公文「退回」永遠不自動送出。
4. **最小權限原則**：無充分理由不新增 `manifest.json` 權限。

## 3. 開發與測試流程

```bash
git clone https://github.com/cagoooo/tw-school-gongwen-autofill.git
cd tw-school-gongwen-autofill
npm install

# 跑通基本測試套件
node test/edition-defaults.js
node test/unit.js
node test/peer-features.js
node test/odis-signmenu-close.js extension/odis.js
node test/odis-sign-late.js extension/odis.js
node test/odis-note-approval.js extension/odis.js

# 若有安裝 Python + Playwright，建議加跑真實 Chromium 驗證
python test/load-in-chromium.py extension
python test/ux-v48-chromium.py
```

## 4. Commit 與 PR 建議

- Commit 訊息建議使用繁體中文，前綴可用 `feat:`、`fix:`、`docs:`、`refactor:`、`test:`。
- 每個 PR 請說明「解決了哪個實務痛點」「改了哪些檔案」「怎麼驗證的」。
- 若要開始改造其他縣市公文系統，建議先閱讀 [docs/ADAPTATION-GUIDE.md](docs/ADAPTATION-GUIDE.md) 並開 Issue 討論。
