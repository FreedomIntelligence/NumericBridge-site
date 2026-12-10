/* Published case IDs are resolved against the same hash-checked catalog as the case library. */
(function (global) {
  'use strict';
  const unique = values => [...new Set(values.filter(Boolean))];
  const local = (value, lang) => typeof value === 'string' ? value : value?.[lang] || value?.en || value?.zh || '';
  const localPath = path => typeof path === 'string' && /^evidence\/(?:[\w.-]+\/)*[\w.-]+\.(?:json|md|patch)$/i.test(path) && !path.split('/').some(p => p === '.' || p === '..');
  const textFor = (zh, en, lang) => lang === 'en' ? en : zh;

  let verifiedCatalog;
  async function loadRepairCatalog() {
    const index = await global.NumericBridgeCases.loadIndex();
    if (verifiedCatalog?.index !== index) {
      const repairs = [...index.records].filter(([key]) => key.startsWith('repair:')).map(([,r]) => r);
      verifiedCatalog = {index, register: global.buildRepairRegister(repairs, index.relations)};
    }
    return verifiedCatalog;
  }

  function buildRows(index, register, roster, lang = 'zh') {
    const approved = new Set(roster?.cases || []);
    const byRepair = new Map(register.map(r => [r.id, r]));
    const linked = new Set();
    const compiled = new Map((index.search?.cases || []).map(c => [c.id, c]));
    const rows = index.cases.map(c => {
      const row = c.row;
      const repairs = c.entries.filter(e => e.kind === 'repair').map(e => byRepair.get(e.id)).filter(Boolean);
      repairs.forEach(r => linked.add(r.id));
      const content = compiled.get(row.id)?.content || row.content;
      const title = local(content?.title, lang) || local(row.details.title, lang) || row.id;
      const platforms = unique(c.configurations.flatMap(v => v.platforms || []));
      const dates = c.observations.map(o => o.record?.date).filter(Boolean).sort();
      const item = {id: row.id, title, platforms, date: dates.at(-1) || '', kind: 'case', repairs, accepted: approved.has(row.id),
        model: row.details.request?.model || '', scope: local(content?.summary, lang) || row.scope, record: c};
      return item;
    });
    for (const r of register) {
      if (linked.has(r.id)) continue;
      const record = index.records.get('repair:' + r.id);
      rows.push({id: r.id, title: local(record?.content?.title, lang) || local(r.title, lang) || r.id,
        platforms: r.platforms, date: r.date || '', kind: 'repair', repairs: [r], accepted: false,
        model: record?.model?.name || '', scope: local(record?.content?.summary, lang) || record?.validation?.scope || '', record: null});
    }
    return rows.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  }

  function element(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function link(title, href) {
    const el = element('a', title, 'link'); el.href = href; return el;
  }
  function button(label) {
    const b = element('button', label, 'btn sm'); b.type = 'button'; return b;
  }
  function safeEvidence(ref) {
    const file = ref?.file || ref?.url;
    return localPath(file) ? file : '';
  }
  function number(value, lang) {
    if (!Number.isFinite(value)) return '—';
    if (value !== 0 && Math.abs(value) < 0.0001) return Number(value.toPrecision(6)).toExponential();
    return new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'zh-CN', {maximumSignificantDigits: 7}).format(value);
  }

  function mount(root, {lang = 'zh'} = {}) {
    const t = (zh, en) => textFor(zh, en, lang);
    let chosen = [], index, roster, rows, page = 0, acceptedOnly = true;
    const perPage = 8;
    const status = element('p', t('正在读取公开目录…', 'Loading the public catalog…'), 'cr-note');
    status.setAttribute('role', 'status'); root.replaceChildren(status);
    const body = element('div'), summary = element('p', '', 'cr-note'), list = element('div', '', 'cr-list'), pager = element('div', '', 'cr-pager');
    const acceptedBtn = button(t('已采纳案例', 'Accepted cases'));
    const allBtn = button(t('全部公开记录', 'All published records'));
    const query = element('input'); query.type = 'search'; query.placeholder = t('搜索模型、平台或案例名', 'Search model, platform or case'); query.setAttribute('aria-label', query.placeholder);
    const platformCheck = element('input'); platformCheck.type = 'checkbox';
    const filter = element('label', undefined, 'cr-check'); filter.append(platformCheck, t('仅看所选平台', 'Selected platforms only'));
    const controls = element('div', '', 'cr-controls'); controls.append(acceptedBtn, allBtn, query, filter);
    summary.setAttribute('role', 'status'); body.append(controls, summary, list, pager);
    const entityKey = ref => ref.kind + ':' + ref.id;

    function pairTable(pairs) {
      const container = element('div', '', 'cr-measures'), table = element('table');
      const head = table.createTHead().insertRow();
      [t('指标', 'Metric'), t('修复前', 'Before'), t('修复后', 'After'), t('单位', 'Unit')].forEach(h => {const th = element('th', h); th.scope = 'col'; head.append(th);});
      const tbody = table.createTBody();
      for (const p of pairs) {
        const tr = tbody.insertRow(), name = element('th', p.label || p.id);
        name.scope = 'row';
        if ('key' in p) name.append(element('span', p.key ? t('计入平台均值', 'Included in platform mean') : t('单条记录', 'Individual reading'), 'cr-basis'));
        tr.append(name);
        for (const val of [p.before, p.after]) { const cell = tr.insertCell(); cell.textContent = number(val, lang); cell.title = String(val); }
        tr.insertCell().textContent = p.unit || '—';
      }
      container.append(table); return container;
    }

    async function details(item, host) {
      const blocks = document.createDocumentFragment();
      const c = item.record;
      const sourceFiles = new Set();
      const addRefs = refs => { for (const ref of refs || []) { const file = safeEvidence(ref); if (file) sourceFiles.add(file); } };
      if (item.scope) blocks.append(element('p', item.scope, 'cr-scope'));
      for (const r of item.repairs) {
        const raw = index.records.get('repair:' + r.id);
        const pairs = r.pairs.filter(v => Number.isFinite(v.before) && Number.isFinite(v.after));
        if (pairs.length) {
          blocks.append(element('h3', local(raw?.content?.title, lang) || local(r.title, lang) || r.id));
          const scope = local(raw?.validation?.scope, lang);
          if (scope) blocks.append(element('p', scope, 'cr-scope'));
          blocks.append(pairTable(pairs));
        }
        blocks.append(link(t('查看修复记录', 'Read repair record'), '#/repairs?id=' + encodeURIComponent(r.id)));
        addRefs(raw?.evidence);
      }
      if (c) {
        blocks.append(link(t('查看完整案例', 'Open case'), '#/cases/' + encodeURIComponent(item.id)));
        addRefs(c.row.evidence);
      }
      const asyncSection = element('div'); blocks.append(asyncSection);
      const more = element('div', '', 'cr-sources'); blocks.append(more);
      const showRefs = () => {
        more.replaceChildren();
        for (const file of sourceFiles) more.append(link(file.split('/').at(-1), './' + file));
      };
      host.replaceChildren(blocks); showRefs();
      if (!c) return;
      const entities = c.entries.map(ref => index.records.get(entityKey(ref))).filter(Boolean);
      const hasRepairs = item.repairs.some(r => r.pairs.length);
      asyncSection.append(element('p', t('读取公开复验…', 'Loading published verification…'), 'cr-note'));
      try {
        const extra = await global.NumericBridgeComparisonCaseEvidence.loadCaseEvidence(c.row, entities, index.relations.links, {lang});
        if (!host.isConnected) return;
        asyncSection.replaceChildren(); addRefs(extra.sources); showRefs();
        const groups = new Map();
        for (const p of extra.rows) {
          const id = JSON.stringify([p.candidateId, p.verificationId, p.stage, p.scope, p.source?.file]);
          if (!groups.has(id)) groups.set(id, []);
          groups.get(id).push(p);
        }
        for (const pairs of groups.values()) {
          const p = pairs[0];
          asyncSection.append(element('h3', p.stage || t('复验', 'Verification')));
          if (p.scope) asyncSection.append(element('p', p.scope, 'cr-scope'));
          asyncSection.append(pairTable(pairs));
          const source = safeEvidence(p.source); if (source) asyncSection.append(link(t('本组测量来源', 'Measurement source'), './' + source));
        }
        if (extra.unavailable) {
          const retry = button(t('重读复验来源', 'Reload verification evidence'));
          retry.onclick = () => details(item, host);
          asyncSection.append(element('p', t('部分复验来源暂时无法核实。', 'Some verification evidence could not be verified.'), 'cr-note'), retry);
        } else if (!hasRepairs && !groups.size) asyncSection.append(element('p', t('本记录提供评测或验证证据，暂无可配对的修复读数。', 'This record supplies evaluation or verification evidence; paired repair readings are unavailable.'), 'cr-note'));
      } catch {
        const retry = button(t('重试读取复验', 'Retry verification'));
        retry.onclick = () => details(item, host);
        asyncSection.replaceChildren(element('p', t('复验证据暂时无法核实。', 'Verification evidence could not be checked.'), 'cr-note'), retry);
      }
    }

    function paint() {
      if (!rows) return;
      const terms = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const matches = rows.filter(item => {
        if (acceptedOnly && !item.accepted) return false;
        if (platformCheck.checked && !item.platforms.some(p => chosen.includes(p))) return false;
        const text = [item.id, item.title, item.model, ...item.platforms].join(' ').toLowerCase();
        return terms.every(term => text.includes(term));
      });
      const pageCount = Math.max(1, Math.ceil(matches.length / perPage));
      page = Math.min(page, pageCount - 1);
      acceptedBtn.setAttribute('aria-pressed', String(acceptedOnly)); allBtn.setAttribute('aria-pressed', String(!acceptedOnly));
      const caseCount = matches.filter(r=>r.kind==='case').length, repairs = matches.length - caseCount;
      summary.textContent = acceptedOnly
        ? t('本次核对 ' + roster.checked_at.slice(0,10) + ' · 显示 ' + caseCount + ' 个已采纳案例', 'Reviewed ' + roster.checked_at.slice(0,10) + ' · ' + caseCount + ' accepted cases shown')
        : t('显示 ' + caseCount + ' 个公开案例、' + repairs + ' 条独立修复', caseCount + ' published cases and ' + repairs + ' standalone repairs shown');
      list.replaceChildren(); pager.replaceChildren();
      for (const item of matches.slice(page * perPage, (page + 1) * perPage)) {
        const detail = element('details', '', 'cr-item');detail.dataset.recordId = item.id;
        const heading = element('summary'), title = element('strong', item.title), label = element('span', item.platforms.join(' / '), 'cr-platforms');
        heading.append(title, label); const panel = element('div', '', 'cr-detail'); detail.append(heading, panel);
        detail.ontoggle = () => { if (detail.open && !panel.hasChildNodes()) details(item,panel); };
        list.append(detail);
      }
      if (!matches.length) list.append(element('p', t('没有符合筛选条件的记录。', 'No matching records.'), 'cr-note'));
      if (pageCount > 1) {
        const prev = button(t('上一页','Previous')), next = button(t('下一页','Next'));
        prev.disabled = page === 0; next.disabled = page+1 === pageCount;
        const info = element('span', (page+1) + ' / ' + pageCount); info.tabIndex = -1;
        prev.onclick = () => {page--; paint(); pager.querySelector('span').focus();}; next.onclick = () => {page++; paint(); pager.querySelector('span').focus();};
        pager.append(prev, info, next);
      }
    }
    acceptedBtn.onclick = () => {acceptedOnly = true; page = 0; paint();};
    allBtn.onclick = () => {acceptedOnly = false; page = 0; paint();};
    query.oninput = platformCheck.onchange = () => {page = 0; paint();};
    async function load() {
      root.replaceChildren(status);
      try {
        const [catalog, projection] = await Promise.all([loadRepairCatalog(), global.NumericBridgeCatalog.load('./data/published-cases.json').catch(() => null)]);
        index = catalog.index; roster = projection?.document;
        const valid = roster?.schema_version === 1 && Array.isArray(roster.cases) && /^\d{4}-\d{2}-\d{2}T/.test(roster.checked_at);
        if (!valid) roster = null;
        rows = buildRows(index, catalog.register, roster, lang);
        if (roster && rows.filter(r=>r.accepted).length !== new Set(roster.cases).size) roster = null;
        acceptedOnly = !!roster;
        acceptedBtn.disabled = !roster;
        root.replaceChildren(body);
        if (!roster) {
          const retry = button(t('重读采纳清单', 'Reload accepted cases'));
          retry.onclick = () => {global.NumericBridgeCatalog.forget('./data/published-cases.json'); load();};
          root.prepend(element('p', t('采纳清单暂时无法核实，以下为公开目录。', 'The reviewed roster is unavailable. Showing the public catalog.'), 'cr-note'), retry);
        }
        paint();
      } catch {
        global.NumericBridgeCatalog.forget('./data/published-cases.json');
        const retry = button(t('重试', 'Retry')); retry.onclick = load;
        root.replaceChildren(element('p', t('案例登记暂时无法读取。', 'The case register could not be loaded.'), 'cr-note'), retry);
      }
    }
    load();
    return {setPlatforms(platforms) {chosen = [...platforms]; if (platformCheck.checked) {page=0; paint();}}};
  }
  const api = {buildRows, loadRepairCatalog, mount};
  global.NumericBridgeComparisonRegister = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
