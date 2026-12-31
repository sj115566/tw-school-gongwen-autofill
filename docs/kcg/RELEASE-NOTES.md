# 高雄版 Release 說明範本

發布時把下面「---」之間的內容貼到 GitHub Release 的說明欄。

- **Tag**：`v2.0.1-kcg.1`（目標分支 `feat/kaohsiung`）
- **標題**：`高雄版 2.0.1-kcg.1`
- **從 2.0.1-kcg.1 起**：老師一律走 Chrome 線上應用程式商店自動更新，標題與內文**不再標紅黃白更新等級燈號**，也**不再用 Latest／Pre-release 分流給老師下載**（Release 照 GitHub 預設即可）。
- **商店網址**：https://chromewebstore.google.com/detail/mficijjinoegmhfnllpgblgacbfcngij（擴充功能 ID `mficijjinoegmhfnllpgblgacbfcngij`）
- **附加檔案**（給擋住商店的電腦用的離線版）：上傳 `dist/` 裡的兩個 zip
  - `kaohsiung-gongwen-autofill.zip`：固定檔名
  - `kaohsiung-gongwen-autofill-v2.0.1-kcg.1.zip`：帶版號，留存用；`--latest` 會從這個檔解出 `dist/kcg`
- 產生方式：`node scripts/build-county.js kcg --zip`（打 tag 之前執行；不要執行 `release/release.ps1`）。商店上傳用 `node scripts/build-county.js kcg --store`，商店 ZIP 不附在 Release。
- 發布後：`node scripts/build-county.js kcg --latest`，`dist/kcg` 換成剛發布的版本
- 下一版：只改 `scripts/kcg-release.json`（對齊新的原專案版本就改 `upstreamVersion` 並把 `kcgRevision` 歸 1；只有高雄版修改就把 `kcgRevision` +1）

---

## 高雄版第一次上架 Chrome 線上應用程式商店

這一版是「公文自動填入小幫手（高雄市學校公文系統）」**第一個 Chrome 商店版**。

**安裝連結：https://chromewebstore.google.com/detail/mficijjinoegmhfnllpgblgacbfcngij**

從商店安裝的好處：

- 按「加到 Chrome」就裝好，不用下載 zip、解壓縮、打開開發人員模式。
- 之後有新版，Chrome 會自己更新，不用再回來這裡下載。

> 下方「Assets」裡的 **Source code (zip)／Source code (tar.gz)** 是給程式開發者的原始碼，老師請不要下載。

### 以前裝過離線版（GitHub 下載的 zip）的老師：換裝 3 步驟（匯出備份 → 移除舊版改裝商店版 → 匯入還原）

商店版和離線版在 Chrome 裡是兩個不同的擴充功能，設定不會自動搬過去。照下面做，範本和檔號都不會不見：

1. **匯出備份**：打開舊版的「⚙ 我的設定」，按「**⬇ 匯出設定檔**」，把 `.json` 檔存在找得到的地方（例如桌面）。
2. **移除舊版、改裝商店版**：在網址列輸入 `chrome://extensions`，找到舊的小幫手，按「**移除**」。再打開上面的商店連結，按「**加到 Chrome**」。
3. **匯入還原**：打開新裝好的小幫手「⚙ 我的設定」，按「**⬆ 匯入設定檔**」，選剛剛存的 `.json`，再按「**💾 儲存並套用**」。

做完後把公文系統、校網分頁按 F5 重新整理。

小提醒：

- 一定要**先匯出再移除**，順序反過來設定就救不回來了。
- 新舊版不要同時開著，不然公文清單上的按鈕會出現兩份。
- 有設定「💾 存檔資料夾」的老師，換裝後要在設定頁重新選一次資料夾，並在 Chrome 跳出的視窗按「**每次造訪時允許**」。
- 怎麼確認裝好了：`chrome://extensions` 小幫手卡片上的版本號，或「⚙ 我的設定」最下方，顯示 `2.0.1-kcg.1`，來源是「Chrome 線上應用程式商店」。

### 這一版有什麼新東西（和上一個離線版 1.9.92-kcg.3 比）

- **校網公告可以直接拖入公文 zip**：手上只有同事轉寄來的公文 zip 時，不用先解壓縮，直接拖到校網「新增公告」右邊面板的虛線框，本文和附件會自動解開。有密碼的 zip、太大的 zip 會請您先自己解壓縮。全程在您的電腦上處理，不會上傳。
- **附件可以先點開看**：公告面板的附件清單每一列多了「👁 開啟」，上傳前可以先確認有沒有選錯檔、有沒有個資。PDF、圖片會另開分頁，Word／Excel 會下載一份讓您用電腦打開。只是看，不會上傳或送出。
- **加入 Google 日曆更準**：公文裡「依據○○ 115 年 12 月 24 日…函辦理」這種引用的發文日期，不會再被當成活動日期（同步原專案 v2.0.1）。
- **公文 PDF 讀得更準**（同步原專案 v2.0.0）：騎縫章上的數字不會黏進年份；單獨一行的研習代碼或日期不會被誤刪；跨行的句子不會被切成新的項目；期限文字和網址連在一起時，連結文字切得正確。
- **畫面更穩、不容易按錯**：公文清單每一列的快捷按鈕移到主旨下方，點旁邊空白不會誤開公文；批次存查／歸檔視窗高度固定，勾很多件時版面不會跳；編輯器左下角的簽辦範本面板不會再被提示條擠開。
- **配合商店規範的安全整理**：內部畫面改用更安全的寫法建立，連結只允許一般網址；商店版不含離線版專用的換裝通知程式，不會連到任何外部網址。

### 小幫手一樣守住的事

- 公文內容、附件和您的設定只存在您自己的電腦，不上傳、不接外部 AI。
- 不讀取、不代填自然人憑證 PIN 碼或任何密碼。
- 最後的「送出」「決行」「退回」和校網「確定」都由您自己按。

說明站：https://sj115566.github.io/tw-school-gongwen-autofill/
線上練習場（免安裝）：https://sj115566.github.io/tw-school-gongwen-autofill/simulator/
問題回報：https://github.com/sj115566/tw-school-gongwen-autofill/issues（請不要附上真實公文或個資）

### 沒辦法用商店的電腦

學校電腦如果擋住 Chrome 商店，可以下載下方的 `kaohsiung-gongwen-autofill.zip`，解壓縮後打開「【先看我】安裝說明.html」照著裝。離線版不會自動更新，能用商店的話請優先用商店版。

---
