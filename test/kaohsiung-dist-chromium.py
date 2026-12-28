"""高雄版打包產物（dist/kcg）在真的 Chromium 裡的檢查。

會先執行 node scripts/build-county.js kcg，再載入 dist/kcg：
- 固定擴充功能 ID（manifest key）、版本名稱 x.y.z-kcg.N
- 沒有 nativeMessaging、沒有 native/ 與用不到的 nss.js / diag.js
- 設定頁是高雄版（高雄分類表、不列 Word 轉 PDF、隱藏校網網址）
- 舊設定或匯入帶進來的桃園校網網址，儲存時會被清掉，不會卡住儲存
- 組長／處室主任一鍵範例是高雄版：檔號都在高雄分類表、決行層級是高雄的層級

用法：python test/kaohsiung-dist-chromium.py
"""
import atexit
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
# 產物放暫存資料夾，不動 dist/ 裡要發布的檔案
OUT = Path(tempfile.mkdtemp(prefix='gw-dist-'))
atexit.register(shutil.rmtree, OUT, ignore_errors=True)
DIST = OUT / 'kcg'
results = []


def check(name, ok, extra=''):
    results.append((bool(ok), f"{'通過' if ok else '失敗'}：{name}{('（' + extra + '）') if extra else ''}"))


subprocess.run(['node', str(ROOT / 'scripts' / 'build-county.js'), 'kcg'], cwd=ROOT, check=True, stdout=subprocess.DEVNULL, env={**os.environ, 'GW_DIST_DIR': str(OUT)})
release = json.loads((ROOT / 'scripts' / 'kcg-release.json').read_text(encoding='utf-8'))
mf = json.loads((DIST / 'manifest.json').read_text(encoding='utf-8'))
check('manifest 沒有 nativeMessaging', 'nativeMessaging' not in mf.get('permissions', []), ','.join(mf.get('permissions', [])))
check('不含 native/、nss.js、diag.js', not (DIST / 'native').exists() and not (DIST / 'nss.js').exists() and not (DIST / 'diag.js').exists())

