"""用真的 Chromium 載入擴充功能（未封裝），檢查背景程式能啟動、讀到 edition.js、設定頁能打開。

用法：python test/load-in-chromium.py extension
      python test/load-in-chromium.py extension-office
"""
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ext = Path(sys.argv[1]).resolve()
results = []


def check(name, ok, extra=''):
    results.append(f"{'通過' if ok else '失敗'}：{name}{('（' + extra + '）') if extra else ''}")


with sync_playwright() as pw, tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    ctx = pw.chromium.launch_persistent_context(
        tmp, channel='chromium', headless=True,
        args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}'],
    )
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=15000)
    ext_id = sw.url.split('/')[2]
    info = sw.evaluate("""async () => {
      const pdfOk = !!(globalThis.pdfjsLib && globalThis.pdfjsWorker && globalThis.GongwenParser);
      let pdfParsed = null;
      if (pdfOk) {
        const stream = 'BT /F1 12 Tf 72 720 Td (Chromium SW PDF 1150009999) Tj ET\\n';
        const objs = [
          '1 0 obj\\n<< /Type /Catalog /Pages 2 0 R >>\\nendobj\\n',
          '2 0 obj\\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\\nendobj\\n',
          '3 0 obj\\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\\nendobj\\n',
          '4 0 obj\\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\\nendobj\\n',
          `5 0 obj\\n<< /Length ${stream.length} >>\\nstream\\n${stream}endstream\\nendobj\\n`,
        ];
        let body = '%PDF-1.4\\n';
        const off = [0];
        for (const o of objs) { off.push(body.length); body += o; }
        const xref = body.length;
        body += `xref\\n0 ${objs.length + 1}\\n0000000000 65535 f \\n`;
        for (let i = 1; i <= objs.length; i++) body += String(off[i]).padStart(10, '0') + ' 00000 n \\n';
        body += `trailer\\n<< /Size ${objs.length + 1} /Root 1 0 R >>\\nstartxref\\n${xref}\\n%%EOF\\n`;
        const bytes = new TextEncoder().encode(body);
        const r = await globalThis.GongwenParser.readPdf(globalThis.pdfjsLib, bytes);
        pdfParsed = r.pages.map((p) => p.items.map((i) => i.str).join('')).join('');
      }
      return {
        id: (globalThis.GW_EDITION || {}).id,
        host: typeof CONVERT_HOST !== 'undefined' ? CONVERT_HOST : null,
        openOpt: (globalThis.GW_EDITION || {}).openOptionsOnInstall,
        ver: chrome.runtime.getManifest().version,
        pdfVer: globalThis.pdfjsLib ? globalThis.pdfjsLib.version : null,
        pdfParsed,
      };
    }""")
    check('背景程式啟動並讀到 edition.js', bool(info['id']), f"版本設定 {info['id']}、擴充功能 v{info['ver']}")
    check('轉檔元件名稱來自 edition.js', info['host'] and info['host'].startswith('tw.edu.smes.gw_convert'), info['host'] or '')
    check('背景程式載入 pdf.js 並實際解析 PDF', bool(info['pdfVer']) and '1150009999' in (info['pdfParsed'] or ''), f"pdf.js v{info['pdfVer']}")

    errors = []
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(f'chrome-extension://{ext_id}/options.html')
    page.wait_for_timeout(1200)
    st = page.evaluate("""() => ({
      badge: document.querySelector('#state-badge').textContent,
      welcome: !document.querySelector('#welcome').hidden,
      label: document.querySelector('#ed-label').textContent,
      title: document.querySelector('#title').value,
      cls: [...document.querySelectorAll('#cls-list .cls-row input')].filter((_, i) => i % 3 === 0).map((i) => i.value),
      tpl: document.querySelectorAll('#tpl-list .tpl').length,
      ver: document.querySelector('#ver').textContent,
      preview: document.querySelector('#preview').textContent,
    })""")
    check('設定頁沒有程式錯誤', not errors, '；'.join(errors)[:200])
    check('設定頁顯示版本名稱', bool(st['label']), st['label'] + '／' + st['ver'])
    check('設定頁預覽只顯示會辦單位、不顯示對象姓名', '請改姓名' not in st['preview'] and '＋會辦人事室' in st['preview'], '預覽有「＋會辦人事室」' if '＋會辦人事室' in st['preview'] else '')
    check('設定頁狀態', True, f"{st['badge']}，新手說明{'顯示' if st['welcome'] else '隱藏'}，職稱「{st['title']}」，檔號 {st['cls']}，範本 {st['tpl']} 個")
    ctx.close()

print(f'{ext.name}')
print('\n'.join('  ' + r for r in results))
sys.exit(0 if all(r.startswith('通過') for r in results) else 1)
