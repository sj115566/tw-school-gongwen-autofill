"""分縣市打包：從 extension/ 產生「只含桃園」的商店套件來源，並把關權限沒有變多。

用法：
  python tools/county_pack.py build --out release/dist/store-tycg   # 產生桃園版資料夾（release.ps1 會自動呼叫）
  python tools/county_pack.py check                                 # 只檢查，不留下檔案
  python tools/county_pack.py accept                                # 確定要新增權限時，更新 release/store-baseline.json

為什麼需要：extension/ 會收進其他縣市的轉接檔（例如高雄 kcg-*.js）。直接打包會讓桃園老師的外掛多出
別縣市網站的權限，Chrome 可能先停用外掛、要求老師重新同意。這支腳本會：
  1. 依 tools/counties.json 拿掉其他縣市的檔案、manifest 網域與頁面裡的 <script>
  2. 確認沒有引用到不存在的檔案
  3. 跟 release/store-baseline.json 比對，權限或網站只要多一個就中止
沒有其他縣市檔案時，產出與 extension/ 逐位元組相同。
"""
import argparse
import json
import re
import shutil
import sys
import tempfile
from pathlib import Path

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'extension'
REGISTRY = ROOT / 'tools' / 'counties.json'
BASELINE = ROOT / 'release' / 'store-baseline.json'
MARKER = '.gw-county-pack'  # 只清空自己產生過的資料夾
PERMISSION_KEYS = ('permissions', 'optional_permissions', 'host_permissions', 'optional_host_permissions')
SCRIPT_TAG = re.compile(r'''^[ \t]*<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>\s*</script>[ \t]*\r?\n?''', re.I | re.M)
ANY_SCRIPT_SRC = re.compile(r'''<script\b[^>]*\bsrc=["']([^"']+)["']''', re.I)


class PackError(Exception):
    pass


def load_registry():
    reg = json.loads(REGISTRY.read_text(encoding='utf-8'))
    return reg['home'], reg['counties']


def foreign_counties():
    home, counties = load_registry()
    return {k: v for k, v in counties.items() if k != home}


def is_foreign_file(rel: str) -> bool:
    name = rel.replace('\\', '/').rsplit('/', 1)[-1].lower()
    return any(name.startswith(c['filePrefix'].lower()) for c in foreign_counties().values())


def host_of(pattern: str) -> str:
    m = re.match(r'^[a-z*]+://([^/]+)', pattern, re.I)
    return (m.group(1) if m else pattern).lower()


def in_domains(pattern: str, domains) -> bool:
    h = host_of(pattern)
    h = h[2:] if h.startswith('*.') else h
    return any(h == d or h.endswith('.' + d) for d in domains)


def is_foreign_host(pattern: str) -> bool:
    return any(in_domains(pattern, c['hosts']) for c in foreign_counties().values())


def strip_manifest(m: dict) -> dict:
    """拿掉其他縣市的網域；只剩其他縣市網域的 content_scripts 整段移除。"""
    out = json.loads(json.dumps(m))
    for k in ('host_permissions', 'optional_host_permissions'):
        if k in out:
            out[k] = [h for h in out[k] if not is_foreign_host(h)]
    for key in ('content_scripts', 'web_accessible_resources'):
        kept = []
        for item in out.get(key, []):
            before = item.get('matches')
            if before:
                item['matches'] = [x for x in before if not is_foreign_host(x)]
                if not item['matches']:
                    continue
            kept.append(item)
        if key in out:
            out[key] = kept
    return out


def strip_manifest_bytes(raw: bytes) -> bytes:
    m = json.loads(raw.decode('utf-8'))
    out = strip_manifest(m)
    if out == m:
        return raw
    return (json.dumps(out, ensure_ascii=False, indent=2) + '\n').encode('utf-8')


def strip_html_bytes(raw: bytes) -> bytes:
    text = raw.decode('utf-8')
    out = SCRIPT_TAG.sub(lambda m: '' if is_foreign_file(m.group(1)) else m.group(0), text)
    return raw if out == text else out.encode('utf-8')


def home_bytes(path: Path, rel: str) -> bytes:
    """某個共用檔在桃園版裡應有的內容。"""
    raw = path.read_bytes()
    if rel == 'manifest.json':
        return strip_manifest_bytes(raw)
    if rel.lower().endswith('.html'):
        return strip_html_bytes(raw)
    return raw


