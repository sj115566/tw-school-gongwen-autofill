# 公文自動填入小幫手・高雄市學校版

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-green.svg" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4.svg" alt="Chrome Manifest V3">
  <img src="https://img.shields.io/badge/Privacy-100%25%20%E6%9C%AC%E6%A9%9F%E9%81%8B%E8%A1%8C%EF%BC%8F%E9%9B%B6%E5%A4%96%E9%83%A8%20AI-15803d.svg" alt="100% 本機運行">
</p>

**給高雄市國中小行政夥伴用的 Chrome 擴充功能。** 簽辦、填會辦意見、存查結案、發校網公告這些每天重複的步驟，按一下就幫您填好，最後一步仍由您自己確認送出。

> [!NOTE]
> 這是教師自行開發的輔助工具，**不是**高雄市政府教育局或公文系統廠商的官方產品。對接**高雄市學校公文整合系統**與**高雄市學校網站管理後台（SWeb）**，僅於擴充功能權限清單所示的高雄市官方公文與校網網域運作。

<p align="center">
  <a href="https://chromewebstore.google.com/detail/mficijjinoegmhfnllpgblgacbfcngij"><strong>🏪 前往 Chrome 線上應用程式商店安裝</strong></a>
  ・
  <a href="https://sj115566.github.io/tw-school-gongwen-autofill/install.html"><strong>📖 安裝與第一次設定</strong></a>
  ・
  <a href="https://sj115566.github.io/tw-school-gongwen-autofill/simulator/"><strong>🎮 線上練習場</strong></a>
  ・
  <a href="https://sj115566.github.io/tw-school-gongwen-autofill/"><strong>🏠 說明站首頁</strong></a>
  ・
  <a href="../../issues"><strong>💬 問題回報</strong></a>
</p>

---

## 📚 說明站導覽

完整圖文說明都在 **[高雄版說明站](https://sj115566.github.io/tw-school-gongwen-autofill/)**，手機也好讀：

| 頁面 | 適合誰 | 內容 |
|---|---|---|
| [🧩 從商店安裝與第一次設定](https://sj115566.github.io/tw-school-gongwen-autofill/install.html) | 新手老師 | 從 Chrome 商店「加到 Chrome」、第一次設定、存檔資料夾授權（每次造訪時允許） |
| [✍ 日常公文操作](https://sj115566.github.io/tw-school-gongwen-autofill/guide.html) | 承辦、主管、受會人 | 一鍵簽辦、核稿會辦、批核與批次存查、送校網（公文 zip 拖入、附件預覽）、存檔轉寄、加入日曆 |
| [⚙ 設定、範本與備份](https://sj115566.github.io/tw-school-gongwen-autofill/settings.html) | 所有人 | 擬辦範本與檔號、會辦／核稿意見、存檔資料夾命名、匯出／匯入設定檔 |
| [❓ 常見問題](https://sj115566.github.io/tw-school-gongwen-autofill/faq.html) | 卡住的時候 | 權限說明、「正在偵錯」提示、存檔又跳視窗、怎麼更新、教網改版提醒、怎麼回報 |
| [🔒 隱私權政策](https://sj115566.github.io/tw-school-gongwen-autofill/privacy.html) | 所有人 | 零個資上傳、零追蹤、不讀 PIN 碼、每個權限的用途 |
| [🎮 線上練習場](https://sj115566.github.io/tw-school-gongwen-autofill/simulator/) | 上線前 | 免安裝，用虛構公文在模擬畫面闖關 |

## 🖼️ 介面一覽

<table>
  <tr>
    <td width="50%"><img src="docs/kcg/sign-multilevel.png" alt="一鍵簽辦：擬辦填成兩層編號"><br><sub>① 一鍵簽辦：擬辦、決行層級、檔號自動填好</sub></td>
    <td width="50%"><img src="docs/kcg/batch-close.png" alt="批次存查核對視窗"><br><sub>② 批次存查：預設全不勾，逐件核對後才存查</sub></td>
  </tr>
</table>

<sub>圖中皆為本機模擬環境的虛構資料。</sub>

## 🔒 三個安全承諾

- **純本機運行**：公文內容、附件與個人設定只存在您自己的瀏覽器，不傳到任何外部伺服器，也不接外部 AI。
- **不碰憑證與密碼**：不讀取、不儲存、不代填自然人憑證 PIN 碼或任何帳號密碼。
- **最後一步由您按**：不自動「送出」「決行」「退回」；送校網不自動按「確定」；批次核對視窗預設全不勾。

詳見 [隱私權政策](https://sj115566.github.io/tw-school-gongwen-autofill/privacy.html) 與 [SECURITY.md](SECURITY.md)。

## 🔄 安裝與更新

**目前版本：`2.0.1-kcg.1`（Chrome 線上應用程式商店版）**，安裝網址：<https://chromewebstore.google.com/detail/mficijjinoegmhfnllpgblgacbfcngij>

商店版由 Chrome **在背景自動更新**，不用自己下載；也可以在「⚙ 我的設定」點「🔄 檢查更新」。

### 以前裝過離線版（GitHub 下載的 zip）？換裝 3 步驟

離線版和商店版在 Chrome 裡是兩個不同的擴充功能，設定不會自動搬過去。照下面做，範本和檔號都不會不見：

1. **匯出備份**：在舊版「⚙ 我的設定」按「⬇ 匯出設定檔」，把 `.json` 存到桌面等找得到的地方。
2. **移除舊版、改裝商店版**：到 `chrome://extensions` 移除舊的小幫手，再從[商店頁](https://chromewebstore.google.com/detail/mficijjinoegmhfnllpgblgacbfcngij)按「加到 Chrome」。
3. **匯入還原**：在新版「⚙ 我的設定」按「⬆ 匯入設定檔」選剛剛的 `.json`，再按「💾 儲存並套用」。

> [!IMPORTANT]
> 一定要**先匯出再移除**，順序反過來設定就救不回來了。有設定「💾 存檔資料夾」的話，換裝後要重新選一次資料夾並按「每次造訪時允許」。詳見[說明站：從離線版換成商店版](https://sj115566.github.io/tw-school-gongwen-autofill/install.html#migrate)。

## 🛠 開發者

貢獻請遵守 [CONTRIBUTING.md](CONTRIBUTING.md)（只用虛構資料，嚴禁提交真實公文、人名或憑證畫面）。

## 📜 授權與致謝

- 本專案改編自阿凱老師的開源專案 [cagoooo/tw-school-gongwen-autofill](https://github.com/cagoooo/tw-school-gongwen-autofill)（桃園版），採用 [MIT License](LICENSE)，依授權條款保留原始聲明。
- 內附 `pdf.js`（`extension/vendor/`）依其 Apache-2.0 授權使用（見 `extension/vendor/pdfjs-LICENSE.txt`）。
- 🙏 感謝**阿凱老師**開源原始專案，並在高雄版開發期間協助讀程式、提供建議。
