"""分縣市打包測試：用假的高雄檔案，確認桃園版不會混進別縣市的檔案、網域與權限。

用法：python test/county-pack.py
"""
import importlib.util
import json
import shutil
import sys
import tempfile
from pathlib import Path

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('county_pack', ROOT / 'tools' / 'county_pack.py')
cp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cp)
REAL = cp.SRC
fails = 0


def check(name, ok, info=''):
    global fails
    fails += not ok
    print(f'  {"通過" if ok else "失敗"}：{name}' + ('' if ok else f'（{info}）'))


def edit_manifest(src, fn):
    p = src / 'manifest.json'
    m = json.loads(p.read_text(encoding='utf-8'))
    fn(m)
    p.write_text(json.dumps(m, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')


def expect_error(name, out, word):
    try:
        cp.build(out)
        check(name, False, '沒有中止')
    except cp.PackError as e:
        check(name, word in str(e), str(e))


with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)

    def fresh(name):
        # 起點一律是「只有桃園」的內容，之後正本收進高雄檔案時測試仍然成立
        cp.SRC = REAL
        d = tmp / name
        cp.build(d, verify_baseline=False)
        cp.SRC = d
        return d

    src = fresh('a')
    want = {p.relative_to(src).as_posix(): p.read_bytes() for p in src.rglob('*') if p.is_file()}
    cp.build(tmp / 'a-out')
    got = {p.relative_to(tmp / 'a-out').as_posix(): p.read_bytes() for p in (tmp / 'a-out').rglob('*') if p.is_file()}
    check('只有桃園檔案時，產出逐位元組相同', got == want)

    src = fresh('b')
    (src / 'kcg-odis.js').write_text('// 假的高雄檔', encoding='utf-8')
    opt = src / 'options.html'
    opt.write_bytes(opt.read_bytes().replace(b'<script src="options.js"></script>', b'<script src="kcg-file-classes.js"></script>\n<script src="options.js"></script>'))

    def add_kcg(m):
        m['host_permissions'] += ['https://dmedu.kcg.gov.tw/*', 'https://schoolmgn.kh.edu.tw/*']
        m['content_scripts'].append({'matches': ['https://dmedu.kcg.gov.tw/tdym/*'], 'js': ['kcg-odis.js', 'odis.js']})
        m['content_scripts'][0]['matches'].append('https://schoolmgn.kh.edu.tw/*')
    edit_manifest(src, add_kcg)
    removed = cp.build(tmp / 'b-out')
    got = {p.relative_to(tmp / 'b-out').as_posix(): p.read_bytes() for p in (tmp / 'b-out').rglob('*') if p.is_file()}
    check('混進高雄檔案後，桃園版內容跟原本完全一樣', removed == ['kcg-odis.js'] and got == want, [k for k in want if got.get(k) != want[k]])

    src = fresh('c')
    edit_manifest(src, lambda m: m['host_permissions'].append('https://odm.tn.edu.tw/*'))
    expect_error('沒登記的縣市網域 → 中止', tmp / 'c-out', 'odm.tn.edu.tw')

    src = fresh('d')
    edit_manifest(src, lambda m: m['permissions'].append('tabs'))
    expect_error('多一個權限 → 中止', tmp / 'd-out', 'tabs')

    src = fresh('e')
    edit_manifest(src, lambda m: m['content_scripts'].append({'matches': ['https://notkcg.gov.tw/*'], 'js': ['odis.js']}))
    expect_error('長得像高雄但不是的網域 → 中止，不會默默拿掉', tmp / 'e-out', 'notkcg.gov.tw')

    src = fresh('f')
    (src / 'kcg-x.js').write_text('//', encoding='utf-8')
    edit_manifest(src, lambda m: m['content_scripts'][0]['js'].append('kcg-x.js'))
    expect_error('桃園頁面引用高雄檔案 → 中止', tmp / 'f-out', 'kcg-x.js')

    src = fresh('g')
    mine = tmp / 'mine'
    shutil.copytree(REAL / 'icons', mine)
    expect_error('輸出到別人的資料夾 → 中止，不清空', mine, '不是這支腳本產生的')
    check('別人的資料夾內容還在', any(mine.iterdir()))

print('全部通過' if not fails else f'{fails} 項失敗')
sys.exit(1 if fails else 0)
