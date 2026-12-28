"""真實 Chromium 驗證：官網 8 種斷點 RWD／桌機寬度利用／字級量測 ＋ 端對端 Service Worker 自動更新提示實測。"""
import functools
import http.server
import os
import pathlib
import shutil
import socketserver
import sys
import tempfile
import threading
from playwright.sync_api import sync_playwright

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE_SRC = ROOT / 'docs' / 'site'
STORE_SRC = ROOT / 'docs' / 'store'
SIM_SRC = ROOT / 'docs' / 'simulator' / 'index.html'


def build_site(target: pathlib.Path, version: str):
    base = target / 'tw-school-gongwen-autofill'
    (base / 'simulator').mkdir(parents=True, exist_ok=True)
    (base / 'store').mkdir(parents=True, exist_ok=True)
    for item in SITE_SRC.iterdir():
        if item.is_file():
            shutil.copy(item, base / item.name)
    shutil.copy(SIM_SRC, base / 'simulator' / 'index.html')
    shutil.copy(STORE_SRC / 'privacy-policy.html', base / 'privacy-policy.html')
    for png in STORE_SRC.glob('*.png'):
        shutil.copy(png, base / 'store' / png.name)
    for rel in ['sw.js', 'version.json']:
        p = base / rel
        p.write_text(p.read_text('utf-8').replace('__BUILD_VERSION__', version), 'utf-8', newline='\n')
    for rel in ['index.html', 'simulator/index.html', 'privacy-policy.html']:
        p = base / rel
        p.write_text(p.read_text('utf-8').replace('__PAGE_BUILD_VERSION__', version), 'utf-8', newline='\n')


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, format, *args):
        pass


