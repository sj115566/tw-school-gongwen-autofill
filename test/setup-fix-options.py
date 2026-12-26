"""用真實 Chromium 驗證：出錯訊息帶過來後，「我的設定」會自己停在要改的那一格。

用法：python test/setup-fix-options.py [extension 資料夾]
"""
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import TimeoutError as PlaywrightTimeout, sync_playwright

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / (sys.argv[1] if len(sys.argv) > 1 else 'extension')
OUT = ROOT / 'test' / 'out'
results = []


def check(name, ok, extra=''):
    results.append(f"{'通過' if ok else '失敗'}：{name}{'' if ok or not extra else f'（{extra}）'}")


def save_and_wait(page, expect='已儲存並套用'):
    """按儲存後等畫面說「存好了」再往下：設定分兩筆寫入，只等固定時間的話，存檔慢一點就會在第二筆寫入前重新整理。"""
    page.click('#save')
    try:
        page.wait_for_function("t => (document.querySelector('#msg').textContent || '').includes(t)", arg=expect, timeout=8000)
    except PlaywrightTimeout:
        pass  # 等不到就往下，讓後面的檢查印出實際內容


CFG = """() => chrome.storage.local.set({ gwConfig: {
  version: 1, office: '教務處', title: '資訊組長', createUrl: '',
  classes: [{ cls: '019', name: '綜合業務', caseNo: '01' }],
  templates: [
    { label: '擬存參', text: '擬存參', level: '第二層決行' },
    { label: '會辦總務', text: '敬會總務處', level: '第一層決行', coUnits: [{ unit: '總務處', parent: '' }] },
    { label: '出差研習', text: '擬：參加研習', level: '第一層決行', coUnits: [{ unit: '曾主任', parent: '人事室' }] },
  ] } })"""

STATE = """() => {
  const a = document.activeElement;
  const card = a && a.closest('#tpl-list .tpl');
  const r = a.getBoundingClientRect();
  const tip = document.querySelector('.fix-tip');
  return {
    value: a.value, bad: a.classList.contains('bad'),
    card: card ? card.querySelector('.tpl-h b').textContent : '',
    label: a.getAttribute('aria-label') || '',
    inView: r.top >= 0 && r.bottom <= innerHeight,
    tip: tip ? tip.textContent : '', msg: document.querySelector('#msg').textContent,
    tour: document.querySelector('#tut-overlay').classList.contains('show'),
  };
}"""


def send_fix(page, fix):
    page.evaluate("(fix) => chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS', fix })", fix)


with sync_playwright() as pw, tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    ctx = pw.chromium.launch_persistent_context(
        tmp, channel='chromium', headless=True, viewport={'width': 1100, 'height': 700},
        args=[f'--disable-extensions-except={EXT}', f'--load-extension={EXT}'],
    )
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=15000)
    ext_id = sw.url.split('/')[2]
    errors = []
    # 第一次安裝會自己開一個設定頁，先關掉，才能驗「原本沒開」的情境
    ctx.new_page()
    tries = 40
    while tries and not any('options.html' in p.url for p in ctx.pages):
        ctx.pages[-1].wait_for_timeout(100)
        tries -= 1
    for opened in [p for p in ctx.pages if 'options.html' in p.url]:
        opened.close()
    sw.evaluate(CFG)

    # 情境一：設定頁原本沒開，出錯後打開
    sw.evaluate("""() => chrome.storage.local.set({ gwFix: { field: 'unit', tpl: '出差研習', unit: '曾主任',
      msg: '「曾主任」是範例字，請改成貴校實際會辦對象的全名', ts: Date.now() } })""")
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(f'chrome-extension://{ext_id}/options.html')
    page.wait_for_timeout(1500)
    s = page.evaluate(STATE)
    check('打開設定頁就停在「出差研習」的會辦對象，框紅、在畫面內', s['value'] == '曾主任' and s['bad'] and s['card'] == '範本 3' and s['inView'], str(s))
    check('欄位旁寫出要改什麼', '全名' in s['tip'], s['tip'])
    check('不被第一次導覽教學蓋住', not s['tour'])
    OUT.mkdir(exist_ok=True)
    page.screenshot(path=str(OUT / 'setup-fix.png'))

    # 改好存檔 → 告訴老師下一步
    page.keyboard.press('Control+a')
    page.keyboard.type('王小明')
    save_and_wait(page, '再按一次「出差研習」')
    s = page.evaluate("""() => ({ msg: document.querySelector('#msg').textContent, tip: !!document.querySelector('.fix-tip'), bad: document.querySelectorAll('.bad').length })""")
    check('存檔後提示回公文頁再按一次範本，紅框消失', '再按一次「出差研習」' in s['msg'] and not s['tip'] and s['bad'] == 0, str(s))

    # 情境二：設定頁已經開著，又出錯一次（走 background 的訊息）
    page.evaluate('() => window.scrollTo(0, 0)')
    send_fix(page, {'field': 'parent', 'tpl': '出差研習', 'unit': '王小明', 'msg': '公文系統找不到這個所屬單位'})
    page.wait_for_timeout(1500)
    s = page.evaluate(STATE)
    check('設定頁開著時也會跳到所屬單位那一格', s['value'] == '人事室' and s['bad'] and '所屬單位' in s['label'] and s['inView'] and s['card'] == '範本 3', str(s))

    # 沒改就按存檔 → 提醒那格還沒改
    save_and_wait(page, '還沒改')
    s = page.evaluate("""() => ({ msg: document.querySelector('#msg').textContent, tip: !!document.querySelector('.fix-tip') })""")
    check('沒改就存檔會提醒紅框還沒改', '還沒改' in s['msg'] and s['tip'], str(s))

    # 情境三：檔號
    send_fix(page, {'field': 'cls', 'msg': '還沒設定檔號'})
    page.wait_for_timeout(1500)
    s = page.evaluate(STATE)
    check('檔號問題會停在第一個檔號', s['value'] == '019' and s['bad'] and s['inView'], str(s))
    left = page.evaluate("() => chrome.storage.local.get('gwFix')")
    check('提示只用一次，不會下次開設定又跳', not left.get('gwFix'), str(left))
    check('設定頁沒有程式錯誤', not errors, str(errors))
    ctx.close()

print(EXT.name)
print('  ' + '\n  '.join(results))
sys.exit(0 if all(r.startswith('通過') for r in results) else 1)
