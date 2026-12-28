"""用真實 Chromium 驗證設定頁「我的會辦／核稿意見」：
1. 沒設定過時清單收起來，存別的設定不會不小心啟用
2. 啟用後帶出四個預設意見，會辦與核稿分兩組，可以改、刪、加、換順序，存檔與重新整理後都在
3. 漏填與重複會擋下，匯出匯入都帶著，手機寬度不會左右溢出
4. 存好的設定真的會用在公文系統的紫色選單
5. 套用處室主任範例時，意見放進這一區，擬辦範本和老師自己改過的意見都不會被換掉

用法：python test/review-templates-options.py
"""
import json
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

EXT = Path(__file__).resolve().parent.parent / 'extension'
results = []


def check(name, ok, extra=''):
    results.append(f"{'通過' if ok else '失敗'}：{name}{('（' + str(extra) + '）') if extra != '' and not ok else ''}")


LIST_PAGE = """<!doctype html><html><body>
<table><tr><td class="off">主辦公文(0)</td><td class="on">受會公文(1)</td><td class="off">決行公文(0)</td></tr></table>
<table><tr><td onclick="OpenPopMenuUser(event,'a','1150003333')">1150003333<a onclick="EDOCWinOpen('3','g')">檢視</a></td>
<td onclick="OpenPopMenuUser(event,'a','1150003333')">教務處</td>
<td onclick="OpenPopMenuUser(event,'a','1150003333')">校慶活動相關事宜</td>
<td><input type="button" onclick="window.opened=1;/*EDMS_Open_File('3')*/"></td></tr></table></body></html>"""

