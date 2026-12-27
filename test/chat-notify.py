"""通知維護者的小程式（.github/scripts/chat_notify.py）測試：間隔、被擋重試、逐則記錄。

不會連網路，也不會真的等待：聊天室、GitHub 與時鐘都用假的。
起因：2026-12-24 一次有兩則要通知，第二則被 Google Chat 回 429，整次失敗又沒存紀錄，下次會重複送第一則。

用法：python test/chat-notify.py
"""
import contextlib
import importlib.util
import io
import json
import os
import sys
import tempfile
import types
import urllib.error
import urllib.request
from pathlib import Path

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

ROOT = Path(__file__).resolve().parent.parent
HOOK = 'https://chat.googleapis.com/v1/spaces/FAKE/messages?key=fake-key&token=fake-token'
results = []


def check(name, ok, extra=''):
    results.append(bool(ok))
    print(f"{'通過' if ok else '失敗'}：{name}{('（' + str(extra) + '）') if extra and not ok else ''}")


def load():
    spec = importlib.util.spec_from_file_location('chat_notify', ROOT / '.github' / 'scripts' / 'chat_notify.py')
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


class World:
    """answer(第幾次送, 訊息文字) 回傳 200 或錯誤代碼；也可回傳 (代碼, Retry-After 秒數)。"""

    def __init__(self, tmp, forks=None, alerts=None, answer=None, standalone=None):
        self.forks, self.alerts, self.answer = forks or {}, alerts or {}, answer or (lambda n, t: 200)
        self.standalone = standalone
        self.clock, self.sent, self.tries, self.sleeps = 1000.0, [], [], []
        self.state, self.output = Path(tmp) / 'state.json', Path(tmp) / 'out.txt'
        self.m = m = load()
        m.STATE = self.state
        m.time = types.SimpleNamespace(monotonic=lambda: self.clock, sleep=self.sleep)
        m.gh = lambda path: [{'full_name': k} for k in self.forks]
        m.read_fork = lambda full: self.forks[full]
        m.read_alerts = lambda: self.alerts
        if standalone is None:
            m.EXTRA_REPOS = ()
        else:
            m.EXTRA_REPOS = tuple(standalone.keys())
            m.read_standalone = lambda full: self.standalone[full]

    def sleep(self, sec):
        self.sleeps.append(sec)
        self.clock += sec

    def urlopen(self, req, timeout=0):
        assert req.full_url == HOOK, '測試不可以連到別的地方'
        text = json.loads(req.data)['text']
        self.tries.append((self.clock, text))
        got = self.answer(len(self.tries), text)
        code, after = got if isinstance(got, tuple) else (got, None)
        if code != 200:
            raise urllib.error.HTTPError(req.full_url, code, 'x', {'Retry-After': str(after)} if after else {}, None)
        self.sent.append(text)
        return contextlib.closing(io.BytesIO(b'{}'))

    def run(self, fn):
        self.output.write_text('', 'utf-8')
        env = {'CHAT_WEBHOOK': HOOK, 'GITHUB_OUTPUT': str(self.output)}
        old_env = {k: os.environ.get(k) for k in (*env, 'CHAT_DRY_RUN')}
        os.environ.update(env)
        os.environ.pop('CHAT_DRY_RUN', None)
        old_open, urllib.request.urlopen = urllib.request.urlopen, self.urlopen
        buf, code = io.StringIO(), 0
        try:
            with contextlib.redirect_stdout(buf):
                fn(self.m)
        except SystemExit as e:
            code = 0 if e.code in (None, 0) else 1
            buf.write(str(e.code))
        finally:
            urllib.request.urlopen = old_open
            for k, v in old_env.items():
                os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)
        self.log = buf.getvalue()
        return code

    def saved(self):
        return json.loads(self.state.read_text('utf-8'))

    def changed(self):
        return 'changed=true' in self.output.read_text('utf-8')


def br(sha, ahead=1):
    return {'sha': sha, 'ahead': ahead, 'last': '修改 ' + sha}