def start_server(directory: pathlib.Path):
    handler = functools.partial(QuietHandler, directory=str(directory))
    httpd = socketserver.TCPServer(('127.0.0.1', 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def audit_rwd(browser, url, shot_dir: pathlib.Path | None):
    viewports = [
        ('桌機1920', 1920, 1080),
        ('筆電1440', 1440, 900),
        ('筆電1280', 1280, 800),
        ('iPadPro直向1024', 1024, 1366),
        ('iPadAir直向820', 820, 1180),
        ('平板768', 768, 1024),
        ('手機390', 390, 844),
        ('小手機375', 375, 667),
    ]
    for label, w, h in viewports:
        ctx = browser.new_context(viewport={'width': w, 'height': h}, service_workers='block')
        pg = ctx.new_page()
        pg.goto(url, wait_until='load')
        pg.wait_for_timeout(200)
        m = pg.evaluate("""() => {
            const vw = innerWidth;
            const wrap = document.querySelector('main .wrap').getBoundingClientRect();
            const h1 = document.querySelector('h1');
            const copy = document.querySelector('.hero-copy').getBoundingClientRect();
            const vis = document.querySelector('.hero-visual').getBoundingClientRect();
            const featTops = [...document.querySelectorAll('.features-grid .card')].map((c) => Math.round(c.getBoundingClientRect().top));
            const els = [...document.querySelectorAll('body *')].filter((el) =>
                el.getBoundingClientRect().width > 0 &&
                [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
            );
            const sizes = els.map((el) => parseFloat(getComputedStyle(el).fontSize)).filter(Boolean);
            return {
                vw,
                overflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
                contentWidth: Math.round(wrap.width),
                gutterPct: Math.round((wrap.left / vw) * 1000) / 10,
                h1Px: Math.round(parseFloat(getComputedStyle(h1).fontSize) * 10) / 10,
                minFont: Math.round(Math.min(...sizes) * 10) / 10,
                heroTwoCol: vis.left > copy.left + copy.width * 0.5,
                featTops,
            };
        }""")
        assert m['overflow'] == 0, f'{label} 出現水平溢出：{m}'
        if w == 1920:
            assert m['contentWidth'] >= 1520 and m['gutterPct'] <= 11.0, f'1920 桌機未善用寬度：{m}'
            assert m['minFont'] >= 16.0 and m['h1Px'] >= 50.0, f'1920 桌機字級偏小：{m}'
            assert m['heroTwoCol'], f'1920 Hero 應為左右雙欄：{m}'
            assert len(set(m['featTops'])) == 1, f'1920 四張功能卡應同排無落單：{m}'
        elif w == 1440:
            assert m['contentWidth'] >= 1320 and m['minFont'] >= 15.5, f'1440 桌機版面偏小：{m}'
            assert len(set(m['featTops'])) == 1, f'1440 四張功能卡應同排無落單：{m}'
        elif w in (390, 375):
            assert m['minFont'] >= 14.0, f'{label} 最小字級偏小：{m}'
            assert not m['heroTwoCol'], f'{label} 手機 Hero 應為單欄：{m}'

        if shot_dir and label in ('桌機1920', '手機390'):
            pg.screenshot(path=str(shot_dir / f'{label}.png'), full_page=False)
            if label == '桌機1920':
                pg.goto(url + '?swdemo=1', wait_until='load')
                pg.wait_for_timeout(200)
                pg.screenshot(path=str(shot_dir / 'sw-toast-1920.png'), full_page=False)
        print(f'✓ 通過：官網 RWD {label}（寬 {m["contentWidth"]}px、每側留白 {m["gutterPct"]}%、H1 {m["h1Px"]}px、最小字 {m["minFont"]}px、溢出 0）')
        ctx.close()


def audit_sw_e2e(tmp: pathlib.Path, port: int):
    # 使用 *.localhost：Chromium 視為安全環境可註冊 SW，同時避開本地開發 exact localhost 註銷邏輯
    url = f'http://gongwen.localhost:{port}/tw-school-gongwen-autofill/'
    profile = tmp / 'chromium-profile'
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(str(profile), headless=True, viewport={'width': 1280, 'height': 800})
        try:
            pg = ctx.new_page()
            loads = 0
            pg.on('load', lambda: nonlocal_inc())

            def nonlocal_inc():
                nonlocal loads
                loads += 1

            # 1. 首次載入 v1：SW 正常啟用、只載入 1 次、不跳更新通知
            pg.goto(url, wait_until='load')
            pg.wait_for_function('() => !!(navigator.serviceWorker && navigator.serviceWorker.controller)', timeout=10000)
            pg.wait_for_timeout(400)
            assert loads == 1, f'首次安裝不應自動重載（實際 loads={loads}）'
            assert pg.locator('#gw-sw-update-toast').count() == 0, '首次安裝不應誤跳更新通知'

            # 2. 模擬遠端發布較新的 v2：停留在 v1 的分頁應跳出更新通知卡
            build_site(tmp / 'web', '2026.12.28-1005-bbbb222')
            pg.evaluate('async () => { const r = await navigator.serviceWorker.getRegistration(); if (r) await r.update(); }')
            pg.locator('#gw-sw-update-toast').wait_for(state='visible', timeout=8000)
            toast_text = pg.locator('#gw-sw-update-toast').inner_text()
            assert 'bbbb222' in toast_text and '立刻更新' in toast_text, f'更新通知文案異常：{toast_text}'

            # 3. 點「立刻更新」→ 單次 reload → 拿到 v2 且不再重跳更新卡
            with pg.expect_navigation(wait_until='load', timeout=10000):
                pg.click('#gw-sw-reload-btn')
            pg.wait_for_timeout(600)
            cur_ver = pg.locator('meta[name="build-version"]').get_attribute('content')
            assert cur_ver == '2026.12.28-1005-bbbb222', f'更新後頁面版本未升級：{cur_ver}'
            assert pg.locator('#gw-sw-update-toast').count() == 0, '更新完成後不應重跳通知'
            assert loads == 2, f'更新過程應只重載一次（實際 loads={loads}）'

            # 4. 模擬 CDN 邊緣節點吐回較舊的 v1 → 版本閘門必須擋下（不跳假更新、不重載）
            build_site(tmp / 'web', '2026.12.28-1000-aaaa111')
            pg.evaluate('async () => { const r = await navigator.serviceWorker.getRegistration(); if (r) await r.update(); }')
            pg.wait_for_timeout(700)
            assert pg.locator('#gw-sw-update-toast').count() == 0, '較舊 CDN 版本不應觸發假更新通知'
            assert loads == 2, f'較舊 CDN 版本絕不可觸發重載（實際 loads={loads}）'
            print('✓ 通過：Service Worker 端對端更新鏈（首裝靜默 → v2 彈窗 → 點擊單次重整升級 → 舊 CDN 版本被閘門攔截）')
        finally:
            ctx.close()


def main():
    shot_dir_env = os.environ.get('GW_SITE_SHOT_DIR', '').strip()
    shot_dir = pathlib.Path(shot_dir_env) if shot_dir_env else None
    if shot_dir:
        shot_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='gw-site-test-') as td:
        tmp = pathlib.Path(td)
        web = tmp / 'web'
        build_site(web, '2026.12.28-1000-aaaa111')
        httpd, port = start_server(web)
        try:
            url = f'http://127.0.0.1:{port}/tw-school-gongwen-autofill/'
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                try:
                    audit_rwd(browser, url, shot_dir)
                finally:
                    browser.close()
            audit_sw_e2e(tmp, port)
        finally:
            httpd.shutdown()


if __name__ == '__main__':
    main()
