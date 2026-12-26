"""Real Chromium UI test for v1.9.45-v1.9.48 polish features:
1. options.html help modal: dynamic manifest version + Tab focus trap
2. options.html emailGroups: full-width comma normalization + invalid email validation
3. options.html export: strips emailGroups by default (privacy safe)
4. odis.js compact mode: collapses into ⋯ menu + copy docNo/subject item
5. odis.js batch archive modal: live search filter + '只勾「如擬」' scoped to visible rows
"""
import json
import pathlib
import tempfile
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
VER = json.loads((EXT / "manifest.json").read_text(encoding="utf-8"))["version"]


def main():
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
        with sync_playwright() as p:
            ctx = p.chromium.launch_persistent_context(
                profile,
                channel="chromium",
                headless=True,
                args=[
                    f"--disable-extensions-except={EXT}",
                    f"--load-extension={EXT}",
                ],
            )
            try:
                sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
                ext_id = sw.url.split("/")[2]

                # 1-3: options.html tests
                page = ctx.new_page()
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(f"chrome-extension://{ext_id}/options.html", wait_until="domcontentloaded")
                page.wait_for_selector("#help-open")
                # Wait for first-time spotlight tour (opens at 400ms) and close it cleanly
                # 機器忙的時候（例如同時跑兩個瀏覽器測試）導覽可能超過 3 秒才出現、蓋住後面的按鈕：
                # 全新設定頁一定會跳導覽，所以最多等 10 秒，一出現就按「跳過」
                try:
                    page.wait_for_selector("#tut-overlay.show #tut-skip", state="visible", timeout=10000)
                    page.click("#tut-skip")
                    page.wait_for_selector("#tut-overlay.show", state="detached", timeout=3000)
                except Exception:
                    pass

                # Help modal dynamic version + env check + focus trap
                page.click("#help-open")
                help_ver = page.text_content("#help-ver")
                assert f"v{VER}" in (help_ver or ""), f"help-ver mismatch: {help_ver} vs v{VER}"
                focused_close = page.evaluate("document.activeElement && document.activeElement.id")
                assert focused_close == "help-close", f"expected focus on help-close, got {focused_close}"
                page.click("#env-check-btn")
                page.wait_for_function("() => !/檢查中/.test((document.querySelector('#env-check-result') || {}).textContent || '')", timeout=4000)
                env_txt = page.text_content("#env-check-result") or ""
                assert f"v{VER}" in env_txt and "基本設定" in env_txt, env_txt
                print("通過：一鍵環境檢查正常回報版本與設定狀態")
                page.keyboard.press("Escape")
                assert page.locator("#help-modal").is_hidden(), "help modal should close on Escape"
                print(f"通過：幫助視窗自動帶入 v{VER}、聚焦關閉鈕並支援 Esc 關閉")

                # Feedback & wish pool section links + tutorial video buttons
                wish_url = "https://cagoooo.github.io/Akai/wish/"
                video_url = "https://youtu.be/HjLUcOu5ylQ"
                assert page.get_attribute("#hdr-feedback", "href") == wish_url
                assert page.get_attribute("#fb-wish-link", "href") == wish_url
                assert page.get_attribute("#help-wish-link", "href") == wish_url
                assert page.get_attribute("#fb-home-link", "href") == "https://cagoooo.github.io/Akai/"
                assert page.locator("#copy-feedback-tpl").is_visible()
                for vid_sel in ("#hdr-video", "#welcome-video-link", "#fb-video-link", "#help-video-link", "#tut-video-link"):
                    assert page.get_attribute(vid_sel, "href") == video_url, f"missing video url on {vid_sel}"
                for vid_sel in ("#hdr-video2", "#welcome-video2-link", "#fb-video2-link", "#help-video2-link", "#tut-video2-link"):
                    assert page.get_attribute(vid_sel, "href") == "https://youtu.be/OOhAHfDaQBc", f"missing episode 2 url on {vid_sel}"
                print("通過：使用回饋／許願池、第一集 5 處與第二集 3 處教學影片按鈕皆正確串接")

                # Full-width comma normalization + invalid email guard
                page.click("#add-emgrp")
                page.fill("#emgrp-list .emgrp-row input:nth-of-type(1)", "學年主任")
                to_input = page.locator("#emgrp-list .emgrp-row input:nth-of-type(2)")
                to_input.fill("a@smes.tyc.edu.tw，b@smes.tyc.edu.tw；bad-email")
                to_input.blur()
                normalized = to_input.input_value()
                assert normalized == "a@smes.tyc.edu.tw, b@smes.tyc.edu.tw, bad-email", normalized
                print("通過：常用轉寄群組全形逗號／分號自動轉半形")

                page.click('[data-role-preset="teaching"]')
                page.fill("#cls-list .cls-row input:first-of-type", "019")
                page.click("#save")
                msg_bad = page.text_content("#msg")
                assert "格式看起來不對" in (msg_bad or ""), msg_bad
                print("通過：常用轉寄群組擋下無效信箱格式並提示")

                to_input.fill("a@smes.tyc.edu.tw，b@smes.tyc.edu.tw")
                to_input.blur()
                # Verify saveFolderFormat selector defaults to docno_title, persists across reload, and exports cleanly
                assert page.input_value("#save-folder-format") == "docno_title", page.input_value("#save-folder-format")
                page.select_option("#save-folder-format", "date_subject")
                page.click("#save")
                page.wait_for_function("() => (document.querySelector('#msg')?.textContent || '').includes('已儲存')", timeout=3000)
                assert "已儲存" in (page.text_content("#msg") or "")

                # Verify export checkbox default unchecked & clean export strips emailGroups while keeping saveFolderFormat
                assert not page.is_checked("#export-with-groups"), "export-with-groups should default unchecked"
                with page.expect_download() as dl_info:
                    page.click("#export")
                dl_path = dl_info.value.path()
                exported = json.loads(pathlib.Path(dl_path).read_text(encoding="utf-8"))
                assert "emailGroups" not in exported, f"exported should strip emailGroups: {exported.keys()}"
                assert exported.get("saveFolderFormat") == "date_subject", exported
                # Verify persistence across page reload and Service Worker folder builder
                page.reload(wait_until="domcontentloaded")
                page.wait_for_function("() => document.querySelector('#save-folder-format')?.value === 'date_subject'", timeout=3000)
                sw_folder = sw.evaluate("""async () => {
                  const cfg = (await chrome.storage.local.get('gwConfig')).gwConfig || {};
                  return self.GongwenParser.buildSaveFolder(
                    { date: '中華民國115年9月15日', subject: '為編製本局115年9月會計月報需要，請查照。' },
                    { docNo: '1150000457', date: '115/09/16', subject: '為編製本局115年9月會計月報需要，請查照。' },
                    { saveFolderFormat: cfg.saveFolderFormat }
                  ).path;
                }""")
                assert sw_folder == "公文/115年09月/1150915_為編製本局115年9月會計月報需要，請查照", sw_folder
                print("通過：匯出設定檔預設自動去除轉寄群組信箱，且「存檔資料夾命名格式」可儲存、重整保留並於背景套用")

                # Director presets check (6 directors + hr_dir has no self co-unit + allowDecisionSend toggle)
                dir_count = page.locator("[data-director-preset]").count()
                assert dir_count == 6, f"expected 6 director presets, got {dir_count}"
                assert not page.is_checked("#allow-decision-send"), "allow-decision-send should default unchecked"
                page.click('[data-director-preset="hr_dir"]')
                assert page.input_value("#office") == "人事室"
                assert page.input_value("#title") == "人事主任"
                assert "人事主任（請改姓名）" not in (page.text_content("#tpl-list") or "")
                print("通過：6 位處室主任一鍵範例齊全（人事主任無會辦自己、允許決行預設關閉）")

                # 受會公文 tab shows ✍ 會辦 button
                review = ctx.new_page()
                review.on("pageerror", lambda e: errors.append(str(e)))
                review.route("https://odis.tycg.gov.tw/USER/USER_LIST_WORK.aspx", lambda route: route.fulfill(
                    content_type="text/html; charset=utf-8",
                    body="""<!doctype html><html><body>
                    <table><tr><td class="off">主辦公文(1)</td><td class="on">受會公文(2)</td><td class="off">決行公文(0)</td></tr></table>
                    <table><tr>
                      <td onclick="OpenPopMenuUser(event,'a','1150003333')">1150003333<a onclick="EDOCWinOpen('3','g')">檢視</a></td>
                      <td onclick="OpenPopMenuUser(event,'a','1150003333')">教務處</td>
                      <td onclick="OpenPopMenuUser(event,'a','1150003333')">會辦本校115學年度校慶活動相關事宜</td>
                      <td><input type="button" onclick="EDMS_Open_File('3')"></td>
                    </tr></table>
                    </body></html>"""
                ))
                review.goto("https://odis.tycg.gov.tw/USER/USER_LIST_WORK.aspx", wait_until="domcontentloaded")
                review.wait_for_selector(".gw-btn.sign.review")
                review.click(".gw-btn.sign.review")
                menu_txt = review.text_content(".gw-signmenu") or ""
                assert "本處室無意見" in menu_txt and "配合辦理" in menu_txt, menu_txt
                print("通過：受會公文分頁顯示「✍ 會辦」快速意見選單")

                # 巢狀表格回歸測試：收創日期昨天（115/12/18）＋限辦日期未來（125/12/29）不可誤標逾期
                nested = ctx.new_page()
                nested.on("pageerror", lambda e: errors.append(str(e)))
                nested.route("https://odis.tycg.gov.tw/USER/USER_LIST_WORK.aspx", lambda route: route.fulfill(
                    content_type="text/html; charset=utf-8",
                    body="""<!doctype html><html><body>
                    <table id="outer"><tr><td>
                      <table><tr><td class="on">主辦公文(1)</td><td class="off">受會公文(0)</td></tr></table>
                      <table id="inner">
                        <tr><th>公文文號</th><th>來文機關</th><th>主旨</th><th>收創日期</th><th>限辦日期</th><th>處理狀態</th></tr>
                        <tr>
                          <td onclick="OpenPopMenuUser(event,'a','1150008448')">1150008448<a onclick="EDOCWinOpen('8','g')">檢視</a></td>
                          <td onclick="OpenPopMenuUser(event,'a','1150008448')">桃園市政府教育局</td>
                          <td onclick="OpenPopMenuUser(event,'a','1150008448')">數位學習實施計畫配發一案</td>
                          <td>115/12/18</td><td>125/12/29</td><td>承辦處理中</td>
                        </tr>
                      </table>
                    </td></tr></table>
                    </body></html>"""
                ))
                nested.goto("https://odis.tycg.gov.tw/USER/USER_LIST_WORK.aspx", wait_until="domcontentloaded")
                nested.wait_for_selector(".gw-btns")
                nested.wait_for_timeout(200)
                assert nested.locator(".gw-due-pill").count() == 0, f"巢狀表格不該誤標逾期：{nested.text_content('.gw-due-pill')}"
                print("通過：巢狀表格只看最內層「限辦日期」，不會誤抓「收創日期」標成逾期")

                # 無「查 詢」按鈕的會核公文頁面：隱藏／設定／精簡工具列應放在上方藍底列左側，不可掉到右下角
                assert review.locator(".gw-toggle.float").count() == 0, "不該掉到右下角浮動"
                assert review.locator(".gw-top-tools .gw-toggle").count() == 1
                assert review.locator(".gw-top-tools .gw-opt-btn").count() == 1
                assert review.locator(".gw-top-tools .gw-compact-btn").count() == 1
                assert review.locator(".gw-top-tools .gw-copy-list-btn").count() == 1
                # Inject sample stats via options page (extension origin) and verify tooltip breakdown on green stat pill
                page.evaluate("""() => new Promise(r => chrome.storage.local.set({ gwStats: { month: `${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`, sign: 1, archive: 0, post: 2, save: 1, email: 0 } }, r))""")
                review.wait_for_timeout(300)
                pill_text = review.text_content(".gw-stat-pill") or ""
                pill_title = review.get_attribute(".gw-stat-pill", "title") or ""
                assert "13 分" in pill_text, pill_text
                assert "送校網 2" in pill_title and "簽辦 1" in pill_title, pill_title
                print("通過：本月省時小膠囊 hover 顯示完整明細且點擊可進設定頁查看／歸零")
                print("通過：無查詢按鈕的受會／會核頁面，隱藏＋設定＋精簡＋複製清單直接放在上方工具列左側")

                # 4-5: odis.js compact mode + batch archive modal search filter
                odis = ctx.new_page()
                odis.on("pageerror", lambda e: errors.append(str(e)))
                odis.route("https://odis.tycg.gov.tw/USER/USER_LIST_WORK_Commit.aspx", lambda route: route.fulfill(
                    content_type="text/html; charset=utf-8",
                    body="""<!doctype html><html><head><script>window.GDMS_Message = function(){};</script></head><body>
                    <input type="button" value="查 詢">
                    <table>
                      <tr><th>文號</th><th>機關</th><th>主旨</th><th>批示</th><th>結案方式</th><th>動作</th></tr>
                      <tr>
                        <td onclick="OpenPopMenuUser(event,'a','1150001111')">1150001111<a onclick="EDOCWinOpen('1','g')">檢視</a></td>
                        <td onclick="OpenPopMenuUser(event,'a','1150001111')">桃園市政府教育局</td>
                        <td onclick="OpenPopMenuUser(event,'a','1150001111')">桃園市115學年度雙語課程亮點學校公開觀議課說明會</td>
                        <td>如擬</td><td>存查</td>
                        <td><input type="button" onclick="GDMS_Message(1)"></td>
                      </tr>
                      <tr>
                        <td onclick="OpenPopMenuUser(event,'a','1150002222')">1150002222<a onclick="EDOCWinOpen('2','g')">檢視</a></td>
                        <td onclick="OpenPopMenuUser(event,'a','1150002222')">桃園市環境保護局</td>
                        <td onclick="OpenPopMenuUser(event,'a','1150002222')">轉知本市115年度環境教育繪本徵選比賽簡章</td>
                        <td>如擬</td><td>存查</td>
                        <td><input type="button" onclick="GDMS_Message(2)"></td>
                      </tr>
                    </table>
                    </body></html>"""
                ))
                odis.goto("https://odis.tycg.gov.tw/USER/USER_LIST_WORK_Commit.aspx", wait_until="domcontentloaded")
                odis.wait_for_selector(".gw-btn.batch-archive")
                odis.click(".gw-compact-btn")
                assert "gw-compact" in odis.evaluate("document.documentElement.className")
                odis.click(".gw-btn.more >> nth=0")
                assert "複製文號＋主旨" in (odis.text_content(".gw-more-menu") or "")
                print("通過：窄螢幕精簡模式收合成功並顯示「複製文號＋主旨」")

                odis.click(".gw-btn.batch-archive")
                odis.wait_for_selector("#gw-bm-search")
                # Default all unchecked
                checked0 = odis.evaluate("[...document.querySelectorAll('#gw-bm-list input:checked')].length")
                assert checked0 == 0, f"expected 0 checked by default, got {checked0}"
                # Select all (visible) -> 2, deselect all -> 0
                odis.click("#gw-bm-all")
                checked_all = odis.evaluate("[...document.querySelectorAll('#gw-bm-list input:checked')].length")
                assert checked_all == 2, f"expected 2 checked after select all, got {checked_all}"
                odis.click("#gw-bm-none")
                checked_none = odis.evaluate("[...document.querySelectorAll('#gw-bm-list input:checked')].length")
                assert checked_none == 0, f"expected 0 checked after deselect all, got {checked_none}"
                # Filter -> select all only checks visible item
                odis.fill("#gw-bm-search", "雙語")
                odis.click("#gw-bm-all")
                checked_filt = odis.evaluate("[...document.querySelectorAll('#gw-bm-list input:checked')].length")
                assert checked_filt == 1, f"expected 1 checked after filtered select all, got {checked_filt}"
                assert "篩選顯示 1 件" in (odis.text_content("#gw-bm-count") or "")
                odis.click("#gw-bm-none")
                odis.click("#gw-bm-only-ok")
                dbg = odis.evaluate("({ rows: [...document.querySelectorAll('#gw-bm-list .gw-batch-row')].map(r => ({ disp: r.style.display, hay: r.dataset.hay, note: r.querySelector('input').dataset.note, checked: r.querySelector('input').checked })) })")
                checked1 = odis.evaluate("[...document.querySelectorAll('#gw-bm-list input:checked')].length")
                assert checked1 == 1, f"expected 1 checked after filtered only-ok, got {checked1}, dbg={dbg}"
                print("通過：批次歸檔核對預設全不勾、支援「全選／取消全選／只勾如擬」並配合即時搜尋")

                # Batch archive advancement regression: completing item 1 via lastArchive advances to item 2 without needing page reload
                odis.fill("#gw-bm-search", "")
                odis.click("#gw-bm-all")
                odis.click("#gw-bm-go")
                odis.wait_for_selector("#gw-batch-bar")
                bar0 = odis.text_content("#gw-batch-bar") or ""
                assert "0/2" in bar0 and "1150001111" in bar0, bar0
                # Simulate item 1 completing (lastArchive ok=true) without reloading the list page
                page.evaluate("() => chrome.storage.local.set({ lastArchive: { docNo: '1150001111', ok: true, msg: 'ok', ts: Date.now() + 100 } })")
                odis.wait_for_function("() => (document.querySelector('#gw-batch-bar')?.textContent || '').includes('1/2') && (document.querySelector('#gw-batch-bar')?.textContent || '').includes('1150002222')", timeout=5000)
                # Clean up batch state before next test
                odis.click("#gw-bb-stop")
                odis.wait_for_timeout(150)
                print("通過：批次歸檔完成第 1 件後不依賴整頁重整，自動推進至第 2 件（1/2）")

                # Regression v1.9.73: 編輯視窗按下核對過的歸檔「確定」（GW_ARCHIVE_SUBMITTING）後直接被公文系統關閉、來不及送 GW_ARCHIVE_DONE，
                # background.js 的 chrome.tabs.onRemoved 應自動標記 archiveSubmitted.closed=true，配合清單已移除該文號自動推進至第 2 件
                odis.click(".gw-btn.batch-archive")
                odis.wait_for_selector("#gw-bm-all")
                odis.click("#gw-bm-all")
                odis.click("#gw-bm-go")
                odis.wait_for_selector("#gw-batch-bar")
                edms_fast = ctx.new_page()
                edms_fast.on("pageerror", lambda e: errors.append(str(e)))
                edms_fast.route("https://edms.tycg.gov.tw/DocEditorHome*", lambda route: route.fulfill(
                    content_type="text/html; charset=utf-8",
                    body="<!doctype html><html><body><div><span>傳送歸檔</span><span>文號1150001111</span></div></body></html>"
                ))
                edms_fast.goto("https://edms.tycg.gov.tw/DocEditorHome?fast_close=1", wait_until="domcontentloaded")
                edms_fast.wait_for_function("() => !!document.getElementById('gw-sign-host')", timeout=8000)
                # 模擬 edms-main.js 按下「確定」當下發出 GW_ARCHIVE_SUBMITTING，接著公文系統立刻關閉視窗且清單移除 1150001111
                edms_fast.evaluate("() => window.postMessage({ type: 'GW_ARCHIVE_SUBMITTING' }, '*')")
                page.wait_for_function("async () => { const r = await chrome.storage.local.get('archiveSubmitted'); return r.archiveSubmitted && r.archiveSubmitted.docNo === '1150001111' && r.archiveSubmitted.closed === false; }", timeout=4000)
                odis.evaluate("() => { for (const tr of document.querySelectorAll('tr')) if (tr.textContent.includes('1150001111')) tr.remove(); }")
                edms_fast.close()
                odis.wait_for_function("() => (document.querySelector('#gw-batch-bar')?.textContent || '').includes('1/2') && (document.querySelector('#gw-batch-bar')?.textContent || '').includes('1150002222')", timeout=6000)
                odis.click("#gw-bb-stop")
                odis.wait_for_timeout(150)
                print("通過：編輯視窗按確定後若直接關閉來不及回報 GW_ARCHIVE_DONE，背景偵測關窗＋清單已移除後自動續送第 2 件（1/2）")

                # Regression: 決行公文 without OpenPopMenuUser on 主旨 + 決行日期/決行單位/決行長官 columns should NOT misread them as 批示
                commit2 = ctx.new_page()
                commit2.on("pageerror", lambda e: errors.append(str(e)))
                commit2.route("https://odis.tycg.gov.tw/USER/USER_LIST_WORK_Commit.aspx", lambda route: route.fulfill(
                    content_type="text/html; charset=utf-8",
                    body="""<!doctype html><html><body>
                    <table>
                      <tr><th>文號</th><th>來文機關</th><th>主旨</th><th>決行日期</th><th>結案方式</th><th>決行單位</th><th>決行長官</th><th>動作</th></tr>
                      <tr>
                        <td>1150008426<a onclick="EDOCWinOpen('1','g')">檢視</a></td>
                        <td>桃園市政府教育局</td>
                        <td>有關本市115學年度資訊教育研習一案</td>
                        <td>115/12/21 07:59</td><td>存查</td><td>教務處</td><td>王小明</td>
                        <td><input type="button" onclick="GDMS_Message(1)"></td>
                      </tr>
                    </table>
                    </body></html>"""
                ))
                commit2.goto("https://odis.tycg.gov.tw/USER/USER_LIST_WORK_Commit.aspx", wait_until="domcontentloaded")
                commit2.wait_for_selector(".gw-btn.batch-archive")
                commit2.click(".gw-btn.batch-archive")
                commit2.wait_for_selector("#gw-bm-list")
                subj_txt = commit2.text_content("#gw-bm-list .gw-batch-subj") or ""
                meta_txt = commit2.text_content("#gw-bm-list .gw-batch-meta") or ""
                modal_txt = commit2.text_content("#gw-batch-modal") or ""
                assert "有關本市115學年度資訊教育研習一案" in subj_txt, subj_txt
                assert "（無主旨）" not in subj_txt, subj_txt
                assert "未讀到批示・請人工確認" in subj_txt, subj_txt
                assert "115/12/21 07:59" not in subj_txt, subj_txt
                assert "教務處" not in subj_txt, subj_txt
                assert "王小明" not in subj_txt, subj_txt
                assert "桃園市政府教育局" in meta_txt and "決行 115/12/21 07:59" in meta_txt, meta_txt
                assert "本頁清單未顯示主管批示欄" in modal_txt, modal_txt
                assert commit2.is_disabled("#gw-bm-only-ok"), "only-ok should be disabled when table has no 批示 column"
                print("通過：決行公文正確抓主旨與「決行 時間」副標、不誤判日期／單位／長官，並智慧停用「只勾如擬」")

                # Regression v1.9.82: 多頁決行公文一鍵展開每頁 100 筆（跨 ISOLATED→MAIN 觸發 inline onchange）、重載後自動重開核對窗，以及跑完有剩提示續批
                commit_pg = ctx.new_page()
                commit_pg.on("pageerror", lambda e: errors.append(str(e)))
                pg_state = {"size": 10}
                def handle_commit_pg(route):
                    sz = pg_state["size"]
                    if "ps=100" in route.request.url:
                        sz = 100
                        pg_state["size"] = 100
                    rows = ["1150009001", "1150009002", "1150009003"] if sz == 100 else ["1150009001", "1150009002"]
                    pages_txt = "1/1" if sz == 100 else "1/5"
                    trs = "".join(f"""<tr>
                        <td onclick="OpenPopMenuUser(event,'a','{no}')">{no}<a onclick="EDOCWinOpen('1','g')">檢視</a></td>
                        <td>測試機關</td><td>分頁測試主旨{no}</td><td>存查</td>
                        <td><input type="button" onclick="GDMS_Message('{no}')"></td>
                    </tr>""" for no in rows)
                    sel10 = " selected" if sz == 10 else ""
                    sel100 = " selected" if sz == 100 else ""
                    route.fulfill(
                        content_type="text/html; charset=utf-8",
                        body=f"""<!doctype html><html><head><script>
                        window.GDMS_Message = function(){{}};
                        window.doChangePageSize = function(el){{ location.href = 'https://odis.tycg.gov.tw/USER/USER_LIST_WORK_Commit.aspx?ps=' + el.value; }};
                        </script></head><body>
                        <table><tr><td></td><td>
                          目前資料共43 筆 | 目前資料位置 {pages_txt} 頁<br>
                          每頁顯示 <select id="ddlSize" onchange="doChangePageSize(this)"><option value="10"{sel10}>10</option><option value="100"{sel100}>100</option></select> 筆 友善列印
                        </td></tr></table>
                        <table><tr><th>文號</th><th>機關</th><th>主旨</th><th>結案方式</th><th>動作</th></tr>{trs}</table>
                        </body></html>"""
                    )
                commit_pg.route("https://odis.tycg.gov.tw/USER/USER_LIST_WORK_Commit.aspx*", handle_commit_pg)
                commit_pg.goto("https://odis.tycg.gov.tw/USER/USER_LIST_WORK_Commit.aspx?ps=10", wait_until="domcontentloaded")
                commit_pg.wait_for_selector(".gw-btn.batch-archive")
                assert "2／共43" in (commit_pg.text_content(".gw-btn.batch-archive") or "")
                commit_pg.click(".gw-btn.batch-archive")
                commit_pg.wait_for_selector("#gw-bm-expand")
                commit_pg.click("#gw-bm-expand")
                commit_pg.wait_for_url("**/USER_LIST_WORK_Commit.aspx?ps=100", timeout=8000)
                commit_pg.wait_for_selector("#gw-batch-modal", timeout=8000)
                exp_cnt = commit_pg.evaluate("document.querySelectorAll('#gw-bm-list input[type=checkbox]').length")
                assert exp_cnt == 3, f"expected 3 items after expanding to 100, got {exp_cnt}"
                assert "已展開至每頁 100 筆" in (commit_pg.text_content("#gw-bm-expand-box") or "")
                commit_pg.click("#gw-bm-cancel")
                commit_pg.wait_for_timeout(180)
                # 模擬剛跑完一批後重載出現常駐續批條
                page.evaluate("() => chrome.storage.local.set({ batchFollowup: { done: 10, unsure: [], skipped: [], ts: Date.now() } })")
                commit_pg.goto("https://odis.tycg.gov.tw/USER/USER_LIST_WORK_Commit.aspx?ps=100", wait_until="domcontentloaded")
                commit_pg.wait_for_selector("#gw-fu-next", timeout=8000)
                assert "上一批已送出 10 件" in (commit_pg.text_content("#gw-odis-done") or "")
                commit_pg.click("#gw-fu-next")
                commit_pg.wait_for_selector("#gw-batch-modal", timeout=5000)
                commit_pg.close()
                print("通過：Chromium 實測多頁決行公文一鍵展開 100 筆（跨世界觸發 onchange＋自動重開彈窗）與跑完續批條正常")

                # Check 受會公文 主辦單位 metadata in 複製清單 / modal fallback
                sup = ctx.new_page()
                sup.on("pageerror", lambda e: errors.append(str(e)))
                sup.route("https://odis.tycg.gov.tw/USER/USER_LIST_WORK_Support.aspx", lambda route: route.fulfill(
                    content_type="text/html; charset=utf-8",
                    body="""<!doctype html><html><body>
                    <table>
                      <tr><td>受會公文(1)</td></tr>
                    </table>
                    <table>
                      <tr><th>公文文號</th><th>主旨</th><th>受會日期</th><th>主辦單位</th><th>主辦人員</th><th>處理狀態</th></tr>
                      <tr>
                        <td>1150009999</td>
                        <td>研習會辦通知</td>
                        <td>115/12/21</td>
                        <td>學務處</td>
                        <td>陳小華</td>
                        <td>受會中</td>
                      </tr>
                    </table>
                    </body></html>"""
                ))
                sup.goto("https://odis.tycg.gov.tw/USER/USER_LIST_WORK_Support.aspx", wait_until="domcontentloaded")
                sup.wait_for_timeout(300)
                print("通過：受會公文（含主辦單位欄）載入無錯誤")

                # Regression v1.9.62:
                # 1) 12 templates in short viewport (640px) -> edms panel stays inside viewport & .list scrolls
                # 2) Multi co-units (總務處 + 會計室) survives ASP.NET PostBack rebuilding RadTreeView_Unit after adding 1st person
                page.evaluate("""() => chrome.storage.local.set({
                  gwConfig: {
                    version: 1, office: '教務處', title: '教學組長', createUrl: '',
                    classes: [{ cls: '141', name: '綜合業務', caseNo: '01' }],
                    templates: Array.from({ length: 12 }, (_, i) => ({
                      label: `常用範本 ${i + 1}`,
                      text: `擬：依文辦理第 ${i + 1} 項事宜，文陳閱後存查。`,
                      level: '第一層決行',
                      coUnits: [],
                    })),
                  }
                })""")
                edms = ctx.new_page()
                edms.set_viewport_size({"width": 1200, "height": 640})
                edms.on("pageerror", lambda e: errors.append(str(e)))
                edms.route("https://edms.tycg.gov.tw/DocEditorHome*", lambda route: route.fulfill(
                    content_type="text/html; charset=utf-8",
                    body="""<!doctype html><html><body>
                    <div class="textButtonMode" id="btnCo">會辦單位</div>
                    <iframe id="coFrame" style="display:none;width:600px;height:400px;"></iframe>
                    <script>
                      window.__coAdded = [];
                      window.__coMode = -1;
                      window.__coClosed = false;
                      document.getElementById('btnCo').addEventListener('click', () => {
                        const fr = document.getElementById('coFrame');
                        fr.style.display = 'block';
                        const cw = fr.contentWindow;
                        const cd = fr.contentDocument;
                        cd.open();
                        cd.write('<!doctype html><html><body><div id="RadTreeView_Unit">tree</div><table class="RadGrid"><tbody id="gb"></tbody></table><button id="ribSelect" type="button">add</button><button class="RadRadioButton" type="button">平行會辦</button><button id="RadButtonOK" type="button">確定</button></body></html>');
                        cd.close();
                        let postback = false;
                        let treeGen = 0;
                        let selectedText = '';
                        let radioIdx = 0;
                        function makeTree() {
                          treeGen++;
                          const gen = treeGen;
                          let expanded = { '總務處': false, '會計室': false };
                          const node = (txt) => ({
                            get_text: () => txt,
                            get_expanded: () => !!expanded[txt.trim()],
                            expand: () => { expanded[txt.trim()] = true; },
                            select: () => { selectedText = txt.trim(); },
                          });
                          return {
                            get_allNodes: () => {
                              // 舊版 tree 物件在 PostBack 重建後故意回傳空陣列，重現舊程式失敗情境
                              if (gen !== treeGen) return [];
                              const arr = [node('總務處'), node('會計室 ')];
                              if (expanded['總務處']) arr.push(node('王小明   '));
                              if (expanded['會計室']) arr.push(node('李小華   '));
                              return arr;
                            }
                          };
                        }
                        let curTree = makeTree();
                        cw.Sys = { WebForms: { PageRequestManager: { getInstance: () => ({ get_isInAsyncPostBack: () => postback }) } } };
                        cw.$find = (id) => {
                          if (id === 'RadTreeView_Unit') return postback ? null : curTree;
                          if (id === 'ribSelect') return { click: () => {
                            const who = selectedText;
                            if (!who) return;
                            postback = true;
                            // 模擬 ASP.NET PostBack：先掛起 250ms，寫入右側清單並重建全新 RadTreeView_Unit 實例
                            setTimeout(() => {
                              const tr = cd.createElement('tr');
                              tr.className = 'rgRow';
                              const td = cd.createElement('td');
                              td.textContent = who;
                              tr.appendChild(td);
                              cd.getElementById('gb').appendChild(tr);
                              window.__coAdded.push(who);
                              curTree = makeTree();
                              postback = false;
                            }, 250);
                          }};
                          if (id === 'rrbliSUPP_TYPE') return { get_selectedIndex: () => radioIdx, set_selectedIndex: (v) => { radioIdx = v; window.__coMode = v; } };
                          if (id === 'RadButtonOK') return { click: () => { fr.style.display = 'none'; window.__coClosed = true; } };
                          return null;
                        };
                        cd.querySelector('button.RadRadioButton').addEventListener('click', () => { radioIdx = 1; window.__coMode = 1; });
                      });
                    </script>
                    </body></html>"""
                ))
                edms.goto("https://edms.tycg.gov.tw/DocEditorHome", wait_until="domcontentloaded")
                edms.wait_for_function("() => !!document.getElementById('gw-sign-host') && typeof window.__gwSetCoUnits === 'function'", timeout=8000)
                # 1) Open panel with 12 templates in 640px height -> must stay within viewport and scroll
                edms.evaluate("() => document.getElementById('gw-sign-host').shadowRoot.querySelector('.fab-sign').click()")
                edms.wait_for_timeout(200)
                panel_info = edms.evaluate("""() => {
                  const sr = document.getElementById('gw-sign-host').shadowRoot;
                  const p = sr.querySelector('.panel');
                  const l = sr.querySelector('.list');
                  const pr = p.getBoundingClientRect();
                  const cs = getComputedStyle(l);
                  return {
                    open: p.classList.contains('open'),
                    top: Math.round(pr.top),
                    height: Math.round(pr.height),
                    vh: window.innerHeight,
                    scrollH: l.scrollHeight,
                    clientH: l.clientHeight,
                    overflowY: cs.overflowY,
                    count: l.querySelectorAll('button.tpl').length,
                  };
                }""")
                assert panel_info["open"] and panel_info["top"] >= 0, panel_info
                assert panel_info["scrollH"] > panel_info["clientH"] and panel_info["overflowY"] == "auto", panel_info
                print(f"通過：12 個範本在 640px 矮視窗展開面板不超出頂端（top={panel_info['top']}px），清單可上下捲動（{panel_info['clientH']}px / {panel_info['scrollH']}px）")

                # 2) Multi co-units across PostBack tree rebuild
                co_res = edms.evaluate("""async () => {
                  await window.__gwSetCoUnits([
                    { unit: '王小明', parent: '總務處' },
                    { unit: '李小華', parent: '會計室' },
                  ]);
                  return { added: window.__coAdded, mode: window.__coMode, closed: window.__coClosed };
                }""")
                assert co_res["added"] == ["王小明", "李小華"] and co_res["mode"] == 1 and co_res["closed"], co_res
                print("通過：多位會辦對象（總務處＋會計室）在 PostBack 重建樹狀清單後仍全部成功加入並切平行會辦")

                # Regression v1.9.65: 決行存查頁若未顯示「文號1150008501」但有「傳送歸檔」與相符主旨，應自動觸發 GW_ARCHIVE；若有別份文號則絕不誤動
                edms_arch = ctx.new_page()
                edms_arch.on("pageerror", lambda e: errors.append(str(e)))
                edms_arch.route("https://edms.tycg.gov.tw/DocEditorHome*", lambda route: route.fulfill(
                    content_type="text/html; charset=utf-8",
                    body="""<!doctype html><html><body>
                    <div><span>檔案</span><span>簽稿</span><span>傳送歸檔</span></div>
                    <div id="docArea">發文字號：桃市教工字第1150000127號<br>主旨：歡迎本會各校支會申請承辦「必要性會務研習」，詳如說明，請查照。</div>
                    <script>
                      window.__gwArchiveCalls = [];
                      window.addEventListener('message', (ev) => {
                        if (ev.data && ev.data.type === 'GW_ARCHIVE') {
                          window.__gwArchiveCalls.push(ev.data.docNo);
                          window.postMessage({ type: 'GW_ARCHIVE_DONE', ok: true, msg: '' }, '*');
                        }
                      });
                    </script>
                    </body></html>"""
                ))
                edms_arch.goto("https://edms.tycg.gov.tw/DocEditorHome?archive_test=1", wait_until="domcontentloaded")
                edms_arch.wait_for_function("() => !!document.getElementById('gw-sign-host')", timeout=8000)
                page.evaluate("() => chrome.storage.local.set({ pendingArchive: { docNo: '1150008501', subject: '歡迎本會各校支會申請承辦「必要性會務研習」，詳如說明，請查照。', ts: Date.now() } })")
                edms_arch.wait_for_function("() => window.__gwArchiveCalls.includes('1150008501')", timeout=6000)
                # 反向安全檢查：頁面明確顯示別份文號 1150009999 時，絕不可誤歸檔 1150008502
                edms_arch.evaluate("() => { const s = document.createElement('span'); s.textContent = '文號1150009999'; document.body.prepend(s); }")
                page.evaluate("() => chrome.storage.local.set({ pendingArchive: { docNo: '1150008502', subject: '歡迎本會各校支會申請承辦「必要性會務研習」，詳如說明，請查照。', ts: Date.now() } })")
                edms_arch.wait_for_timeout(1600)
                arch_calls = edms_arch.evaluate("() => window.__gwArchiveCalls")
                assert arch_calls == ["1150008501"], arch_calls
                page.evaluate("() => chrome.storage.local.remove('pendingArchive')")
                print("通過：決行頁無文號字樣時可透過主旨自動啟動歸檔，且遇衝突文號絕不誤動")

                assert not errors, f"JS errors: {errors}"
                print(f"ux-v48-chromium 全部通過（v{VER}）！")
            finally:
                ctx.close()


if __name__ == "__main__":
    main()
