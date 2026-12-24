/**
 * 高雄市公文系統「陳會流程清單」（AOSDA062F_s08.jsp）MAIN world：自動排會辦流程
 *
 * 公文系統的「流程變更」設計視窗（workFlow.js）把流程存在頁面全域變數 _flowArrays／_flowObjs，
 * 拖拉「會辦」後勾選人員按「確定」，實際上就是呼叫 addJsonToFlow(jsonObj)（jsonObj.nodeMethod：1＝順會、2＝分會）。
 * 這支腳本只在 kcg-odis.js（ISOLATED）要求時，用設計視窗自己的函式：
 *   1. loadDepartment／loadMember 查出範本會辦對象對應的處室主管或人員（處室對照見 kcg-co-units.js）：
 *      主管看系統角色「主管」；找不到或不確定是誰的那一筆就不加（也不改找處室主管），
 *      沒有人事室時依分層負責明細表改會總務處；沒加的與自動改變的都由 kcg-odis.js 用紅框橫幅請使用者核對
 *   2. 選定插入點（已有「校長」陳核關卡就插在它前面，否則接在最後）後逐一 addJsonToFlow
 *      －兩位以上依範本的「會辦方式」用「分會」（預設）或「順會」（照範本順序一位接一位）；
 *        只有一位一定用「順會」（系統規定：分會只有一位時要改順會）
 *   3. 第一層決行且會辦後沒有校長關卡時，再接一個「陳核：校長」
 * 「儲存」與「送出」都不在這裡按：儲存由 kcg-odis.js 按（只寫回本頁、不送出），送出永遠留給使用者。
 * 全部都找不到才整個不動（不儲存），回報原因讓使用者手動排。
 */
