/*
 * 「⚙ 我的設定」高雄版專用：
 *   1. 頂部區塊導覽列（點一下平滑捲到該區，窄視窗自動換行）
 *   2. 自選存檔資料夾（Chrome 內建資料夾選擇器，存檔直接寫進去、不跳 Chrome 存檔視窗）
 * 只在高雄版（GW_EDITION.county === 'kcg'）啟用；桃園版打包時整個檔案與 <script> 都會拿掉。
 * 不用原生 alert／confirm，所有提示都顯示在頁面上（aria-live）。
 */
(function () {
  'use strict';

  const ED = globalThis.GW_EDITION || {};
  if (ED.county !== 'kcg') return;
  const SD = globalThis.GW_SAVE_DIR;
  const $ = (s) => document.querySelector(s);
  const reduceMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function h(tag, attrs, kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of [].concat(kids || [])) if (c != null) e.append(c);
    return e;
  }

  const css = `
.kcg-nav { position: sticky; top: 0; z-index: 9; background: var(--surface); border-bottom: 1px solid var(--line); box-shadow: 0 4px 12px rgba(10, 20, 15, 0.08); }
.kcg-nav .wrap { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: center; padding-block: 8px; }
.kcg-nav .nav-lbl { font-size: var(--fs-xs); color: var(--ink-2); font-weight: 700; margin-right: 2px; }
.kcg-nav a { display: inline-flex; align-items: center; min-height: 36px; padding: 4px 12px; border-radius: 999px; border: 1px solid var(--line); background: var(--surface-2); color: var(--ink); font-size: var(--fs-xs); text-decoration: none; white-space: nowrap; }
.kcg-nav a:hover, .kcg-nav a:focus-visible { border-color: var(--green); color: var(--green); }
.kcg-nav a[aria-current="true"] { background: var(--green-soft); border-color: var(--green); color: var(--green); font-weight: 700; }
@media (max-width: 600px) { .kcg-nav { position: static; } .kcg-nav .wrap { gap: 6px; } .kcg-nav .nav-lbl { width: 100%; } .kcg-nav a { white-space: normal; } }
.kcg-sd-state { border-radius: 10px; padding: 8px 12px; font-size: var(--fs-sm); border: 1px solid var(--line); background: var(--surface-2); overflow-wrap: anywhere; }
.kcg-sd-state.ok { background: var(--green-soft); border-color: var(--green); }
.kcg-sd-state.warn { background: var(--brown-soft); border-color: var(--brown); }
.kcg-sd-msg { margin: 0; font-size: var(--fs-sm); min-height: 1.2em; }
.kcg-sd-msg.ok { color: var(--green); font-weight: 700; }
.kcg-sd-msg.err { color: var(--red); font-weight: 700; }
`;
  document.head.append(h('style', { id: 'kcg-options-style', text: css }));

  // ---------- 2. 自選存檔資料夾 ----------
  const supported = typeof window.showDirectoryPicker === 'function' && !!SD;
  const anchorBox = $('#save-folder-format') && $('#save-folder-format').closest('.opt-box');
  let box = null;
  if (anchorBox) {
    const state = h('div', { class: 'kcg-sd-state', id: 'kcg-sd-state', role: 'status', 'aria-live': 'polite', text: '讀取中…' });
    const pickBtn = h('button', { type: 'button', class: 'btn sm pri', id: 'kcg-sd-pick', text: '📁 選擇存檔資料夾' });
    const regrantBtn = h('button', { type: 'button', class: 'btn sm', id: 'kcg-sd-regrant', text: '🔓 重新允許', hidden: true });
    const clearBtn = h('button', { type: 'button', class: 'btn sm ghost', id: 'kcg-sd-clear', text: '↺ 清除（改回 Chrome 一般下載）', hidden: true });
    const msg = h('p', { class: 'kcg-sd-msg', id: 'kcg-sd-msg', role: 'status', 'aria-live': 'polite' });
    box = h('div', { class: 'opt-box', id: 'kcg-savedir-box' }, [
      h('b', { text: '💾 存檔資料夾（自選資料夾就不會跳存檔視窗）' }),
      h('p', { class: 'hint', text: '可以選電腦上任何一個資料夾（例如「文件」裡自己建的資料夾，名稱不限）。之後按「📥 存檔」，檔案會直接放進「所選資料夾／年月／資料夾名稱／」，不經過 Chrome 下載，就算 Chrome 開著「下載前先詢問每個檔案的儲存位置」也不會逐檔跳視窗，也不會改到您的 Chrome 下載設定。同名檔案會自動加 (2)、(3)，不會蓋掉原本的檔案。' }),
      state,
      h('div', { class: 'row-act' }, [pickBtn, regrantBtn, clearBtn]),
      msg,
      h('p', { class: 'hint', id: 'kcg-sd-tip', text: '小提醒：Chrome 整個關掉再打開後，可能要回來這裡按一次「🔓 重新允許」；允許時如果看到「每次造訪都允許」，選它之後就不用再按。還沒允許前，存檔會自動改走 Chrome 一般下載，不會漏存。' }),
    ]);
    anchorBox.after(box);

    const setMsg = (t, cls) => { msg.textContent = t || ''; msg.className = 'kcg-sd-msg' + (cls ? ' ' + cls : ''); };

    async function refresh() {
      if (!supported) {
        state.className = 'kcg-sd-state warn';
        state.textContent = '這個瀏覽器不支援自選存檔資料夾，存檔會用 Chrome 一般下載。';
        pickBtn.disabled = true;
        return;
      }
      let st;
      try { st = await SD.status(); } catch (e) { st = { perm: 'unset', name: '' }; }
      pickBtn.textContent = st.name ? '📁 變更資料夾' : '📁 選擇存檔資料夾';
      clearBtn.hidden = !st.name;
      regrantBtn.hidden = !(st.name && st.perm !== 'granted');
      if (!st.name) {
        state.className = 'kcg-sd-state';
        state.textContent = '尚未設定：存檔會用 Chrome 一般下載（存到「下載／公文／年月／…」）。若 Chrome 開著「下載前先詢問每個檔案的儲存位置」，每個檔案都會跳出存檔視窗；選一個存檔資料夾就不會跳。';
      } else if (st.perm === 'granted') {
        state.className = 'kcg-sd-state ok';
        state.textContent = `✅ 已授權：存檔會直接放進「${st.name}」／年月／資料夾名稱／，不會跳存檔視窗。`;
      } else {
        state.className = 'kcg-sd-state warn';
        state.textContent = `⚠ 需要重新允許：「${st.name}」目前還沒允許寫入（Chrome 重開後常見），請按「🔓 重新允許」。允許前存檔會先改用 Chrome 一般下載。`;
      }
    }

    pickBtn.addEventListener('click', async () => {
      setMsg('');
      let dir;
      try {
        dir = await window.showDirectoryPicker({ id: 'gw-savedir', mode: 'readwrite', startIn: 'documents' });
      } catch (e) {
        if (e && e.name === 'AbortError') { setMsg('已取消，設定沒有改變。'); return; }
        setMsg('⚠ 無法使用這個資料夾：' + ((e && e.message) || e) + '（系統資料夾或整個「下載」「桌面」根目錄 Chrome 可能不允許，請在裡面另建一個資料夾再選）', 'err');
        return;
      }
      try {
        let perm = await SD.permissionOf(dir);
        if (perm !== 'granted' && dir.requestPermission) perm = await dir.requestPermission({ mode: 'readwrite' });
        if (perm !== 'granted') { setMsg('⚠ 沒有允許寫入這個資料夾，設定沒有改變。', 'err'); return; }
        await SD.setHandle(dir);
        setMsg(`✓ 已設定存檔資料夾「${dir.name}」，之後按「📥 存檔」會直接存進去。`, 'ok');
      } catch (e) {
        setMsg('⚠ 設定失敗：' + ((e && e.message) || e), 'err');
      }
      refresh();
    });

    regrantBtn.addEventListener('click', async () => {
      setMsg('');
      try {
        const dir = await SD.getHandle();
        if (!dir) { refresh(); return; }
        const perm = await dir.requestPermission({ mode: 'readwrite' });
        setMsg(perm === 'granted' ? `✓ 已重新允許「${dir.name}」，存檔會直接存進去。` : '⚠ 還沒允許，存檔會先用 Chrome 一般下載。', perm === 'granted' ? 'ok' : 'err');
      } catch (e) {
        setMsg('⚠ 重新允許失敗：' + ((e && e.message) || e) + '（資料夾可能被移動或刪除，請按「📁 變更資料夾」重新選）', 'err');
      }
      refresh();
    });

    clearBtn.addEventListener('click', async () => {
      try {
        await SD.clearHandle();
        setMsg('✓ 已改回 Chrome 一般下載（原本資料夾裡的檔案都還在，沒有刪除）。', 'ok');
      } catch (e) {
        setMsg('⚠ 清除失敗：' + ((e && e.message) || e), 'err');
      }
      refresh();
    });

    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    refresh();
  }

  // ---------- 1. 頂部區塊導覽列 ----------
  const header = $('header.top');
  if (!header) return;
  const ITEMS = [
    ['#sec-me', '👤 基本設定'],
    ['#kcg-savedir-box', '💾 存檔資料夾'],
    ['#sec-cls', '🗂 檔號'],
    ['#sec-tpl', '📝 擬辦範本'],
    ['#sec-rv', '✍ 會辦／核稿'],
    ['#sec-io', '📦 範例與備份'],
    ['#sec-feedback', '💬 回饋'],
  ];
  const nav = h('nav', { class: 'kcg-nav', id: 'kcg-nav', 'aria-label': '設定頁區塊導覽' });
  const wrap = h('div', { class: 'wrap' }, [h('span', { class: 'nav-lbl', text: '跳到：' })]);
  nav.append(wrap);
  header.after(nav);

  function jump(target, link) {
    // 窄視窗導覽列不固定在頂端（換行後太高），捲動時就不用扣掉它的高度
    const navH = getComputedStyle(nav).position === 'sticky' ? (nav.getBoundingClientRect().height || 0) : 0;
    const y = target.getBoundingClientRect().top + window.scrollY - navH - 12;
    window.scrollTo({ top: Math.max(0, y), behavior: reduceMotion() ? 'auto' : 'smooth' });
    wrap.querySelectorAll('a').forEach((a) => a.removeAttribute('aria-current'));
    if (link) link.setAttribute('aria-current', 'true');
    // 鍵盤使用者：焦點移到該區，不再捲動一次
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    try { target.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  function build() {
    wrap.querySelectorAll('a').forEach((a) => a.remove());
    for (const [sel, label] of ITEMS) {
      const t = $(sel);
      if (!t || t.hidden || t.closest('[hidden]') || getComputedStyle(t).display === 'none') continue;
      const a = h('a', { href: sel, 'data-target': sel, text: label });
      a.addEventListener('click', (e) => { e.preventDefault(); jump(t, a); });
      wrap.append(a);
    }
  }
  build();
  // 設定頁載入後會依縣市目錄隱藏部分區塊，稍後再整理一次
  setTimeout(build, 800);
})();
