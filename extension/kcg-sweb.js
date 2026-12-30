/*
 * 高雄市學校網站（SWeb / schoolmgn.kh.edu.tw）公告後台轉接模組（kcg-sweb.js）
 * 透過 globalThis.GW_CMS_ADAPTER 掛載到共用的 panel.js，讓桃園 XOOPS 版完全不需載入或執行任何高雄 SWeb 程式碼。
 *
 * 遵守專案四大安全原則：
 *   1. 純本機運行、零外部 AI；僅使用 createElement + textContent，不將未跳脫資料寫入 innerHTML
 *   2. 絕不碰自然人憑證 PIN 碼或任何密碼
 *   3. 保留人工確認關卡：絕不自動點擊 SWeb 頁面的「確定（#b1）」
 *   4. 最小權限原則（僅在 schoolmgn.kh.edu.tw 網域執行）
 */
(function (root) {
  'use strict';
  if (!/(^|\.)schoolmgn\.kh\.edu\.tw$/i.test((typeof location !== 'undefined' && location.hostname) || '')) return;

  // 記錄目前使用縣市為高雄市（供共用設定頁動態顯示高雄 167 項檔號速查）
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      const p = chrome.storage.local.set({ gwCounty: 'kcg' });
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  } catch (e) { /* ignore */ }

  // SWeb 後台與前台沒有載入 Bootstrap 5（.list-unstyled / .ps-3），補上 inline style 避免出現雙重編號（1. 一、）
  function applySwebListStyles(html) {
    return String(html || '')
      .replace(/<(ol|ul)\s+class="list-unstyled ps-3">/gi, '<$1 class="list-unstyled ps-3" style="list-style: none; padding-left: 1.5em; margin: 0.2em 0 0.4em;">')
      .replace(/<(ol|ul)\s+class="list-unstyled">/gi, '<$1 class="list-unstyled" style="list-style: none; padding-left: 0; margin: 0.4em 0;">')
      .replace(/<p\s+class="mb-3">/gi, '<p class="mb-3" style="margin-bottom: 1em;">');
  }

  function showPendingPill(doc) {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
    chrome.storage.local.get('pendingHandoff', (r) => {
      if (!r || !r.pendingHandoff || doc.getElementById('gw-sweb-pending-pill')) return;
      const pill = doc.createElement('div');
      pill.id = 'gw-sweb-pending-pill';
      pill.setAttribute('role', 'status');
      pill.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483000;display:flex;align-items:center;gap:10px;' +
        'max-width:min(92vw,460px);padding:10px 14px;border-radius:10px;background:#2f6f3e;color:#fff;' +
        'font:14px/1.5 "Microsoft JhengHei",sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.28);';
      const txt = doc.createElement('span');
      txt.textContent = '📄 已有公文待填入校網！請點進「新增公告」畫面（如 訊息布告 → 新增），面板會自動跳出';
      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.textContent = '✕';
      closeBtn.setAttribute('aria-label', '關閉提示');
      closeBtn.style.cssText = 'border:0;background:rgba(255,255,255,.2);color:#fff;border-radius:6px;padding:2px 7px;cursor:pointer;font-size:14px;';
      closeBtn.addEventListener('click', () => pill.remove());
      pill.append(txt, closeBtn);
      (doc.body || doc.documentElement).appendChild(pill);
    });
  }

  root.GW_CMS_ADAPTER = {
    id: 'kcg-sweb',
    // 高雄版沒有附 Word 轉 PDF 元件：Word／Excel 附件不嘗試轉檔，改提示老師自己另存。
    // 要讓人填寫的（報名表、調查表）轉成 PDF 就不能填了，所以建議另存成開放格式 ODT／ODS；只給人看的才另存 PDF。
    officeHint: {
      row: '　↑ 校網無障礙提醒：Word／Excel 檔直接上傳會被校網跳窗提醒。要讓人填寫的（報名表、調查表）請另存成 ODT／ODS，只給人看的請另存成 PDF，再按下方按鈕換上去',
      summary: '是 Word／Excel 檔，高雄版不會自動轉檔：要讓人填寫的請另存成 ODT／ODS，只給人看的另存成 PDF，再按附件下方「🔄 改選已轉好的 PDF／ODT」換上去',
    },

    detectForm(doc) {
      const swebForm = doc.getElementById('doit');
      const isSwebAdd = !!(swebForm && doc.getElementById('Subject') &&
        (doc.getElementById('Content_parent') || doc.getElementById('Content_ifr') || doc.getElementById('attach_0')));
      if (!isSwebAdd) {
        showPendingPill(doc);
        return { skip: true };
      }
      return { form: swebForm, pageType: 'news' };
    },

    customizeUi(shadowRoot, ui) {
      const uidLabel = shadowRoot.querySelector('label[for="uid"]');
      if (uidLabel) uidLabel.style.display = 'none';
      if (ui && ui.uid) ui.uid.style.display = 'none';
      const tagLabel = shadowRoot.querySelector('label[for="tag"]');
      if (tagLabel) tagLabel.style.display = 'none';
      if (ui && ui.tag) ui.tag.style.display = 'none';

      const proTip = shadowRoot.querySelector('.pro-tip');
      if (proTip) {
        const doc = shadowRoot.ownerDocument || document;
        proTip.textContent = '';
        const b1 = doc.createElement('b');
        b1.textContent = '更快的做法：';
        const b2 = doc.createElement('b');
        b2.textContent = '📤 送校網';
        proTip.append(
          doc.createTextNode('💡 '),
          b1,
          doc.createTextNode('在高雄市公文系統點每列主旨下方的「'),
          b2,
          doc.createTextNode('」，進入 SWeb「訊息布告 → 新增」後，本文與附件會自動帶到這裡！')
        );
      }

      const titleHint = ui && ui.title && ui.title.nextElementSibling;
      if (titleHint && titleHint.classList.contains('hint')) {
        titleHint.textContent = '已自動去掉「檢送…」「…請查照」等公文用語，可自行修改（SWeb 標題上限 40 字）';
      }

      const fillHint = shadowRoot.querySelector('.actions + .hint');
      if (fillHint) {
        fillHint.textContent = '按下後只會「填好表單」，不會自動送出。請檢查畫面後，自己按頁面下方的「確定」。';
      }

      if (root.GW_KCG_STORE_NOTICE && typeof root.GW_KCG_STORE_NOTICE.mountInPanel === 'function') {
        root.GW_KCG_STORE_NOTICE.mountInPanel(shadowRoot, ui).catch(() => {});
      }
    },

    transformHtml: applySwebListStyles,

    getCurrentTitle(doc, form) {
      return ((doc.getElementById('Subject') || (form && form.title) || {}).value || '').trim();
    },

    async fillForm({ doc, form, title, disableValue, html, packedFiles, fillEditor, ui, toast, bumpManualPostStat, state }) {
      const subjectEl = doc.getElementById('Subject');
      const finalTitle = title.length > 40 ? title.slice(0, 40) : title;
      if (subjectEl) {
        subjectEl.value = finalTitle;
        subjectEl.dispatchEvent(new Event('input', { bubbles: true }));
        subjectEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const dm = String(disableValue || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (dm) {
        const valid1 = doc.getElementById('validDate1');
        const yEl = doc.getElementById('year');
        const mEl = doc.getElementById('month');
        const dEl = doc.getElementById('day');
        if (valid1) { valid1.checked = true; valid1.dispatchEvent(new Event('change', { bubbles: true })); }
        if (yEl) { yEl.value = dm[1]; yEl.dispatchEvent(new Event('change', { bubbles: true })); }
        if (mEl) { mEl.value = String(Number(dm[2])); mEl.dispatchEvent(new Event('change', { bubbles: true })); }
        if (dEl) { dEl.value = String(Number(dm[3])); dEl.dispatchEvent(new Event('change', { bubbles: true })); }
      }
      const slotCount = Math.min(packedFiles.length, 5);
      for (let i = 0; i < slotCount; i++) {
        const slot = doc.getElementById('attach_' + i);
        if (!slot) continue;
        const slotDt = new DataTransfer();
        slotDt.items.add(packedFiles[i]);
        slot.files = slotDt.files;
        slot.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await fillEditor(html, '');
      ui.drawer.classList.remove('open');
      if (state && !state.statCounted) {
        state.statCounted = true;
        bumpManualPostStat();
      }
      window.scrollTo({ top: Math.max(0, form.getBoundingClientRect().top + window.scrollY - 80), behavior: 'smooth' });
      toast(`已填好：標題${title.length > 40 ? '（已依 SWeb 上限截為 40 字）' : ''}、內文、${slotCount} 個附檔${packedFiles.length > 5 ? '（注意：SWeb 最多 5 個附件，第 6 個起請手動補傳）' : ''}、有效期限。\n請檢查一下，沒問題就按下方「確定」。`);
    },

    autoHandoff({ takeHandoff, hasChromeStorage }) {
      if (!hasChromeStorage) return;
      chrome.storage.local.get('pendingHandoff', (r) => {
        if (r && r.pendingHandoff) takeHandoff();
      });
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