with sync_playwright() as pw, tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    ctx = pw.chromium.launch_persistent_context(
        tmp, channel='chromium', headless=True,
        args=[f'--disable-extensions-except={EXT}', f'--load-extension={EXT}'],
    )
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=15000)
    url = f"chrome-extension://{sw.url.split('/')[2]}/options.html"
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url)
    page.evaluate("() => localStorage.setItem('gwTourDone', '1')")
    page.reload()
    # 檔號列要等設定讀完才會出現；太早填字會被載入的內容蓋掉
    page.wait_for_selector('#cls-list .cls-row')
    saved = lambda: page.evaluate("async () => (await chrome.storage.local.get('gwConfig')).gwConfig")
    labels = lambda g: page.eval_on_selector_all(f'#rv-{g} .rv-row', "rows => rows.map(r => r.querySelector('input').value)")

    def save(expect='已儲存'):
        page.evaluate("() => { document.querySelector('#msg').textContent = ''; }")
        page.click('#save')
        page.wait_for_function("t => { const m = document.querySelector('#msg').textContent; return m && m.includes(t); }", arg=expect, timeout=4000)
        return page.text_content('#msg')

    # 1. 還沒設定
    check('沒設定過：開關是關的、清單收起來', not page.is_checked('#review-on') and not page.is_visible('#rv-body'))
    check('會辦／核稿意見標題不寫成主任專用（承辦人也會收到受會公文）', '主任' not in page.locator('#h-rv').inner_text(), page.locator('#h-rv').inner_text())
    page.fill('#title', '教務主任')
    page.fill('#cls-list .cls-row input:first-of-type', '019')
    save()
    check('沒碰新區就存檔 → 不會寫入新設定，紫色選單維持原樣', 'reviewTemplates' not in saved(), saved().get('reviewTemplates'))

    # 2. 啟用
    page.check('#review-on')
    check('打開後帶出四個預設意見，都在會辦組', labels('co') == ['敬悉', '本處室無意見', '配合辦理', '同意會辦'], labels('co'))
    check('核稿組一開始是空的，讓老師自己加', labels('check') == [], labels('check'))
    row = page.locator('#rv-co .rv-row').first
    row.locator('input').fill('知悉')
    row.locator('textarea').fill('知悉，配合辦理')
    page.locator('#rv-co .rv-row').nth(1).get_by_role('button', name='刪除').click()
    page.locator('#rv-co .rv-row').nth(2).get_by_role('button', name='上移').click()
    check('可以改、刪、換順序', labels('co') == ['知悉', '同意會辦', '配合辦理'], labels('co'))
    page.click('#rv-add-check')
    row = page.locator('#rv-check .rv-row').first
    row.locator('textarea').fill('如擬')
    msg = save('⚠')
    check('核稿漏填名稱會擋下並說清楚', '核稿' in msg and '按鈕名稱' in msg, msg)
    row.locator('input').fill('如擬')
    row.locator('textarea').fill('')
    msg = save('⚠')
    check('有名稱沒內容會擋下', '如擬' in msg and '內容' in msg, msg)
    row.locator('textarea').fill('如擬')
    row.locator('select').select_option('第一層決行')
    page.click('#rv-add-check')
    dup = page.locator('#rv-check .rv-row').nth(1)
    dup.locator('input').fill('如擬')
    dup.locator('textarea').fill('同意')
    msg = save('⚠')
    check('同一組重複名稱會擋下', '如擬' in msg and '兩個' in msg, msg)
    dup.locator('input').fill('同意')
    msg = save()
    rv = saved()['reviewTemplates']
    check('存檔後會辦、核稿分兩組存', rv['on'] is True and [t['label'] for t in rv['co']] == ['知悉', '同意會辦', '配合辦理'] and [t['label'] for t in rv['check']] == ['如擬', '同意'], json.dumps(rv, ensure_ascii=False))
    check('決行層級有存到', rv['check'][0]['level'] == '第一層決行')
    check('擬辦範本沒有被動到', len(saved()['templates']) == 7 and all(t['label'] not in ('知悉', '如擬') for t in saved()['templates']))
    page.reload()
    page.wait_for_selector('#rv-check .rv-row')
    check('重新整理後還在', page.is_checked('#review-on') and labels('co') == ['知悉', '同意會辦', '配合辦理'] and labels('check') == ['如擬', '同意'])

    # 3. 匯出匯入、手機寬度
    with page.expect_download() as dl:
        page.click('#export')
    exported = json.loads(Path(dl.value.path()).read_text(encoding='utf-8'))
    check('匯出檔帶著這一區', exported.get('reviewTemplates') == rv)
    exported['reviewTemplates']['co'] = [{'label': '匯入的意見', 'text': '匯入的內容', 'level': '第二層決行'}]
    page.set_input_files('#import-file', {'name': 'a.json', 'mimeType': 'application/json', 'buffer': json.dumps(exported, ensure_ascii=False).encode('utf-8')})
    page.wait_for_function("() => document.querySelector('#msg').textContent.includes('已匯入')")
    check('匯入檔會帶進來', labels('co') == ['匯入的意見'], labels('co'))
    page.click('#reload')
    page.wait_for_function("() => document.querySelector('#msg').textContent.includes('已還原')")
    for w in (375, 768, 1280):
        page.set_viewport_size({'width': w, 'height': 900})
        over = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
        check(f'{w}px 寬不會左右溢出', over <= 0, over)

    # 4. 公文系統的紫色選單
    page.wait_for_function("() => document.querySelectorAll('#rv-co .rv-row').length === 3")
    odis = ctx.new_page()
    odis.on('pageerror', lambda e: errors.append(str(e)))
    odis.route('https://odis.tycg.gov.tw/USER/USER_LIST_WORK.aspx', lambda r: r.fulfill(content_type='text/html; charset=utf-8', body=LIST_PAGE))
    odis.goto('https://odis.tycg.gov.tw/USER/USER_LIST_WORK.aspx', wait_until='domcontentloaded')
    odis.click('.gw-btn.sign.review')
    heads = odis.eval_on_selector_all('.gw-signmenu .gw-sm-g', 'e => e.map(x => x.textContent.trim())')
    n = odis.locator('.gw-signmenu .gw-sm-tpl[data-i]').count()
    check('公文系統紫色選單：兩組標題、只有這五個意見', heads == ['會辦意見', '核稿意見'] and n == 5, (heads, n))
    menu_head = odis.locator('.gw-signmenu .gw-sm-h').inner_text()
    check('公文系統紫色選單標題不寫成處室主管專用', '主管' not in menu_head and '主任' not in menu_head, menu_head)
    check('公文系統紫色選單：自動傳送沒有打勾', not odis.is_checked('.gw-signmenu input[name=gw-auto]'))

    # 關掉就恢復原樣，但打好的字還留著
    page.uncheck('#review-on')
    save()
    rv = saved()['reviewTemplates']
    check('關掉後打好的意見還留著', rv['on'] is False and len(rv['co']) == 3 and len(rv['check']) == 2, json.dumps(rv, ensure_ascii=False))
    odis.keyboard.press('Escape')
    odis.click('.gw-btn.sign.review')
    txt = odis.text_content('.gw-signmenu')
    check('關掉後公文系統的紫色選單馬上恢復原樣', '本處室無意見' in txt and '擬存參' in txt and '知悉' not in txt, txt)

    # 只收受會公文的老師：有開會辦意見就可以不填檔號
    page.bring_to_front()
    page.fill('#cls-list .cls-row input:first-of-type', '')
    msg = save('⚠')
    check('沒開會辦意見又沒填檔號 → 照舊擋下來', '至少填一個檔號' in msg, msg)
    page.check('#review-on')
    msg = save()
    check('有開會辦意見 → 不填檔號也能存', saved()['classes'] == [] and saved()['reviewTemplates']['on'] is True, msg)
    check('存好後說清楚：會辦可以用，主辦簽辦還要填檔號', '會辦' in msg and '主辦' in msg and '檔號' in msg and '0 個檔號' not in msg, msg)
    page.reload()
    page.wait_for_selector('#cls-list .cls-row')
    check('重新整理後檔號仍是空的，意見還在', page.input_value('#cls-list .cls-row input:first-of-type') == '' and len(labels('co')) == 3, labels('co'))
    page.fill('#cls-list .cls-row input:first-of-type', '019')
    page.uncheck('#review-on')
    save()

    # 5. 處室主任一鍵範例（先把設定頁拉回前面：背景分頁會被瀏覽器放慢，每按一下要等 2 秒）
    odis.close()
    page.bring_to_front()
    page.evaluate("""async () => {
      const c = (await chrome.storage.local.get('gwConfig')).gwConfig;
      delete c.reviewTemplates;
      c.templates = [{ label: '我自己的範本', text: '擬依說明辦理', level: '第二層決行' }];
      await chrome.storage.local.set({ gwConfig: c });
    }""")
    page.reload()
    page.wait_for_selector('#cls-list .cls-row')
    page.wait_for_function("() => document.querySelectorAll('#tpl-list .tpl').length === 1")
    preset = lambda k: page.click(f'[data-director-preset="{k}"]')
    mine = lambda: page.eval_on_selector_all('#tpl-list .tpl', "e => e.map(x => x.querySelector('input').value)")
    preset('acad_dir')
    check('套用主任範例：擬辦範本沒有被換掉', mine() == ['我自己的範本'], mine())
    check('套用主任範例：意見放進會辦、核稿兩組，自動啟用', page.is_checked('#review-on') and '本處無意見，敬悉' in labels('co') and '如擬' in labels('check') and '如擬' not in labels('co'), (labels('co'), labels('check')))
    check('套用主任範例：處室職稱有帶入', page.input_value('#office') == '教務處' and page.input_value('#title') == '教務主任')
    first = labels('co') + labels('check')
    preset('stud_dir')
    check('還沒改過就換另一位主任的範例 → 整組換過去，不會越疊越多', '依計畫辦理，請留意期程' in first and '依計畫辦理，請留意期程' not in labels('check') and page.input_value('#title') == '學務主任', labels('check'))
    page.locator('#rv-co .rv-row').first.locator('input').fill('我改過的意見')
    preset('gen_dir')
    now = labels('co') + labels('check')
    check('自己改過之後再套用 → 改過的留著，只補沒有的', '我改過的意見' in now and '同意動支，請依規定核銷' in now and labels('check').count('如擬') == 1, now)
    bad = []
    for k in ('acad_dir', 'stud_dir', 'gen_dir', 'coun_dir', 'hr_dir', 'acct_dir'):
        page.click('#reload')
        page.wait_for_function("() => document.querySelector('#msg').textContent.includes('已還原') && !document.querySelector('#review-on').checked")
        preset(k)
        if not labels('co') or not labels('check'):
            bad.append((k, labels('co'), labels('check')))
        preset(k)
        msg = save('')
        if '已儲存' not in msg:
            bad.append((k, msg))
        page.evaluate("async () => { const c = (await chrome.storage.local.get('gwConfig')).gwConfig; delete c.reviewTemplates; await chrome.storage.local.set({ gwConfig: c }); }")
        page.wait_for_timeout(450)
    check('六位主任的範例兩組都有內容，連按兩次也能正常存檔', not bad, bad)
    check('整個過程沒有程式錯誤', not errors, errors)
    ctx.close()

print('\n'.join(results))
sys.exit(0 if all(r.startswith('通過') for r in results) else 1)