def access_of(m: dict) -> dict:
    acc = {k: sorted(set(m.get(k, []))) for k in PERMISSION_KEYS}
    hosts = set()
    for cs in m.get('content_scripts', []):
        hosts.update(host_of(x) for x in cs.get('matches', []))
    acc['content_script_hosts'] = sorted(hosts)
    return acc


def check_references(out: Path):
    m = json.loads((out / 'manifest.json').read_text(encoding='utf-8'))
    refs = []
    for cs in m.get('content_scripts', []):
        refs += [('manifest.json', f) for f in cs.get('js', []) + cs.get('css', [])]
    if m.get('background', {}).get('service_worker'):
        refs.append(('manifest.json', m['background']['service_worker']))
    for page in out.rglob('*.html'):
        rel = page.relative_to(out).as_posix()
        for src in ANY_SCRIPT_SRC.findall(page.read_text(encoding='utf-8')):
            if not re.match(r'^[a-z]+:', src, re.I):
                refs.append((rel, (page.parent.relative_to(out) / src).as_posix()))
    missing = [f'{a} 引用了不存在的 {b}' for a, b in refs if not (out / b).exists()]
    if missing:
        raise PackError('打包後有缺檔：\n  ' + '\n  '.join(missing))
    left = [p.relative_to(out).as_posix() for p in out.rglob('*') if p.is_file() and is_foreign_file(p.name)]
    if left:
        raise PackError('桃園版還留著其他縣市的檔案：' + '、'.join(left))


def check_baseline(out: Path):
    acc = access_of(json.loads((out / 'manifest.json').read_text(encoding='utf-8')))
    base = json.loads(BASELINE.read_text(encoding='utf-8'))
    added = [f'{k}：{v}' for k, vals in acc.items() for v in vals if v not in base.get(k, [])]
    if added:
        raise PackError(
            '桃園版的權限比商店版多，已中止（老師的外掛可能被 Chrome 停用、要重新同意）：\n  ' + '\n  '.join(added)
            + '\n若是其他縣市的網站，請先登記到 tools/counties.json；若桃園版真的需要，確認後再執行 python tools/county_pack.py accept')
    return acc


def build(out: Path, verify_baseline=True):
    out = out.resolve()
    if out == ROOT or out == SRC or SRC in out.parents or out in SRC.parents:
        raise PackError(f'輸出位置不安全：{out}')
    marker = out.parent / (out.name + MARKER)
    if out.exists() and any(out.iterdir()):
        if not marker.exists():
            raise PackError(f'{out} 已有內容，而且不是這支腳本產生的，請換一個資料夾')
        shutil.rmtree(out)
    out.mkdir(parents=True, exist_ok=True)
    marker.write_text('由 tools/county_pack.py 產生，可安全重建\n', encoding='utf-8')
    removed = []
    for p in sorted(SRC.rglob('*')):
        if not p.is_file() or '__pycache__' in p.parts:
            continue
        rel = p.relative_to(SRC).as_posix()
        if is_foreign_file(rel):
            removed.append(rel)
            continue
        dst = out / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(home_bytes(p, rel))
    check_references(out)
    if verify_baseline:
        check_baseline(out)
    return removed


def main():
    ap = argparse.ArgumentParser(description='分縣市打包（桃園商店版）')
    ap.add_argument('action', choices=['build', 'check', 'accept'])
    ap.add_argument('--out', default='')
    a = ap.parse_args()
    try:
        if a.action == 'build':
            if not a.out:
                raise PackError('build 需要 --out')
            removed = build(Path(a.out))
            print(f'✓ 桃園版已產生，拿掉其他縣市檔案 {len(removed)} 個，權限沒有增加')
            return
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / 'pkg'
            removed = build(out, verify_baseline=(a.action == 'check'))
            if a.action == 'check':
                print(f'✓ 桃園版檢查通過，會拿掉其他縣市檔案 {len(removed)} 個，權限沒有增加')
                return
            acc = access_of(json.loads((out / 'manifest.json').read_text(encoding='utf-8')))
        with open(BASELINE, 'w', encoding='utf-8', newline='\n') as f:
            f.write(json.dumps(acc, ensure_ascii=False, indent=2) + '\n')
        print(f'✓ 已更新 {BASELINE.relative_to(ROOT).as_posix()}')
    except PackError as e:
        print(f'✗ {e}')
        sys.exit(1)


if __name__ == '__main__':
    main()
