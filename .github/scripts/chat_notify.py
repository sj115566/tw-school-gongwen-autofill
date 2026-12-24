"""把本專案的重要動靜推到維護者的 Google Chat 聊天室。

用法：
  python chat_notify.py event   有人留言、開議題、送 PR、複製專案時（由 GitHub 事件觸發）
  python chat_notify.py watch   定時比對：套件漏洞警報、各縣市 Fork 的新修改
  python chat_notify.py test    發一則測試訊息

聊天室網址只從環境變數 CHAT_WEBHOOK 讀取（GitHub Secrets），絕不寫進程式或印出來。
CHAT_DRY_RUN=1 時只印出訊息內容、不真的送出。
商店的上架、評論與退件由維護者信箱的小程式通知（商店會寄信，比這裡的定時檢查快）。
留言與評論都是外來文字：一律當純文字處理，不執行、也不當成格式或標記。"""
import concurrent.futures as cf
import html
import json
import os
import pathlib
import re
import sys
import urllib.request

sys.stdout.reconfigure(encoding='utf-8')
REPO = os.environ.get('GITHUB_REPOSITORY', 'cagoooo/tw-school-gongwen-autofill')
OWNER = REPO.split('/')[0]
REPO_URL = f'https://github.com/{REPO}'
STATE = pathlib.Path(os.environ.get('STATE_FILE', 'chat-watch-state.json'))


def http(url, data=None, headers=None):
    req = urllib.request.Request(url, data=data, headers={'User-Agent': 'Mozilla/5.0', **(headers or {})})
    with urllib.request.urlopen(req, timeout=25) as r:
        return r.read().decode('utf-8', 'replace')


def gh(path):
    h = {'Accept': 'application/vnd.github+json'}
    if os.environ.get('GITHUB_TOKEN'):
        h['Authorization'] = 'Bearer ' + os.environ['GITHUB_TOKEN']
    return json.loads(http('https://api.github.com/' + path, headers=h))


def plain(s, limit=300):
    s = re.sub(r'\s+', ' ', str(s or '')).strip()
    return s if len(s) <= limit else s[:limit] + '…'


def push(title, rows, url, button='打開看看'):
    """rows：[(標籤, 外來文字)]。摘要拿掉 <> 與格式符號，避免有人用 <users/all> 標記整個聊天室。"""
    summary = re.sub(r'[<>*_~`]', '', f"{title}｜" + '，'.join(f'{k}：{plain(v, 80)}' for k, v in rows))
    widgets = [{'decoratedText': {'topLabel': k, 'text': html.escape(plain(v)), 'wrapText': True}} for k, v in rows]
    widgets.append({'buttonList': {'buttons': [{'text': button, 'onClick': {'openLink': {'url': url}}}]}})
    body = {'text': summary, 'cardsV2': [{'cardId': 'gongwen', 'card': {
        'header': {'title': title, 'subtitle': '公文自動填入小幫手'}, 'sections': [{'widgets': widgets}]}}]}
    if os.environ.get('CHAT_DRY_RUN'):
        print(json.dumps(body, ensure_ascii=False))
        return
    hook = os.environ.get('CHAT_WEBHOOK', '').strip()
    if not hook.startswith('https://chat.googleapis.com/'):
        sys.exit('CHAT_WEBHOOK 沒有設定，或不是 Google Chat 的網址')
    try:
        http(hook, json.dumps(body).encode(), {'Content-Type': 'application/json; charset=utf-8'})
    except Exception as e:  # 不印網址
        sys.exit(f'推播失敗：{type(e).__name__} {getattr(e, "code", "")}')
    print('已推播一則')


def on_event():
    name = os.environ['GITHUB_EVENT_NAME']
    ev = json.loads(pathlib.Path(os.environ['GITHUB_EVENT_PATH']).read_text('utf-8'))
    who = ev['sender']['login']
    if who == OWNER or ev['sender'].get('type') == 'Bot':
        print('維護者自己或機器人的動作，不通知')
        return
    if name == 'issue_comment':
        i, c = ev['issue'], ev['comment']
        push('💬 有人留言', [('誰', who), ('哪一則', i['title']), ('內容', c['body'])], c['html_url'])
    elif name == 'issues':
        i = ev['issue']
        head = '🔁 問題被重新打開' if ev['action'] == 'reopened' else '🆕 有人開了新議題'
        push(head, [('誰', who), ('標題', i['title']), ('內容', i['body'] or '（沒有內文）')], i['html_url'])
    elif name == 'pull_request_target':
        p = ev['pull_request']
        push('🎁 有人送修改回來', [('誰', who), ('標題', p['title']), ('內容', p['body'] or '（沒有說明）')], p['html_url'])
    elif name == 'fork':
        f = ev['forkee']
        push('🍴 有人複製了專案', [('誰', who), ('專案', f['full_name'])], f['html_url'])


