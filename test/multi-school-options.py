"""用真實 Chromium 驗證：
1. 「2 我的檔號」上移／下移調整優先順序，第一列標籤與右側預覽同步更新並可儲存保留
2. 商店正本與公開版預設校網為空絕不誤開特定學校，且既有已存設定原地升級無縫沿用
3. 校網「新增公告」網址格式驗證（桃園各校 *.tyc.edu.tw/modules/school 與 schoolweb 皆可，非校網網址會擋下）
4. background.js 的 resolveCreateUrl 優先順序與公開版防呆

用法：python test/multi-school-options.py
"""
import atexit
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import TimeoutError as PlaywrightTimeout, sync_playwright

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

ROOT = Path(__file__).resolve().parent.parent
CHIEF = ROOT / 'extension'
PUBLIC = ROOT / 'dist' / 'public'
BUILD = ROOT / 'scripts' / 'build-county.js'
if BUILD.exists():
    # 有打包腳本就現做一份到暫存資料夾，不動 dist/ 裡的檔案
    OUT = Path(tempfile.mkdtemp(prefix='gw-dist-'))
    atexit.register(shutil.rmtree, OUT, ignore_errors=True)
    subprocess.run(['node', str(BUILD), 'public'], cwd=ROOT, check=True, stdout=subprocess.DEVNULL, env={**os.environ, 'GW_DIST_DIR': str(OUT)})
    PUBLIC = OUT / 'public'

LTES_HOME = 'https://www.ltes.tyc.edu.tw'
LTES_URL = 'https://www.ltes.tyc.edu.tw/modules/school/index.php?op=school_content_create&type=news'
SCHOOLWEB_URL = 'https://schoolweb.tyc.edu.tw/~ltes_www/modules/school/index.php?op=school_content_create&department_id=2&type=news'

results = []


def check(name, ok, extra=''):
    results.append(f"{'通過' if ok else '失敗'}：{name}{('（' + extra + '）') if extra else ''}")


def save_and_wait(page, expect='已儲存並套用'):
    """按儲存後等畫面說「存好了」再往下：設定分兩筆寫入，只等固定時間的話，存檔慢一點就會在第二筆寫入前重新整理。"""
    page.click('#save')
    try:
        page.wait_for_function("t => (document.querySelector('#msg').textContent || '').includes(t)", arg=expect, timeout=8000)
    except PlaywrightTimeout:
        pass  # 等不到就往下，讓後面的檢查印出實際內容


