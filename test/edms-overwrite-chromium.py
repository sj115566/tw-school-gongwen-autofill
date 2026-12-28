"""便簽已經寫了不同內容時，選範本要先問要不要換掉；按「取消」不改內容、不動檔號、也不送出。

用真的 Chromium 開一個模擬的公文製作頁（檔號視窗、決行層級、便簽編輯器），從清單交接一路跑到填完。
空白便簽的樣子（只有一個 &nbsp;）、換行後會多出同名段落，都照 2026-11 實機看到的寫。

用法：python test/edms-overwrite-chromium.py
"""
import asyncio
import sys
from pathlib import Path

from playwright.async_api import async_playwright

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

ROOT = Path(__file__).resolve().parent.parent
MAIN_JS = (ROOT / 'extension' / 'edms-main.js').read_text(encoding='utf-8')
EDMS_JS = (ROOT / 'extension' / 'edms.js').read_text(encoding='utf-8')
results = []


def check(name, ok, extra=''):
    results.append((ok, f"{'通過' if ok else '失敗'}：{name}{('（' + str(extra) + '）') if extra and not ok else ''}"))


def para(html, first=True):
    # 真實便簽第一段才有 id，按 Enter 多出來的段落只有 prngroup
    return f'<div class="Content_F16pt_T0" contenteditable="true" {"id=不分段有項次 " if first else ""}prngroup="不分段有項次">{html}</div>'


PAGE = """<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>公文製作模擬頁</title></head><body>
<span>文號1150007509</span>
<div class="RadMenu" id="menu"></div>
<div id="side" %(side)s><div class="contentFormat" id="b-file">檔號</div><div class="contentFormat" id="b-level">決行層級</div></div>
<button type="button" id="b-sign">簽</button>
<ol id="檔號"><li data-bullet="保存年限：">%(keep)s</li></ol>
<div><select id="decisionSelector"><option>第二層決行</option></select><span class="ui-selectmenu-button">第二層決行</span></div>
<div id="paper">%(paper)s</div>
<script>
  window.log = { file: 0, save: 0, send: 0 };
  const paper = document.getElementById('paper');
  const wrap = (el) => el && ({ $: el, setHtml(h) { el.innerHTML = h; }, setText(t) { el.textContent = t; }, getText: () => el.textContent });
  const editor = {
    editable: () => ({ $: paper, findOne: (s) => wrap(paper.querySelector(s)) }),
    focus() {}, fire() {}, focusManager: { blur() {} },
    createRange: () => ({ moveToElementEditEnd() {}, select() {} }),
  };
  window.CKEDITOR = { instances: { editor1: editor } };
  window.$find = (id) => id === 'menu' && { findItemByText: (t) => ({
    get_visible: () => true, get_enabled: () => true,
    click() { if (t === '儲存') log.save += 1; if (t === '傳送') log.send += 1; } }) };
  document.getElementById('b-sign').addEventListener('click', () => { document.getElementById('side').hidden = false; });
  window.closeFile = () => {
    document.getElementById('file-win').remove();
    document.querySelector('ol li').textContent = '10';
    if (window.lateText) paper.firstElementChild.textContent = window.lateText; // 模擬草稿比較晚才載入
  };
  document.getElementById('b-file').addEventListener('click', () => {
    log.file += 1;
    const f = document.createElement('iframe');
    f.id = 'file-win';
    f.srcdoc = '<table><tr class="rgRow"><td>019</td><td>綜合業務</td></tr></table><input id="rtbcFILE_FK"><input id="rtbcCASE_NO"><button id="RadButtonOK" onclick="parent.closeFile()">確定</button>';
    document.body.appendChild(f);
  });
</script></body></html>"""

STUB = """
  window.__store = { signAutoSend: false, edmsGuideDismissed: true };
  window.__stat = 0;
  const listeners = [];
  window.chrome = {
    storage: {
      local: {
        get: () => Promise.resolve({ ...window.__store }),
        set: (o) => { Object.assign(window.__store, o); if (o.lastSign) (window.__signs = window.__signs || []).push(o.lastSign); return Promise.resolve(); },
        remove: (k) => { for (const x of [].concat(k)) delete window.__store[x]; return Promise.resolve(); },
      },
      onChanged: { addListener: (f) => listeners.push(f) },
    },
    runtime: { sendMessage: () => Promise.resolve({}) },
  };
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (o) { const r = attach.call(this, { ...o, mode: 'open' }); window.__root = r; return r; };
  globalThis.GW_CONFIGURED = true;
  globalThis.GW_FILE_CLASSES = [{ cls: '019', name: '綜合業務', caseNo: '01' }];
  globalThis.GW_SIGN_TEMPLATES = [{ label: '擬存參', text: '擬存參', level: '第二層決行' }];
  globalThis.GW_CONFIG_READY = Promise.resolve();
"""

