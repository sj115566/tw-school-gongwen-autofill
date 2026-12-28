"""真實 Chromium 驗證：練習場點擊關卡／開始按鈕時，正確隱藏首頁並平滑捲動到下方互動區（桌機＋手機）。"""
import pathlib
import sys
from playwright.sync_api import sync_playwright

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

ROOT = pathlib.Path(__file__).resolve().parent.parent
SIM_URL = (ROOT / 'docs' / 'simulator' / 'index.html').as_uri()


def check_viewport(browser, name, width, height):
    page = browser.new_page(viewport={'width': width, 'height': height})
    page.goto(SIM_URL, wait_until='domcontentloaded')
    page.wait_for_timeout(300)

    def state():
        return page.evaluate("""() => {
            const g = (s) => {
                const el = document.querySelector(s);
                if (!el) return null;
                const cs = getComputedStyle(el);
                const r = el.getBoundingClientRect();
                return { hidden: el.hidden, display: cs.display, top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height) };
            };
            return {
                hash: location.hash,
                scrollY: Math.round(window.scrollY),
                modnav: g('.modnav'),
                home: g('#home'),
                play: g('#play'),
                coach: g('#coach'),
                dock: g('#dock'),
                cue: g('.cue'),
            };
        }""")

    # 1. 首頁：#home 顯示，#play 與 #dock 必須真的 display: none
    s0 = state()
    assert s0['home']['display'] == 'grid', f'{name} 首頁 #home 應顯示：{s0}'
    assert s0['play']['display'] == 'none', f'{name} 首頁 #play 應為 display:none：{s0}'
    assert s0['dock']['display'] == 'none', f'{name} 首頁 #dock 應為 display:none：{s0}'

    # 2. 點「從第一關開始 →」：#home 真正隱藏、#play 顯示，且自動捲動到互動區（不被固定導覽列蓋住）
    page.click('#start-btn')
    page.wait_for_timeout(850)
    s1 = state()
    assert s1['hash'] == '#install', f'{name} 點開始後應切換至 #install：{s1}'
    assert s1['home']['display'] == 'none', f'{name} 進第一關後 #home 應完全隱藏：{s1}'
    assert s1['play']['display'] == 'grid', f'{name} 進第一關後 #play 應顯示：{s1}'
    target_box = s1['coach'] if width <= 1100 else s1['play']
    nav_bot = s1['modnav']['bottom']
    assert nav_bot - 4 <= target_box['top'] <= nav_bot + 40, f'{name} 進第一關應平滑對齊關卡列下方（nav_bot={nav_bot}, top={target_box["top"]}）：{s1}'
    assert s1['scrollY'] > 0, f'{name} 進第一關後應自動往下捲過頁首橫幅（scrollY={s1["scrollY"]}）'
    if width <= 1100:
        assert s1['dock']['display'] == 'flex', f'{name} 手機進關後下方步驟條 #dock 應顯示：{s1}'
    else:
        assert s1['dock']['display'] == 'none', f'{name} 桌機進關後 #dock 應保持隱藏：{s1}'

    # 3. 點頂部關卡列「第二關・送校網公告」並走下一步到紅框互動點
    page.click('#modnav a[href="#post"]')
    page.wait_for_timeout(850)
    s2 = state()
    assert s2['hash'] == '#post' and s2['home']['display'] == 'none', f'{name} 切第二關失敗：{s2}'
    target2 = s2['coach'] if width <= 1100 else s2['play']
    assert s2['modnav']['bottom'] - 4 <= target2['top'] <= s2['modnav']['bottom'] + 40, f'{name} 切第二關未對齊互動區：{s2}'

    # 4. 手動捲回最頂端後，再點一次「同一關」按鈕（不觸發 hashchange），仍應自動平滑捲回互動區
    page.evaluate('window.scrollTo(0, 0)')
    page.wait_for_timeout(200)
    page.click('#modnav a[href="#post"]')
    page.wait_for_timeout(850)
    s3 = state()
    target3 = s3['coach'] if width <= 1100 else s3['play']
    assert s3['scrollY'] > 0 and s3['modnav']['bottom'] - 4 <= target3['top'] <= s3['modnav']['bottom'] + 40, f'{name} 重點同一關按鈕未自動捲回互動區：{s3}'

    # 5. 按「下一步 →」到動手點按鈕步驟，確認閃紅框目標有自動捲進可視範圍
    page.click('#next')
    page.wait_for_timeout(900)
    s4 = state()
    assert s4['cue'] is not None, f'{name} 第二關第二步應有閃紅框目標：{s4}'
    assert s4['cue']['top'] >= s4['modnav']['bottom'] - 2 and s4['cue']['bottom'] <= height, f'{name} 紅框目標應在可視畫面內：{s4}'

    # 6. 點「🏠 首頁」回到首頁：#play 與 #dock 恢復隱藏，#home 顯示
    page.click('#modnav a[href="#"]')
    page.wait_for_timeout(700)
    s5 = state()
    assert s5['home']['display'] == 'grid' and s5['play']['display'] == 'none' and s5['dock']['display'] == 'none', f'{name} 回首頁狀態異常：{s5}'
    page.close()
    print(f'✓ 通過：練習場 {name}（{width}x{height}）hidden 切換＋自動平滑捲動全驗證完成')


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            check_viewport(browser, '桌機', 1280, 800)
            check_viewport(browser, '手機', 390, 844)
        finally:
            browser.close()


if __name__ == '__main__':
    main()
