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
import time
import urllib.error
import urllib.request

sys.stdout.reconfigure(encoding='utf-8')
REPO = os.environ.get('GITHUB_REPOSITORY', 'cagoooo/tw-school-gongwen-autofill')
OWNER = REPO.split('/')[0]
REPO_URL = f'https://github.com/{REPO}'
STATE = pathlib.Path(os.environ.get('STATE_FILE', 'chat-watch-state.json'))
# 縣市夥伴自己開的獨立專案（不是 Fork，forks API 抓不到），一併定時追蹤提交與 Release
EXTRA_REPOS = (
    'mickey811teaching/tainan-gongwen',
    'waibaba-fifi/ntpc-gongwen-autofill',
)
GAP = 1.5  # Google Chat 同一個聊天室每秒大約只收 1 則，每則之間要停一下
RETRY_WAITS = (2, 4, 8, 16)  # 被擋或對方暫時出錯時，等幾秒再試
last_try = None


class PushFailed(Exception):
    def __init__(self, reason, busy):
        super().__init__(reason)
        self.busy = busy  # True＝對方太忙，後面的先不要再送


def send(hook, data):
    """送一則：和上一則隔開，太快被擋（429）或對方暫時出錯（5xx）就等一下再試。錯誤訊息不含網址。"""
    global last_try
    for wait in (*RETRY_WAITS, None):
        if last_try is not None:
            time.sleep(max(0, last_try + GAP - time.monotonic()))
        last_try = time.monotonic()
        try:
            return http(hook, data, {'Content-Type': 'application/json; charset=utf-8'})
        except urllib.error.HTTPError as e:
            busy = e.code == 429 or e.code >= 500
            if not busy or wait is None:
                raise PushFailed(f'HTTPError {e.code}', busy) from None
            after = str((e.headers or {}).get('Retry-After') or '')
            wait = max(wait, min(int(after), 30) if after.isdigit() else 0)
            print(f'對方回 {e.code}，{wait} 秒後再試')
            time.sleep(wait)
        except Exception as e:  # 連線中斷時不確定有沒有送到，不馬上重送
            raise PushFailed(type(e).__name__, True) from None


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


def push(title, rows, url, button='打開看看', raise_error=False):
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
        send(hook, json.dumps(body).encode())
    except PushFailed as e:
        if raise_error:
            raise
        sys.exit(f'推播失敗：{e}')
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


def read_standalone(full):
    """讀取獨立專案（非 Fork）各分支最新一筆提交。"""
    res = {}
    for b in gh(f'repos/{full}/branches?per_page=50'):
        sha = b['commit']['sha']
        cs = gh(f'repos/{full}/commits?sha={sha}&per_page=1')
        msg = cs[0]['commit']['message'].split('\n')[0] if isinstance(cs, list) and cs else ''
        res[b['name']] = {'sha': sha, 'last': plain(msg, 120)}
    return res


def read_release(full):
    """讀取該 Fork 最新一筆正式發布（GitHub Release，排除草稿）。"""
    items = gh(f'repos/{full}/releases?per_page=3')
    if not isinstance(items, list):
        return None
    for rel in items:
        if not isinstance(rel, dict) or rel.get('draft'):
            continue
        tag = str(rel.get('tag_name') or '').strip()
        if tag:
            return {
                'tag': tag,
                'name': plain(rel.get('name') or tag, 100),
                'url': str(rel.get('html_url') or f'https://github.com/{full}/releases'),
            }
    return {}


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


def collect_forks(root_repo=REPO, max_depth=3, max_repos=100):
    """抓直接 Fork 與衍生出來的孫代／曾孫代 Fork（最多三層），保留上層來源避免漏追。"""
    seen, out = {root_repo}, []
    queue = [(root_repo, 1)]
    while queue and len(out) < max_repos:
        repo, depth = queue.pop(0)
        items = attempt(gh, f'repos/{repo}/forks?per_page=100') or []
        for f in items:
            full = f.get('full_name')
            if not full or full in seen:
                continue
            seen.add(full)
            out.append({**f, '_parent': repo, '_depth': depth})
            if len(out) >= max_repos:
                break
            if depth < max_depth and (f.get('forks_count') or 0) > 0:
                queue.append((full, depth + 1))
    return out