def test_chief(pw):
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        ctx = pw.chromium.launch_persistent_context(
            tmp, channel='chromium', headless=True,
            args=[f'--disable-extensions-except={CHIEF}', f'--load-extension={CHIEF}'],
        )
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=15000)
        ext_id = sw.url.split('/')[2]
        def_url = sw.evaluate("() => (globalThis.GW_EDITION || {}).defaultCreateUrl || ''")
        check('商店正本（桃園各校通用版）預設校網為空、不含特定學校', def_url == '', repr(def_url))
        cal_healed = sw.evaluate("() => resolveCreateUrl({ createUrl: 'https://www.smes.tyc.edu.tw/modules/school/index.php?op=school_content_create&department_id=2&zone_id=0&page_id=11&category_id=&type=calendar' }, '')")
        check('誤記到行事曆（type=calendar）時自動自癒回新增公告（type=news）', cal_healed == 'https://www.smes.tyc.edu.tw/modules/school/index.php?op=school_content_create&type=news', cal_healed)
        same_host_full = sw.evaluate("() => resolveCreateUrl({ gwConfig: { createUrl: 'https://www.smes.tyc.edu.tw' }, createUrl: 'https://www.smes.tyc.edu.tw/modules/school/index.php?op=school_content_create&department_id=2&page_id=2&type=news' }, '')")
        check('設定頁只貼首頁時，優先沿用同校已記憶的完整處室公告網址（含 department_id 與 page_id）', 'department_id=2' in same_host_full and 'page_id=2' in same_host_full, same_host_full)
        extracted = sw.evaluate("""() => extractNewsCreateUrlFromHtml(
          '<a href="modules/school/index.php?department_id=2&amp;page_id=2&amp;type=news"><span>人事會計室</span></a><a href="modules/school/index.php?department_id=3&amp;page_id=13&amp;type=news"><i></i> 學務處 </a>',
          'https://www.smes.tyc.edu.tw/modules/school/index.php?op=school_content_create&type=news',
          '學務處'
        )""")
        check('可從校網首頁 HTML（含巢狀標籤）依處室自動偵測出 department_id 與 page_id', extracted == 'https://www.smes.tyc.edu.tw/modules/school/index.php?op=school_content_create&department_id=3&page_id=13&type=news', extracted)

        # 回歸測試：他校 department_id=2 是人事會計室、教務處是 department_id=5，貼教務處瀏覽頁／處室首頁絕不被舊記憶蓋回人事會計室
        dept_browse_res = sw.evaluate("""() => resolveCreateUrl({
          createUrl: 'https://www.demo.tyc.edu.tw/modules/school/index.php?op=school_content_create&department_id=2&page_id=2&type=news',
          gwConfig: { createUrl: 'https://www.demo.tyc.edu.tw/modules/school/index.php?department_id=5&zone_id=0&page_id=12&type=news' }
        }, '')""")
        check('貼入處室公告瀏覽頁時自動轉成該處室新增公告網址且不被別處室舊記憶蓋回', dept_browse_res == 'https://www.demo.tyc.edu.tw/modules/school/index.php?op=school_content_create&department_id=5&page_id=12&type=news', dept_browse_res)

        dept_only_res = sw.evaluate("""() => resolveCreateUrl({
          createUrl: 'https://www.demo.tyc.edu.tw/modules/school/index.php?op=school_content_create&department_id=2&page_id=2&type=news',
          gwConfig: { createUrl: 'https://www.demo.tyc.edu.tw/modules/school/index.php?department_id=5' }
        }, '')""")
        check('只貼處室首頁（無 page_id）時保留指定處室編號，絕不拿別處室舊記憶補齊', dept_only_res == 'https://www.demo.tyc.edu.tw/modules/school/index.php?op=school_content_create&department_id=5&type=news', dept_only_res)

        dept_extract_lock = sw.evaluate("""() => extractNewsCreateUrlFromHtml(
          '<a href="modules/school/index.php?department_id=2&amp;page_id=2&amp;type=news">人事會計室</a><a href="modules/school/index.php?department_id=5&amp;page_id=12&amp;type=news">教務處公告</a>',
          'https://www.demo.tyc.edu.tw/modules/school/index.php?op=school_content_create&department_id=5&type=news',
          '教務處',
          '5'
        )""")
        check('指定處室編號查 HTML 時鎖定該處室並找出真正 page_id', dept_extract_lock == 'https://www.demo.tyc.edu.tw/modules/school/index.php?op=school_content_create&department_id=5&page_id=12&type=news', dept_extract_lock)

        page = ctx.new_page()
        page.set_viewport_size({'width': 1100, 'height': 800})
        page.goto(f'chrome-extension://{ext_id}/options.html')
        page.wait_for_timeout(800)

        # 初次開啟應自動啟動 5 步聚光燈浮動導覽（參考課程計畫審查）
        page.wait_for_timeout(500)
        tour_init = page.evaluate("""() => {
          const ov = document.querySelector('#tut-overlay');
          const c = document.querySelector('#tut-card').getBoundingClientRect();
          const s = document.querySelector('#tut-spotlight').getBoundingClientRect();
          return {
            visible: ov.classList.contains('show'),
            step: document.querySelector('#tut-tag').textContent,
            cardInView: c.left >= 0 && c.top >= 0 && c.right <= window.innerWidth + 1 && c.bottom <= window.innerHeight + 1,
            spotValid: s.width > 100 && s.height > 80,
          };
        }""")
        check('初次開啟自動彈出 5 步聚光燈浮動導覽且卡片在可視範圍內', tour_init['visible'] and '1 / 5' in tour_init['step'] and tour_init['cardInView'] and tour_init['spotValid'], str(tour_init))

        # 依序按「下一步」到步驟 2、3、4，確認頁面自動捲動且浮動導覽卡跟著走
        page.click('#tut-next')
        page.wait_for_timeout(500)
        page.click('#tut-next')
        page.wait_for_timeout(500)
        page.click('#tut-next')
        page.wait_for_timeout(500)
        tour_s4 = page.evaluate("""() => {
          const c = document.querySelector('#tut-card').getBoundingClientRect();
          return {
            step: document.querySelector('#tut-tag').textContent,
            scrollY: Math.round(window.scrollY),
            cardInView: c.left >= 0 && c.top >= 0 && c.right <= window.innerWidth + 1 && c.bottom <= window.innerHeight + 1,
          };
        }""")
        check('導覽跳轉至步驟 4 時自動捲動頁面且浮動導覽卡跟隨在視窗內', '4 / 5' in tour_s4['step'] and tour_s4['scrollY'] > 100 and tour_s4['cardInView'], str(tour_s4))
        # 按到步驟 5 再點「完成 ✓」，應自動捲回頁面最上方
        page.click('#tut-next')
        page.wait_for_timeout(300)
        page.click('#tut-next')
        page.wait_for_function("() => window.scrollY <= 50", timeout=3000)
        after_finish = page.evaluate("""() => ({
          hidden: !document.querySelector('#tut-overlay').classList.contains('show'),
          scrollY: Math.round(window.scrollY),
        })""")
        check('導覽完成後關閉並自動跳回頁面最上方', after_finish['hidden'] and after_finish['scrollY'] <= 50, str(after_finish))

        # 模擬背景已下載新版：重載後應出現「一鍵立即套用更新」橫幅，且頁首有檢查更新按鈕
        page.evaluate("() => chrome.storage.local.set({ pendingUpdateVer: '9.9.9' })")
        page.reload()
        page.wait_for_timeout(500)
        upd_ui = page.evaluate("""() => ({
          hasCheckBtn: !!document.querySelector('#check-update'),
          barVisible: !document.querySelector('#upd-bar').hidden,
          barText: document.querySelector('#upd-text').textContent,
        })""")
        check('頁首具檢查更新按鈕，且有新版待套用時顯示一鍵更新橫幅', upd_ui['hasCheckBtn'] and upd_ui['barVisible'] and '9.9.9' in upd_ui['barText'], str(upd_ui))
        page.evaluate("() => chrome.storage.local.remove('pendingUpdateVer')")

        # 點「⚡ 一鍵套用資訊組長範例」一鍵切出 019 / 141 與 7 個範本
        page.click('#apply-chief')
        page.wait_for_timeout(200)
        layout = page.evaluate("""() => {
          const cls = document.querySelector('#sec-cls').getBoundingClientRect();
          const del = document.querySelector('#cls-list .cls-row button.danger').getBoundingClientRect();
          const hint = document.querySelector('#create-url-hint').textContent;
          return {
            meOk: document.querySelector('#sec-me').scrollWidth <= document.querySelector('#sec-me').clientWidth + 1,
            clsOk: document.querySelector('#sec-cls').scrollWidth <= document.querySelector('#sec-cls').clientWidth + 1,
            delInside: del.right <= cls.right + 1,
            hintClean: !hint.includes('smes.tyc.edu.tw') && !hint.includes('op=school_content_create'),
            title: document.querySelector('#title').value,
          };
        }""")
        check('一鍵套用資訊組長範例後不跑版、刪除按鈕不裁切、提示乾淨無特定學校', layout['meOk'] and layout['clsOk'] and layout['delInside'] and layout['hintClean'] and layout['title'] == '資訊組長', str(layout))

        before = page.evaluate("""() => ({
          cls: [...document.querySelectorAll('#cls-list .cls-row')].map((r) => r.querySelector('input').value),
          firstLabel: document.querySelector('#cls-list .cls-row label.f').childNodes[0].textContent.trim(),
          previewChecked: document.querySelector('#preview input[type=radio]:checked').parentElement.textContent.trim(),
        })""")
        check('一鍵套用資訊組長範例檔號順序為 019 → 141', before['cls'] == ['019', '141'] and before['firstLabel'] == '檔號（預設）', str(before))

        # 點第二列的「↑ 上移」
        page.locator('#cls-list .cls-row').nth(1).get_by_role('button', name='將第 2 個檔號往上移').click()
        after_up = page.evaluate("""() => ({
          cls: [...document.querySelectorAll('#cls-list .cls-row')].map((r) => r.querySelector('input').value),
          firstLabel: document.querySelector('#cls-list .cls-row label.f').childNodes[0].textContent.trim(),
          secondLabel: document.querySelectorAll('#cls-list .cls-row')[1].querySelector('label.f').childNodes[0].textContent.trim(),
          previewChecked: document.querySelector('#preview input[type=radio]:checked').parentElement.textContent.trim(),
        })""")
        check(
            '檔號上移後順序、預設標籤與右側預覽同步更新',
            after_up['cls'] == ['141', '019']
            and after_up['firstLabel'] == '檔號（預設）'
            and after_up['secondLabel'] == '檔號'
            and after_up['previewChecked'].startswith('141'),
            str(after_up),
        )

        # 點第一列的「↓ 下移」恢復原狀
        page.locator('#cls-list .cls-row').nth(0).get_by_role('button', name='將第 1 個檔號往下移').click()
        after_down = page.evaluate("() => [...document.querySelectorAll('#cls-list .cls-row')].map((r) => r.querySelector('input').value)")
        check('檔號下移可換回原順序', after_down == ['019', '141'], str(after_down))

        # 回歸測試：若先前誤記別處室（department_id=2），在設定頁貼教務處瀏覽頁（department_id=5&page_id=12）並儲存後，保留處室參數並覆蓋舊記憶
        page.evaluate("() => chrome.storage.local.set({ createUrl: 'https://www.ltes.tyc.edu.tw/modules/school/index.php?op=school_content_create&department_id=2&page_id=2&type=news' })")
        page.fill('#create-url', 'https://www.ltes.tyc.edu.tw/modules/school/index.php?department_id=5&zone_id=0&page_id=12&type=news')
        dept_hint = page.locator('#create-url-hint').text_content()
        check('設定頁貼入處室連結時即時提示已辨識處室編號', '處室編號 5' in dept_hint, dept_hint)
        save_and_wait(page)
        page.reload()
        page.wait_for_selector('#cls-list .cls-row', timeout=8000)
        dept_saved = page.evaluate("""async () => ({
          inputVal: document.querySelector('#create-url').value,
          autoVal: (await chrome.storage.local.get('createUrl')).createUrl || '',
        })""")
        expected_dept_url = 'https://www.ltes.tyc.edu.tw/modules/school/index.php?op=school_content_create&department_id=5&page_id=12&type=news'
        check(
            '設定頁儲存處室瀏覽頁網址後，保留處室參數並同步取代舊自動記憶',
            dept_saved['inputVal'] == expected_dept_url and dept_saved['autoVal'] == expected_dept_url,
            str(dept_saved),
        )

        # 改回純首頁並切換處室後儲存，舊自動記憶應被清空（避免殘留舊處室）
        page.select_option('#office', '學務處')
        page.fill('#create-url', 'https://www.ltes.tyc.edu.tw')
        save_and_wait(page)
        cleared_auto = page.evaluate("async () => (await chrome.storage.local.get('createUrl')).createUrl || ''")
        check('切換處室並改回首頁儲存時，自動清除舊處室記憶', cleared_auto == '', repr(cleared_auto))

        # NSS 學校只貼首頁（2026-12-24 自強國中回饋）：按「前往新增公告頁」要提示改貼公告頁，不開 404 舊網址
        # 背景程式的連線用假回應代替，不會真的連到學校網站
        sw.evaluate('''() => {
          self.__realFetch = self.fetch;
          self.fetch = async () => ({ ok: true, url: 'https://www.demo.tyc.edu.tw/nss/p/index', text: async () => '<script src="/nss/core?v=4"></script>' });
        }''')
        tabs_before = len(ctx.pages)
        page.fill('#create-url', 'https://www.demo.tyc.edu.tw')
        page.click('#test-create-url')
        page.wait_for_function("() => /NSS/.test(document.querySelector('#msg').textContent)", timeout=5000)
        nss_home = page.evaluate('''() => ({
          msg: document.querySelector('#msg').textContent,
          bad: document.querySelector('#create-url').classList.contains('bad'),
          btn: document.querySelector('#test-create-url').disabled,
        })''')
        check('NSS 學校只貼首頁時提示改貼公告頁，且不開新分頁', '公告頁' in nss_home['msg'] and nss_home['bad'] and not nss_home['btn'] and len(ctx.pages) == tabs_before, str(nss_home))
        sw.evaluate('() => { self.fetch = self.__realFetch; }')
        page.fill('#create-url', 'https://www.demo.tyc.edu.tw/nss/p/index')
        idx_hint = page.locator('#create-url-hint').text_content()
        check('貼到 NSS 首頁（/nss/p/index）時提醒這是首頁', '首頁' in idx_hint and '公告頁' in idx_hint, idx_hint)
        page.fill('#create-url', 'https://www.demo.tyc.edu.tw/nss/s/main/p/staff1')
        pg_hint = page.locator('#create-url-hint').text_content()
        check('貼 NSS 處室公告頁時顯示已指定', '已指定 NSS 校網公告頁' in pg_hint, pg_hint)

        # 寬桌機 1900px + 深色 OS 預設仍為淺色 + 手動切換深色 + 手機 375px 無溢出
        page.emulate_media(color_scheme='dark')
        page.set_viewport_size({'width': 1900, 'height': 950})
        page.reload()
        page.wait_for_timeout(500)
        desk = page.evaluate("""() => {
          const w = document.querySelector('.wrap').getBoundingClientRect();
          const vw = window.innerWidth;
          return {
            contentWidth: Math.round(w.width),
            sideGutterPct: Math.round((w.left / vw) * 100),
            overflow: document.documentElement.scrollWidth - vw,
            bodyFont: parseFloat(getComputedStyle(document.body).fontSize),
            h1Font: parseFloat(getComputedStyle(document.querySelector('h1')).fontSize),
            theme: document.documentElement.dataset.theme,
          };
        }""")
        check(
            '1900px 寬桌機兩側留白 ≤15%、字級放大、深色系統下預設仍為淺色',
            desk['sideGutterPct'] <= 15 and desk['overflow'] == 0 and desk['bodyFont'] >= 17 and desk['h1Font'] >= 28 and desk['theme'] == 'light',
            str(desk),
        )
        page.click('#theme-toggle')
        toggled = page.evaluate("() => document.documentElement.dataset.theme")
        check('手動點擊深淺切換鈕可切至深色模式', toggled == 'dark', toggled)

        page.set_viewport_size({'width': 375, 'height': 812})
        page.wait_for_timeout(300)
        mob_overflow = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
        check('375px 手機版單欄無水平溢出', mob_overflow <= 1, f'overflow={mob_overflow}')
        ctx.close()


