/*
 * 「⚙ 我的設定」高雄版專用：
 *   1. 頂部區塊導覽列（點一下平滑捲到該區，窄視窗自動換行）
 *   2. 自選存檔資料夾（Chrome 內建資料夾選擇器，存檔直接寫進去、不跳 Chrome 存檔視窗）
 *      附 Chrome 權限視窗示意圖：引導老師選「每次造訪時允許」（選「這次允許」的話，關掉設定頁分頁就失效）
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
.kcg-sd-tip { border-left: 4px solid var(--brown); background: var(--brown-soft); border-radius: 8px; padding: 8px 12px; margin: 0; font-size: var(--fs-sm); line-height: 1.7; }
.kcg-sd-tip b { color: var(--ink); }
.kcg-pd-det { border: 1px solid var(--line); border-radius: 10px; background: var(--surface-2); padding: 0; }
.kcg-pd-det > summary { cursor: pointer; padding: 10px 12px; font-size: var(--fs-sm); font-weight: 700; min-height: 44px; display: flex; align-items: center; gap: 6px; list-style-position: inside; }
.kcg-pd-det > summary:focus-visible { outline: 3px solid var(--green); outline-offset: 2px; border-radius: 10px; }
.kcg-pd-body { display: grid; gap: 10px; padding: 0 12px 12px; justify-items: center; }
.kcg-pd-cap { margin: 0; font-size: var(--fs-sm); line-height: 1.7; justify-self: stretch; }
/* 照 Chrome 深色權限視窗畫的示意圖：固定深色，不跟著設定頁主題變 */
.kcg-pd { width: 100%; max-width: 380px; margin: 0; font-family: "Segoe UI", "Microsoft JhengHei", "Noto Sans TC", system-ui, sans-serif; }
.kcg-pd-url { display: flex; align-items: center; gap: 6px; background: #35363a; color: #bdc1c6; font-size: 12px; border-radius: 12px 12px 0 0; padding: 6px 12px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.kcg-pd-url i { display: inline-block; width: 10px; height: 10px; border-radius: 50%; background: #8ab4f8; flex: none; }
.kcg-pd-url span { overflow: hidden; text-overflow: ellipsis; }
.kcg-pd-win { position: relative; background: #292a2d; color: #e8eaed; border: 1px solid #5f6368; border-radius: 0 0 14px 14px; padding: 18px 18px 16px; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35); text-align: left; }
.kcg-pd-x { position: absolute; top: 10px; right: 12px; color: #9aa0a6; font-size: 18px; line-height: 1; }
.kcg-pd-t { margin: 0 22px 10px 0; font-size: 15px; font-weight: 600; line-height: 1.5; color: #e8eaed; overflow-wrap: anywhere; }
.kcg-pd-s { margin: 0 0 8px; font-size: 13px; color: #bdc1c6; line-height: 1.5; }
.kcg-pd-folder { display: flex; align-items: center; gap: 10px; background: #202124; border: 1px solid #3c4043; border-radius: 10px; padding: 10px 12px; margin-bottom: 16px; font-size: 14px; color: #e8eaed; }
.kcg-pd-folder svg { flex: none; width: 20px; height: 20px; }
.kcg-pd-btns { display: grid; gap: 14px; }
.kcg-pd-btn { position: relative; display: block; text-align: center; background: #0b3a7a; color: #ffffff; border-radius: 999px; padding: 9px 12px; font-size: 14px; font-weight: 600; line-height: 1.4; }
.kcg-pd-btn small { display: block; font-size: 11.5px; font-weight: 400; color: #c6d4ea; }
.kcg-pd-btn.dim { background: #23364f; color: #d5dbe3; }
.kcg-pd-btn.pick { background: #1a56b0; outline: 3px solid #fbbc04; outline-offset: 3px; box-shadow: 0 0 0 7px rgba(251, 188, 4, 0.22); }
.kcg-pd-badge { position: absolute; top: -13px; right: 10px; background: #fbbc04; color: #202124; font-size: 12px; font-weight: 800; font-style: normal; line-height: 1; padding: 4px 9px; border-radius: 999px; white-space: nowrap; box-shadow: 0 2px 6px rgba(0, 0, 0, 0.4); }
@media (max-width: 420px) { .kcg-pd-win { padding: 16px 12px 14px; } .kcg-pd-t { font-size: 14px; } }
`;
  document.head.append(h('style', { id: 'kcg-options-style', text: css }));

  // Chrome 權限視窗示意圖（照 Chrome 深色彈出視窗畫的，資料夾名稱用虛構範例「我的公文」）
  function buildPermDemo() {
    const NAME = '公文自動填入小幫手（高雄市學校公文系統）';
    const SVGNS = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(SVGNS, 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVGNS, 'path');
    path.setAttribute('d', 'M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4.2l2 2.2H19a1.5 1.5 0 0 1 1.5 1.5v8.8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z');
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', '#bdc1c6');
    path.setAttribute('stroke-width', '1.6');
    path.setAttribute('stroke-linejoin', 'round');
    icon.append(path);
    const win = h('figure', { class: 'kcg-pd', role: 'img', 'aria-label': `Chrome 權限視窗示意圖：「${NAME}」要求查看和編輯「我的公文」資料夾，三個按鈕由上到下是「這次允許」「每次造訪時允許」「不允許」，請按中間的「每次造訪時允許」。` }, [
      h('div', { class: 'kcg-pd-url', 'aria-hidden': 'true' }, [h('i'), h('span', { text: NAME })]),
      h('div', { class: 'kcg-pd-win', 'aria-hidden': 'true' }, [
        h('span', { class: 'kcg-pd-x', text: '×' }),
        h('p', { class: 'kcg-pd-t', text: `「${NAME}」要求下列權限` }),
        h('p', { class: 'kcg-pd-s', text: '查看和編輯上次造訪這個網站時的檔案：' }),
        h('div', { class: 'kcg-pd-folder' }, [icon, h('span', { text: '我的公文' })]),
        h('div', { class: 'kcg-pd-btns' }, [
          h('span', { class: 'kcg-pd-btn dim' }, ['這次允許', h('small', { text: '關掉設定頁分頁就會失效' })]),
          h('span', { class: 'kcg-pd-btn pick' }, ['每次造訪時允許', h('em', { class: 'kcg-pd-badge', text: '👇 請按這顆！' })]),
          h('span', { class: 'kcg-pd-btn', text: '不允許' }),
        ]),
      ]),
    ]);
    return h('details', { class: 'kcg-pd-det', id: 'kcg-sd-demo' }, [
      h('summary', { text: '👀 Chrome 跳出的權限視窗長這樣：請按「每次造訪時允許」（點這裡打開／收起示意圖）' }),
      h('div', { class: 'kcg-pd-body' }, [
        win,
        h('p', { class: 'kcg-pd-cap hint', text: '示意圖：資料夾名稱「我的公文」只是範例，實際會顯示您選的資料夾。按「這次允許」只在這個分頁開著時有效；按「不允許」存檔會改走 Chrome 一般下載。' }),
      ]),
    ]);
  }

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
    const permDemo = buildPermDemo();
    box = h('div', { class: 'opt-box', id: 'kcg-savedir-box' }, [
      h('b', { text: '💾 存檔資料夾（自選資料夾就不會跳存檔視窗）' }),
      h('p', { class: 'hint', text: '可以選電腦上任何一個資料夾（例如「文件」裡自己建的資料夾，名稱不限）。之後按「📥 存檔」，檔案會直接放進「所選資料夾／年月／資料夾名稱／」，不經過 Chrome 下載，就算 Chrome 開著「下載前先詢問每個檔案的儲存位置」也不會逐檔跳視窗，也不會改到您的 Chrome 下載設定。同名檔案會自動加 (2)、(3)，不會蓋掉原本的檔案。' }),
      state,
      h('div', { class: 'row-act' }, [pickBtn, regrantBtn, clearBtn]),
      msg,
      h('p', { class: 'kcg-sd-tip', id: 'kcg-sd-tip' }, [
        '⚠ 重要：Chrome 跳出權限視窗時，請按中間那顆「', h('b', { text: '每次造訪時允許' }), '」。',
        '如果按的是「這次允許」，只要關掉這個「⚙ 我的設定」分頁，權限就會失效，回公文系統按「📥 存檔」又會跳出一般下載的儲存畫面（按「儲存設定」也留不住）。',
        '狀態變成「需要重新允許」時，按「🔓 重新允許」，在視窗裡選「每次造訪時允許」，之後就不用再按。',
        '想確認有沒有設好：關掉這頁再打開「⚙ 我的設定」，仍顯示「✅ 已授權」就對了。還沒允許前，存檔會自動改走 Chrome 一般下載，不會漏存。',
      ]),
      permDemo,
    ]);
    anchorBox.after(box);

    let demoAutoOpened = false;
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
      // 還沒授權好的老師，示意圖預設打開；已授權就收起來，不佔版面（只在第一次讀到狀態時決定，之後尊重老師自己的開合）
      if (!demoAutoOpened) { demoAutoOpened = true; permDemo.open = st.perm !== 'granted'; }
      regrantBtn.hidden = !(st.name && st.perm !== 'granted');
      if (!st.name) {
        state.className = 'kcg-sd-state';
        state.textContent = '尚未設定：存檔會用 Chrome 一般下載（存到「下載／公文／年月／…」）。若 Chrome 開著「下載前先詢問每個檔案的儲存位置」，每個檔案都會跳出存檔視窗；選一個存檔資料夾就不會跳。';
      } else if (st.perm === 'granted') {
        state.className = 'kcg-sd-state ok';
        state.textContent = `✅ 已授權：存檔會直接放進「${st.name}」／年月／資料夾名稱／，不會跳存檔視窗。`;
      } else {
        state.className = 'kcg-sd-state warn';
        state.textContent = `⚠ 需要重新允許：「${st.name}」目前還沒允許寫入（多半是上次選了「這次允許」，關掉設定頁分頁後就失效了）。請按「🔓 重新允許」，在跳出的視窗選「每次造訪時允許」。允許前存檔會先改用 Chrome 一般下載。`;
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
        setMsg(`✓ 已設定存檔資料夾「${dir.name}」，之後按「📥 存檔」會直接存進去。如果剛才跳出的視窗按的是「這次允許」，關掉這頁後會失效，請再打開「⚙ 我的設定」確認，需要時按「🔓 重新允許」選「每次造訪時允許」。`, 'ok');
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
        setMsg(perm === 'granted' ? `✓ 已重新允許「${dir.name}」，存檔會直接存進去（剛才選的是「每次造訪時允許」，之後就不用再按）。` : '⚠ 還沒允許，存檔會先用 Chrome 一般下載。', perm === 'granted' ? 'ok' : 'err');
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

  // ---------- 3. 備份／還原區塊補上離線版換裝 Chrome 商店版 3 步提示 ----------
  const exportRow = $('#export') && $('#export').closest('.row-act');
  if (exportRow && !$('#kcg-store-migrate-hint')) {
    exportRow.after(h('p', {
      class: 'hint',
      id: 'kcg-store-migrate-hint',
      style: 'margin:6px 0 10px',
      text: '💡 若要從離線版換裝 Chrome 商店版：① 先匯出設定備份 → ② 移除舊離線版、改裝商店版 → ③ 再匯入設定還原。',
    }));
  }
})();