BASE = {'forks': {'a/x': {'main': br('a1')}, 'b/x': {'main': br('b1')}}, 'alerts': ['1']}
ALERT = {'1': ('old', 'low', '舊的', 'https://example.com/1'), '2': ('pkg2', 'high', '新的', 'https://example.com/2')}
NOW = {'a/x': {'main': br('a2')}, 'b/x': {'main': br('b2')}, 'c/x': {'feat': br('c1')}}


def world(tmp, base=BASE, **kw):
    w = World(tmp, **kw)
    if base:
        w.state.write_text(json.dumps(base), 'utf-8')
    return w


with tempfile.TemporaryDirectory() as t:
    w = world(t, forks=NOW, alerts=ALERT)
    code = w.run(lambda m: m.watch())
    gaps = [b[0] - a[0] for a, b in zip(w.tries, w.tries[1:])]
    check('一次有四則時全部送出', code == 0 and len(w.sent) == 4, w.log)
    check('每則之間至少隔 1 秒以上', gaps and min(gaps) > 1, gaps)
    check('全部送出後紀錄等於最新狀態', w.saved() == {'forks': NOW, 'alerts': ['1', '2']} and w.changed(), w.saved())
    n = len(w.sent)
    code = w.run(lambda m: m.watch())
    check('沒有新變化就不通知、也不重存', code == 0 and len(w.sent) == n and not w.changed(), w.log)

with tempfile.TemporaryDirectory() as t:
    w = world(t, forks=NOW, alerts=ALERT, answer=lambda n, text: 429 if n in (2, 3) else 200)
    code = w.run(lambda m: m.watch())
    check('被擋（429）會等一下再試，最後全部送到、沒有重複', code == 0 and len(w.sent) == 4 and len(set(w.sent)) == 4, w.log)
    waits = [b[0] - a[0] for a, b in zip(w.tries[1:3], w.tries[2:4])]
    check('重試等待越來越久', waits[1] > waits[0] >= 1, waits)

with tempfile.TemporaryDirectory() as t:
    w = world(t, forks=NOW, alerts=ALERT, answer=lambda n, text: 429 if n > 1 else 200)
    start = w.clock
    code = w.run(lambda m: m.watch())
    first = list(w.sent)
    s = w.saved()
    check('一直被擋時：這次亮紅燈，但已送出的那一則有記下來', code == 1 and len(first) == 1 and w.changed(), w.log)
    check('一直被擋時：沒送出的不可以記成已送', [s['forks']['a/x'], s['forks']['b/x'], s['forks'].get('c/x', {}), s['alerts']]
          == [NOW['a/x'], BASE['forks']['b/x'], {}, ['1']], s)
    check('一直被擋時不會乾等超過三分鐘（流程上限五分鐘）', w.clock - start < 180, w.clock - start)
    w.answer = lambda n, text: 200
    code = w.run(lambda m: m.watch())
    check('下一次只補送剩下的三則，第一則不重複', code == 0 and len(w.sent) == 4 and len(set(w.sent)) == 4 and w.saved() == {'forks': NOW, 'alerts': ['1', '2']}, w.log)

with tempfile.TemporaryDirectory() as t:
    w = world(t, forks=NOW, alerts=ALERT, answer=lambda n, text: 400 if 'b/x' in text else 200)
    code = w.run(lambda m: m.watch())
    check('其中一則內容有問題（400）不重試，也不會擋住其他則', code == 1 and len(w.sent) == 3 and len(w.tries) == 4, w.log)
    check('有問題的那則留到下次', w.saved()['forks']['b/x'] == BASE['forks']['b/x'] and w.saved()['alerts'] == ['1', '2'], w.saved())

with tempfile.TemporaryDirectory() as t:
    w = world(t, forks={'a/x': {'main': br('a2')}, 'b/x': {}}, alerts={'1': ALERT['1']}, answer=lambda n, text: (429, 7) if n == 1 else 200)
    code = w.run(lambda m: m.watch())
    check('Google 有說要等幾秒就照等', code == 0 and w.tries[1][0] - w.tries[0][0] >= 7, w.tries)
    check('對方刪掉分支只更新紀錄、不通知', len(w.sent) == 1 and w.saved()['forks']['b/x'] == {}, w.saved())

