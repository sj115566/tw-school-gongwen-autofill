"""驗證 edms.js 左下角簽辦模式 vs 決行歸檔模式的分流高亮按鈕與引導氣泡 UI/UX 互動。

用法：python test/edms-fab-guide.py [--shot <簽辦圖>] [--shot-archive <歸檔圖>]
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

ROOT = Path(__file__).resolve().parent.parent
EDMS_JS = (ROOT / 'extension' / 'edms.js').read_text(encoding='utf-8')


def arg_path(flag):
    if flag in sys.argv:
        i = sys.argv.index(flag)
        if i + 1 < len(sys.argv):
            return Path(sys.argv[i + 1])
    return None


shot_sign = arg_path('--shot')
shot_archive = arg_path('--shot-archive')

results = []


def check(name, ok, extra=''):
    results.append((ok, f"{'通過' if ok else '失敗'}：{name}{('（' + extra + '）') if extra else ''}"))


def mock_html(archive_mode=False):
    top_menu = '<div class="topbar"><span>文號 1150007509</span><a class="menu-item">傳送歸檔</a></div>' if archive_mode else '<div class="topbar"><span>文號 1150007509</span><a class="menu-item">簽稿</a></div>'
    return f"""<!doctype html>
<html lang="zh-Hant">
<head><meta charset="utf-8"><title>公文製作模擬頁</title>
<style>
  body {{ margin: 0; background: #e5e5e5; font-family: "Microsoft JhengHei", sans-serif; }}
  .topbar {{ height: 34px; background: #f8fafc; border-bottom: 1px solid #cbd5e1; padding: 6px 16px; display: flex; gap: 16px; align-items: center; }}
  .sidebar {{ position: fixed; left: 0; top: 34px; bottom: 0; width: 44px; background: #dbeafe; border-right: 1px solid #93c5fd; }}
  .paper {{ width: 680px; height: 700px; margin: 18px auto; background: #fff; box-shadow: 0 2px 8px rgba(0,0,0,.1); padding: 36px; box-sizing: border-box; }}
</style>
</head>
<body>
  {top_menu}
  <div class="sidebar"></div>
  <div class="paper">
    <h2 style="text-align:center;">桃園市政府教育局 函</h2>
    <p>受文者：桃園市龍潭區石門國民小學</p>
    <p>主旨：有關本市「115學年度數位學習種子學校」研習一案，請查照。</p>
  </div>
</body>
</html>"""


def run_case(browser, configured=True, dismissed=False, archive_mode=False, archive_dismissed=False, capture=None):
    page = browser.new_page(viewport={'width': 1100, 'height': 720})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_content(mock_html(archive_mode=archive_mode))
    page.evaluate("""({ configured, dismissed, archiveDismissed }) => {
      window.__store = {
        edmsGuideDismissed: dismissed,
        edmsFabUsedCount: 0,
        edmsArchiveGuideDismissed: archiveDismissed,
        edmsArchiveUsedCount: 0,
        signAutoSend: true,
      };
      window.__posted = [];
      window.addEventListener('message', (ev) => {
        if (ev.data && ev.data.type === 'GW_ARCHIVE') window.__posted.push(ev.data);
      });
      window.chrome = {
        storage: {
          local: {
            get: () => Promise.resolve({ ...window.__store }),
            set: (obj) => { Object.assign(window.__store, obj); return Promise.resolve(); },
            remove: (k) => { delete window.__store[k]; return Promise.resolve(); },
          },
          onChanged: { addListener: () => {} },
        },
        runtime: { sendMessage: () => Promise.resolve({}) },
      };
      globalThis.GW_CONFIGURED = configured;
      globalThis.GW_FILE_CLASSES = [{ cls: '0101', name: '一般事務', caseNo: '01' }];
      globalThis.GW_SIGN_TEMPLATES = [
        { label: '陳閱後存查', text: '擬陳閱後存查。', level: '第三層決行' },
        { label: '轉知公告後存查', text: '擬轉知公告後存查。', level: '第三層決行' },
      ];
      globalThis.GW_CONFIG_READY = Promise.resolve();
    }""", {'configured': configured, 'dismissed': dismissed, 'archiveDismissed': archive_dismissed})
    page.add_script_tag(content=EDMS_JS)
    page.wait_for_timeout(550)
    if capture:
        capture.parent.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(capture), clip={'x': 0, 'y': 360, 'width': 520, 'height': 360})
    return page, errors


with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True)

    # 案例 1：主辦公文（簽辦模式）
    page, errs = run_case(browser, configured=True, dismissed=False, archive_mode=False, capture=shot_sign)
    check('簽辦模式無 JS 錯誤', not errs, '；'.join(errs))
    st = page.evaluate("""() => {
      const sh = document.querySelector('#gw-sign-host').shadowRoot;
      return {
        signHidden: sh.querySelector('.mode-sign').hidden,
        archiveHidden: sh.querySelector('.mode-archive').hidden,
        fabText: sh.querySelector('.fab-sign').textContent.replace(/\\s+/g, ' ').trim(),
        badgeText: sh.querySelector('.fab-sign .fab-badge').textContent.trim(),
        guideShown: sh.querySelector('.guide-sign').classList.contains('show'),
        archiveGuideShown: sh.querySelector('.guide-archive').classList.contains('show'),
      };
    }""")
    check('主辦公文只顯示簽辦按鈕、隱藏歸檔按鈕', not st['signHidden'] and st['archiveHidden'], str(st))
    check('主辦公文自動顯示簽辦引導氣泡（不顯示歸檔氣泡）', st['guideShown'] and not st['archiveGuideShown'])

    # 點「立即打開範本 →」應展開面板並記住已關閉簽辦引導
    page.evaluate("() => document.querySelector('#gw-sign-host').shadowRoot.querySelector('.guide-sign .guide-open').click()")
    page.wait_for_timeout(120)
    st2 = page.evaluate("""() => {
      const sh = document.querySelector('#gw-sign-host').shadowRoot;
      return {
        guideShown: sh.querySelector('.guide-sign').classList.contains('show'),
        panelOpen: sh.querySelector('.panel').classList.contains('open'),
        dismissed: window.__store.edmsGuideDismissed,
      };
    }""")
    check('點「立即打開範本」展開面板並記住已關閉引導', st2['panelOpen'] and not st2['guideShown'] and st2['dismissed'] is True, str(st2))

    # Esc / ✕ / 點外面皆可關閉
    page.keyboard.press('Escape')
    page.wait_for_timeout(80)
    check('按 Escape 可關閉面板', page.evaluate("() => !document.querySelector('#gw-sign-host').shadowRoot.querySelector('.panel').classList.contains('open')"))

    # 模擬收到 GW_SIGN_DONE (306 未立案失敗) 時應顯示白話解決引導與快速修改設定按鈕
    page.evaluate("() => window.postMessage({ type: 'GW_SIGN_DONE', ok: false, steps: ['便簽','檔號','決行層級','內容'], msg: '公文系統說「儲存失敗! 分類號未立案 狀態碼：306」', fix: { field: 'cls', msg: '改檔號' } }, '*')")
    page.wait_for_timeout(120)
    toast_st = page.evaluate("""() => {
      const sh = document.querySelector('#gw-sign-host').shadowRoot;
      return {
        shown: sh.querySelector('.toast').classList.contains('show'),
        err: sh.querySelector('.toast').classList.contains('err'),
        msg: sh.querySelector('.toast-msg').textContent,
        btns: [...sh.querySelectorAll('.toast-btn')].map((b) => b.textContent.trim()),
      };
    }""")
    check('簽辦失敗跳出不遮工具列的引導卡片＋救援按鈕',
          toast_st['shown'] and toast_st['err'] and '👉 怎麼解決' in toast_st['msg'] and '⚙ 修改我的檔號／範本' in toast_st['btns'],
          str(toast_st))
    page.evaluate("() => document.querySelector('#gw-sign-host').shadowRoot.querySelector('.toast-x').click()")
    check('點救援卡片 ✕ 可關閉提示', page.evaluate("() => !document.querySelector('#gw-sign-host').shadowRoot.querySelector('.toast').classList.contains('show')"))

    # 模擬垂直／水平分割切換或 ASP.NET 局部重繪移除 #gw-sign-host 時，按鈕會自動常駐補回
    page.evaluate("() => { const h = document.getElementById('gw-sign-host'); if (h) h.remove(); }")
    page.wait_for_timeout(260)
    check('版面切換若誤刪外掛容器會自動補回常駐', page.evaluate("() => !!document.getElementById('gw-sign-host')"))

    # 模擬同視窗動態切換成決行公文（出現「傳送歸檔」選單）
    page.evaluate("""() => {
      const a = document.createElement('a');
      a.textContent = '傳送歸檔';
      document.querySelector('.topbar').appendChild(a);
    }""")
    page.wait_for_timeout(300)
    dyn = page.evaluate("""() => {
      const sh = document.querySelector('#gw-sign-host').shadowRoot;
      return {
        signHidden: sh.querySelector('.mode-sign').hidden,
        archiveHidden: sh.querySelector('.mode-archive').hidden,
        archiveGuideShown: sh.querySelector('.guide-archive').classList.contains('show'),
      };
    }""")
    check('動態出現「傳送歸檔」時自動切為一鍵歸檔按鈕並隱藏簽辦按鈕', dyn['signHidden'] and not dyn['archiveHidden'] and dyn['archiveGuideShown'], str(dyn))
    page.close()

    # 案例 2：直接進入決行公文歸檔模式
    pageA, errsA = run_case(browser, configured=True, dismissed=False, archive_mode=True, archive_dismissed=False, capture=shot_archive)
    check('決行歸檔模式無 JS 錯誤', not errsA, '；'.join(errsA))
    stA = pageA.evaluate("""() => {
      const sh = document.querySelector('#gw-sign-host').shadowRoot;
      return {
        signHidden: sh.querySelector('.mode-sign').hidden,
        archiveHidden: sh.querySelector('.mode-archive').hidden,
        archiveBtnText: sh.querySelector('.fab-archive').textContent.replace(/\\s+/g, ' ').trim(),
        signGuideShown: sh.querySelector('.guide-sign').classList.contains('show'),
        archiveGuideShown: sh.querySelector('.guide-archive').classList.contains('show'),
      };
    }""")
    check('決行公文只顯示「一鍵歸檔」且完全不顯示簽辦按鈕', stA['signHidden'] and not stA['archiveHidden'] and '一鍵歸檔' in stA['archiveBtnText'], str(stA))
    check('決行公文自動顯示歸檔引導氣泡（不顯示簽辦氣泡）', stA['archiveGuideShown'] and not stA['signGuideShown'])

    # 點「立即一鍵歸檔 →」觸發 GW_ARCHIVE 並記住已看過歸檔引導
    pageA.evaluate("() => document.querySelector('#gw-sign-host').shadowRoot.querySelector('.guide-archive .guide-open').click()")
    pageA.wait_for_timeout(120)
    stA2 = pageA.evaluate("""() => {
      const sh = document.querySelector('#gw-sign-host').shadowRoot;
      return {
        posted: window.__posted,
        disabled: sh.querySelector('.fab-archive').disabled,
        btnText: sh.querySelector('.fab-archive .fab-text').textContent.trim(),
        archiveDismissed: window.__store.edmsArchiveGuideDismissed,
        guideHidden: !sh.querySelector('.guide-archive').classList.contains('show'),
      };
    }""")
    check('點一鍵歸檔會送出 GW_ARCHIVE、鎖住按鈕並收起氣泡', len(stA2['posted']) == 1 and stA2['posted'][0]['docNo'] == '1150007509' and stA2['disabled'] and stA2['btnText'] == '歸檔中…' and stA2['archiveDismissed'] is True and stA2['guideHidden'], str(stA2))

    # 模擬收到 GW_ARCHIVE_DONE 後按鈕恢復可用
    pageA.evaluate("() => window.postMessage({ type: 'GW_ARCHIVE_DONE', ok: false, msg: '測試恢復' }, '*')")
    pageA.wait_for_timeout(120)
    stA3 = pageA.evaluate("""() => {
      const sh = document.querySelector('#gw-sign-host').shadowRoot;
      return { disabled: sh.querySelector('.fab-archive').disabled, btnText: sh.querySelector('.fab-archive .fab-text').textContent.trim() };
    }""")
    check('收到歸檔結果後按鈕恢復可點', not stA3['disabled'] and stA3['btnText'] == '一鍵歸檔', str(stA3))
    pageA.close()

    # 案例 3：尚未設定範本時，主辦公文徽章顯示「待設定」
    page3, errs3 = run_case(browser, configured=False, dismissed=False, archive_mode=False)
    badge3 = page3.evaluate("() => document.querySelector('#gw-sign-host').shadowRoot.querySelector('.fab-sign .fab-badge').textContent.trim()")
    check('尚未設定時簽辦徽章顯示「待設定」', not errs3 and badge3 == '待設定', badge3)
    page3.close()

    browser.close()

print('\n'.join(msg for _, msg in results))
sys.exit(0 if all(ok for ok, _ in results) else 1)
