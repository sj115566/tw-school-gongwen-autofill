# 貢獻指南（Contributing）— 高雄版

感謝你願意一起改善高雄市學校行政老師的公文處理體驗！回報公文系統畫面改版、欄位抓錯、提出新功能想法或修正 Bug，都非常歡迎。

本專案是阿凱老師 [cagoooo/tw-school-gongwen-autofill](https://github.com/cagoooo/tw-school-gongwen-autofill)（桃園版）的高雄市版本，由本專案獨立維護與發布。

## 1. 最重要的鐵律：個資與公文去識別化

學校公文與系統畫面常包含承辦人、主管、教師、學生姓名、電話、身分證字號或非公開校務資訊。**提交 Issue、截圖、測試案例或 Pull Request 前，請務必確認**：

- **嚴禁提交任何真實公文 PDF、真實人名、真實信箱或憑證相關截圖**。
- 測試檔案與文件範例請一律使用**虛構姓名**（如「王小明」「陳小華」）與**虛構文號**（如 `1159900001`）。
- 絕不提交 `.env`、服務帳戶金鑰或任何帳號密碼。

## 2. 專案安全底線（PR 必守）

1. **純本機運行**：不將公文內容或附件上傳至任何第三方伺服器或外部 AI API。
2. **絕不碰憑證 PIN 碼**：不讀取、不儲存、不自動填入自然人憑證 PIN 碼或任何系統密碼。
3. **保護使用者手動把關**：
   - 永遠不代替使用者按流程頁最後的「送出」，也不按「決行」「退回」。
   - 核稿／會辦從清單選意見時只打開公文、填「我的意見」，不按任何送出鍵；受會案件（編輯器有「會畢」）永遠不自動按「送陳/會」或「會畢」。
   - 「送陳/會」只有在使用者自己勾選「填好後自動按送陳/會」時才會按，按了只是進入「陳會流程清單」核對頁，公文還沒送出；沒勾就停在編輯器。擬辦沒有完整寫入、或使用者取消覆蓋時一律不按。
   - 自動排會辦只按流程視窗的「儲存」，找不到或不確定的對象一律不加，並在流程頁用紅框列出。
   - 批次存查／批次歸檔核對視窗開啟時預設全部不勾選；每件要向系統查到已存查才算完成，查不到就暫停請使用者確認。
   - 校網（SWeb）公告填入後不自動按「確定／儲存」。
4. **最小權限原則**：無充分理由不新增 `manifest.json` 權限。

## 3. 開發與測試流程

```bash
git clone https://github.com/sj115566/tw-school-gongwen-autofill.git
cd tw-school-gongwen-autofill
git checkout feat/kaohsiung
npm install

# 一次跑完一般測試（含 test/kaohsiung-*.js）
python test/run-all.py

# 若有安裝 Python + Playwright，建議連真實 Chromium 一起驗證
python test/run-all.py --all

# 打包高雄版到 dist/kcg-v版本號，可在 Chrome 載入測試
node scripts/build-county.js kcg
```

- **已發布的版本不直接修改**：從 `feat/kaohsiung` 開新分支，先把 `scripts/kcg-release.json` 的 `kcgRevision` 加 1、打包出 `dist/kcg-v新版本號`，再在新分支修改、測試、驗收，沒問題才合併回去，再發布新版本。
- `dist/kcg` 只放最新發布的版本：發布後執行 `node scripts/build-county.js kcg --latest` 更新它。
- 自動測試的打包產物放在系統暫存資料夾，不會動到 `dist/`。每個版本打包到自己的資料夾，發布用的壓縮檔另外用 `--zip` 產生；已發布過的版本號不能重新打包（步驟見 README「版本號與發布」）。
- 測試清單集中在 `test/run-all.py`；高雄專用的測試登記在 `tools/counties.json` 的 `tests`（`test/kaohsiung-*.js`），會自動一起跑。
- 本機示範環境（`sandbox/`）與私人資料（`private/`）不進版控。
- `release/release.ps1` 是原專案上架 Chrome 商店用的，高雄版請勿執行；高雄版以 GitHub Releases 發布 zip。

## 4. 高雄版與原專案的分工

- **高雄專用的程式放在獨立檔案**（`kcg-*.js`），共用檔（`odis.js`、`panel.js`、`options.js`…）只加通用的掛鉤，讓桃園版畫面與行為維持不變，也方便持續合併原專案的更新：

  ```bash
  git remote add upstream https://github.com/cagoooo/tw-school-gongwen-autofill.git
  git fetch upstream
  git merge upstream/main
  ```

- **高雄版的問題**（高雄公文系統、SWeb 校網、檔號速查、批次存查…）請在[本專案開 Issue](https://github.com/sj115566/tw-school-gongwen-autofill/issues)。
- **桃園版也有的錯誤**（共用的 PDF 解析、無障礙 HTML、轉寄 Email、設定頁…）請到[原專案開 Issue](https://github.com/cagoooo/tw-school-gongwen-autofill/issues)，或送只含該修正的 PR；原作者修好後再合併回本專案。
- 想改造**其他縣市**的版本，請參考 [docs/ADAPTATION-GUIDE.md](docs/ADAPTATION-GUIDE.md)，並到原專案開「新縣市適配討論」Issue。

## 5. Commit 與 PR 建議

- Commit 訊息建議使用繁體中文，前綴可用 `feat:`、`fix:`、`docs:`、`refactor:`、`test:`；高雄專用的修改可加範圍，例如 `feat(kcg):`。
- PR 請對 `feat/kaohsiung` 送出，並說明「解決了哪個實務痛點」「改了哪些檔案」「怎麼驗證的」（單元測試、本機示範環境或正式系統實測，正式系統只測到「儲存」為止）。