with tempfile.TemporaryDirectory() as t:
    w = world(t, base=None, forks=NOW, alerts=ALERT)
    code = w.run(lambda m: m.watch())
    check('第一次執行只記起點、不通知', code == 0 and not w.sent and w.saved() == {'forks': NOW, 'alerts': ['1', '2']} and w.changed(), w.log)

with tempfile.TemporaryDirectory() as t:
    w = world(t, forks=NOW, alerts=ALERT)
    w.m.read_fork = lambda full: (_ for _ in ()).throw(OSError('x')) if full == 'b/x' else NOW[full]
    w.m.read_alerts = lambda: (_ for _ in ()).throw(OSError('x'))
    code = w.run(lambda m: m.watch())
    check('某個來源讀取失敗時沿用舊紀錄', code == 0 and len(w.sent) == 2 and w.saved()['forks']['b/x'] == BASE['forks']['b/x'] and w.saved()['alerts'] == ['1'], w.log)

with tempfile.TemporaryDirectory() as t:
    w = world(t, answer=lambda n, text: 429 if n == 1 else 200)
    code = w.run(lambda m: m.push('💬 有人留言', [('誰', 'x')], 'https://example.com'))
    check('即時通知被擋也會重試', code == 0 and len(w.sent) == 1, w.log)
    w.answer = lambda n, text: 429
    code = w.run(lambda m: m.push('💬 有人留言', [('誰', 'x')], 'https://example.com'))
    check('即時通知一直送不出去要亮紅燈，且不印出聊天室網址', code == 1 and '429' in w.log and 'fake-token' not in w.log and 'googleapis' not in w.log, w.log)

with tempfile.TemporaryDirectory() as t:
    # 第二層孫代 Fork（例如從台南版再分出去的衍生版）也要一起抓到並通知
    w = world(t, base={'forks': {'a/x': {'main': br('a1')}}, 'alerts': ['1']},
              forks={'a/x': {'main': br('a1')}, 'sub/y': {'main': br('s1', ahead=3)}},
              alerts={'1': ALERT['1']})
    def gh_nested(path):
        if path.startswith(f'repos/{w.m.REPO}/forks'):
            return [{'full_name': 'a/x', 'forks_count': 1}]
        if path.startswith('repos/a/x/forks'):
            return [{'full_name': 'sub/y', 'forks_count': 0}]
        return []
    w.m.gh = gh_nested
    code = w.run(lambda m: m.watch())
    check('從縣市版再分出去的第二層孫代 Fork 也會追蹤並通知',
          code == 0 and len(w.sent) == 1 and 'sub/y' in w.sent[0] and 'sub/y' in w.saved()['forks'],
          f'{w.sent} | {w.saved()}')

with tempfile.TemporaryDirectory() as t:
    # 第三層曾孫代 Fork（如：桃園 → 台南學校 → 台南警局 → 其他分局）也要追蹤並標註來源
    w = world(t, base={'forks': {'a/x': {'main': br('a1')}, 'sub/y': {'main': br('s1')}}, 'alerts': ['1']},
              forks={'a/x': {'main': br('a1')}, 'sub/y': {'main': br('s1')}, 'sub2/z': {'main': br('z1', ahead=2)}},
              alerts={'1': ALERT['1']})
    def gh_depth3(path):
        if path.startswith(f'repos/{w.m.REPO}/forks'):
            return [{'full_name': 'a/x', 'forks_count': 1}]
        if path.startswith('repos/a/x/forks'):
            return [{'full_name': 'sub/y', 'forks_count': 1}]
        if path.startswith('repos/sub/y/forks'):
            return [{'full_name': 'sub2/z', 'forks_count': 0}]
        return []
    w.m.gh = gh_depth3
    code = w.run(lambda m: m.watch())
    check('第三層曾孫代 Fork 也會追蹤並標註上層來源',
          code == 0 and len(w.sent) == 1 and 'sub2/z' in w.sent[0] and 'sub/y' in w.sent[0] and 'sub2/z' in w.saved()['forks'],
          f'{w.sent} | {w.saved()}')

