/* Collect published measurements on demand for the comparison results. */
(function (root) {
  'use strict';
  const cjs = typeof module !== 'undefined' && module.exports;
  const registerAPI = cjs ? require('./comparison-register.js') : root.NumericBridgeComparisonRegister;
  const evidenceAPI = cjs ? require('./comparison-case-evidence.js') : root.NumericBridgeComparisonCaseEvidence;
  const hardware = cjs ? require('./board-data.js') : root.NumericBridgeHardware;
  const cache = new WeakMap();
  const list = value => Array.isArray(value) ? value : [];
  const unique = values => [...new Set(values.filter(Boolean))];
  const keyOf = ref => ref.kind + ':' + ref.id;
  const local = (value, lang) => typeof value === 'string' ? value : value?.[lang] || value?.en || value?.zh || '';
  const finitePair = p => Number.isFinite(p?.before) && Number.isFinite(p?.after);
  const sources = entity => list(entity?.details?.sources);
  const caseHref = id => '#/cases/' + encodeURIComponent(id);
  function evidenceHref(file) {
    if (typeof file !== 'string' || /[\r\n]|\/(?:private|review|review_evidence|local-only)\//i.test(file)) return '';
    return /^evidence\/(?:[a-z\d][\w.-]*\/)*[a-z\d][\w.-]*\.(?:json|md)$/i.test(file) ? './' + file : '';
  }

  function candidateStatus(decision, outcome) {
    if (decision === 'not-selected' || outcome === 'not-adopted') return 'not-selected';
    if (decision === 'selected-for-further-study' || decision === 'investigating') return decision;
    return '';
  }
  function stageTitle(stage, status, tx) {
    const suffix = {'investigating': tx('调查中', 'Investigating'),
      'not-selected': tx('未采用', 'Not selected'),
      'selected-for-further-study': tx('待进一步研究', 'Selected for further study')}[status];
    return suffix && !stage.endsWith(' · ' + suffix) ? stage + ' · ' + suffix : stage;
  }

  // A case may have several candidates sharing the same acceptance record. Attribute a
  // decision to a repair only when its own patch or verification bindings agree.
  function repairDecision(repair, members, outgoing) {
    const candidates = members.filter(e => e.kind === 'candidate');
    const refers = (entity, pointer) => sources(entity).some(s => s.kind === 'repair' && s.id === repair.id && pointer.test(s.pointer));
    const own = candidates.filter(c => refers(c, /^\/repair$/));
    const checks = members.filter(e => e.kind === 'verification' && refers(e, /^\/validation\/(?:metrics|acceptance)(?:\/|$)/));
    const boundChecks = checks.flatMap(v => (outgoing.get(keyOf(v)) || [])
      .filter(l => l.relation === 'verifies' && l.to.kind === 'candidate').map(l => ({id: l.to.id, outcome: v.details.outcome})));
    const statuses = own.length ? own.flatMap(c => {
      const results = boundChecks.filter(binding => binding.id === c.id);
      return results.length ? results.map(r => candidateStatus(c.details.decision, r.outcome)) : [candidateStatus(c.details.decision)];
    }) : boundChecks.map(r => candidateStatus(candidates.find(c => c.id === r.id)?.details?.decision, r.outcome));
    if (!statuses.length) {
      for (const candidate of candidates) {
        const documented = unique((outgoing.get(keyOf(candidate)) || []).filter(l => l.relation === 'addresses' && l.to.kind === 'issue')
          .flatMap(l => (outgoing.get(keyOf(l.to)) || []).filter(d => d.relation === 'documents' && d.to.kind === 'repair').map(d => d.to.id)));
        if (documented.length === 1 && documented[0] === repair.id) statuses.push(candidateStatus(candidate.details?.decision));
      }
    }
    return statuses.length && statuses.every(s => s === statuses[0]) ? statuses[0] : '';
  }

  // This published gradient row compares two different pairs of arms. Bind this
  // explanation to the reviewed source bytes; numbers always come from the register.
  const lfmSourceHash = '6105118d44deda128a76a04ccf96ce01c36e3109ae01c91f9157773ba89da902';
  function repairReferences(pair, rawMetric, rawRepair, caseRow, lang, tx) {
    const before = local(rawMetric?.before_reference, lang), after = local(rawMetric?.after_reference, lang);
    if (before || after) return [before && tx('原始读数参考：', 'Original reference: ') + before,
      after && tx('候选读数参考：', 'Candidate reference: ') + after].filter(Boolean).join(' · ');
    if (pair.id !== 'adapter-grad-error') return '';
    const ref = list(caseRow.evidence).find(s => s.sha256 === lfmSourceHash && evidenceHref(s.file) &&
      list(rawRepair?.evidence).some(r => (r.url || r.file) === s.file));
    return ref ? tx('原始读数比较原生梯度与修正梯度；候选读数比较修正梯度与 CPU FP64 参考。',
      'Original reading compares native and corrected gradients. Candidate reading compares corrected gradients with the CPU FP64 reference.') : '';
  }

  // Genuinely mixed-device repairs can also publish distinct *per-device* rows.
  function repairGroups(repair, raw, caseRow, members, outgoing, lang, tx) {
    const groups = new Map();
    const decision = repairDecision(repair, members, outgoing);
    const name = local(raw?.content?.title, lang) || local(repair.title, lang) || repair.id;
    const title = stageTitle(stageTitle(name, decision, tx), repair.status === 'investigating' ? repair.status : '', tx);
    const rawMetrics = list(raw?.validation?.metrics).filter(finitePair), seen = new Set();
    for (const [i, pair] of repair.pairs.filter(finitePair).entries()) {
      // buildRepairRegister preserves source order. Multiple raw rows can have the
      // same numbers but different references, even within the same repair.
      const matches = m => m && m.id === pair.id && m.unit === pair.unit && m.label === pair.label && m.before === pair.before && m.after === pair.after;
      const metric = matches(rawMetrics[i]) ? rawMetrics[i] : null;
      if (metric && pair.id) {
        const identity = JSON.stringify(metric);
        if (seen.has(identity)) continue;
        seen.add(identity);
      }
      const scope = unique([local(repair.scope, lang) || local(raw?.validation?.scope, lang), local(metric?.scope, lang),
        repairReferences(pair, metric, raw, caseRow, lang, tx)]).join(' · ');
      const declared = list(repair.platforms);
      const named = declared.length > 1 ? hardware.hardwarePlatforms(pair.label).filter(p => declared.includes(p)) : [];
      const platforms = named.length === 1 && pair.label.startsWith(named[0] + ' ') ? named : declared;
      const key = JSON.stringify([scope, platforms]);
      if (!groups.has(key)) groups.set(key, {title, scope, platforms, href: '#/repairs?id=' + encodeURIComponent(repair.id), decision, pairs: []});
      groups.get(key).pairs.push({...pair});
    }
    return [...groups.values()];
  }

  // Only a score explicitly comparing stacks can inherit the two measured sides
  // of its source comparison. A CPU oracle and an operator replay have narrower scope.
  function reportPlatforms(pair, records, file) {
    const configurations = records.flatMap(c => c.configurations);
    const comparisonIds = new Set(records.flatMap(c => c.observations).filter(o => o.kind === 'comparison' &&
      list(o.record?.evidence).some(ref => (ref.file || ref.url) === file)).map(o => o.record.id));
    const measured = unique(configurations.filter(c => c.kind === 'comparison' && comparisonIds.has(c.recordId)).flatMap(c => list(c.platforms)));
    if (!measured.length) return [];
    if (measured.length === 2 && /跨栈|cross-stack/i.test(pair.label)) return measured;
    if (/^\/diagnostic_evidence\/ascend_wy_solve\/paired_full\/original_vs_cpu\//.test(pair.source?.beforePointer) ||
        /^\/operator_verdicts\/H11_rms_scale_only\//.test(pair.source?.beforePointer)) {
      const ascend = measured.filter(p => p.startsWith('Ascend '));
      return ascend.length === 1 ? ascend : [];
    }
    return [];
  }
  function reportGroups(rows, item, index, tx) {
    const groups = new Map();
    for (const p of rows.filter(finitePair)) {
      const file = p.source?.file;
      const candidate = index.records.get('candidate:' + p.candidateId), check = index.records.get('verification:' + p.verificationId);
      const decision = candidateStatus(candidate?.details?.decision, check?.details?.outcome);
      const platforms = reportPlatforms(p, item.records, file);
      const key = JSON.stringify([p.candidateId, p.verificationId, p.stage, p.scope, platforms, file, p.source?.sha256, p.source?.pointer]);
      if (!groups.has(key)) groups.set(key, {title: stageTitle(p.stage, decision, tx), scope: p.scope,
        platforms, href: evidenceHref(file) || caseHref(item.id), decision, pairs: []});
      // loadCaseEvidence has already deduplicated observations by pinned source pointers.
      // Keep the pointers and candidate/verification IDs for downstream inspection.
      groups.get(key).pairs.push(p);
    }
    return [...groups.values()];
  }

  async function caseEvidence(caseRow, members, links, lang) {
    // The verifier can read several files per case in parallel. Hand it one file's
    // pointers at a time so even a large multi-candidate case respects the worker bound.
    // Retain every owner and all references to that file for pin-conflict detection.
    const files = unique(members.flatMap(sources).map(s => s.file).filter(f => evidenceHref(f) && f.endsWith('.json')));
    const result = {rows: [], unavailable: false};
    for (const file of files) {
      const scoped = files.length === 1 ? members : members.map(e => !sources(e).some(s => s.file && s.file !== file) ? e :
        {...e, details: {...e.details, sources: sources(e).filter(s => !s.file || s.file === file)}});
      try {
        const extra = await evidenceAPI.loadCaseEvidence(caseRow, scoped, links, {lang});
        result.rows.push(...extra.rows);
        if (extra.unavailable) result.unavailable = true;
      } catch { result.unavailable = true; }
    }
    return result;
  }

  const normPrefixPat = /^(?:scores|replay-scores|replay|default-dispatch-replay|stock|gradients|updates-ab|old-logprobs|logprobs|worst|sampled|initial-rollout|old|tensor|stored)-/;
  const normSuffixPat = /-(?:lower-bound|sgd|adaptive)$/;
  function normMetricId(id) {
    let s = String(id || ''), prev;
    do { prev = s; s = s.replace(normPrefixPat, '').replace(normSuffixPat, ''); } while (s !== prev);
    return s;
  }
  function unitFamily(unit) {
    const u = String(unit || '').trim().toLowerCase();
    if (u === 'nat' || u === 'nats' || u === 'nat/token' || u === 'nats per token') return 'nat';
    if (u === 'ratio' || u === 'cosine' || u === 'fraction' || u === 'dimensionless' || u === '无量纲' || u === '1') return 'dimensionless';
    return u;
  }
  const sanitizeDisplay = text => typeof text === 'string'
    ? text.replace(/\bNVIDIA\s+H20Z\b/gi, 'NVIDIA H200').replace(/\bH20Z\b/gi, 'NVIDIA H200')
    : '';

  function baselineGroups(item, lang, tx) {
    const groups = [];
    const seen = new Set();
    for (const c of item.records) {
      for (const obs of list(c.observations)) {
        if (obs.kind !== 'comparison') continue;
        const ev = obs.record;
        if (!ev || seen.has(ev.id)) continue;
        if (ev.execution_mode !== 'patched' && ev.execution_mode !== 'operator_policy') continue;
        const base = ev.baseline;
        if (!base || (base.verdict !== 'fail' && base.verdict !== 'noise_limited')) continue;
        const beforeList = [];
        const beforeById = new Map();
        for (const m of list(base.metrics)) {
          if (typeof m?.id === 'string' && m.id.trim() && Number.isFinite(m.value) && typeof m.unit === 'string' && m.unit.trim()) {
            if (!beforeById.has(m.id)) {
              beforeById.set(m.id, m);
              beforeList.push(m);
            }
          }
        }
        if (!beforeById.size) continue;
        const afterMetrics = list(ev.comparisons).flatMap(comp => list(comp?.metrics));
        const pairs = [];
        const matchedB = new Set();
        const matchedA = new Set();
        for (const m of afterMetrics) {
          if (typeof m?.id !== 'string' || matchedB.has(m.id) || !Number.isFinite(m.value)) continue;
          const b = beforeById.get(m.id);
          if (!b || b.unit !== m.unit) continue;
          matchedB.add(m.id);
          matchedA.add(m.id);
          pairs.push({id: m.id, label: local(m.label, lang) || m.id, before: b.value, after: m.value, unit: m.unit});
        }
        // Conservative unique normalized-ID fallback when baseline/after share the same unit
        // and differ only by a known scope prefix (e.g. target-logprob-mae vs scores-target-logprob-mae).
        for (const b of beforeList) {
          if (matchedB.has(b.id)) continue;
          const bn = normMetricId(b.id);
          const bFam = unitFamily(b.unit);
          const cands = afterMetrics.filter(m =>
            typeof m?.id === 'string' && !matchedA.has(m.id) && Number.isFinite(m.value) && unitFamily(m.unit) === bFam &&
            (normMetricId(m.id) === bn || m.id.endsWith('-' + b.id) || b.id.endsWith('-' + m.id))
          );
          if (cands.length === 1) {
            const m = cands[0];
            matchedB.add(b.id);
            matchedA.add(m.id);
            pairs.push({id: b.id, label: local(m.label, lang) || local(b.label, lang) || b.id, before: b.value, after: m.value, unit: b.unit});
          }
        }
        if (!pairs.length) continue;
        seen.add(ev.id);
        const modeLabel = ev.execution_mode === 'patched' ? tx('补丁前后对比', 'Patched vs. stock baseline') : tx('算子策略前后对比', 'Operator policy vs. stock baseline');
        const scope = sanitizeDisplay(unique([local(ev.summary, lang), local(base.summary, lang)]).join(' · '));
        const platforms = unique(list(c.configurations).filter(cfg => cfg.kind === 'comparison' && cfg.recordId === ev.id).flatMap(cfg => list(cfg.platforms)));
        const contributesMean = pairs.some(p => {
          const low = ((p.label || '') + ' ' + (p.id || '')).toLowerCase();
          const uFam = unitFamily(p.unit);
          return (/logprob.*mae|mae.*logprob/.test(low) && uFam === 'nat') ||
            (/cosine|余弦/.test(low) && uFam === 'dimensionless' && p.before >= -1 && p.before <= 1 && p.after >= -1 && p.after <= 1) ||
            (/nll.*abs|abs.*nll|nll\s*绝对/.test(low) && uFam === 'nat');
        });
        groups.push({title: modeLabel, scope, platforms: platforms.length ? platforms : item.platforms,
          href: caseHref(item.id), decision: '', inMean: contributesMean, pairs});
      }
    }
    return groups;
  }

  function v5SolutionGroups(item, compiledCase, existingGroups, lang, tx) {
    if (!compiledCase) return [];
    const existingKeys = new Set();
    for (const g of existingGroups) {
      for (const p of list(g.pairs)) existingKeys.add(`${p.id}|${p.before}|${p.after}|${p.unit}`);
    }
    const groups = [];
    for (const sol of list(compiledCase.solutions)) {
      const vs = sol?.verification_summary;
      if (!vs || vs.patched?.verdict !== 'pass') continue;
      const pairs = list(vs.metrics)
        .filter(m => Number.isFinite(m?.before) && Number.isFinite(m?.after))
        .map(m => ({id: m.id || '', label: local(m.label, lang) || m.id || '', before: m.before, after: m.after, unit: m.unit || ''}))
        .filter(p => !existingKeys.has(`${p.id}|${p.before}|${p.after}|${p.unit}`));
      if (!pairs.length) continue;
      for (const p of pairs) existingKeys.add(`${p.id}|${p.before}|${p.after}|${p.unit}`);
      const title = sanitizeDisplay(local(sol.content?.title, lang) || sol.title || tx('补丁前后对比', 'Verified patch before/after'));
      const scope = sanitizeDisplay(unique([vs.scope, vs.baseline?.summary, vs.patched?.summary]).join(' · '));
      groups.push({title, scope, platforms: item.platforms, href: caseHref(item.id), decision: '', pairs});
    }
    return groups;
  }

  function caseItems(index, repairRegister, lang) {
    const catalog = new Map();
    for (const row of registerAPI.buildRows(index, repairRegister, null, lang)) {
      if (row.kind !== 'case' || row.record.category === 'workflow-benchmark') continue;
      if (!catalog.has(row.id)) catalog.set(row.id, {id: row.id, title: row.title, model: row.model, date: row.date, records: [], platforms: [], repairs: new Map()});
      const item = catalog.get(row.id);
      item.records.push(row.record);
      item.platforms = unique([...item.platforms, ...row.platforms]);
      for (const repair of row.repairs) item.repairs.set(repair.id, repair);
    }
    return [...catalog.values()];
  }
  async function collectIndex(index, repairRegister, lang) {
    const items = caseItems(index, repairRegister, lang), outgoing = new Map();
    for (const edge of index.relations.links) {
      const from = keyOf(edge.from);
      if (!outgoing.has(from)) outgoing.set(from, []);
      outgoing.get(from).push(edge);
    }
    const compiledById = new Map(list(index.search?.cases).map(c => [c.id, c]));
    let cursor = 0, unavailable = 0;
    const cases = [], tx = (zh, en) => lang === 'en' ? en : zh;
    async function inspect(item) {
      const rows = item.records.map(c => c.row), first = rows[0];
      const caseRow = rows.length === 1 ? first : {...first, evidence: rows.flatMap(r => list(r.evidence)),
        details: {...first.details, sources: rows.flatMap(sources)}};
      const memberKeys = unique(item.records.flatMap(c => c.entries.map(keyOf)));
      const members = memberKeys.map(k => index.records.get(k)).filter(Boolean);
      const repairs = [...item.repairs.values()];
      const groups = repairs.flatMap(r => repairGroups(r, index.records.get('repair:' + r.id), caseRow, members, outgoing, lang, tx));
      if (members.some(e => e.kind === 'candidate' || e.kind === 'verification')) {
        const links = [keyOf(caseRow), ...memberKeys].flatMap(k => outgoing.get(k) || []);
        const evidence = await caseEvidence(caseRow, members, links, lang);
        if (evidence.unavailable) unavailable++;
        groups.push(...reportGroups(evidence.rows, item, index, tx));
      }
      const evalGroups = baselineGroups(item, lang, tx);
      groups.push(...evalGroups);
      groups.push(...v5SolutionGroups(item, compiledById.get(item.id), groups, lang, tx));
      if (groups.length) cases.push({id: item.id, title: item.title, model: item.model, platforms: item.platforms, date: item.date,
        inMean: repairs.some(r => r.inMean) || evalGroups.some(g => g.inMean), groups});
    }
    async function worker() { while (cursor < items.length) await inspect(items[cursor++]); }
    await Promise.all(Array.from({length: Math.min(4, items.length)}, worker));
    // Keep completion timing out of presentation order. For equal dates, a studied candidate
    // with a scoped reading precedes cases containing exclusively unselected candidates.
    const onlyUnselected = c => c.groups.every(g => g.decision === 'not-selected');
    cases.sort((a, b) => b.date.localeCompare(a.date) || onlyUnselected(a) - onlyUnselected(b) || a.id.localeCompare(b.id));
    return {total: items.length, cases, unavailable};
  }

  function collect(index, repairRegister, {lang = 'zh'} = {}) {
    if (!cache.has(index)) cache.set(index, new WeakMap());
    const byRegister = cache.get(index);
    if (!byRegister.has(repairRegister)) byRegister.set(repairRegister, new Map());
    const byLang = byRegister.get(repairRegister);
    if (!byLang.has(lang)) {
      const pending = collectIndex(index, repairRegister, lang).then(result => {
        if (result.unavailable) byLang.delete(lang);
        return result;
      }).catch(error => { byLang.delete(lang); throw error; });
      byLang.set(lang, pending);
    }
    return byLang.get(lang);
  }
  const api = {collect};
  root.NumericBridgeEffectsData = api;
  if (cjs) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
