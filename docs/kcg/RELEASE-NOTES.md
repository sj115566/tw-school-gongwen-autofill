# 高雄版 Release 說明範本

發布時把下面「---」之間的內容貼到 GitHub Release 的說明欄。

- **Tag**：`v1.9.74-kcg.1`（目標分支 `feat/kaohsiung`）
- **標題**：`高雄版 1.9.74-kcg.1`
- **附加檔案**：上傳 `dist/` 裡的兩個 zip
  - `kaohsiung-gongwen-autofill.zip`：固定檔名，`releases/latest/download/...` 永久連結指向它
  - `kaohsiung-gongwen-autofill-v1.9.74-kcg.1.zip`：帶版號，留存用
- 產生方式：`node scripts/build-county.js kcg --zip`（不要執行 `release/release.ps1`）
- 下一版：只改 `scripts/kcg-release.json`（對齊新的原專案版本就改 `upstreamVersion` 並把 `kcgRevision` 歸 1；只有高雄版修改就把 `kcgRevision` +1）

---

## ⬇ 請下載：`kaohsiung-gongwen-autofill.zip`

> 下方「Assets」裡的 **Source code (zip)／Source code (tar.gz)** 是給程式開發者的原始碼，**老師請不要下載**。

### 安裝三步驟

1. 下載 `kaohsiung-gongwen-autofill.zip`，在檔案上按右鍵 →「**解壓縮全部**」，目的地選「**文件**」。
2. 打開解壓縮出來的 `kaohsiung-gongwen-autofill` 資料夾，雙擊「**【先看我】安裝說明.html**」。
3. 照說明在擴充功能頁打開「開發人員模式」→「載入未封裝項目」→ 選「**擴充功能（安裝時選這個資料夾）**」。

### 已經裝過的老師（更新）

下載新的 zip，解壓縮後**覆蓋**原本「文件」裡的資料夾，再到 `chrome://extensions` 按小幫手卡片上的「↻ 重新載入」，最後把公文系統分頁按 F5 重新整理。範本和檔號設定都會保留。

### ⚠ 以前裝過「試用版」的老師

試用版和正式版的擴充功能身分不同，**不能直接覆蓋**。請先在試用版「⚙ 我的設定」按「⬇ 匯出設定檔」→ 移除試用版 → 安裝正式版 → 在正式版按「⬆ 匯入設定檔」並儲存。

### 這一版

- 版本 `1.9.74-kcg.1`：對齊原專案（桃園版）v1.9.74。
- 跟著原專案新增：
  - 📥 存檔的資料夾名稱可以在「⚙ 我的設定」自選：文號在前、發文日期在前（精簡或完整主旨）、發文日期＋文號。
  - 送校網時，公文裡的活動或報名日期已經過了，公告面板會先提醒確認還要不要公告。
- 高雄版功能：一鍵簽辦（多層次擬辦、自動排會辦）、主管核稿／會辦意見、待結案 👁 批核檢視、🗄 批次逐件存查、📤 送 SWeb 校網、📥 存檔。
- 高雄版**不包含** Word／Excel 自動轉檔元件：送校網遇到 Word／Excel 附件，要讓人填寫的請另存成 ODT／ODS，只給人看的另存成 PDF。
- 擴充功能**永遠不會**幫你按「送出」「決行」「確定」，也不會讀取或填寫憑證 PIN。

完整說明：[安裝與使用說明](https://github.com/sj115566/tw-school-gongwen-autofill/blob/feat/kaohsiung/docs/KAOHSIUNG-INSTALL.md)｜原專案：[cagoooo/tw-school-gongwen-autofill](https://github.com/cagoooo/tw-school-gongwen-autofill)

---
