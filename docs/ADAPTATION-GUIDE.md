# 外縣市公文系統與校網改造實戰手冊（Adaptation Guide）

本專案目前以**桃園市公文整合資訊系統（ODIS / EDMS）**與**桃園各校 XOOPS、NSS（New SiteServer）兩種校網**為實戰範本。但全專案有超過 60% 的核心邏輯（公文 PDF 解析、WCAG 2.2 無障礙 HTML 轉換、附件標題辨識、純本機 Email 轉寄、Google 日曆連結、設定頁與導覽）皆為**全台通用**，外縣市學校只要對接「清單頁、編輯器、校網表單」三個接點即可快速完成在地化改造。

> 🗺️ **動手之前先看有沒有現成的**：[README 的「各縣市版本」](../README.md#️-各縣市版本)列出其他縣市已經改好的版本（例如高雄版），同縣市的學校直接找該版本的維護者，不用從頭改。

---

## 一、先看懂哪些檔案不用改、哪些要改

| 模組／檔案 | 改造需求 | 說明 |
|---|---|---|
| `extension/parser.js` | **幾乎不用改** | 依據行政院文書處理手冊（函、開會通知單、主旨、說明、附件、正副本）撰寫，全台灣各縣市公文 PDF 都能直接解析並產出 AA/AAA 無障礙 HTML |
| `extension/options.html`、`options.js`、`sign-templates.js` | **幾乎不用改** | 設定頁、11 組職稱預設範例、關鍵字範本推薦、匯出匯入與聚光燈導覽皆為通用架構 |
| `extension/native/*` | **不用改** | 本機 PowerShell + LibreOffice 轉 PDF 元件，全台通用 |
| `extension/manifest.json` | **必改** | 把 `host_permissions` 與 `content_scripts.matches` 的網域換成貴縣市公文系統與校網網域 |
| `extension/odis.js` | **依縣市調整** | 公文清單表格結構、分頁名稱、下載本文／附件連結、按鈕掛載位置 |
| `extension/edms.js` + `extension/edms-main.js` | **依縣市調整** | 公文製作頁（新增便簽、檔號、決行層級、擬辦編輯器、會辦單位、送出／歸檔按鈕） |
| `extension/panel.js` + `extension/nss.js` + `extension/school-news-fab.js` | **選改** | 自動填入校網公告表單（`panel.js` 對應 XOOPS，`nss.js` 對應 NSS，貴校用同一種校網時可以直接沿用）；**若不想改校網程式碼，直接使用內建的「`</>` 複製無障礙 HTML」與「📋 複製內文」即可貼到任意 CMS！** |

> 💡 **最小可行改造（MVP）建議**：
> 如果貴縣市只想先享受「**公文 PDF 一鍵轉無障礙校網公告＋純本機轉寄 Email＋加 Google 日曆**」，其實完全不用動公文編輯器（`edms.js`）！只要改 `manifest.json` 網域＋讓 `odis.js` 抓到貴縣市公文清單上的 PDF 下載連結即可在 1 小時內上線。

---

## 二、4 步驟改造成貴縣市版本

### 步驟 1：盤點貴縣市公文系統網址與框架結構
1. 登入貴縣市公文系統後，按 `F12` 開啟 Chrome DevTools。
2. 確認系統是否使用 `<iframe>` / `<frameset>`（台灣多數公文系統如睿揚、凌網、帝緯、中冠皆大量使用巢狀 iframe）。
   - **技巧**：直接在公文清單的「主旨」文字上按**右鍵 → 檢查（Inspect）**，DevTools 會直接跳進內層 iframe，並在 Elements 頂部顯示該 iframe 的真實網址。
3. 記下以下 3 個網址特徵，填入 `extension/manifest.json` 的 `host_permissions` 與 `content_scripts`：
   - 公文清單頁網域與路徑
   - 公文製作／簽辦編輯器網域與路徑
   - 貴縣市各校校網網域通配符（例如 `https://*.ntpc.edu.tw/*`、`https://*.tc.edu.tw/*`、`https://*.kh.edu.tw/*`）

### 步驟 2：對齊公文清單頁（`extension/odis.js`）
在公文清單表格中，檢查這 8 個對應點：
1. **分頁名稱與啟用狀態**：確認主辦、受會、決行、會核分頁的文字與選中時的 CSS class（注意：很多舊系統切分頁只改 `class`，`MutationObserver` 要開 `attributes: true, attributeFilter: ['class']`）。
2. **表頭欄位名稱**：檢查各分頁實際表頭（例如桃園市「主辦公文」叫 `來文機關`、「受會公文」叫 `主辦單位`、「會核公文」叫 `目前單位`、「決行公文」沒有批示欄只有 `決行日期／結案方式／決行單位／決行長官`）。
3. **每列如何開公文編輯器**：找出該列的編輯按鈕選取器（對應原本的 `SEL_EDMS_OPEN`）。
4. **每列如何開電子檔／附件下載**：檢查迴紋針圖示的連結或 `onclick` 函式，讓 `background.js` 可以用同一瀏覽器 Session `fetch` 下載公文本文與附件 PDF。
5. **限辦日期與巢狀表格防護**：取得欄位索引時務必限定「同一個 `<table>` 的直屬標題列」，且只對最內層資料列（`!tr.querySelector('table')`）做到期計算，避免外層排版表格抓錯日期。
6. **批次歸檔安全設計**：開窗一律**預設全部不勾選**，同時提供「全選（只勾目前篩選可見列）」「取消全選（清空全部）」，避免誤送公文。
7. **歸檔完成的判斷**：按下送出不等於歸檔成功，公文從清單消失也不算。要等編輯視窗回報歸檔成功才記為完成，沒收到結果就列為「待確認」，不自動重送。
8. **批示文字要看整句**：整句是「如擬」才算同意，「請修正後如擬」「不宜如擬」這類帶條件或否定的批示都要交給人確認。

### 步驟 3：對齊公文製作編輯器（`extension/edms.js` ＋ `extension/edms-main.js`）
台灣各縣市公文系統常見前端技術與實戰避坑要點：

| 常見網頁元件 | 實戰避坑與正確做法 |
|---|---|
| **ASP.NET + Telerik RadControls** | 隔離世界（ISOLATED world）看不到網頁的 `$find()`；必須透過 `"world": "MAIN"` 的腳本（`edms-main.js`）呼叫 `$find(id).click()`、`set_value()`、`findItemByText(...).click()` |
| **CKEditor 4 / 5** | 寫入內容用編輯器 API 或對應 DOM，寫完記得觸發 `blur` / `change` 事件，讓公文系統的必填驗證打勾 |
| **自然人憑證 / HiPKI 簽章按鈕（P11 錯誤）** | 瀏覽器禁止程式 `.click()` 觸發本機簽章元件的彈出視窗（會跳 P11 硬體錯誤）。需透過 `chrome.debugger` 的 `Input.dispatchMouseEvent` 送出符合 User Activation 的單次滑鼠點擊並立刻 `detach`。**嚴禁由擴充功能讀取、儲存或自動填入憑證 PIN 碼** |
| **跨網域交接** | 公文清單頁與公文製作頁若在不同網域，透過 `chrome.storage.local` 傳遞 `{ docNo, ts, ... }`，且嚴格限定「文號相符＋3 分鐘內有效＋用完即刪」 |

### 步驟 4：對齊貴縣市校網表單（`extension/panel.js`）
1. 打開貴校校網的「新增公告」頁面，檢查標題、內文編輯器（CKEditor / TinyMCE / Quill）、發布者下拉選單、分類標籤、下架日期與附檔 `<input type="file">` 的 `name` / `id`。
2. 把附件注入 `<input type="file">` 的通用做法（全瀏覽器適用）：
   ```js
   const dt = new DataTransfer();
   dt.items.add(new File([blob], semanticFileName, { type: 'application/pdf' }));
   fileInput.files = dt.files;
   fileInput.dispatchEvent(new Event('change', { bubbles: true }));
   ```
3. **永遠不要自動幫使用者按校網的「儲存／發布」按鈕**，讓老師最後確認畫面再送出。
4. **XOOPS 的 `page_id` 不要用猜的**：同一間學校每個處室的編號都不同，各校也不一樣。查不到就打開該校的公告頁，讓 `school-news-fab.js` 從頁面上找，不然公告可能發到別的處室。

---

## 三、用 AI 寫程式助手加速改造（推薦提問範本）

如果你使用 Claude Code、Antigravity（Gemini）或 Codex，可以先在貴縣市公文系統上**把真實姓名與敏感主旨遮罩後**，把清單表格與編輯器的精簡 HTML 結構丟給 AI，搭配下面這段提示詞：

```text
我想把這個開源專案（tw-school-gongwen-autofill）改造成【○○市／縣】學校公文系統版本。
請先閱讀 docs/ADAPTATION-GUIDE.md 與 extension/odis.js、extension/manifest.json。

1. 這是我們縣市公文系統的網域：https://...（與校網網域：https://*.xxx.edu.tw/*）
2. 這是我們公文清單頁的去識別化表格 HTML（已移除真實人名與機密文號）：
   [貼上表頭與 1 列去識別化範例 tr]
3. 請先列出需要修改的檔案清單與選擇器對應表，跟我確認後再動手改寫，
   並保持「純本機運行、零外部 AI、絕不碰憑證 PIN 碼、開窗預設全不勾選」四項安全原則。
4. 動手改之前先跑 python test/run-all.py 確認原本的測試全部通過，每改完一段再跑一次。
```

---

## 四、改好後想上架 Chrome 線上應用程式商店？

當貴縣市版本實測穩定，打算上架 Chrome 線上應用程式商店讓全縣市老師一鍵安裝時，歡迎先看我們整理好的 **[Chrome 商店上架實戰避雷指南（docs/CHROME-WEBSTORE-GUIDE.md）](CHROME-WEBSTORE-GUIDE.md)**，裡面收錄了桃園版親身踩過的 `Yellow Argon`（關鍵字堆疊）、`Blue Argon`（遠端代管程式碼）、權限鎖定防老師端停用，以及「不公開 → 公開」與「取消審查」等後台實戰眉角，能幫您少走很多冤枉路！

---

## 五、歡迎把貴縣市的經驗回饋回來

如果您成功改出了其他縣市的版本，非常歡迎：
1. 到本專案開一個 [新縣市適配討論 Issue](https://github.com/cagoooo/tw-school-gongwen-autofill/issues/new?template=new-county-adaptation.yml)，分享貴縣市系統的架構差異與心得（請務必去識別化，勿上傳真實公文或人名）。
2. 把版本留在您自己的 Fork 維護和發布，並在 Issue 附上連結，我們會加到 README 的「各縣市版本」，讓貴縣市的老師找得到。
3. 如果發現桃園版也有的錯誤，歡迎開 Issue 或送只含該修正的 Pull Request。
