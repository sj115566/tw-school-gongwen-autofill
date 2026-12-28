/*
 * 高雄市第三代公文系統（dmedu.kcg.gov.tw）與 SWeb 校網（schoolmgn.kh.edu.tw）背景轉接模組
 * 透過 globalThis.GW_BG_ADAPTERS 掛載到 background.js，讓桃園版完全不需載入或執行任何高雄程式碼。
 *
 * 遵守專案四大安全原則：
 *   1. 純本機運行、零外部 AI
 *   2. 絕不碰自然人憑證 PIN 碼或任何密碼
 *   3. 保留人工確認關卡
 *   4. 最小權限原則（debugger 僅嚴格鎖定 dmedu.kcg.gov.tw/tdym/oa/ 並於 try/finally 立即解除）
 */
(function (root) {
  'use strict';

  // 自選存檔資料夾：存檔直接寫進老師選的資料夾，不經過 Chrome 下載視窗（kcg-savedir.js 掛上 GW_SAVE_DIR）
  if (typeof importScripts === 'function') {
    try { importScripts('kcg-savedir.js'); } catch (e) { /* 讀不到就照舊用 Chrome 下載 */ }
  }

  const SENDER_RE = /^https:\/\/(dmedu\.kcg\.gov\.tw|schoolmgn\.kh\.edu\.tw)\//i;
  const ODIS_RE = /^https:\/\/dmedu\.kcg\.gov\.tw\//i;
  const EDITOR_RE = /^https:\/\/dmedu\.kcg\.gov\.tw\/tdym\/oa\//i;
  const PORTAL_SSO_URL = 'https://portal.kh.edu.tw/redirect.php?func=kh:school';

  // 高雄市第三代公文編輯器（dmedu.kcg.gov.tw/tdym/oa/）的 SVG 畫布與 Sencha Touch 下拉需要真實使用者輸入事件；
  // 透過既有 debugger 權限送出單次點擊／輸入後立刻 detach，嚴格限定僅在高雄編輯器網址運作，絕不碰憑證 PIN 碼。
  const MAX_STEPS = 120;
  const MAX_CHARS = 2000;
  const MAX_CLICKS = 40;
  const abortTabs = new Set(); // 編輯器等太久時要求停手的分頁：下一步之前就停

  async function kcgTrustedInput(msg, sender) {
    const tabId = sender && sender.tab && sender.tab.id;
    const senderUrl = (sender && (sender.url || (sender.tab && sender.tab.url))) || '';
    // notStarted：一個鍵都還沒按，編輯器那邊才可以改用一般輸入
    if (!tabId || !EDITOR_RE.test(senderUrl)) {
      return { ok: false, error: '只能在高雄公文編輯器使用', notStarted: true };
    }
    const x = Number(msg && msg.x);
    const y = Number(msg && msg.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) return { ok: false, error: '元件位置不明', notStarted: true };
    // 超過上限（步數、總字數、階層點擊）：一個字都不打、明確回報失敗，不能截斷後回報成功
    if (msg && msg.action === 'type') {
      const steps = Array.isArray(msg.steps) ? msg.steps : null;
      const chars = steps ? steps.reduce((n, s) => n + (s && typeof s.t === 'string' ? s.t.length : 0), 0) : String(msg.text || '').length;
      const clicks = steps ? steps.filter((s) => s && s.k === 'click').length : 0;
      if ((steps && steps.length > MAX_STEPS) || chars > MAX_CHARS || clicks > MAX_CLICKS) {
        return { ok: false, error: '擬辦太長，超過自動輸入的上限，沒有輸入任何文字', fatal: true, notStarted: true };
      }
    }
    const target = { tabId };
    abortTabs.delete(tabId);
    try {
      await chrome.debugger.attach(target, '1.3');
    } catch (e) {
      return { ok: false, error: '無法使用模擬鍵盤：' + String((e && e.message) || e), notStarted: true };
    }
    try {
      const mouse = (type, extra) => chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent',
        Object.assign({ type, x, y, button: 'left', clickCount: 1 }, extra || {}));
      await mouse('mouseMoved', { button: 'none', clickCount: 0 });
      await mouse('mousePressed');
      await new Promise((r) => setTimeout(r, 50));
      await mouse('mouseReleased');
      if (msg.action === 'type') {
        await new Promise((r) => setTimeout(r, 150));
        if (msg.selectAll !== false) {
          await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
            type: 'rawKeyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2,
          });
          await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
            type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2,
          });
          await new Promise((r) => setTimeout(r, 50));
          await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
            type: 'rawKeyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8,
          });
          await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
            type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8,
          });
          await new Promise((r) => setTimeout(r, 50));
        }
        // 擬辦多行：依序執行白名單按鍵（全選、Backspace、Enter）、「增加階層／減少階層」點擊與文字輸入，總長與步數都有上限
        if (Array.isArray(msg.steps)) {
          const KEYS = {
            backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
            enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 },
          };
          for (const st of msg.steps) {
            if (abortTabs.has(tabId)) return { ok: false, error: '編輯器等太久，已停止輸入（內容可能只打了一部分）' };
            if (st && st.k === 'selectAll') {
              await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
              await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
            } else if (st && KEYS[st.k]) {
              const k = KEYS[st.k];
              // Enter 照真實鍵盤送 keyDown（帶 \r），與手動按 Enter 一樣產生新子項
              await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent',
                Object.assign(st.k === 'enter' ? { type: 'keyDown', text: '\r', unmodifiedText: '\r' } : { type: 'rawKeyDown' }, k));
              await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, k));
            } else if (st && st.k === 'click') {
              // 工具列「增加階層／減少階層」：座標由 kcg-editor.js 依白名單按鈕算好，這裡只點一下
              const cx = Number(st.x);
              const cy = Number(st.y);
              if (!Number.isFinite(cx) || !Number.isFinite(cy) || cx < 0 || cy < 0) return { ok: false, error: '「增加階層／減少階層」按鈕位置不明，已停止輸入' };
              const at = (type, extra) => chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent',
                Object.assign({ type, x: cx, y: cy, button: 'left', clickCount: 1 }, extra || {}));
              await at('mouseMoved', { button: 'none', clickCount: 0 });
              await at('mousePressed');
              await new Promise((r) => setTimeout(r, 50));
              await at('mouseReleased');
            } else if (st && typeof st.t === 'string' && st.t) {
              await chrome.debugger.sendCommand(target, 'Input.insertText', { text: st.t });
            } else {
              continue;
            }
            // 每一步讓編輯器有時間重繪（新增／移除子項會重建 SVG）
            await new Promise((r) => setTimeout(r, st && st.k ? 160 : 120));
          }
        } else if (msg.text) {
          await chrome.debugger.sendCommand(target, 'Input.insertText', { text: String(msg.text) });
          await new Promise((r) => setTimeout(r, 150));
        }
      } else {
        await new Promise((r) => setTimeout(r, 180));
      }
    } catch (e) {
      return { ok: false, error: '模擬輸入中途出錯：' + String((e && e.message) || e) };
    } finally {
      abortTabs.delete(tabId);
      try { await chrome.debugger.detach(target); } catch (e) { /* 已解除 */ }
    }
    return { ok: true };
  }

  root.GW_BG_ADAPTERS = root.GW_BG_ADAPTERS || [];
  root.GW_BG_ADAPTERS.push({
    id: 'kcg',
    detectCounty(sender) {
      const url = (sender && (sender.url || (sender.tab && sender.tab.url))) || '';
      return SENDER_RE.test(url) ? 'kcg' : '';
    },
    resolveHandoff(msg, sender) {
      const meta = (msg && msg.meta) || {};
      const url = (sender && (sender.url || (sender.tab && sender.tab.url))) || '';
      if (meta.source === 'kcg' || ODIS_RE.test(url)) {
        return { url: PORTAL_SSO_URL, appendHash: false };
      }
      return null;
    },
    onMessage(msg, sender) {
      if (msg && msg.type === 'GW_KCG_TRUSTED_INPUT') {
        return kcgTrustedInput(msg, sender);
      }
      if (msg && msg.type === 'GW_KCG_TRUSTED_ABORT') {
        const tabId = sender && sender.tab && sender.tab.id;
        const url = (sender && (sender.url || (sender.tab && sender.tab.url))) || '';
        if (tabId && EDITOR_RE.test(url)) abortTabs.add(tabId);
        return Promise.resolve({ ok: true });
      }
      return null;
    },
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
