"""一次跑完所有自動測試，列出哪些通過、哪些沒過（GitHub 自動測試、同步工具與本機都用這一份清單）。

用法：
  python test/run-all.py             # 一般測試（需要 Node 與 npm ci）
  python test/run-all.py --browser   # 只跑瀏覽器測試（需要 pip install playwright，再 playwright install chromium）
  python test/run-all.py --all       # 兩種都跑

新增測試時請加進下面的清單。各縣市的測試登記在 tools/counties.json 的 tests，會自動一起跑。
sw-sim、test-parser、a11y-axe、compare-all 要附真的公文 PDF，native-host 要裝本機元件，所以不在清單裡。
"""
import argparse
import concurrent.futures as cf
import json
import os
import subprocess
import sys
import time
from pathlib import Path

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

ROOT = Path(__file__).resolve().parent.parent
PY = sys.executable
BASIC = [
    ['node', 'test/edition-defaults.js'],
    ['node', 'test/pdfjs-vendor.js'],
    ['node', 'test/unit.js'],
    ['node', 'test/nss-unit.js'],
    ['node', 'test/school-news-fab.js', 'extension'],
    ['node', 'test/peer-features.js'],
    ['node', 'test/odis-signmenu-close.js', 'extension/odis.js'],
    ['node', 'test/odis-sign-late.js', 'extension/odis.js'],
    ['node', 'test/odis-note-approval.js', 'extension/odis.js'],
    ['node', 'test/odis-batch-archive.js', 'extension/odis.js'],
    ['node', 'test/odis-batch-pagination.js', 'extension/odis.js'],
    ['node', 'test/odis-toggle.js', 'extension/odis.js'],
    ['node', 'test/edms-fileno.js', 'extension/edms-main.js'],
    ['node', 'test/edms-send.js', 'extension/edms-main.js'],
    ['node', 'test/incoming-time.js', 'extension/edms-main.js'],
    ['node', 'test/setup-fix.js', 'extension'],
    ['node', 'test/school-safety-guards.js', 'extension'],
    ['node', 'test/review-templates.js', 'extension'],
    ['node', 'test/attachment-names.js', 'extension'],
    ['node', 'test/diag-copy.js', 'extension'],
    ['node', 'test/seo-geo.js'],
    [PY, 'test/county-pack.py'],
    [PY, 'test/chat-notify.py'],
    [PY, 'tools/county_pack.py', 'check'],
]
# 公開示範包的打包工具只放在私人倉，公開倉沒有就不跑
if (ROOT / 'tools' / 'build-public.py').exists():
    BASIC.append([PY, 'tools/build-public.py', '--check'])
BROWSER = [
    [PY, 'test/load-in-chromium.py', 'extension'],
    [PY, 'test/multi-school-options.py'],
    [PY, 'test/new-user-onboarding.py'],
    [PY, 'test/setup-fix-options.py'],
    [PY, 'test/review-templates-options.py'],
    [PY, 'test/edms-fab-guide.py'],
    [PY, 'test/edms-overwrite-chromium.py'],
    [PY, 'test/diag-copy-chromium.py'],
    [PY, 'test/ux-v48-chromium.py'],
    [PY, 'test/kaohsiung-dist-chromium.py'],  # 高雄版打包產物（dist/kcg）
    [PY, 'test/simulator-ux-chromium.py'],
    [PY, 'test/site-rwd-sw-chromium.py'],
]


def county_tests():
    counties = json.loads((ROOT / 'tools' / 'counties.json').read_text(encoding='utf-8'))['counties']
    files = set()
    for cid, c in counties.items():
        found = {p for pat in c.get('tests', []) for p in ROOT.glob(pat)}
        # 檔名打錯或改名時不能靜默變成 0 個測試、CI 還顯示通過
        need = int(c.get('minTests', 1 if c.get('tests') else 0))
        if len(found) < need:
            sys.exit(f'✗ {cid} 只找到 {len(found)} 個測試，至少要 {need} 個（請檢查 tools/counties.json 的 tests）')
        files |= found
    return [[PY if p.suffix == '.py' else 'node', p.relative_to(ROOT).as_posix()] for p in sorted(files)]


def run(cmd):
    t = time.time()
    env = {**os.environ, 'PYTHONIOENCODING': 'utf-8', 'PYTHONUTF8': '1'}
    try:
        r = subprocess.run(cmd, cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=180)
        code, out = r.returncode, r.stdout.decode('utf-8', 'replace')
    except subprocess.TimeoutExpired as e:
        code, out = 1, (e.stdout or b'').decode('utf-8', 'replace') + '\n超過 180 秒沒跑完'
    except FileNotFoundError:
        code, out = 1, f'找不到 {cmd[0]}，請先安裝'
    return ' '.join(cmd[1:]), code, out, time.time() - t


def main():
    ap = argparse.ArgumentParser(description='一次跑完所有自動測試')
    ap.add_argument('--browser', action='store_true', help='只跑瀏覽器測試')
    ap.add_argument('--all', action='store_true', help='一般與瀏覽器測試都跑')
    a = ap.parse_args()
    jobs = []
    if not a.browser or a.all:
        jobs.append((BASIC + county_tests(), 4))
    if a.browser or a.all:
        jobs.append((BROWSER, 2))  # 瀏覽器較吃資源，一次最多兩個
    results = []
    for cmds, workers in jobs:
        with cf.ThreadPoolExecutor(workers) as ex:
            for name, code, out, sec in ex.map(run, cmds):
                results.append((name, code))
                print(f'{"✓ 通過" if not code else "✗ 沒過"}：{name}（{sec:.1f} 秒）', flush=True)
                if code:
                    print('\n'.join('    ' + ln for ln in out.strip().splitlines()[-40:]), flush=True)
    bad = [n for n, c in results if c]
    line = f'{len(results)} 項全部通過' if not bad else f'{len(results)} 項中有 {len(bad)} 項沒過'
    print(('✓ ' if not bad else '✗ ') + line)
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf-8') as f:
            f.write(f'### {"✅" if not bad else "❌"} {line}\n\n| 結果 | 測試 |\n|---|---|\n')
            f.writelines(f'| {"❌ 沒過" if c else "✅ 通過"} | `{n}` |\n' for n, c in results)
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