def watch():
    old = json.loads(STATE.read_text('utf-8')) if STATE.exists() else None
    with cf.ThreadPoolExecutor(6) as ex:
        alert_job = ex.submit(attempt, read_alerts)
        forks = collect_forks(REPO, max_depth=3)
        fork_meta = {f['full_name']: (f.get('_parent', REPO), int(f.get('_depth', 1))) for f in forks}
        fork_jobs = {f['full_name']: ex.submit(attempt, read_fork, f['full_name']) for f in forks}
        standalone_jobs = {name: ex.submit(attempt, read_standalone, name) for name in EXTRA_REPOS}
        rel_targets = [f['full_name'] for f in forks] + list(EXTRA_REPOS)
        rel_jobs = {name: ex.submit(attempt, read_release, name) for name in rel_targets}
        alerts = alert_job.result()
        now = {k: j.result() for k, j in fork_jobs.items()}
        st_now = {k: j.result() for k, j in standalone_jobs.items()}
        rel_now = {k: j.result() for k, j in rel_jobs.items()}
    prev = old or {'forks': {}, 'alerts': None}
    prev_rel = prev.get('releases') or {}
    prev_st = prev.get('standalone') or {}
    new_rel = dict(prev_rel)
    for k, v in rel_now.items():
        if v is None:
            continue
        if v.get('tag'):
            new_rel[k] = v['tag']
    new_st = {**prev_st, **{k: v for k, v in st_now.items() if v is not None}}
    new = {'forks': {**prev['forks'], **{k: v for k, v in now.items() if v is not None}},
           'alerts': sorted(alerts) if alerts is not None else prev.get('alerts')}
    if new_rel or 'releases' in prev:
        new['releases'] = new_rel
    if EXTRA_REPOS or 'standalone' in prev:
        new['standalone'] = new_st

    # 要通知的先從紀錄裡留白，送出一則才補上一則；中途失敗時下次只補送剩下的，不會重複也不會漏
    done = json.loads(json.dumps(new))
    todo = []
    if old:
        for name, branches in new['forks'].items():
            parent, depth = fork_meta.get(name, (REPO, 1))
            src_row = [('來源', f'自 {parent} 衍生（第 {depth} 代）')] if depth >= 2 else []
            if not branches and depth >= 2 and name not in prev['forks']:
                del done['forks'][name]
                todo.append((
                    (f'🌱 出現第 {depth} 代衍生複製', [('專案', name), ('複製自', parent)], f'https://github.com/{name}'),
                    lambda name=name: done['forks'].setdefault(name, {}),
                ))
            for b, v in branches.items():
                before = prev['forks'].get(name, {}).get(b)
                if (before or {}).get('sha') != v['sha']:
                    if before:
                        done['forks'][name][b] = before
                    else:
                        del done['forks'][name][b]
                    rows = [('專案', name), *src_row, ('分支', b), ('最新一筆', v['last']), ('累計修改', f"{v['ahead']} 次")]
                    todo.append((('🗺️ 縣市版本有新修改', rows, f'https://github.com/{name}/commits/{b}'),
                                 lambda name=name, b=b, v=v: done['forks'][name].update({b: v})))
        for name, branches in (new.get('standalone') or {}).items():
            if name not in prev_st:
                continue  # 新加入的獨立專案第一次只記起點，之後有新提交才通知
            for b, v in branches.items():
                before = prev_st.get(name, {}).get(b)
                if (before or {}).get('sha') != v['sha']:
                    if before:
                        done['standalone'][name][b] = before
                    else:
                        del done['standalone'][name][b]
                    rows = [('專案', name), ('來源', '獨立專案（非 Fork）'), ('分支', b), ('最新一筆', v['last'] or '（無說明）')]
                    todo.append((('🗺️ 縣市版本有新修改', rows, f'https://github.com/{name}/commits/{b}'),
                                 lambda name=name, b=b, v=v: done['standalone'][name].update({b: v})))
        for name, rel in rel_now.items():
            if not rel or not rel.get('tag'):
                continue
            if name in EXTRA_REPOS and name not in prev_st:
                continue  # 新加入的獨立專案既有 Release 只記起點
            tag = rel['tag']
            before_tag = prev_rel.get(name)
            if before_tag != tag:
                if before_tag:
                    done['releases'][name] = before_tag
                else:
                    done['releases'].pop(name, None)
                if name in EXTRA_REPOS:
                    src_row = [('來源', '獨立專案（非 Fork）')]
                else:
                    parent, depth = fork_meta.get(name, (REPO, 1))
                    src_row = [('來源', f'自 {parent} 衍生（第 {depth} 代）')] if depth >= 2 else []
                ver_text = f"{rel['name']}（{tag}）" if rel['name'] and tag not in rel['name'] else (rel['name'] or tag)
                todo.append((
                    ('📦 縣市版本發布新版', [('專案', name), *src_row, ('版本', ver_text)], rel['url'], '下載／查看'),
                    lambda name=name, tag=tag: done.setdefault('releases', {}).update({name: tag}),
                ))
        if alerts is not None and prev.get('alerts') is not None:
            for n in sorted(set(alerts) - set(prev['alerts']), key=int):
                done['alerts'].remove(n)
                pkg, level, text, url = alerts[n]
                todo.append((('🛡️ 套件有漏洞警報', [('套件', pkg), ('嚴重程度', {'critical': '嚴重', 'high': '高', 'medium': '中', 'low': '低'}.get(level, level)),
                                              ('說明', text)], url, '看警報'), lambda n=n: done.update(alerts=sorted([*done['alerts'], n]))))

    sent = 0
    start = time.monotonic()
    for args, mark in todo:
        if time.monotonic() - start > 150:  # 流程上限五分鐘，留時間存紀錄
            break
        try:
            push(*args, raise_error=True)
        except PushFailed as e:
            print(f'推播失敗：{e}')
            if e.busy:
                break
            continue
        mark()
        sent += 1

    changed = done != old
    if changed:
        STATE.write_text(json.dumps(done, ensure_ascii=False), 'utf-8')
    if os.environ.get('GITHUB_OUTPUT'):
        with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as f:
            f.write(f'changed={str(changed).lower()}\n')
    print('比對完成' if old else '第一次執行，只記錄起點', f"Fork {len(new['forks'])} 個，警報{'讀取成功' if alerts is not None else '讀取失敗'}")
    if sent < len(todo):
        sys.exit(f'還有 {len(todo) - sent} 則沒送出，下次檢查會再送')


if __name__ == '__main__':
    mode = sys.argv[1]
    if mode == 'event':
        on_event()
    elif mode == 'watch':
        watch()
    elif mode == 'test':
        push('✅ 公文小幫手通知已接上', [('會通知什麼', '新留言、新議題、送回來的修改、新的複製、套件漏洞警報、縣市版本有新修改'),
                                ('提醒', '這是測試訊息，看到就代表成功了～')], REPO_URL, '打開公開專案')