with sync_playwright() as pw, tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    ctx = pw.chromium.launch_persistent_context(
        tmp, channel='chromium', headless=True,
        args=[f'--disable-extensions-except={DIST}', f'--load-extension={DIST}', '--lang=zh-TW'],
    )
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=15000)
    ext_id = sw.url.split('/')[2]
    check('固定擴充功能 ID', ext_id == release['extensionId'], ext_id)
    m = sw.evaluate("() => chrome.runtime.getManifest()")
    check('版本名稱是 x.y.z-kcg.N 或 -kcg.dev', m.get('version_name', '').startswith(release['upstreamVersion'] + '-kcg.') or m.get('version_name', '').endswith('-kcg.dev'), m.get('version_name', ''))
    ed = sw.evaluate("() => (globalThis.GW_EDITION || {}).county")
    check('背景程式讀到高雄版 edition.js', ed == 'kcg', str(ed))

    # 模擬舊設定：帶著桃園校網網址（高雄版欄位已隱藏，使用者改不到）
    sw.evaluate("""() => chrome.storage.local.set({ gwConfig: {
      version: 1, office: '教務處', title: '資訊組長', createUrl: 'https://www.example.tyc.edu.tw/',
      classes: [{ cls: '1499', name: '其他', caseNo: '1' }],
      templates: [{ label: '陳閱後存查', text: '陳閱後存查。', level: '第二層決行' }] } })""")
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(f'chrome-extension://{ext_id}/options.html')
    page.wait_for_timeout(1500)
    # 第一次打開會跑導覽：一路按到結束
    for _ in range(20):
        if not page.locator('#tut-overlay.show').count():
            break
        page.click('#tut-next')
        page.wait_for_timeout(250)
    body = page.locator('body').inner_text()
    check('設定頁顯示高雄版版本名稱', m.get('version_name', '') in body)
    check('設定頁不列 Word 轉 PDF', 'Word 轉 PDF' not in body and '轉檔元件' not in body)
    url_box = page.locator('#create-url')
    check('校網網址欄位已隱藏', url_box.count() == 0 or not url_box.is_visible())
    page.locator('#save').click()
    page.wait_for_timeout(1200)
    saved = sw.evaluate("() => chrome.storage.local.get('gwConfig').then((r) => r.gwConfig)")
    msg = page.locator('#msg').inner_text() if page.locator('#msg').count() else ''
    check('舊的桃園校網網址不會卡住儲存，而且被清掉', saved and saved.get('createUrl') == '' and '桃園' not in msg, msg)
    # 一鍵範例：每一組都要帶高雄分類表的檔號（不是桃園的 3 碼檔號）
    kcg_codes = set(json.loads(subprocess.run(['node', '-e', "process.stdout.write(JSON.stringify(require('./extension/kcg-file-classes.js').list.map((x) => x.cls)))"],
                                              cwd=ROOT, check=True, capture_output=True, text=True).stdout))
    levels = {'第一層決行', '第二層決行', '第三層決行', '第四層決行'}
    bad = []
    for sel in ['[data-role-preset]', '[data-director-preset]']:
        for i in range(page.locator(sel).count()):
            btn = page.locator(sel).nth(i)
            name = btn.inner_text().strip()
            btn.click()
            page.wait_for_timeout(150)
            msg = page.locator('#msg').inner_text()
            import re
            m2 = re.search(r'範例檔號（([0-9／]+)）', msg)
            codes = m2.group(1).split('／') if m2 else []
            tpl_levels = page.evaluate("() => [...document.querySelectorAll('#tpl-list select:not(.co-method)')].map((s) => s.value).filter(Boolean)")
            if not codes or any(c not in kcg_codes for c in codes) or not tpl_levels or any(lv not in levels for lv in tpl_levels):
                bad.append(f'{name}: {codes} {tpl_levels}')
    check('組長／處室主任一鍵範例都帶高雄分類表檔號與高雄決行層級（10 組）',
          not bad and page.locator('[data-role-preset]').count() + page.locator('[data-director-preset]').count() == 10, '；'.join(bad))
    # 我的會辦／核稿意見：主任範例放這一區、不換擬辦範本；第一次勾選帶出原本六個；桃園的第二集影片不顯示
    page.reload()
    page.wait_for_timeout(1200)
    labels = lambda box: page.evaluate("(s) => [...document.querySelectorAll(s)].map((r) => r.querySelector('input[type=text]').value)", box)
    before = labels('#tpl-list > .tpl')
    page.locator('#review-on').check()
    start = (labels('#rv-co .rv-row'), labels('#rv-check .rv-row'))
    check('第一次勾選「我的會辦／核稿意見」帶出原本六個意見（會辦 4、核稿 2），不顯示決行層級',
          len(start[0]) == 4 and start[1] == ['如擬', '陳 鈞長 核示'] and page.locator('.rv-row select').count() == 0, str(start))
    page.locator('[data-director-preset="gen_dir"]').click()
    page.wait_for_timeout(200)
    check('套用主任範例：意見放進會辦／核稿區，擬辦範本不變',
          labels('#rv-co .rv-row') == ['同意動支，請依規定核銷', '本處無意見，配合辦理'] and len(labels('#rv-check .rv-row')) == 3 and before and labels('#tpl-list > .tpl') == before,
          json.dumps([labels('#rv-co .rv-row'), before, labels('#tpl-list > .tpl')], ensure_ascii=False))
    page.locator('#save').click()
    page.wait_for_timeout(1200)
    rv = (sw.evaluate("() => chrome.storage.local.get('gwConfig').then((r) => r.gwConfig)") or {}).get('reviewTemplates') or {}
    check('會辦／核稿意見存得進設定', rv.get('on') is True and len(rv.get('co', [])) == 2 and len(rv.get('check', [])) == 3, json.dumps(rv, ensure_ascii=False))
    check('會辦／核稿意見不寫成主任專用（承辦人也會收到受會案件）', '主任' not in page.locator('#sec-rv').inner_text())
    check('不顯示桃園畫面的教學影片', page.locator('a[href*="youtu.be"]:visible').count() == 0)
    if '--shot' in sys.argv:
        page.locator('#sec-rv').screenshot(path=sys.argv[sys.argv.index('--shot') + 1])
    # 會辦方式：有會辦的範本可選分會／順會，存檔後寫進 coMethod（預設分會 '2'）
    page.locator('[data-role-preset]').first.click()
    page.wait_for_timeout(200)
    co_sel = page.locator('#tpl-list .co:not(.off) select.co-method')
    has_sel = co_sel.count() > 0
    if has_sel:
        co_sel.first.select_option('1')
        page.locator('#save').click()
        page.wait_for_timeout(1200)
    saved2 = sw.evaluate("() => chrome.storage.local.get('gwConfig').then((r) => r.gwConfig)") or {}
    methods = [t.get('coMethod') for t in saved2.get('templates', []) if t.get('coUnits')]
    plain = [t.get('coMethod') for t in saved2.get('templates', []) if not t.get('coUnits')]
    check('有會辦的範本可選「會辦方式」，選順會後存成 coMethod=1，其餘預設分會',
          has_sel and '1' in methods and all(x in ('1', '2') for x in methods + plain), json.dumps({'methods': methods, 'plain': plain}, ensure_ascii=False))

    # 頂部導覽列：每一顆都跳得到對應區塊，窄視窗會換行不破版
    page.reload()
    page.wait_for_timeout(1500)
    nav_links = page.evaluate("() => [...document.querySelectorAll('#kcg-nav a')].map((a) => [a.textContent, a.getAttribute('data-target')])")
    want = {'#sec-me', '#kcg-savedir-box', '#sec-cls', '#sec-tpl', '#sec-rv', '#sec-io'}
    check('設定頁頂部有區塊導覽列（基本設定、存檔資料夾、檔號、擬辦範本、會辦／核稿、範例與備份）',
          want <= {t for _, t in nav_links}, json.dumps(nav_links, ensure_ascii=False))
    page.evaluate("() => window.scrollTo(0, 0)")
    page.locator('#kcg-nav a[data-target="#sec-rv"]').click()
    page.wait_for_timeout(1200)
    pos = page.evaluate("""() => ({ top: document.querySelector('#sec-rv').getBoundingClientRect().top,
      navBottom: document.querySelector('#kcg-nav').getBoundingClientRect().bottom, y: window.scrollY,
      cur: document.querySelector('#kcg-nav a[aria-current]') && document.querySelector('#kcg-nav a[aria-current]').dataset.target })""")
    check('點導覽列會捲到該區，且不被固定的導覽列蓋住', pos['y'] > 0 and pos['navBottom'] - 2 <= pos['top'] <= pos['navBottom'] + 60 and pos['cur'] == '#sec-rv', json.dumps(pos))
    page.set_viewport_size({'width': 380, 'height': 800})
    page.wait_for_timeout(300)
    narrow = page.evaluate("""() => { const n = document.querySelector('#kcg-nav'); const r = n.getBoundingClientRect();
      return { overflow: n.scrollWidth - n.clientWidth, docOverflow: document.documentElement.scrollWidth - window.innerWidth, h: r.height }; }""")
    check('手機寬度（380px）導覽列換行、不會撐出橫向捲軸', narrow['overflow'] <= 1 and narrow['docOverflow'] <= 1, json.dumps(narrow))
    page.set_viewport_size({'width': 1280, 'height': 800})

    # 自選存檔資料夾：設定頁的狀態與按鈕
    sd_text = page.locator('#kcg-sd-state').inner_text()
    check('還沒選資料夾：顯示「尚未設定」並提醒「下載前先詢問」會逐檔跳視窗',
          '尚未設定' in sd_text and '下載前先詢問' in sd_text and page.locator('#kcg-sd-pick').is_visible()
          and not page.locator('#kcg-sd-regrant').is_visible() and not page.locator('#kcg-sd-clear').is_visible(), sd_text)

    # 背景程式實際寫檔：用瀏覽器私有資料夾（OPFS）當作已授權的自選資料夾，驗證不經過 Chrome 下載、同名不覆蓋、沒設定時退回下載
    sw.evaluate("""async () => {
      self.__dl = [];
      chrome.downloads.download = async (o) => { self.__dl.push(o.filename); return 1; };
      const root = await navigator.storage.getDirectory();
      try { await root.removeEntry('gw-test', { recursive: true }); } catch (e) {}
      const dir = await root.getDirectoryHandle('gw-test', { create: true });
      await GW_SAVE_DIR.setHandle(dir);
    }""")
    files = "[{ name: 'a.pdf', b64: btoa('v1'), type: 'application/pdf' }, { name: 'b.txt', b64: btoa('hi'), type: 'text/plain' }]"
    meta = "{ docNo: '1150000457', subject: '研習實施計畫', date: '115/12/05' }"
    r1 = sw.evaluate(f"() => saveCopies({meta}, {files}, {{}})")
    r2 = sw.evaluate(f"() => saveCopies({meta}, {files}, {{}})")
    listing = sw.evaluate("""async () => {
      const out = [];
      const walk = async (d, pre) => { for await (const [n, h] of d.entries()) { if (h.kind === 'directory') await walk(h, pre + n + '/'); else out.push(pre + n + '=' + await (await h.getFile()).text()); } };
      await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('gw-test'), '');
      return { out: out.sort(), dl: self.__dl.slice() };
    }""")
    names = [x.split('=')[0] for x in listing['out']]
    check('已授權的自選資料夾：存檔直接寫進「年月／資料夾名稱／」，完全不呼叫 Chrome 下載',
          r1['saved'] == 2 and '自選資料夾「gw-test」' in (r1.get('savedTo') or '') and not listing['dl']
          and any(n.startswith('115年12月/') and n.endswith('/a.pdf') for n in names), json.dumps([r1, listing], ensure_ascii=False))
    check('同一份公文再存一次：改存成 a(2).pdf、b(2).txt，不覆蓋原檔',
          r2['saved'] == 2 and any(n.endswith('/a(2).pdf') for n in names) and any(n.endswith('/b(2).txt') for n in names)
          and any(x.endswith('/a.pdf=v1') for x in listing['out']), json.dumps(listing, ensure_ascii=False))
    page.reload()
    page.wait_for_timeout(1200)
    check('設定頁顯示「已授權」與資料夾名稱，可清除', '已授權' in page.locator('#kcg-sd-state').inner_text() and 'gw-test' in page.locator('#kcg-sd-state').inner_text()
          and page.locator('#kcg-sd-clear').is_visible(), page.locator('#kcg-sd-state').inner_text())
    page.locator('#kcg-sd-clear').click()
    page.wait_for_timeout(600)
    r3 = sw.evaluate(f"() => saveCopies({meta}, {files}, {{}})")
    dl = sw.evaluate("() => self.__dl.slice()")
    check('清除後改回 Chrome 一般下載（下載／公文／…），並提醒可自選資料夾免跳窗',
          '尚未設定' in page.locator('#kcg-sd-state').inner_text() and r3['saved'] == 2 and len(dl) == 2 and all(d.startswith('公文/') for d in dl)
          and not r3.get('savedTo') and '下載前先詢問' in (r3.get('saveNote') or ''), json.dumps([r3, dl], ensure_ascii=False))
    check('設定頁沒有程式錯誤', not errors, '；'.join(errors))
    ctx.close()

for ok, line in results:
    print(line)
sys.exit(0 if all(ok for ok, _ in results) else 1)
