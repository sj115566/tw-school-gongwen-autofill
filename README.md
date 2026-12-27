# 公文自動填入小幫手・高雄市學校版

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-green.svg" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4.svg" alt="Chrome Manifest V3">
  <img src="https://img.shields.io/badge/Privacy-100%25%20%E6%9C%AC%E6%A9%9F%E9%81%8B%E8%A1%8C%EF%BC%8F%E9%9B%B6%E5%A4%96%E9%83%A8%20AI-15803d.svg" alt="100% 本機運行">
</p>

**給高雄市國中小行政夥伴用的 Chrome 擴充功能。** 簽辦、填會辦意見、存查結案、發校網公告這些每天重複的步驟，按一下就幫您填好，最後一步仍由您自己確認送出。

> [!NOTE]
> 這是教師自行開發的輔助工具，**不是**高雄市政府教育局或公文系統廠商的官方產品。對接**高雄市第三代公文系統**（`dmedu.kcg.gov.tw`）與**學校網站管理系統 SWeb**（`schoolmgn.kh.edu.tw`）。

<p align="center">
  <a href="https://github.com/sj115566/tw-school-gongwen-autofill/releases/latest/download/kaohsiung-gongwen-autofill.zip"><strong>⬇️ 下載最新版</strong></a>
  ・
  <a href="https://sj115566.github.io/tw-school-gongwen-autofill/simulator/"><strong>🎮 線上練習場</strong></a>
  ・
  <a href="docs/KAOHSIUNG-INSTALL.md"><strong>📖 安裝教學</strong></a>
  ・
  <a href="SECURITY.md"><strong>🔒 安全性說明</strong></a>
  ・
  <a href="../../issues"><strong>💬 問題回報</strong></a>
</p>