HAND_IN = """(job) => {
  window.__signs = [];
  window.__store.pendingSign = { docNo: '1150007509', ts: Date.now(), level: '第二層決行', fileClass: '019', caseNo: '01', autoSend: false, ...job };
}"""
STATE = """() => ({
  paper: document.getElementById('paper').innerText.replace(/\\s+/g, ' ').trim(),
  log: window.log,
  sign: (window.__signs || [])[0] || null,
  toast: (window.__root.querySelector('.toast.show') || {}).innerText || '',
  guard: Number(window.__store.gwSignSuccessCount) > 0 || !!(window.__store.gwStats && window.__store.gwStats.sign > 0),
  err: !!window.__root.querySelector('.toast.show.err'),
  stat: JSON.stringify(window.__store.statSign || window.__store.gwStats || window.__store.stats || null),
})"""

HAND = '本案已於校務會議討論，擬請各處室配合辦理'
OTHERS = ('<div prngroup="不分段有項次" contenteditable="false">教務處意見甲</div>'
          '<section><div prngroup="不分段有項次" contenteditable="true">學務處意見乙</div></section>')
SIMPLE = {'label': '擬存參', 'text': '擬存參'}
REVIEW = {'label': '敬悉', 'text': '敬悉。', 'review': True, 'fileClass': ''}
MULTI = {'label': '出差研習', 'text': '擬：\n1.職將報名參加研習\n2.敬會人事主任'}