def test_public(pw):
    m = json.loads((PUBLIC / 'manifest.json').read_text(encoding='utf-8'))
    check(
        '公開版 manifest 放寬至全桃園 *.tyc.edu.tw 校網模組',
        'https://*.tyc.edu.tw/*' in m['host_permissions']
        and 'https://www.smes.tyc.edu.tw/*' not in m['host_permissions']
        and all('https://*.tyc.edu.tw/*modules/school/*' in cs['matches'] for cs in m['content_scripts'][:2]),
        str(m['host_permissions']),
    )

    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        ctx = pw.chromium.launch_persistent_context(
            tmp, channel='chromium', headless=True,
            args=[f'--disable-extensions-except={PUBLIC}', f'--load-extension={PUBLIC}'],
        )
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=15000)
        ext_id = sw.url.split('/')[2]

        bg_check = sw.evaluate(f"""() => ({{
          defUrl: (globalThis.GW_EDITION || {{}}).defaultCreateUrl,
          emptyRes: resolveCreateUrl({{}}, DEFAULT_CREATE_URL),
          autoRes: resolveCreateUrl({{ createUrl: {json.dumps(SCHOOLWEB_URL)} }}, DEFAULT_CREATE_URL),
          optsPriority: resolveCreateUrl({{ createUrl: {json.dumps(SCHOOLWEB_URL)}, gwConfig: {{ createUrl: {json.dumps(LTES_HOME)} }} }}, DEFAULT_CREATE_URL),
          invalidRejected: resolveCreateUrl({{ gwConfig: {{ createUrl: 'https://example.com/modules/school/index.php?op=school_content_create' }} }}, DEFAULT_CREATE_URL),
        }})""")
        check('公開版預設校網為空、未設定時絕不誤開石門國小', bg_check['defUrl'] == '' and bg_check['emptyRes'] == '', str(bg_check))
        check('schoolweb.tyc.edu.tw 自動記憶網址可被接受', bg_check['autoRes'] == SCHOOLWEB_URL, bg_check['autoRes'])
        check('設定頁指定網址優先於自動記憶網址', bg_check['optsPriority'] == LTES_URL, bg_check['optsPriority'])
        check('非桃園教育網網址會被 resolveCreateUrl 拒絕', bg_check['invalidRejected'] == '', bg_check['invalidRejected'])

        page = ctx.new_page()
        page.set_viewport_size({'width': 1100, 'height': 800})
        page.goto(f'chrome-extension://{ext_id}/options.html')
        page.wait_for_timeout(900)
        if page.locator('#tut-overlay.show').count():
            page.click('#tut-skip')
            page.wait_for_timeout(150)

        layout = page.evaluate("""() => {
          const cls = document.querySelector('#sec-cls').getBoundingClientRect();
          const del = document.querySelector('#cls-list .cls-row button.danger').getBoundingClientRect();
          const hint = document.querySelector('#create-url-hint').textContent;
          return {
            meOk: document.querySelector('#sec-me').scrollWidth <= document.querySelector('#sec-me').clientWidth + 1,
            clsOk: document.querySelector('#sec-cls').scrollWidth <= document.querySelector('#sec-cls').clientWidth + 1,
            delInside: del.right <= cls.right + 1,
            hintNoSmes: !hint.includes('smes.tyc.edu.tw') && !hint.includes('op=school_content_create'),
            hint,
          };
        }""")
        check('公開版設定頁不跑版、刪除按鈕不裁切、提示不含石門或長串網址', layout['meOk'] and layout['clsOk'] and layout['delInside'] and layout['hintNoSmes'], str(layout))

        # 填基本資料與錯誤校網網址，應擋下
        page.fill('#title', '資訊組長')
        page.fill('#create-url', 'https://www.google.com/')
        rows = page.locator('#cls-list .cls-row')
        rows.nth(0).locator('input').nth(0).fill('119')
        rows.nth(0).locator('input').nth(1).fill('綜合業務')
        page.click('#add-cls')
        rows.nth(1).locator('input').nth(0).fill('141')
        rows.nth(1).locator('input').nth(1).fill('資訊設備')
        page.click('#save')
        err_msg = page.locator('#msg').text_content()
        check('設定頁填錯校網網址會擋下並提示', '校網網址格式不對' in err_msg, err_msg)

        # 只貼龍潭國小首頁網址（不貼後面長串）、把 141 上移為預設、儲存後重整確認保留精簡網址
        page.fill('#create-url', 'www.ltes.tyc.edu.tw')
        rows.nth(1).get_by_role('button', name='將第 2 個檔號往上移').click()
        save_and_wait(page)
        ok_msg = page.locator('#msg').text_content()
        check('設定頁只貼龍潭國小首頁網址與調整檔號後可儲存', '已儲存並套用' in ok_msg, ok_msg)

        page.reload()
        page.wait_for_timeout(800)
        persisted = page.evaluate("""() => ({
          createUrl: document.querySelector('#create-url').value,
          cls: [...document.querySelectorAll('#cls-list .cls-row')].map((r) => r.querySelector('input').value),
        })""")
        check(
            '重整後保留精簡龍潭國小網址（不含長串參數）與 141 → 119 檔號順序',
            persisted['createUrl'] == LTES_HOME and persisted['cls'] == ['141', '119'],
            str(persisted),
        )
        ctx.close()


with sync_playwright() as pw:
    test_chief(pw)
    if PUBLIC.exists():
        test_public(pw)
    else:
        print('略過：沒有 dist/public（公開示範包由維護者另外產生），只測設定頁')

print('\n'.join(results))
sys.exit(0 if all(r.startswith('通過') for r in results) else 1)
