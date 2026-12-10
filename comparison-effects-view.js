/* Inline, case-scoped readings for the Hardware Comparison optimization switch. */
(function (global) {
  'use strict';

  const list = value => Array.isArray(value) ? value : [];
  const text = value => typeof value === 'string' ? value : '';
  const exact = value => Object.is(value, -0) ? '-0' : String(value);
  const cached = new WeakMap();

  // Share complete reports and in-flight work across mounts using the same loader and locale.
  // Partial reads and failures remain retryable. Nothing is requested until the first enable.
  function reportFor(load, lang) {
    if (!cached.has(load)) cached.set(load, new Map());
    const reports = cached.get(load);
    if (!reports.has(lang)) {
      const request = Promise.resolve().then(() => load()).then(report => {
        if (!Array.isArray(report?.cases) || !Number.isSafeInteger(report.total) || report.total < 0 ||
            !Number.isSafeInteger(report.unavailable) || report.unavailable < 0) throw new Error('Invalid effects report');
        if (report.unavailable) reports.delete(lang);
        return report;
      }).catch(error => { reports.delete(lang); throw error; });
      reports.set(lang, request);
    }
    return reports.get(lang);
  }

  function sourceHref(href) {
    if (typeof href !== 'string' || /[\\\s]/.test(href)) return '';
    if (/^#\/(?:cases\/|repairs\?id=)[\w.%~-]+$/.test(href)) return href;
    const path = href.replace(/^\.\//, '');
    return /^evidence\/(?:[a-z\d][\w.-]*\/)*[a-z\d][\w.-]*\.(?:json|md|patch)$/i.test(path) &&
      !/\/(?:private|review|review_evidence|local-only)\//i.test(path) ? './' + path : '';
  }

  function casesWithReadings(rows) {
    const byId = new Map();
    for (const row of rows) {
      if (!text(row?.id)) continue;
      const groups = list(row.groups).map(group => ({...group,
        platforms: list(group?.platforms).filter(text),
        pairs: list(group?.pairs).filter(p => Number.isFinite(p?.before) && Number.isFinite(p?.after)),
      })).filter(group => group.pairs.length);
      if (!groups.length) continue;
      const item = byId.get(row.id) || {id: row.id, title: text(row.title) || row.id,
        model: text(row.model), platforms: new Set(), inMean: false, groups: []};
      for (const platform of list(row.platforms).filter(text)) item.platforms.add(platform);
      item.inMean ||= row.inMean === true;
      item.groups.push(...groups); // Keep each measurement scope intact, including checked alternatives.
      byId.set(item.id, item);
    }
    return [...byId.values()];
  }

  function mount(root, {lang = 'zh', load} = {}) {
    const doc = root.ownerDocument;
    const en = lang === 'en';
    const t = (zh, english) => en ? english : zh;
    function el(tag, label, cls) {
      const node = doc.createElement(tag);
      if (label) node.textContent = label;
      if (cls) node.className = cls;
      return node;
    }
    function link(label, href, cls) {
      const node = el('a', label, cls); node.href = href; return node;
    }

    const panel = el('div');
    root.hidden = true;
    root.classList.add('ce-view');
    root.replaceChildren(panel);
    const current = () => root.firstElementChild === panel;
    const heading = el('h3', t('逐案实测读数', 'Before and after by case'), 'ce-heading');
    const summary = el('p', '', 'ce-summary');
    const note = el('p', t('每案先列一项指标，展开可查看全部读数。候选值包含已测试但未采用的方案。',
      'One reading is shown per case. Expand for every reading, including tested candidates that were not selected.'), 'ce-note');
    const controls = el('div', '', 'ce-controls');
    const searchLabel = el('label', t('搜索', 'Search'), 'ce-search-label');
    const query = el('input', '', 'ce-search'); query.type = 'search';
    query.placeholder = t('案例、模型或硬件', 'Case, model or hardware'); searchLabel.append(query);
    const filterLabel = el('label', '', 'ce-filter-label');
    const platformFilter = el('input', '', 'ce-platform-filter'); platformFilter.type = 'checkbox';
    filterLabel.append(platformFilter, t('仅看含所选平台的案例', 'Cases on selected platforms only'));
    controls.append(searchLabel, filterLabel);
    const status = el('p', '', 'ce-status'); status.setAttribute('role', 'status');
    const retry = el('button', t('重新读取', 'Retry'), 'btn sm ce-retry'); retry.type = 'button';
    const feedback = el('div', '', 'ce-feedback'); feedback.append(status, retry);
    const matchCount = el('p', '', 'ce-matches'); matchCount.setAttribute('role', 'status');
    const beforeLabel = t('原始值（前）', 'Original (before)'), afterLabel = t('候选值（后）', 'Candidate (after)');
    function table(label, cls) {
      const node = el('table', '', cls); node.setAttribute('aria-label', label);
      const header = node.createTHead().insertRow();
      for (const name of [t('指标 · 单位', 'Metric · Unit'), beforeLabel, afterLabel]) {
        const th = el('th', name); th.scope = 'col'; header.append(th);
      }
      return node;
    }
    const readings = table(heading.textContent, 'ce-table ce-overview');
    panel.append(heading, summary, note, controls, feedback, matchCount, readings);
    summary.hidden = note.hidden = controls.hidden = feedback.hidden = retry.hidden = matchCount.hidden = readings.hidden = true;

    let chosen = new Set(), phase = 'idle', report = null, entries = [];
    const compact = value => exact(value).length > 11 ? String(Number(value.toPrecision(7))) : exact(value);
    function readingRow(body, pair, primary) {
      const row = body.insertRow();
      const metric = el('th', text(pair.label) || text(pair.id)); metric.scope = 'row'; row.append(metric);
      metric.append(' ', el('span', text(pair.unit) || t('（未标单位）', '(no unit listed)'), 'ce-unit'));
      // Do not round away a difference. Expanded rows always show the complete numeric values.
      const brief = primary && (pair.before === pair.after || compact(pair.before) !== compact(pair.after));
      for (const [side, value] of [['before', pair.before], ['after', pair.after]]) {
        const cell = row.insertCell(); cell.className = 'ce-' + side; cell.title = exact(value);
        cell.textContent = brief ? compact(value) : exact(value);
      }
      return metric;
    }
    const platformsLabel = (names, measured) => (measured ? t('本组实测平台', 'Measured platforms') : t('案例平台', 'Case platforms')) +
      ' · ' + ([...names].join(' / ') || t('未单列', 'Unspecified'));
    function groupPanel(item, group) {
      const block = el('div', '', 'ce-group');
      const title = text(group.title) || t('测量组', 'Measurement group');
      block.append(el('h4', title), el('p', platformsLabel(group.platforms, true), 'ce-group-platforms'));
      if (text(group.scope)) block.append(el('p', group.scope, 'ce-scope'));
      const measures = table(item.id + ' · ' + title, 'ce-table ce-group-table');
      const body = measures.createTBody();
      for (const pair of group.pairs) readingRow(body, pair, false);
      block.append(measures);
      const href = sourceHref(group.href);
      if (href) block.append(link(t('查看本组来源', 'View source for these readings'), href, 'link ce-source'));
      return block;
    }
    function caseEntry(item) {
      const group = item.groups[0], pair = group.pairs[0];
      const body = el('tbody', '', 'ce-case'); body.dataset.caseId = item.id;
      const identity = el('th', '', 'ce-identity'); identity.scope = 'rowgroup'; identity.colSpan = 3;
      const caseLink = link(item.title, '#/cases/' + encodeURIComponent(item.id), 'ce-case-link');
      identity.append(caseLink);
      if (item.title !== item.id) identity.append(el('span', item.id, 'ce-id'));
      const context = el('span', platformsLabel(item.platforms, false), 'ce-case-platforms');
      if (item.inMean) context.append(' · ', t('案例含平台均值样本', 'Contributes to platform means'));
      identity.append(context); body.insertRow().append(identity);
      const metric = readingRow(body, pair, true); metric.parentElement.className = 'ce-primary';
      if (text(group.title)) metric.append(el('span', group.title, 'ce-stage'));
      metric.append(el('span', platformsLabel(group.platforms, true), 'ce-group-platforms'));
      if (text(group.scope)) {
        const scope = el('span', group.scope, 'ce-scope ce-preview-scope'); scope.title = group.scope; metric.append(scope);
      }
      const count = item.groups.reduce((n, g) => n + g.pairs.length, 0);
      const detail = el('details', '', 'ce-readings');
      const toggle = el('summary', t('全部读数', 'All readings') + ' (' + count + ')');
      toggle.setAttribute('aria-label', toggle.textContent + ' · ' + item.id);
      detail.append(toggle);
      detail.addEventListener('toggle', () => {
        if (detail.open && !toggle.nextElementSibling) detail.append(...item.groups.map(g => groupPanel(item, g)));
      });
      const more = body.insertRow().insertCell(); more.className = 'ce-more'; more.colSpan = 3; more.append(detail);
      const terms = [item.id, item.title, item.model, ...item.platforms,
        ...item.groups.flatMap(g => [g.title, g.scope, ...g.platforms, ...g.pairs.flatMap(p => [p.label, p.id])])].join(' ').toLowerCase();
      return {body, platforms: item.platforms, terms};
    }
    function filter() {
      const terms = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      let count = 0;
      for (const item of entries) {
        const match = (!platformFilter.checked || [...chosen].some(p => item.platforms.has(p))) && terms.every(s => item.terms.includes(s));
        item.body.hidden = !match;
        if (match) count++;
      }
      readings.hidden = count === 0;
      matchCount.hidden = count > 0 && !terms.length && !platformFilter.checked;
      matchCount.textContent = !entries.length ? t('暂无已核实的成对读数。', 'No paired readings are available.') :
        count === 0 ? t('没有匹配的案例。', 'No matching cases.') : t('当前显示 ' + count + ' 个案例。', 'Cases shown: ' + count + '.');
    }
    function showReport(data) {
      const cases = casesWithReadings(data.cases);
      const paired = cases.length, mean = cases.filter(item => item.inMean).length;
      const newEntries = cases.map(caseEntry);
      for (const entry of entries) entry.body.remove();
      entries = newEntries;
      readings.append(...entries.map(entry => entry.body));
      report = data;
      summary.textContent = t('精度评测与修复案例共 ' + data.total + ' 个 · 有前后读数 ' + paired + ' 个 · 其中参与平台均值 ' + mean + ' 个',
        'Precision evaluation and repair cases: ' + data.total + ' · With before/after readings: ' + paired + ' · Of these, in platform means: ' + mean);
      summary.hidden = note.hidden = false;
      controls.hidden = !paired;
      filter();
    }
    function showStatus() {
      const missing = report?.unavailable || 0;
      let message = '';
      if (phase === 'loading') message = t('正在读取公开测量报告…', 'Loading published measurements…');
      else if (phase === 'error') message = report ? t('重读失败，已保留上次核实的读数。', 'Reload failed. Previously verified readings are still shown.') :
        t('暂时无法读取公开测量报告。', 'Published measurements could not be loaded.');
      if (missing && phase !== 'loading') message += (message ? ' ' : '') + t(missing + ' 个案例的部分来源暂时无法核实。',
        'Some evidence could not be verified for ' + missing + (missing === 1 ? ' case.' : ' cases.'));
      status.textContent = message; feedback.hidden = !message;
      retry.hidden = phase !== 'error' && !(phase === 'ready' && missing);
    }
    async function request() {
      if (!current() || phase === 'loading') return;
      phase = 'loading'; showStatus();
      try {
        const data = await reportFor(load, lang);
        if (!current()) return;
        showReport(data); phase = 'ready';
      } catch {
        if (!current()) return;
        phase = 'error';
      }
      showStatus();
    }
    retry.onclick = request;
    query.oninput = platformFilter.onchange = filter;
    return {setVisible(visible, platforms = []) {
      if (!current()) return;
      chosen = new Set(list(platforms)); root.hidden = !visible;
      if (!visible) return;
      if (phase === 'idle') request();
      else if (report && platformFilter.checked) filter();
    }};
  }

  const api = {mount};
  global.NumericBridgeEffectsView = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