async def case(browser, paper, jobs, accept=True, side='', late='', keep=''):
    """依序交接 jobs；回傳每一件的（詢問內容, 結束狀態）"""
    page = await browser.new_page()
    asked = []

    async def on_dialog(d):
        asked.append(d.message)
        await (d.accept() if accept else d.dismiss())

    page.on('dialog', on_dialog)
    await page.set_content(PAGE % {'side': side, 'paper': paper, 'keep': keep})
    await page.evaluate(STUB)
    if late:
        await page.evaluate('(t) => { window.lateText = t; }', late)
    await page.add_script_tag(content=MAIN_JS)
    await page.add_script_tag(content=EDMS_JS)
    out = []
    for job in jobs:
        n = len(asked)
        await page.evaluate(HAND_IN, job)
        try:
            await page.wait_for_function('() => (window.__signs || []).length > 0', timeout=30000)
        except Exception:
            pass  # 等不到就往下，讓檢查印出實際狀態
        out.append((asked[n:], await page.evaluate(STATE)))
    await page.close()
    return out


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        jobs = {
            'cancel': case(browser, para(HAND), [{**SIMPLE, 'autoSend': True}], accept=False),
            'accept': case(browser, para(HAND), [SIMPLE]),
            'blank': case(browser, para('&nbsp;'), [SIMPLE]),
            'fresh': case(browser, para('&nbsp;'), [SIMPLE], side='hidden'),
            'same': case(browser, para('擬存參'), [SIMPLE]),
            'bullets': case(browser, para('擬：<ol><li>一、職將報名參加研習</li><li>二、敬會人事主任</li></ol>'), [MULTI]),
            'split': case(browser, para('&nbsp;') + para(HAND, first=False), [SIMPLE], accept=False),
            'splitok': case(browser, para('&nbsp;') + para(HAND, first=False), [SIMPLE]),
            'others': case(browser, para('&nbsp;') + OTHERS, [SIMPLE]),
            'ours': case(browser, para('&nbsp;'), [SIMPLE, MULTI]),
            'rv': case(browser, para('&nbsp;'), [REVIEW]),
            'rvsend': case(browser, para('&nbsp;'), [{**REVIEW, 'autoSend': True}]),
            'rvkeep': case(browser, para('&nbsp;'), [REVIEW], keep='10'),
            'rvcls': case(browser, para('&nbsp;'), [{**REVIEW, 'fileClass': '019'}]),
            'nocls': case(browser, para('&nbsp;'), [{**SIMPLE, 'fileClass': ''}]),
            'late': case(browser, para('&nbsp;'), [SIMPLE], accept=False, late=HAND),
        }
        done = dict(zip(jobs, await asyncio.gather(*jobs.values())))
        await browser.close()

    asked, s = done['cancel'][0]
    check('已有不同內容 → 先問一次，並寫出原本內容和範本名稱', len(asked) == 1 and HAND[:10] in asked[0] and '擬存參' in asked[0], asked)
    check('勾了自動傳送 → 詢問時提醒換掉後會自動傳送', len(asked) == 1 and '自動傳送' in asked[0], asked)
    check('按「取消」→ 原本內容、檔號都沒動，也沒有存檔或傳送', s['paper'] == HAND and s['log'] == {'file': 0, 'save': 0, 'send': 0}, s)
    check('按「取消」→ 提示已取消，不當成出錯，清單也不會顯示已送出',
          '已取消' in s['toast'] and not s['err'] and '✗' not in s['toast'] and s['sign'] and s['sign']['ok'] is False and s['sign']['sent'] is False, s)

    asked, s = done['accept'][0]
    check('按「確定」→ 換成範本內容並填完檔號', len(asked) == 1 and s['paper'] == '擬存參' and s['log']['file'] == 1 and s['sign'] and s['sign']['ok'] is True, [asked, s])
    check('沒勾自動傳送 → 詢問時不會說要自動傳送', len(asked) == 1 and '自動傳送' not in asked[0], asked)

    for key, name in (('blank', '空白便簽'), ('fresh', '剛按「簽」開出來的便簽'), ('same', '內容和範本相同')):
        asked, s = done[key][0]
        check(f'{name} → 不多問，直接填好', not asked and s['paper'] == '擬存參' and s['sign'] and s['sign']['ok'] is True, [asked, s])
    asked, s = done['bullets'][0]
    check('同一份多行範本（項次已存成文字）→ 不多問', not asked and s['sign'] and s['sign']['ok'] is True, [asked, s])
    asked, s = done['split'][0]
    check('字寫在換行後的第二段 → 也算有內容，會先問', len(asked) == 1 and HAND in s['paper'] and s['log']['file'] == 0, [asked, s])
    asked, s = done['splitok'][0]
    check('字寫在第二段，按「確定」→ 整份換成範本，不會混在一起', len(asked) == 1 and s['paper'] == '擬存參', [asked, s])
    asked, s = done['others'][0]
    check('畫面上別人寫的意見 → 不會問，也不會被清掉', not asked and s['paper'] == '擬存參 教務處意見甲 學務處意見乙', [asked, s])
    (a1, s1), (a2, s2) = done['ours']
    check('剛用範本填的內容，再換另一個範本 → 不多問', not a1 and not a2 and '敬會人事主任' in s2['paper'], [a1, a2, s2])
    asked, s = done['late'][0]
    check('草稿比較晚才載入 → 填內容前再確認一次，取消就保留原文', len(asked) == 1 and s['paper'] == HAND and '檔號' in s['toast'], [asked, s])

    asked, s = done['rv'][0]
    check('會辦沒設定檔號 → 照樣填好意見，不去動檔號', s['paper'] == '敬悉。' and s['log'] == {'file': 0, 'save': 0, 'send': 0} and s['sign'] and s['sign']['ok'] is True, s)
    check('會辦沒設定檔號 → 提醒檔號還沒填，不會說檔號已填好', '檔號還沒填' in s['toast'] and '便簽：檔號' not in s['toast'] and not s['err'], s['toast'])
    check('會辦沒設定檔號 → 不算進「第一份簽辦成功」，新手保護還在', not s['guard'], s)
    asked, s = done['rvsend'][0]
    check('會辦沒檔號卻勾了自動傳送 → 停在填好，不存檔也不傳送', s['paper'] == '敬悉。' and s['log'] == {'file': 0, 'save': 0, 'send': 0} and '沒有自動傳送' in s['toast'] and s['sign']['sent'] is False, s)
    asked, s = done['rvkeep'][0]
    check('便簽本來就有檔號 → 不去動它，也不提醒要補', s['paper'] == '敬悉。' and s['log']['file'] == 0 and '檔號還沒填' not in s['toast'] and s['sign']['ok'] is True, s)
    asked, s = done['rvcls'][0]
    check('有設定檔號的會辦 → 跟以前一樣填檔號', s['log']['file'] == 1 and s['paper'] == '敬悉。' and s['guard'], s)
    asked, s = done['nocls'][0]
    check('主辦簽辦沒有檔號 → 還是擋下來', s['paper'] == '' and s['log']['file'] == 0 and s['err'] and s['sign']['ok'] is False, s)

    print('\n'.join(t for _, t in results))
    sys.exit(0 if all(ok for ok, _ in results) else 1)


asyncio.run(main())
