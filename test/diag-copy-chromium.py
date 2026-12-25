"""真的 Chromium 載入外掛，出錯時按「📋 複製問題資訊」，剪貼簿內容只有版本、步驟、錯誤代碼。
用法：python test/diag-copy-chromium.py [截圖資料夾]
"""
import json
import pathlib
import sys
import tempfile
from playwright.sync_api import sync_playwright

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
ROOT = pathlib.Path(__file__).resolve().parent.parent
EXT = ROOT / 'extension'
VER = json.loads((EXT / 'manifest.json').read_text(encoding='utf-8'))['version']
SHOT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
SECRETS = ['王小明', '測試國小經費核定案', '1150009999']  # 虛構
BTN = 'button:has-text("複製問題資訊")'


def main():
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile, sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(profile, channel='chromium', headless=True, args=[
            f'--disable-extensions-except={EXT}', f'--load-extension={EXT}'])
        try:
            sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
            ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
            errors = []

            def open_page(url, body, width=1200):
                pg = ctx.new_page()
                pg.set_viewport_size({'width': width, 'height': 760})
                pg.on('pageerror', lambda e: errors.append(str(e)))
                pg.route(url.split('?')[0] + '**', lambda r: r.fulfill(content_type='text/html; charset=utf-8', body=f'<!doctype html><html><body>{body}</body></html>'))
                pg.goto(url, wait_until='domcontentloaded')
                pg.bring_to_front()
                return pg

            def copy_and_check(pg, name, code, selector=BTN):
                btn = pg.locator(selector).first
                btn.wait_for(state='visible', timeout=8000)
                if SHOT:
                    pg.screenshot(path=str(SHOT / f'{name}.png'))
                handle = btn.element_handle()
                btn.click()
                pg.wait_for_function('(b) => b.textContent.includes("已複製")', arg=handle, timeout=4000)
                txt = pg.evaluate('() => navigator.clipboard.readText()')
                assert f'v{VER}' in txt and code in txt, txt
                assert not [s for s in SECRETS if s in txt], txt
                print(f'通過：{name}，剪貼簿代碼 {code}，不含公文內容')
                return txt

            edms = open_page('https://edms.tycg.gov.tw/DocEditorHome', '<p>公文</p>')
            edms.wait_for_function("() => !!document.getElementById('gw-sign-host')", timeout=8000)
            edms.evaluate("""(m) => window.postMessage({ type: 'GW_SIGN_DONE', ok: false, msg: m, steps: ['便簽'] }, '*')""",
                          f'設定檔號時公文系統提示「{" ".join(SECRETS)}」，已安全暫停')
            print(copy_and_check(edms, '公文製作', 'F04'))

            sw.evaluate("""() => chrome.storage.local.set({
              archiveBatch: { active: true, queue: [{ docNo: '1150009999' }], done: [], current: '1150009999', stepTs: Date.now() - 1000, ts: Date.now() },
              lastArchive: { docNo: '1150009999', ok: false, msg: '✗ 歸檔沒有完成：憑證 PIN 碼沒有記住 王小明', ts: Date.now() } })""")
            odis = open_page('https://odis.tycg.gov.tw/USER/USER_LIST_WORK_Commit.aspx', """<input type="button" value="查 詢"><table>
              <tr><th>文號</th><th>主旨</th><th>結案方式</th><th>動作</th></tr>
              <tr><td onclick="OpenPopMenuUser(event,'a','1150009999')">1150009999<a onclick="EDOCWinOpen('1','g')">檢視</a></td>
              <td>測試國小經費核定案</td><td>存查</td><td><input type="image" onclick="void 0; 'EDMS_Open_File'"></td></tr></table>""")
            copy_and_check(odis, '批次歸檔', 'T05', '#gw-batch-bar ' + BTN)

            post = open_page('https://www.demo.tyc.edu.tw/modules/school/index.php?op=school_content_create&type=news', '<form id="myForm"><input id="content_title"><input type="file" id="content_files" multiple></form>')
            post.wait_for_function("() => [...document.querySelectorAll('*')].some((e) => e.shadowRoot && e.shadowRoot.querySelector('#file'))", timeout=8000)
            post.evaluate("() => { for (const e of document.querySelectorAll('*')) { const d = e.shadowRoot && e.shadowRoot.querySelector('#drawer, .drawer'); if (d) d.classList.add('open'); } }")
            post.locator('#file').set_input_files([{'name': '王小明名單.pdf', 'mimeType': 'application/pdf', 'buffer': b'not a pdf'}])
            print(copy_and_check(post, '校網面板', '錯誤代碼：'))
            assert not errors, errors
            print('✓ 全部通過')
        finally:
            ctx.close()


if __name__ == '__main__':
    main()