with tempfile.TemporaryDirectory() as t:
    # 新出現的衍生 Fork 即使還沒推任何 commit，也會通知出現新衍生複製
    w = world(t, base={'forks': {'a/x': {'main': br('a1')}}, 'alerts': ['1']},
              forks={'a/x': {'main': br('a1')}, 'sub/new': {}},
              alerts={'1': ALERT['1']})
    def gh_new_sub(path):
        if path.startswith(f'repos/{w.m.REPO}/forks'):
            return [{'full_name': 'a/x', 'forks_count': 1}]
        if path.startswith('repos/a/x/forks'):
            return [{'full_name': 'sub/new', 'forks_count': 0}]
        return []
    w.m.gh = gh_new_sub
    code = w.run(lambda m: m.watch())
    check('新出現的孫代 Fork 還沒推修改時也會通知並標示複製來源',
          code == 0 and len(w.sent) == 1 and 'sub/new' in w.sent[0] and 'a/x' in w.sent[0],
          f'{w.sent} | {w.saved()}')

with tempfile.TemporaryDirectory() as t:
    # 縣市版發布新 GitHub Release 時推播新版通知，且下次不重複送
    w = world(t, base={'forks': {'a/x': {'main': br('a1')}}, 'alerts': ['1']},
              forks={'a/x': {'main': br('a1')}},
              alerts={'1': ALERT['1']})
    def gh_rel(path):
        if path.startswith(f'repos/{w.m.REPO}/forks'):
            return [{'full_name': 'a/x', 'forks_count': 0}]
        if path.startswith('repos/a/x/releases'):
            return [{'tag_name': 'v1.9.81-kcg.2', 'name': '高雄版 1.9.81-kcg.2', 'html_url': 'https://github.com/a/x/releases/tag/v1.9.81-kcg.2', 'draft': False}]
        return []
    w.m.gh = gh_rel
    code = w.run(lambda m: m.watch())
    check('縣市版發布新 Release 會推送通知並記下版本',
          code == 0 and len(w.sent) == 1 and 'v1.9.81-kcg.2' in w.sent[0] and (w.saved().get('releases') or {}).get('a/x') == 'v1.9.81-kcg.2',
          f'{w.sent} | {w.saved()}')
    n = len(w.sent)
    code = w.run(lambda m: m.watch())
    check('同一個 Release 下次巡邏不重複通知', code == 0 and len(w.sent) == n and not w.changed(), w.sent)

with tempfile.TemporaryDirectory() as t:
    # 獨立專案（如新北版、台南獨立版）：新加入時第一次只記起點，之後有新提交才通知
    w = world(t, base={'forks': {'a/x': {'main': br('a1')}}, 'alerts': ['1']},
              forks={'a/x': {'main': br('a1')}},
              standalone={'ntpc/app': {'main': {'sha': 'n1', 'last': '初版'}}},
              alerts={'1': ALERT['1']})
    code = w.run(lambda m: m.watch())
    check('新加入的獨立專案第一次只記起點不重複打擾',
          code == 0 and not w.sent and (w.saved().get('standalone') or {}).get('ntpc/app', {}).get('main', {}).get('sha') == 'n1',
          f'{w.sent} | {w.saved()}')
    w.standalone['ntpc/app'] = {'main': {'sha': 'n2', 'last': '新北版修正'}}
    code = w.run(lambda m: m.watch())
    check('獨立專案有新提交時推送通知並標註來源',
          code == 0 and len(w.sent) == 1 and 'ntpc/app' in w.sent[0] and '獨立專案' in w.sent[0] and '新北版修正' in w.sent[0],
          w.sent)
    check('預設追蹤清單包含新北版與台南獨立版',
          'waibaba-fifi/ntpc-gongwen-autofill' in load().EXTRA_REPOS and 'mickey811teaching/tainan-gongwen' in load().EXTRA_REPOS)

flow = (ROOT / '.github' / 'workflows' / 'notify-chat.yml').read_text('utf-8')
save = flow[flow.index('存下這次的比對結果'):]
check('流程：通知失敗時仍會存下已送出的紀錄', '!cancelled()' in save and "steps.run.outputs.changed == 'true'" in save)
check('流程：重新執行時紀錄不會撞名', flow.count('chat-watch-${{ github.run_id }}-${{ github.run_attempt }}') == 2)

print(f"{'✓' if all(results) else '✗'} {sum(results)}/{len(results)} 項通過")
sys.exit(0 if all(results) else 1)
