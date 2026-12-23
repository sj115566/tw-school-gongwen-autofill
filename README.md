# 公文自動填入小幫手（台灣學校公文自動化 Chrome 擴充功能）

<p align="center">
  <img src="docs/store/promo-440x280.png" alt="公文自動填入小幫手主視覺" width="440">
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-green.svg" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4.svg" alt="Chrome Manifest V3">
  <img src="https://img.shields.io/badge/Accessibility-WCAG%202.2%20AAA-0f766e.svg" alt="WCAG 2.2 AAA">
  <img src="https://img.shields.io/badge/Privacy-100%25%20%E6%9C%AC%E6%A9%9F%E9%81%8B%E8%A1%8C%EF%BC%8F%E9%9B%B6%E5%A4%96%E9%83%A8%20AI-15803d.svg" alt="100% 本機運行">
</p>

> 專為台灣國中小學行政夥伴（組長、六處室主任、幹事）打造的開源 Chrome 擴充功能，**目前以桃園市公文整合資訊系統（ODIS / EDMS）與 XOOPS／NSS（New SiteServer）雙校網模組為完整實戰版本**，並將 PDF 公文解析、WCAG 2.2 無障礙 HTML 轉換、純本機 Email 轉寄與 Google 日曆解析模組化，歡迎全台各縣市學校自由 Fork 與改造成在地公文系統版本！

---

## 🔗 快速入口