def read_fork(full):
    owner, res = full.split('/')[0], {}
    for b in gh(f'repos/{full}/branches?per_page=50'):
        c = gh(f"repos/{full}/compare/{OWNER}:main...{owner}:{b['name']}")
        if c['ahead_by']:
            res[b['name']] = {'sha': b['commit']['sha'], 'ahead': c['ahead_by'],
                              'last': plain(c['commits'][-1]['commit']['message'].split('\n')[0], 120)}
    return res


def read_alerts():
    """未解決的 Dependabot 警報，含 GitHub 自動略過的：pdf.js 列在開發套件會被略過，但它有打包進外掛。
    狀態檔只記編號，公開的執行紀錄也不印內容。"""
    return {str(a['number']): (a['dependency']['package']['name'], a['security_advisory']['severity'],
                               a['security_advisory']['summary'], a['html_url'])
            for a in gh(f'repos/{REPO}/dependabot/alerts?state=open,auto_dismissed&per_page=100')}


def attempt(fn, *a):
    try:
        return fn(*a)
    except Exception as e:
        print(f'讀取失敗 {fn.__name__}：{type(e).__name__}')
        return None


def watch():
    old = json.loads(STATE.read_text('utf-8')) if STATE.exists() else None
    with cf.ThreadPoolExecutor(6) as ex:
        alert_job = ex.submit(attempt, read_alerts)
        forks = attempt(gh, f'repos/{REPO}/forks?per_page=100') or []
        fork_jobs = {f['full_name']: ex.submit(attempt, read_fork, f['full_name']) for f in forks}
        alerts = alert_job.result()
        now = {k: j.result() for k, j in fork_jobs.items()}
    prev = old or {'forks': {}}
    new = {'forks': {**prev['forks'], **{k: v for k, v in now.items() if v is not None}},
           'alerts': sorted(alerts) if alerts is not None else prev.get('alerts')}

    if old:
        for name, branches in new['forks'].items():
            for b, v in branches.items():
                if (prev['forks'].get(name, {}).get(b) or {}).get('sha') != v['sha']:
                    push('🗺️ 縣市版本有新修改', [('專案', name), ('分支', b), ('最新一筆', v['last']), ('累計修改', f"{v['ahead']} 次")],
                         f'https://github.com/{name}/commits/{b}')
        if alerts is not None and prev.get('alerts') is not None:
            for n in sorted(set(alerts) - set(prev['alerts']), key=int):
                pkg, level, text, url = alerts[n]
                push('🛡️ 套件有漏洞警報', [('套件', pkg), ('嚴重程度', {'critical': '嚴重', 'high': '高', 'medium': '中', 'low': '低'}.get(level, level)),
                                     ('說明', text)], url, '看警報')

    changed = new != old
    if changed:
        STATE.write_text(json.dumps(new, ensure_ascii=False), 'utf-8')
    if os.environ.get('GITHUB_OUTPUT'):
        with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as f:
            f.write(f'changed={str(changed).lower()}\n')
    print(f"第一次執行，只記錄起點" if not old else '比對完成', f"Fork {len(new['forks'])} 個，警報{'讀取成功' if alerts is not None else '讀取失敗'}")


if __name__ == '__main__':
    mode = sys.argv[1]
    if mode == 'event':
        on_event()
    elif mode == 'watch':
        watch()
    elif mode == 'test':
        push('✅ 公文小幫手通知已接上', [('會通知什麼', '新留言、新議題、送回來的修改、新的複製、套件漏洞警報、縣市版本有新修改'),
                                ('提醒', '這是測試訊息，看到就代表成功了～')], REPO_URL, '打開公開專案')
