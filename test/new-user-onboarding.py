"""驗證 5 項新手組長體驗優化：
1. 設定頁歡迎區釘選提示 + 儲存成功後出現「🚀 前往桃園市公文系統開工」按鈕
2. 公文系統清單頁頂部新手小導覽條顯示、點「我知道了」後關閉並記住
3. 完成度主動偵測示範會辦姓名並可跳轉 + 多組長（教學／生教／事務／輔導）一鍵套用範例
4. 校網抽屜拖拉框下方含「📤 送校網」效率小秘訣
5. 設定頁完成度新增第 4 項「貴校校網網址」檢查

用法：python test/new-user-onboarding.py
"""
import sys
from pathlib import Path
from playwright.sync_api import TimeoutError as PlaywrightTimeout, sync_playwright

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

ROOT = Path(__file__).resolve().parent.parent
results = []


def check(name, ok, extra=''):
    results.append((ok, f"{'通過' if ok else '失敗'}：{name}{('（' + extra + '）') if extra else ''}"))


def save_and_wait(page, expect='已儲存並套用'):
    """按儲存後等畫面說「存好了」再往下：設定分兩筆寫入，只等固定時間的話，存檔慢一點就會在第二筆寫入前重新整理。"""
    page.click('#save')
    try:
        page.wait_for_function("t => (document.querySelector('#msg').textContent || '').includes(t)", arg=expect, timeout=8000)
    except PlaywrightTimeout:
        pass  # 等不到就往下，讓後面的檢查印出實際內容