| 資源 | 連結 |
|---|---|
| 🛒 **Chrome 線上應用程式商店**（桃園各校開箱即用） | https://chromewebstore.google.com/detail/mgngigfchifffeiajgekeeadcoglcfbe |
| 🎬 **5 步驟完整使用教學影片（YouTube）** | https://youtu.be/HjLUcOu5ylQ |
| 🧪 **免安裝線上互動練習場**（先在模擬環境練手感） | 專案內 `docs/simulator/index.html`（直接用瀏覽器開啟） |
| 🗺️ **外縣市公文系統改造實戰手冊** | [docs/ADAPTATION-GUIDE.md](docs/ADAPTATION-GUIDE.md) |
| 💬 **問題回報與功能許願池** | [GitHub Issues](https://github.com/cagoooo/tw-school-gongwen-autofill/issues) ｜ [阿凱老師許願池](https://cagoooo.github.io/Akai/wish/) |

---

## 🖼️ 實際介面示意（皆為虛構示範資料）

<table>
  <tr>
    <td width="33%"><img src="docs/store/shot-2.png" alt="首次設定頁：填寫職稱、檔號與範本"><br><sub>① 3 分鐘個人設定（內建 5 組長＋6 處室主任一鍵範例）</sub></td>
    <td width="33%"><img src="docs/store/shot-1.png" alt="主辦公文一鍵簽辦選單"><br><sub>② 主辦公文一鍵簽辦（自動帶入檔號、決行層級與便簽）</sub></td>
    <td width="33%"><img src="docs/store/shot-3.png" alt="決行存查一鍵歸檔與批次核對"><br><sub>③ 決行存查一鍵歸檔與批次核對</sub></td>
  </tr>
</table>

---

## ✨ 核心功能總覽

### 1. 主辦公文一鍵簽辦・受會／會核快速會辦（組長＋六處室主任全支援）
- **一鍵角色範例**：內建 **5 位組長**（資訊、教學、生教、事務、輔導）與 **6 位處室主任**（教務、學務、總務、輔導、人事、會計）去識別化設定範例，也可匯出／匯入 `.json` 設定檔讓校內同事一鍵套用。
- **純本機關鍵字推薦範本**：依公文主旨關鍵字自動標出最可能用到的擬辦範本。
- **公文編輯器自動填入**：自動新增便簽、設定檔號與案次號（遇 `306 分類號未立案` 自動互試 `01 ↔ 1` 並提示一鍵存入設定）、選決行層級、寫入擬辦與活動 `{活動}` `{時間}` 變數、設定平行會辦。
- **處室主任流程支援**：受會／會核分頁提供紫色 `✍ 會辦` 快速意見選單；`核稿` 預設支援自動傳送、`決行` 採選配開關（預設關閉）、`退回` 永遠禁止自動送出。

### 2. 決行存查一鍵歸檔 ＋ 批次歸檔核對
- **單筆一鍵歸檔**：決行存查公文自動切換藍色 `🗄 歸檔` 按鈕，送交檔管人員。
- **批次歸檔核對視窗**：
  - 開窗**預設全部不勾選**（安全優先），支援即時關鍵字搜尋、`全選`（僅勾目前篩選可見列）、`只勾「如擬」`（無批示欄時智慧停用並提示）與 `取消全選`。
  - 顯示完整主旨與「決行日期時間」副標，不誤抓決行單位或決行長官姓名。
  - 逐件依序送出，遇憑證簽章視窗或異常狀態自動暫停並等待人工確認後再續送。

### 3. 一鍵送校網無障礙公告（XOOPS ＋ NSS 雙校網系統・WCAG 2.2 AA / AAA 友善）
- **免手動下載 PDF**：在公文清單點 `📤 送校網`，自動於記憶體抓取本文與附件並開啟貴校「新增公告」表單（XOOPS 學校貼學校首頁或處室網址即可自動偵測；**NSS 校網學校在設定頁貼貴校 `/nss/...` 公告頁網址即可直接開啟並整包帶入**）。
- **NSS（New SiteServer）原生支援**：透過 `extension/nss.js` 與 MAIN world 橋接，自動填入發布者、標題、CKEditor 5 內文（自動攤平 `<ol>` 編號避免重複 `1. 2. 3.`）、同步顯示分類（支援動態偵測與手輸各校分類，**榮譽榜永不自動勾選**）、下架日期與逐列附件上傳；填完逐欄驗證，失敗時保留面板提醒補填。
- **開會通知單與寬字距解析**：支援一般函文、寬字距「主　旨：」與開會通知單完整欄位分段，並自動擷取附件 PDF 裡的報名 QR Code 網址。
- **附檔語意命名過 AA**：自動從公文「附件」欄與 PDF 附件第 1～2 頁辨識真實標題，避開會被無障礙檢測退件的 `附件1`／`附件2`，另附一鍵快選標籤與 `↑／↓` 排序。
- **其他校網也能用**：提供 **`〈/〉複製無障礙 HTML`** 與 **`📋 複製內文`**，直接貼到任何縣市校網編輯器皆符合無障礙格式（`<ol class="list-unstyled">`、不放裸網址、正確 `title`、Email 不加連結）。
- **絕不自動按儲存／發布**：自動填完表單後交由老師核對畫面，確認無誤再由本人按下「儲存／發布」。

### 4. 純本機轉寄 Email・Google 日曆・行政小工具
- **純本機一鍵轉寄（支援 `Alt+Shift+E`）**：記憶體直抓附件不塞滿下載資料夾，自動過濾操作手冊等干擾檔、自動標註 `【最速件】`／`【速件】`，支援常用轉寄群組（全形逗號自動修正，匯出設定檔時預設去除信箱保護隱私）。
- **零 API `📅 加入 Google 日曆`**：自動解析公文活動日期與地點，一鍵開啟預填好的 Google 日曆活動頁。
- **清單效率工具**：`限辦日期` 紅橘黃到期提醒（巢狀表格安全，不誤抓收創日期）、`📋 複製清單`、`📋 複製文號＋主旨`、窄螢幕 `▤ 精簡` 模式、純本機 `本月省 X 分` 統計膠囊（可查看明細與歸零）。
- **本機 Word／Excel 自動轉 PDF（選用）**：附純 PowerShell + LibreOffice 的 Native Messaging 本機轉檔元件（`extension/native/`），把校網拒收的 `.docx`／`.xlsx` 自動轉成 `.pdf`。

---

## 🏗️ 系統架構與跨縣市通用性

本專案刻意將**「全台通用的核心引擎」**與**「縣市系統介面轉接層」**分開設計，外縣市資訊組長只要改動 3～4 個檔案就能移植到自己縣市的公文系統：

```mermaid
flowchart LR
  A["公文清單頁<br/>odis.js（縣市專屬）"] -->|"抓取文號/主旨/附件"| B["背景協調器<br/>background.js（共用）"]
  A -->|"開啟公文製作"| C["公文編輯器<br/>edms.js + edms-main.js（縣市專屬）"]
  B -->|"PDF 二進位資料"| D["PDF 解析 & 無障礙 HTML 引擎<br/>parser.js（全台 100% 通用）"]
  D --> E["校網公告面板<br/>panel.js + school-news-fab.js（依校網調整）"]
  D -->|"純本機轉寄 / 日曆"| F["Gmail / mailto / Google Calendar（全台通用）"]
  B -.->|"選用本機轉檔"| G["Native Host + LibreOffice<br/>extension/native/（全台通用）"]
```

| 檔案 | 跨縣市通用程度 | 說明 |
|---|---|---|
| `extension/parser.js` | 🟢 **全台直接通用** | 台灣公文（函／開會通知單）PDF 解析、附件第 1～2 頁標題辨識、WCAG 2.2 無障礙 HTML 轉換、Google 日曆連結產生 |
| `extension/options.html` / `options.js` / `sign-templates.js` | 🟢 **全台直接通用** | 設定頁、5 步驟聚光燈導覽、11 種組長／主任範例、關鍵字範本推薦、設定匯出入、環境檢查 |
| `extension/native/*` | 🟢 **全台直接通用** | 純 PowerShell + LibreOffice 本機 Office 轉 PDF 元件 |
| `extension/odis.js` | 🟡 **需依縣市調整** | 公文清單分頁偵測、表頭欄位、批次歸檔按鈕掛載（桃園 ODIS） |
| `extension/edms.js` / `edms-main.js` | 🟡 **需依縣市調整** | 公文製作編輯器（Telerik / CKEditor / 檔號 / 會辦 / 線上簽核傳送） |
| `extension/panel.js` / `nss.js` / `school-news-fab.js` | 🟡 **依校網 CMS 調整** | 桃園 XOOPS 與 NSS（New SiteServer）雙校網表單自動填入；其他校網可免改程式直接使用 `</>` 複製無障礙 HTML |
| `extension/manifest.json` | 🟡 **改網域權限** | 修改 `host_permissions` 與 `content_scripts.matches` 為貴縣市公文與校網網域 |

👉 想把這套系統改成**台北、新北、台中、台南、高雄或其他縣市版本**？請直接看超詳細的 **[外縣市改造實戰手冊（docs/ADAPTATION-GUIDE.md）](docs/ADAPTATION-GUIDE.md)**，裡面連用 AI Agent 輔助改造的提問範本都準備好了！

---

## 🔒 資安與隱私承諾

- **100% 本機瀏覽器運行**：公文 PDF、附件、個人範本、轉寄群組與統計資料全部只存在使用者自己的 Chrome 本機（`chrome.storage.local` 與記憶體），**絕不回傳任何第三方伺服器，也不接任何外部 AI API**。
- **絕不碰自然人憑證 PIN 碼**：本擴充功能**永遠不讀取、不儲存、不代填**任何自然人憑證 PIN 碼或密碼；所有簽章送出動作皆僅在使用者已登入並啟動該筆任務時，依公文系統原流程核對後執行。
- **最小權限原則**：
  - `storage`：儲存使用者本機設定、暫存待帶入的公文資料。
  - `downloads`：提供「📥 存檔」與「⬇ 存所選附件」中文檔名下載功能。
  - `debugger`：僅於簽辦／歸檔最後一步對「確定」鈕送出符合瀏覽器 User Activation 規範的單次滑鼠點擊（避免觸發 HiPKI P11 錯誤），點完立刻 detach。
  - `nativeMessaging`：僅在老師自行安裝選用本機轉檔元件時，呼叫本機 LibreOffice 將 Office 附件轉為 PDF。
- 詳細隱私政策請見 [docs/store/privacy-policy.html](docs/store/privacy-policy.html) 與 [SECURITY.md](SECURITY.md)。

---

## 🚀 安裝方式

### 一般老師（桃園市各校）
1. 前往 [Chrome 線上應用程式商店頁面](https://chromewebstore.google.com/detail/mgngigfchifffeiajgekeeadcoglcfbe) 點「加到 Chrome」
2. 點瀏覽器右上角「🧩 拼圖」圖示，將本擴充功能「📌 釘選」到工具列
3. 首次安裝會自動打開「⚙ 我的設定」，點選角色一鍵範例（或直接看紅底「▶ 教學影片」），填好檔號與貴校首頁網址按「💾 儲存並套用」即可開工

### 開發者／外縣市老師本機載入
```bash
git clone https://github.com/cagoooo/tw-school-gongwen-autofill.git
```
1. 在 Chrome 網址列輸入 `chrome://extensions`
2. 開啟右上角「**開發人員模式**」
3. 點左上角「**載入未封裝項目**」，選擇本專案中的 `extension/` 資料夾

> **選用：本機 Office 轉 PDF 元件**
> 若需要自動將 `.docx` / `.xlsx` / `.pptx` / `.rtf` 附件轉為 PDF 上傳校網，請先安裝 [LibreOffice](https://www.libreoffice.org/)，再雙擊執行 `extension/native/install-converter.bat`（僅寫入目前使用者的 HKCU 登錄檔，不需要系統管理員權限）。

---

## 🛠️ 本地開發與自動化測試

前置需求：Node.js 18+、Python 3.10+（選用 Playwright 跑真實 Chromium 驗證）。

```bash
# 安裝開發與測試相依套件
npm install

# 1. 單元測試（公文 PDF 解析規則、WCAG 無障礙檢查、附件命名）
node test/unit.js

# 2. 進階功能測試（附件首頁標題辨識、轉寄過濾、日曆解析、主任流程）
node test/peer-features.js

# 3. 通用版預設值與去識別化驗證
node test/edition-defaults.js

# 4. 公文清單按鈕與簽辦選單回歸測試
node test/odis-signmenu-close.js extension/odis.js
node test/odis-sign-late.js extension/odis.js

# 5. 真實 Chromium 載入擴充功能與完整 UI/UX 測試（需安裝 playwright）
python test/load-in-chromium.py extension
python test/ux-v48-chromium.py
```

### 用自己學校的公文 PDF 測試解析結果（不會進版控）
```bash
node test/test-parser.js path/to/某公文_print.pdf path/to/某公文_ATTACH1.pdf
node test/a11y-axe.js path/to/某公文_print.pdf path/to/某公文_ATTACH1.pdf
```

---

## 🤝 歡迎一起參與開源與社群致謝

非常歡迎全台各縣市的資訊組長、行政老師與熱心開發者一起讓台灣校園行政少一點重複複製貼上！
- 🙏 **特別致謝**：感謝 **桃園市立自強國中資訊組** 實機調校並大方分享 NSS（New SiteServer）校網公告對接層（MAIN world 整包填表橋接、CKEditor 5 清單攤平防編號重複與逐欄驗證機制），讓全桃園 XOOPS 與 NSS 學校都能一套外掛通吃！
- 想把自己的縣市公文系統加進來，或分享貴縣市系統的 DOM 結構 → 歡迎開 [新縣市適配討論 Issue](https://github.com/cagoooo/tw-school-gongwen-autofill/issues/new?template=new-county-adaptation.yml)
- 遇到公文解析異常或欄位沒對上 → 歡迎填寫 [問題回報單](https://github.com/cagoooo/tw-school-gongwen-autofill/issues/new?template=bug-report.yml)（**提醒：上傳截圖或範例文字前請務必遮罩所有老師、長官與學生個資**）
- 貢獻指南請見 [CONTRIBUTING.md](CONTRIBUTING.md)

---

## 📜 授權條款

本專案採用 [MIT License](LICENSE) 開源授權，歡迎各校與各縣市自由使用、修改與再分享，只需保留原始授權聲明與作者署名。
內附之 `pdf.js`（`extension/vendor/`）依其原 Apache-2.0 授權條款使用（詳見 `extension/vendor/pdfjs-LICENSE.txt`）。

---

<p align="center">
  Made with ❤️ by <a href="https://cagoooo.github.io/Akai/">阿凱老師</a>｜桃園市龍潭區石門國民小學
</p>