- **還沒裝過？** 先到[線上練習場](https://sj115566.github.io/tw-school-gongwen-autofill/simulator/)用虛構公文試按，再照[安裝與第一次設定](#-安裝更新與第一次設定)三步驟裝好。
- **各版本下載**：請看 [Releases](../../releases)。

---

## 🧭 我現在要做什麼？

| 我想要… | 在哪裡按 | 小幫手會幫我… | 說明 |
|---|---|---|---|
| 承辦收文，要寫擬辦 | 一鍵簽辦 | 打開編輯器，填好擬辦、決行層級、檔號 | [→](#承辦一鍵簽辦) |
| 擬辦完要排會辦處室 | 送陳/會（選用自動排會辦） | 依範本把會辦主任加進流程，停在流程頁 | [→](#承辦一鍵簽辦) |
| 我是主管或受會人，要填意見 | 紫色 `✍ 核稿／會辦` | 打開公文，只填「我的意見」 | [→](#主管與受會人核稿會辦意見) |
| 查主管怎麼批、流程跑到哪 | `👁 批核` | 不開公文就彈窗看批核意見、決行紀錄、簽核流程 | [→](#結案與歸檔批核批次存查) |
| 一次把一堆公文存查結案 | `🗄 批次存查` | 逐件核對欄位後存查，有異常就暫停 | [→](#結案與歸檔批核批次存查) |
| 把公文發到學校網站公告 | `📤 送校網` | 帶入標題、期限、無障礙內文與附件 | [→](#校網公告送校網) |
| 轉寄給同事、存檔、排進行事曆 | `📥 存檔`／轉寄／`📅 加入 Google 日曆` | 自動命名下載、轉寄、開好預填的日曆活動 | [→](#轉寄存檔與行事曆) |

---

## 🖼️ 介面一覽

> 圖中皆為本機模擬環境的虛構資料。

<table>
  <tr>
    <td width="50%"><img src="docs/kcg/sign-multilevel.png" alt="一鍵簽辦：擬辦填成兩層編號"><br><sub>① 一鍵簽辦：擬辦、決行層級、檔號自動填好，支援多層次項次</sub></td>
    <td width="50%"><img src="docs/kcg/auto-routing.png" alt="送陳/會自動排會辦流程"><br><sub>② 送陳/會自動排會辦：依範本加入會辦主任，「送出」由您自己按</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/kcg/approval-preview.png" alt="待結案的批核彈窗"><br><sub>③ 👁 批核：不用開公文就能看主管意見、決行紀錄與簽核流程</sub></td>
    <td width="50%"><img src="docs/kcg/batch-close.png" alt="批次存查核對視窗"><br><sub>④ 批次存查：預設全不勾，「只勾如擬」不會勾到有附帶意見或未補簽的公文</sub></td>
  </tr>
</table>

---

## 📋 各情境怎麼用

### 承辦：一鍵簽辦

**怎麼按**：在公文清單按一鍵簽辦，選擬辦範本（系統會依主旨關鍵字標出最可能用到的範本）。

**結果**：自動打開公文編輯器，填好擬辦、決行層級與檔號；範本裡的 `{活動}` `{時間}` 會帶入來文內容，`{今日}` `{民國年}` 帶入今天日期，抓不到就保留原字。

- **多層次擬辦**：範本裡打「一、」「（一）」「1.」等編號，會依高雄編輯器的規則分項，並用工具列「增加／減少階層」排好層級（最多八層）。
- **送陳/會自動排會辦（選用）**：依範本設定的會辦對象，在「流程變更」自動加入。
  - 2 位以上依範本的「會辦方式」用**分會**（同時會，預設）或**順會**（照範本順序一位接一位）；只有 1 位一定是順會。

> [!IMPORTANT]
> - **不會自動送陳/會**：簽辦填完就停住，由您核對。
> - **永遠不按「送出」**：自動排會辦後停在流程頁，由您親自確認送出。
> - **找不到對象不亂加**：找不到或不確定是誰的會辦對象一律不加，並用紅框橫幅請您核對。

<details>
<summary>擬辦範本與檔號怎麼準備？</summary>

- **一鍵角色範例**：內建 **5 位組長**（資訊、教學、生教、事務、輔導）與 **6 位處室主任**（教務、學務、總務、輔導、人事、會計）去識別化設定範例，套用後再改成自己的內容即可。
- **校內分享設定**：可匯出／匯入 `.json` 設定檔，讓校內同事一鍵套用。
- **高雄市學校公文檔號速查**：設定頁內建 167 項高雄學校常用檔號，可搜尋關鍵字或分類號一鍵加入。
- **關鍵字推薦範本**：純本機比對公文主旨關鍵字，自動標出最可能用到的擬辦範本。

</details>

### 主管與受會人：核稿／會辦意見

**怎麼按**：收到陳核或受會案件時，在清單按紫色 `✍ 核稿／會辦`，從選單挑一句意見。

**結果**：只打開公文並填好右上角「**我的意見**」，不動承辦人的擬辦本文。看完擬辦後：

- 陳核案件 → 您自己按「送陳/會」
- 受會案件 → 您自己按「會畢」

> [!IMPORTANT]
> - 從清單選意見**不會按任何送出鍵**。
> - **絕不自動按「決行」**。
> - **`退回` 永遠禁止自動送出**。

<details>
<summary>意見選單可以改成自己常用的話嗎？</summary>

可以。設定頁「**我的會辦／核稿意見**」分「會辦」「核稿」兩組，可改、可刪、可加；啟用後紫色選單只顯示這一區，不和擬辦範本混在一起。

- 套用處室主任範例時，意見也放在這裡，不會換掉您的擬辦範本。
- 沒設定過的老師維持原本選單。

</details>

### 結案與歸檔：批核、批次存查

**想先看主管怎麼批**：在待結案存查清單每列按 `👁 批核`，直接彈窗看主管批核意見、決行紀錄與整條簽核流程，不用開公文。只讀取，不改任何狀態。

**想一次存查很多件**：按 `🗄 批次存查`。

1. 小幫手先讀出每件的主管意見：「如擬／同意」標綠色，其他標黃色。
2. 在核對視窗勾選要存查的公文（可用 `只勾「如擬」` 快速勾選）。
3. 逐件進存查確認頁，核對**文號與年度、分類號、案次號、保存年限**四個欄位。
4. 每件存完都會向系統查詢確實已存查才算完成。

> [!IMPORTANT]
> - **批次核對視窗預設全部不勾選**（安全優先），要處理哪幾件由您決定。
> - `只勾「如擬」` 只勾整句同意的批示；**帶條件、否定或「主任未補簽」的都不會被勾**。
> - 任何一欄空白、文號不符，或存完查不到已存查，都會**立刻暫停**，等您確認後再繼續。

<details>
<summary>核對視窗還有哪些功能？</summary>

批次存查與待歸檔的批次歸檔共用同一個核對視窗：

- 即時關鍵字搜尋。
- `全選`（只勾目前篩選後看得到的列）、`只勾「如擬」`、`取消全選`。
- 逐件依序處理，遇到異常狀態自動暫停，等人工確認後再繼續。

</details>

### 校網公告：送校網

**怎麼按**：在公文清單點 `📤 送校網`。

**結果**：自動在記憶體抓取本文與附件，經資訊服務入口 SSO 轉導進 SWeb，到「新增公告」頁帶入**標題、有效期限、無障礙內文與附件**（WCAG 2.2 AA／AAA 友善）。

- **活動過期提醒**：公文裡的活動或報名日期已經過了，公告面板會先提醒您確認還要不要公告。
- **不是用 SWeb？** 用 **`〈/〉複製無障礙 HTML`** 或 **`📋 複製內文`**，直接貼到任何校網編輯器，都符合無障礙格式。

> [!IMPORTANT]
> **絕不自動按確定／發布**：表單填完後交由您核對畫面，確認無誤再由您本人按下。

> [!TIP]
> 遇到 Word／Excel 附件：要讓人填寫的（報名表、調查表）請另存成 ODT／ODS，只給人看的另存成 PDF，再按「🔄 改選已轉好的 PDF／ODT」換上去。詳見[沒有 Word／Excel 自動轉檔元件](#沒有-wordexcel-自動轉檔元件)。

<details>
<summary>內文與附件會怎麼整理？</summary>

- **開會通知單與寬字距解析**：支援一般函文、寬字距「主　旨：」與開會通知單完整欄位分段，並自動擷取附件 PDF 裡的報名 QR Code 網址。
- **附檔語意命名過 AA**：自動從公文「附件」欄與 PDF 附件第 1～2 頁辨識真實標題，避開會被無障礙檢測退件的 `附件1`／`附件2`；另有一鍵快選標籤與 `↑／↓` 排序。
- **無障礙格式**：使用 `<ol class="list-unstyled">`、不放裸網址、正確的 `title`、Email 不加連結。

</details>

### 轉寄、存檔與行事曆

- **`📥 存檔`**：依文號與主旨自動命名，下載本文與附件。資料夾名稱可在設定選擇文號在前或發文日期在前（精簡或完整主旨）。
- **一鍵轉寄 Email**：純本機在記憶體直接抓附件，不會塞滿下載資料夾；自動過濾操作手冊等干擾檔，自動標註 `【最速件】`／`【速件】`。
  - 可設定常用轉寄群組（全形逗號自動修正）；匯出設定檔時預設去除信箱，保護隱私。
- **`📅 加入 Google 日曆`**：不需要任何 API，自動解析公文活動日期與地點，一鍵開啟預填好的 Google 日曆活動頁。

<details>
<summary>清單上的小工具</summary>

- `限辦日期` 紅、橘、黃三色到期提醒。
- `📋 複製清單`、`📋 複製文號＋主旨`。
- 窄螢幕 `▤ 精簡` 模式、`🙈 隱藏` 按鈕。
- 純本機 `本月省 X 分` 統計膠囊（可查看明細與歸零）。

</details>

---

## 🔒 安全與隱私

- **純本機運行**：公文內容、附件與個人設定只存在您自己的瀏覽器，不傳到任何外部伺服器，也不接外部 AI。
- **不碰憑證與密碼**：不讀取、不儲存、不代填自然人憑證 PIN 碼或任何帳號密碼。
- **保留人工把關**：簽辦停在流程頁由您按「送出」；不自動「決行」「退回」；送校網不自動按確定；批次核對視窗預設全不勾。

<details>
<summary>擴充功能要求的權限是做什麼用的？</summary>

- `storage`：本機設定與暫存待帶入的公文資料。
- `downloads`：存檔時用中文檔名下載。
- `debugger`：高雄公文編輯器是 SVG 畫布，一般網頁腳本打不進字。只在您啟動簽辦／核稿後的短時間內，對白名單欄位模擬鍵盤輸入，完成就立即解除。
  - 瀏覽器上方會閃一下「正在偵錯」提示，屬正常現象。

</details>

詳細說明請見 [SECURITY.md](SECURITY.md)。

---

## 🚀 安裝、更新與第一次設定

### 第一次安裝

1. 下載最新版 **[kaohsiung-gongwen-autofill.zip](https://github.com/sj115566/tw-school-gongwen-autofill/releases/latest/download/kaohsiung-gongwen-autofill.zip)**。
   > 在 Releases 頁面請下載這個檔案，**不要**下載頁面下方的「Source code」（那是給開發者的原始碼）。
2. 在壓縮檔上按右鍵 →「**解壓縮全部**」，目的地改成「**文件**」資料夾。
3. 打開解壓縮出來的資料夾，裡面只有兩樣東西：
   - `【先看我】安裝說明.html`：雙擊用瀏覽器打開，照著圖文步驟做。
   - `擴充功能（安裝時選這個資料夾）`：在 Chrome 按「載入未封裝項目」時選它。

### 第一次設定

到「⚙ 我的設定」填好**處室、職稱、常用檔號與擬辦範本**。不知道怎麼寫可以先套用內建的組長／處室主任範例再修改。

### 更新到新版

一樣下載 `kaohsiung-gongwen-autofill.zip`，解壓縮到原本的位置並選「**取代**」，再到擴充功能頁按「**↻ 重新載入**」。

> [!NOTE]
> 擴充功能 ID 是固定的，就算放在不同資料夾，**設定也不會消失**。

### 沒有 Word／Excel 自動轉檔元件

本版沒有附 Word／Excel 自動轉檔元件。送校網遇到 Word／Excel 附件時，要讓人填寫的（報名表、調查表）請另存成 ODT／ODS，只給人看的另存成 PDF，再按「🔄 改選已轉好的 PDF／ODT」換上去。

完整圖文步驟與常見問題請看 [docs/KAOHSIUNG-INSTALL.md](docs/KAOHSIUNG-INSTALL.md)。

---

<details>
<summary><strong>開發者資訊</strong></summary>

### 環境與指令

前置需求：Node.js 24（或 22.13+）、Python 3.10+（選用 Playwright）。

```bash
npm install

# 跑全部測試（含 test/kaohsiung-*.js；加 --all 連瀏覽器測試一起跑）
python test/run-all.py

# 打包高雄版：產出 dist/kcg-v版本號；加 --zip 另產生 Releases 要上傳的兩個壓縮檔
node scripts/build-county.js kcg --zip

# 發布後：dist/kcg 換成剛發布的版本
node scripts/build-county.js kcg --latest
```

### 版本號與發布

- `dist/` 的資料夾：
  - `dist/kcg`：最新發布的版本，平常使用就載入這個資料夾。
  - `dist/kcg-v版本號`：還在修改、還沒發布的下一版，測試時載入這個資料夾。
- 流程：
  1. 發布後要開始修改：從 `feat/kaohsiung` 開新分支，先把 `kcgRevision` 加 1，執行 `node scripts/build-county.js kcg` 產生 `dist/kcg-v新版本號`，再開始修改。
  2. 在新分支修改、測試、驗收，沒問題才合併回 `feat/kaohsiung`。
  3. 用 `--zip` 打包並發布 Release，再執行 `node scripts/build-county.js kcg --latest`，把 `dist/kcg` 換成剛發布的版本。
- 打包時遇到已發布過的版本號會停下來，不會蓋掉原本的檔案。
- 版本號 = 原專案版本 + 高雄修改次數，例如 `1.9.81-kcg.2`（Chrome 內部版本 `1.9.81.2`），設定在 [scripts/kcg-release.json](scripts/kcg-release.json)。
  - 同一個原專案版本再發新版：`kcgRevision` 加 1。
  - 合併原專案新版本後：`upstreamVersion` 改成新版本、`kcgRevision` 改回 1（沒改的話 `--zip` 會停下來提醒）。
- `--zip` 會產生兩個內容相同的壓縮檔，都上傳到同一個 Release：
  - `kaohsiung-gongwen-autofill.zip`：檔名固定，`releases/latest/download/` 的下載連結永遠指向最新版。
  - `kaohsiung-gongwen-autofill-v1.9.81-kcg.2.zip`：保存各版本。
- Release 的 tag 用 `v1.9.81-kcg.2`。
- `manifest.json` 的 `key` 讓擴充功能 ID 固定（`napapigfdncefejbajedndmhchcppdei`），老師換資料夾也不會遺失設定。對應的私鑰只放在維護者電腦的 `private/`，不要上傳。
- 安裝說明的原稿是 [docs/kcg/install-guide.html](docs/kcg/install-guide.html)，打包時會把圖片內嵌，放進壓縮檔變成 `【先看我】安裝說明.html`。
- `release/release.ps1` 是原專案上架 Chrome 商店用的，高雄版不要執行。

### 程式架構

- 高雄專屬邏輯都放在 `extension/kcg-*.js`（清單頁 `kcg-odis.js`、編輯器 `kcg-editor.js`／`kcg-editor-main.js`、流程頁 `kcg-flow-main.js`、SWeb `kcg-sweb.js` 等）。
- 共用核心（`parser.js`、`panel.js`、`options.*`、`background.js`…）來自原專案，盡量不改，方便持續合併原專案的更新。
- `extension/` 同時保留桃園版程式；用 `scripts/build-county.js kcg` 打包時才會只留高雄網域與高雄設定。

### 同步原專案的更新

```bash
git fetch upstream
git merge upstream/main
```

共用功能（PDF 解析、無障礙 HTML、轉寄 Email 等）如果發現問題，請到[原專案開 Issue](https://github.com/cagoooo/tw-school-gongwen-autofill/issues)，由原作者修好後再合併回來；高雄公文系統的對接由本專案獨立維護。

### 貢獻須知

請遵守 [CONTRIBUTING.md](CONTRIBUTING.md)：測試資料、截圖一律使用虛構姓名與虛構文號（如 `1159900001`），**嚴禁提交真實公文、人名或憑證畫面**。

</details>

---

## 📜 授權與致謝

- 本專案改編自阿凱老師的開源專案 [cagoooo/tw-school-gongwen-autofill](https://github.com/cagoooo/tw-school-gongwen-autofill)（桃園版）。
- 本專案採用 [MIT License](LICENSE)，原始著作權屬於阿凱老師（cagoooo），依授權條款保留原始聲明。
- 內附 `pdf.js`（`extension/vendor/`）依其 Apache-2.0 授權使用（見 `extension/vendor/pdfjs-LICENSE.txt`）。
- 🙏 感謝**阿凱老師**開源原始專案，並在高雄版開發期間協助讀程式、提供建議。