with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True)

    # 1. 設定頁新手體驗檢查
    page = browser.new_page(viewport={'width': 1360, 'height': 900})
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto((ROOT / 'extension' / 'options.html').resolve().as_uri())
    page.wait_for_timeout(500)
    page.evaluate("() => { const b = document.querySelector('#tut-skip'); if (b) b.click(); }")

    st1 = page.evaluate("""() => ({
      pinTip: !!document.querySelector('.pin-tip'),
      coWarnVisible: !document.querySelector('#co-warn-box').hidden,
      coWarnText: document.querySelector('#co-warn-text').textContent,
      urlCheckExists: !!document.querySelector('#check li[data-k="url"]'),
      urlCheckOk: document.querySelector('#check li[data-k="url"]').classList.contains('ok'),
      goOdisHidden: document.querySelector('#go-odis-after-save').hidden,
      presetCount: document.querySelectorAll('[data-role-preset]').length,
    })""")
    check('設定頁無 JS 錯誤', not errs, '；'.join(errs))
    check('歡迎區顯示釘選外掛小步驟', st1['pinTip'])
    check('右側完成度主動警示示範會辦姓名「人事主任（請改姓名）」', st1['coWarnVisible'] and '人事主任（請改姓名）' in st1['coWarnText'], st1['coWarnText'])
    check('完成度含第 4 項校網網址且尚未填寫時為未完成', st1['urlCheckExists'] and not st1['urlCheckOk'])
    check('提供 4 個他組組長一鍵範例按鈕', st1['presetCount'] == 4, str(st1['presetCount']))
    check('未儲存前不顯示前往公文系統開工鈕', st1['goOdisHidden'])

    # 套用教學組長範例 + 填檔號與校網 + 儲存
    page.click('[data-role-preset="teaching"]')
    page.fill('#create-url', 'https://www.ltes.tyc.edu.tw')
    page.fill('#cls-list .cls-row input', '019')
    save_and_wait(page)

    st2 = page.evaluate("""() => ({
      title: document.querySelector('#title').value,
      coWarnHidden: document.querySelector('#co-warn-box').hidden,
      urlCheckOk: document.querySelector('#check li[data-k="url"]').classList.contains('ok'),
      goOdisVisible: !document.querySelector('#go-odis-after-save').hidden,
    })""")
    check('一鍵套用教學組長範例並儲存後，校網完成度打勾、警示消除、顯示開工鈕',
          st2['title'] == '教學組長' and st2['coWarnHidden'] and st2['urlCheckOk'] and st2['goOdisVisible'], str(st2))
    page.close()

    # 2. 公文系統清單頁新手導覽條
    p2 = browser.new_page()
    errs2 = []
    p2.on('pageerror', lambda e: errs2.append(str(e)))
    p2.set_content('<table><tr><td>1150007509<a onclick="EDOCWinOpen(\'1\',\'2\')">主旨</a></td></tr></table>')
    p2.evaluate("""() => {
      window.__s = {};
      window.chrome = {
        storage: {
          local: {
            get: (k, cb) => cb && cb({}),
            set: (o) => Object.assign(window.__s, o),
          },
          onChanged: { addListener: () => {} },
        },
        runtime: { sendMessage: () => {} },
      };
    }""")
    p2.add_script_tag(content=(ROOT / 'extension' / 'odis.js').read_text(encoding='utf-8'))
    p2.wait_for_timeout(200)
    has_guide = p2.evaluate("() => !!document.querySelector('#gw-odis-guide')")
    check('初次進入公文清單頁顯示頂部新手小導覽條', not errs2 and has_guide, '；'.join(errs2))
    p2.click('#gw-odis-guide .gw-og-ok')
    dismissed = p2.evaluate("() => !document.querySelector('#gw-odis-guide') && window.__s.odisGuideDismissed === true")
    check('點「我知道了 ✕」收起清單導覽條並記住', dismissed)
    p2.close()

    # 3. 驗證 odis.js 更新完成後的慶祝提示條
    p3 = browser.new_page()
    errs3 = []
    p3.on('pageerror', lambda e: errs3.append(str(e)))
    p3.set_content('<table><tr><td>1150007509<a onclick="EDOCWinOpen(\'1\',\'2\')">主旨</a></td></tr></table>')
    p3.evaluate("""() => {
      window.__s = { odisGuideDismissed: true, justUpdatedBannerVer: { ver: '1.9.42', ts: Date.now() } };
      window.chrome = {
        storage: {
          local: {
            get: (k, cb) => {
              if (k === 'justUpdatedBannerVer') cb && cb({ justUpdatedBannerVer: window.__s.justUpdatedBannerVer });
              else cb && cb({ odisGuideDismissed: true });
            },
            set: (o) => Object.assign(window.__s, o),
            remove: (k, cb) => { delete window.__s[k]; cb && cb(); },
          },
          onChanged: { addListener: () => {} },
        },
        runtime: { sendMessage: () => {} },
      };
    }""")
    p3.add_script_tag(content=(ROOT / 'extension' / 'odis.js').read_text(encoding='utf-8'))
    p3.wait_for_timeout(200)
    upd_banner = p3.evaluate("() => { const el = document.querySelector('#gw-odis-updated'); return el ? el.textContent : ''; }")
    check('套用更新後開啟的公文系統分頁會顯示最新版歡迎條並清除旗標',
          not errs3 and 'v1.9.42' in upd_banner and 'justUpdatedBannerVer' not in p3.evaluate("() => window.__s"),
          upd_banner)
    p3.close()

    # 4. 驗證 background.js 含立即更新後自動開啟公文系統分頁邏輯
    bg_src = (ROOT / 'extension' / 'background.js').read_text(encoding='utf-8')
    check('background.js 設定更新旗標並在 update 重啟時自動開 odis.tycg.gov.tw 分頁',
          'justUpdatedFromOptions' in bg_src and "ODIS_URL = 'https://odis.tycg.gov.tw/'" in bg_src)

    # 5. 校網抽屜效率小秘訣與版本標示檢查
    panel_src = (ROOT / 'extension' / 'panel.js').read_text(encoding='utf-8')
    check('校網公告抽屜包含「📤 送校網」效率小秘訣提示與版本標示', 'pro-tip' in panel_src and '不用手動下載 PDF' in panel_src and 'verPill' in panel_src)

    # 6. 檔號設定視窗一鍵存入與未登入接續引導存在與行為檢查
    edms_main_src = (ROOT / 'extension' / 'edms-main.js').read_text(encoding='utf-8')
    edms_src = (ROOT / 'extension' / 'edms.js').read_text(encoding='utf-8')
    check('公文檔號設定視窗含一鍵存入我的設定按鈕與接收存檔邏輯', 'gw-grab-cls-bar' in edms_main_src and 'GW_GRAB_CLASS' in edms_src)

    # 7. 未登入校網暫存公文接續引導（school-news-fab.js）
    p_fab = browser.new_page()
    errs_fab = []
    p_fab.on('pageerror', lambda e: errs_fab.append(str(e)))
    p_fab.set_content('<div>請先登入校網</div>')
    p_fab.evaluate("""() => {
      window.chrome = {
        storage: {
          local: {
            get: () => Promise.resolve({ pendingHandoff: Date.now(), createUrl: 'https://www.example.tyc.edu.tw/modules/school/index.php?op=school_content_create&department_id=2&page_id=2&type=news' }),
            set: () => Promise.resolve(),
          },
        },
      };
    }""")
    p_fab.add_script_tag(content=(ROOT / 'extension' / 'school-news-fab.js').read_text(encoding='utf-8'))
    p_fab.wait_for_timeout(200)
    has_pending = p_fab.evaluate("() => { const h = document.querySelector('#gongwen-pending-banner'); return h ? h.shadowRoot.textContent : ''; }")
    check('未登入校網時若有暫存公文，顯示接續引導卡與帶入按鈕', not errs_fab and '剛剛送來的公文已幫您暫存' in has_pending and '帶入剛剛的公文' in has_pending, has_pending[:80])
    p_fab.close()

    # 8. odis.js 歸檔重整後保留成功橫幅、常駐設定鈕與版本號
    p4 = browser.new_page()
    p4.set_content('<table><tr><td>1150007509<a onclick="EDOCWinOpen(\'1\',\'2\')">主旨</a></td></tr></table><button>查 詢</button>')
    p4.evaluate("""() => {
      window.chrome = {
        storage: {
          local: {
            get: (k, cb) => {
              if (Array.isArray(k)) cb && cb({ lastSign: { docNo: '1150007509', ok: true, sent: true, msg: '✓ 已填好便簽並送出。', ts: Date.now() } });
              else cb && cb({ odisGuideDismissed: true });
            },
            set: () => {},
            remove: (k, cb) => cb && cb(),
          },
          onChanged: { addListener: () => {} },
        },
        runtime: { sendMessage: () => {}, getManifest: () => ({ version: '1.9.44' }) },
      };
    }""")
    p4.add_script_tag(content=(ROOT / 'extension' / 'odis.js').read_text(encoding='utf-8'))
    p4.wait_for_timeout(200)
    done_txt = p4.evaluate("() => { const el = document.querySelector('#gw-odis-done'); return el ? el.textContent : ''; }")
    ver_txt = p4.evaluate("() => { const el = document.querySelector('.gw-ver'); return el ? el.textContent : ''; }")
    has_opt_btn = p4.evaluate("() => !!document.querySelector('.gw-opt-btn')")
    check('公文清單頁重整後保留綠色成功確認橫幅、常駐設定鈕與版本號', '1150007509' in done_txt and ver_txt == 'v1.9.44' and has_opt_btn, f'{done_txt} | {ver_txt} | opt={has_opt_btn}')
    p4.close()

    # 9. 設定頁複製安裝步驟、範本複製、動態變數膠囊與跨分頁同步防覆蓋
    opts_html = (ROOT / 'extension' / 'options.html').read_text(encoding='utf-8')
    opts_js = (ROOT / 'extension' / 'options.js').read_text(encoding='utf-8')
    check('設定頁含一鍵複製校內同事安裝步驟按鈕與邏輯', 'id="copy-share"' in opts_html and 'copyShareGuide' in opts_js)
    check('設定頁含範本複製鈕、變數膠囊、案次號 placeholder 與外部變更自動同步',
          '📋 複製' in opts_js and '＋{活動}' in opts_js and '＋{時間}' in opts_js and '01 或 1' in opts_js and 'selfSaving' in opts_js)

    # 10. 校網抽屜「複製內文」按鈕與 edms.js 熟手模式降噪檢查
    check('校網抽屜含「📋 複製內文」按鈕', 'id="copyHtml"' in panel_src and 'ClipboardItem' in panel_src)
    check('編輯頁左下角按鈕含熟手模式降噪邏輯', 'applyCalmMode' in edms_src and '.fab.calm' in edms_src)

    browser.close()

print('\n'.join(msg for _, msg in results))
sys.exit(0 if all(ok for ok, _ in results) else 1)
