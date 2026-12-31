# 高雄版 Chrome 線上應用程式商店「上架後換裝通知」啟用與文案模板

> ✅ **狀態（2027-01-01）：Chrome 商店版 `2.0.1-kcg.1` 已過審上架**，正式網址 <https://chromewebstore.google.com/detail/mficijjinoegmhfnllpgblgacbfcngij>（擴充功能 ID `mficijjinoegmhfnllpgblgacbfcngij`）。
> `docs/kcg/store-notice.json` 已改為 `"enabled": true` 並填入正式網址；要暫停通知時改回 `false` 再 push 即可。

---

## 一、過審後 1 分鐘開啟全體離線版換裝通知

取得高雄版 Chrome 線上應用程式商店正式網址（格式：`https://chromewebstore.google.com/detail/<32碼ID>`）後，只需修改 `docs/kcg/store-notice.json` 並推送到 `feat/kaohsiung`：

1. 編輯 `docs/kcg/store-notice.json`：
   ```json
   {
     "enabled": true,
     "title": "高雄版已上架 Chrome 線上應用程式商店",
     "message": "改裝商店版後可自動更新，不用再手動下載解壓縮！換裝 3 步：先在設定頁按「⬇ 匯出設定檔」備份 → 移除舊離線版、改裝商店版 → 在新版按「⬆ 匯入設定檔」還原。",
     "storeUrl": "https://chromewebstore.google.com/detail/mficijjinoegmhfnllpgblgacbfcngij",
     "dismissKey": "kcg-store-v1"
   }
   ```
2. 提交並 push 至 `feat/kaohsiung`，GitHub Actions（`.github/workflows/kcg-pages.yml`）會自動部署至：
   - **正式靜態公告網址**：`https://sj115566.github.io/tw-school-gongwen-autofill/store-notice.json`
3. 確認網址打開後為 `"enabled": true` 與正確 `storeUrl`。
4. 所有已安裝 `1.9.92-kcg.3` 離線版的老師，在接下來 24 小時內開啟「⚙ 我的設定」或「SWeb 新增公告面板」時，就會看到換裝通知橫幅（內含「💾 前往備份設定」「🏪 前往商店安裝」「不再提醒」三顆按鈕）；之後推出的 Chrome 商店版（`2.0.1-kcg.1`）完全不含此模組，不會多發任何請求。

> 💡 若日後要發第二波換裝提醒（讓先前按過「不再提醒」的離線版再次顯示），只要把 `dismissKey` 改成 `"kcg-store-v2"` 即可。

---

## 二、過審後可直接貼用的換裝文案模板

### 1. GitHub Release 說明欄頂部公告模板

```markdown
> 🎉 **高雄版已正式上架 Chrome 線上應用程式商店！**
> 建議所有老師改裝商店版，日後會自動更新，不用再手動下載解壓縮：
> 👉 **[前往 Chrome 線上應用程式商店安裝](https://chromewebstore.google.com/detail/mficijjinoegmhfnllpgblgacbfcngij)**
>
> **離線版換裝商店版 3 步驟（保留所有範本與檔號）**：
> 1. 打開原本離線版的「⚙ 我的設定」→ 點「**⬇ 匯出設定檔**」先存好 `.json` 備份。
> 2. 到 `chrome://extensions` **移除舊的離線版**，再點上方連結安裝 Chrome 商店版。
> 3. 打開新裝好的商店版「⚙ 我的設定」→ 點「**⬆ 匯入設定檔**」選剛剛備份的 `.json` → 按「**💾 儲存並套用**」就完成了！
```

### 2. README.md 頂部安裝區塊模板

```markdown
## 🏪 立即安裝（推薦：Chrome 線上應用程式商店）

- 👉 **[前往 Chrome 線上應用程式商店安裝高雄版](https://chromewebstore.google.com/detail/mficijjinoegmhfnllpgblgacbfcngij)**（安裝後自動更新，免開開發人員模式）
- 原本使用 GitHub 離線版的老師，換裝只需 3 步驟：
  1. 先在原本離線版「⚙ 我的設定」按「**⬇ 匯出設定檔**」備份。
  2. 移除舊離線版，改裝 Chrome 商店版。
  3. 在商店版「⚙ 我的設定」按「**⬆ 匯入設定檔**」還原並儲存。
```

### 3. 線上練習場（`docs/simulator/index.html`）頂部提示條模板

```text
🎉 高雄版已上架 Chrome 線上應用程式商店！改裝商店版可自動更新（原本裝離線版的老師，請先「匯出設定備份 → 移除舊離線版並改裝商店版 → 再匯入設定還原」）。
```

### 4. 學校群組／外校老師通知訊息模板（LINE / Email）

```text
各位老師好～
「公文自動填入小幫手（高雄市學校公文系統）」已經上架 Chrome 線上應用程式商店囉！
改裝商店版之後會自動更新，不用再手動下載解壓縮、也不用開開發人員模式：
https://chromewebstore.google.com/detail/mficijjinoegmhfnllpgblgacbfcngij

原本有裝離線版的老師，換裝 3 步驟就能保留原本全部範本和檔號：
① 先在原本外掛「⚙ 我的設定」按「⬇ 匯出設定檔」備份
② 到 chrome://extensions 移除舊的離線版，再從上方連結安裝商店版
③ 打開商店版「⚙ 我的設定」按「⬆ 匯入設定檔」選剛剛的備份檔並按「💾 儲存並套用」即可！
```