/* global _flowArrays, _flowObjs, addJsonToFlow, loadDepartment, loadMember, getXmlData */
(() => {
  if (window.__gwKcgFlowMain) return;
  window.__gwKcgFlowMain = true;
  if (!/AOSDA062F_s08\.jsp/i.test(location.pathname || '')) return;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const CO = window.GW_KCG_CO;
  if (!CO) return;
  const norm = CO.norm;

  function designer() {
    try {
      if (typeof addJsonToFlow !== 'function' || typeof loadDepartment !== 'function' || typeof loadMember !== 'function') return null;
      if (typeof _flowArrays === 'undefined' || !Array.isArray(_flowArrays) || !_flowArrays.length) return null;
      if (typeof _flowObjs === 'undefined' || !Array.isArray(_flowObjs) || _flowObjs.length !== _flowArrays.length) return null;
      return { flows: _flowArrays, objs: _flowObjs };
    } catch (e) {
      return null;
    }
  }

  function currentXml() {
    try { return typeof getXmlData === 'function' ? String(getXmlData() || '') : ''; } catch (e) { return ''; }
  }

  function parseList(x) {
    if (x == null) return [];
    if (typeof x === 'string') {
      try { x = JSON.parse(x); } catch (e) { return []; }
    }
    return Array.isArray(x) ? x : [];
  }

  function flatten(nodes, out = []) {
    for (const n of nodes || []) {
      if (!n || typeof n !== 'object') continue;
      out.push(n);
      if (Array.isArray(n.children)) flatten(n.children, out);
    }
    return out;
  }

  const deptCache = {};
  function departments(kind) {
    if (!deptCache[kind]) {
      let raw = null;
      try { raw = loadDepartment(kind); } catch (e) { raw = null; }
      deptCache[kind] = flatten(parseList(raw)).filter((d) => d.depName && d.isLink !== false);
    }
    return deptCache[kind];
  }

  const memberCache = {};
  function members(dept, kind) {
    const key = kind + ':' + dept.depNo;
    if (!memberCache[key]) {
      let raw = null;
      try { raw = loadMember({ id: String(dept.id || dept.depNo), original: dept, li_attr: dept }, kind); } catch (e) { raw = null; }
      memberCache[key] = parseList(raw);
    }
    return memberCache[key];
  }

  function uniq(list) {
    return list.length === 1 ? list[0] : null;
  }

  function findDept(depts, name) {
    const n = norm(name);
    if (!n) return null;
    return depts.find((d) => norm(d.depName) === n)
      || uniq(depts.filter((d) => norm(d.depName).includes(n) || n.includes(norm(d.depName))));
  }

  // exact：沒填所屬單位、要全校找人時只認姓名或職稱完全相同（部分相同算不確定，不加）
  function pickMember(list, name, exact) {
    const n = norm(name);
    if (!n) return null;
    const same = uniq(list.filter((m) => norm(m.empName) === n || norm(m.jobName) === n));
    if (same || exact) return same;
    return uniq(list.filter((m) => norm(m.jobName).includes(n) || (norm(m.empName) && n.includes(norm(m.empName)))));
  }

  // 處室主管：系統角色含「主管」的只有一人（同一職務重複列出只算一個）才算確定；
  // 有好幾位主管時，只有剛好一位職稱是該處室主管職稱（例如學務主任）才算；其他情形都算不確定、不猜
  function pickHead(list, office) {
    const seen = new Set();
    const uniqList = list.filter((m) => {
      const k = m.jobNo || m.empNo || (m.jobName + '|' + m.empName);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const titles = (office && office.titles) || [];
    const bosses = uniqList.filter((m) => /主管/.test(m.roleName || ''));
    if (bosses.length === 1) return bosses[0];
    const titled = (arr) => uniq(arr.filter((m) => titles.some((t) => norm(m.jobName) === t || norm(m.jobName).endsWith(t))));
    if (bosses.length > 1) return titled(bosses);
    return titled(uniqList);
  }

  function nodeFor(src, dept, nodeType, nodeTypeDesc, nodeMethod, isUnit) {
    return {
      jobType: isUnit ? (src.jobType || '單位') : '人員',
      jobNo: src.jobNo,
      jobName: src.jobName,
      empName: src.empName,
      nodeType,
      nodeTypeDesc,
      nodeMethod,
      description: '',
      depNo: src.depNo || (dept && dept.depNo) || '',
      depName: src.depName || (dept && dept.depName) || '',
      flag: '',
      online: '',
    };
  }

  function findOfficeDept(depts, office) {
    return depts.find((d) => office.aliases.includes(norm(d.depName)) || norm(d.depName) === office.key)
      || uniq(depts.filter((d) => office.aliases.some((a) => norm(d.depName).includes(a))));
  }

  function headNode(d, office) {
    const head = pickHead(members(d, '2'), office);
    return head ? nodeFor(head, d, '2', '會辦', '1', false) : null;
  }

  // 回傳 { node, note? } 或 { err }。找不到或不確定是誰就回 err（這一筆不加、也不改找處室主管）；
  // note 是自動改變的情形（沒有人事室改會總務處），會用紅框橫幅請使用者核對
  function resolveCo(co) {
    const depts = departments('2');
    if (!depts.length) return { err: '讀不到會辦單位清單' };
    const c = CO.classify(co);
    if (!c) return { err: '會辦對象是空的' };
    if (c.demo) return { err: `會辦對象還是範例字「${c.demo}」，請到設定頁改成貴校實際會辦對象` };
    if (c.office) {
      const office = CO.OFFICES.find((o) => o.key === c.office);
      let d = findOfficeDept(depts, office);
      let note = '';
      if (!d) {
        // 分層負責明細表：人事業務「人事室或總務處」，沒有人事室的學校改會總務處
        for (const fk of office.fallback || []) {
          const fo = CO.OFFICES.find((o) => o.key === fk);
          d = fo && findOfficeDept(depts, fo);
          if (d) { note = `本校沒有${office.key}，依分層負責明細表改會${d.depName}`; break; }
        }
      }
      if (!d) return { err: `本校公文系統沒有「${office.key}」` };
      if (c.person) {
        const m = pickMember(members(d, '2'), c.person);
        if (m) return { node: nodeFor(m, d, '2', '會辦', '1', false), note };
        return { err: `${d.depName}裡找不到「${c.person}」或不只一位` };
      }
      const n = headNode(d, office);
      return n ? { node: n, note } : { err: `${d.depName}的主管不確定是哪一位` };
    }
    if (c.dept) {
      const d = findDept(depts, c.dept);
      if (!d) return { err: `找不到會辦單位「${c.dept}」` };
      if (c.person) {
        const m = pickMember(members(d, '2'), c.person);
        return m ? { node: nodeFor(m, d, '2', '會辦', '1', false) } : { err: `${d.depName}裡找不到「${c.person}」或不只一位` };
      }
      const n = headNode(d, null);
      return n ? { node: n } : { err: `${d.depName}的主管不確定是哪一位` };
    }
    // 只有人名／職稱（沒填所屬單位）：單位名稱完全相同就會該單位主管，否則全校找姓名或職稱完全相同的人
    const d = depts.find((x) => norm(x.depName) === norm(c.person));
    if (d) {
      const n = headNode(d, null);
      if (n) return { node: n };
    }
    const hits = [];
    for (const dd of depts) {
      const m = pickMember(members(dd, '2'), c.person, true);
      if (m) hits.push({ m, d: dd });
    }
    if (hits.length === 1) return { node: nodeFor(hits[0].m, hits[0].d, '2', '會辦', '1', false) };
    if (hits.length > 1) return { err: `「${c.person}」對到不只一人` };
    return { err: `找不到「${c.person}」` };
  }

  function resolvePrincipal() {
    const depts = departments('1');
    const d = depts.find((x) => /校長室/.test(x.depName || '')) || null;
    const pool = d ? members(d, '1') : [];
    const m = pool.find((x) => norm(x.jobName) === '校長') || pool.find((x) => /校長/.test(x.jobName || ''));
    return m ? nodeFor(m, d, '1', '陳核', '1', false) : null;
  }

  const isPrincipalNode = (f) => String(f.nodeType) === '1' && /校長/.test(f.jobName || '');

  function setCurrentAt(idx) {
    const objs = _flowObjs;
    const target = objs[idx];
    if (!target || typeof target.setCurrent !== 'function') return false;
    target.setCurrent();
    return true;
  }

  async function build(job) {
    let api = null;
    for (let i = 0; i < 60 && !api; i++) {
      api = designer();
      if (!api) await sleep(150);
    }
    if (!api) return { ok: false, msg: '「流程變更」視窗還沒載入完成' };
    await sleep(250);

    const coList = (Array.isArray(job.coUnits) ? job.coUnits : []).filter((c) => c && String(c.unit || '').trim());
    const resolved = [];
    const notes = [];
    const skipped = [];
    for (const co of coList) {
      const r = resolveCo(co);
      if (r.err) { skipped.push(r.err); continue; }
      if (r.note) notes.push(r.note);
      if (!resolved.some((x) => x.jobNo === r.node.jobNo)) resolved.push(r.node);
    }
    if (!resolved.length) return { ok: false, msg: skipped.join('；') || '沒有可加入的會辦對象' };
    const flows0 = _flowArrays;
    const todo = resolved.filter((n) => !flows0.some((f, i) => i > 0 && String(f.nodeType) === '2' && f.jobNo === n.jobNo));

    const added = [];
    let method = '1';
    if (todo.length) {
      const pIdx = flows0.findIndex((f, i) => i > 0 && isPrincipalNode(f));
      let anchor = pIdx > 0 ? pIdx - 1 : -1;
      if (anchor < 0) {
        for (let i = flows0.length - 1; i >= 0; i--) {
          if (String(flows0[i].nodeType) !== '6') { anchor = i; break; }
        }
      }
      // 分會要看「實際新增幾位」：流程裡已有部分會辦時只剩一位要加，設成分會會被系統擋（分會只有一位要改順會）。
      // 接在既有的分會群組後面時（addJsonToFlow 會插在群組尾），就一起併進那組分會。
      const a = flows0[anchor];
      // 範本選「順會」時一律順會（接在既有分會群組後面也是另起順會，不併進去）
      const wantSeq = job.coMethod === '1';
      const joinGroup = !wantSeq && !!a && String(a.nodeType) === '2' && String(a.nodeMethod) === '2';
      method = !wantSeq && (todo.length >= 2 || joinGroup) ? '2' : '1';
      todo.forEach((n) => { n.nodeMethod = method; });
      if (anchor < 0 || !setCurrentAt(anchor)) return { ok: false, msg: '找不到可接上會辦的關卡' };
      for (const n of todo) {
        const before = _flowArrays.length;
        addJsonToFlow(n);
        if (_flowArrays.length !== before + 1) return { ok: false, msg: `公文系統不接受加入「${n.jobName}」` };
        added.push(n);
        // 順會要照範本順序：下一位接在剛加的這位後面（不靠設計視窗自己移動目前位置）
        if (method === '1') {
          const at = _flowArrays.indexOf(n);
          const idx = at >= 0 ? at : _flowArrays.findIndex((f, fi) => fi > 0 && String(f.nodeType) === '2' && f.jobNo === n.jobNo);
          if (idx < 0 || !setCurrentAt(idx)) return { ok: false, msg: `加入「${n.jobName}」後找不到它在流程裡的位置，請自行核對` };
        }
      }
    }

    let principal = null;
    if (job.addPrincipal) {
      const flows = _flowArrays;
      let lastCo = -1;
      flows.forEach((f, i) => { if (i > 0 && String(f.nodeType) === '2') lastCo = i; });
      const hasAfter = flows.some((f, i) => i > lastCo && i > 0 && isPrincipalNode(f));
      if (lastCo > 0 && !hasAfter) {
        principal = resolvePrincipal();
        if (!principal) return { ok: false, msg: '找不到「校長」可陳核', partial: added.length > 0 };
        if (!setCurrentAt(lastCo)) return { ok: false, msg: '找不到可接上校長的關卡', partial: true };
        const before = _flowArrays.length;
        addJsonToFlow(principal);
        if (_flowArrays.length !== before + 1) return { ok: false, msg: '公文系統不接受加入「校長」陳核關卡', partial: true };
      }
    }

    const xml = currentXml();
    const missing = added.concat(principal ? [principal] : []).filter((n) => n.jobNo && !xml.includes(`JobNo="${n.jobNo}"`));
    if (missing.length) return { ok: false, msg: '流程畫好了但讀不回來，請自行核對', partial: true };
    return {
      ok: true,
      method,
      added: added.map((n) => n.jobName || n.empName || ''),
      principal: principal ? (principal.jobName || '校長') : '',
      notes,
      skipped,
      jobNos: added.concat(principal ? [principal] : []).map((n) => n.jobNo),
    };
  }

  window.addEventListener('message', async (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (!d || d.type !== 'GW_KCG_FLOW_BUILD' || !d.jobId) return;
    let res;
    try {
      res = await build(d);
    } catch (err) {
      res = { ok: false, msg: '自動排流程時發生錯誤：' + (err && err.message || err), partial: true };
    }
    window.postMessage({ type: 'GW_KCG_FLOW_BUILT', jobId: d.jobId, ...res }, location.origin);
  });
})();
