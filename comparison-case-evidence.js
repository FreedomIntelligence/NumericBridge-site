/* Read paired measurements when a comparison case is opened. All pointers refer to the pinned public bytes. */
(function (root) {
  'use strict';

  const list = value => Array.isArray(value) ? value : [];
  const text = value => typeof value === 'string' && value.trim() ? value : '';
  const own = (object, key) => object != null && Object.hasOwn(object, key);
  const escapeKey = key => String(key).replaceAll('~', '~0').replaceAll('/', '~1');
  const pointerOK = p => typeof p === 'string' && p.startsWith('/') && !/~(?![01])/.test(p);
  function at(doc, pointer) {
    if (!pointerOK(pointer)) return undefined;
    return pointer.slice(1).split('/').reduce((value, token) => {
      const key = token.replace(/~1/g, '/').replace(/~0/g, '~');
      return own(value, key) ? value[key] : undefined;
    }, doc);
  }
  const publicFile = file => typeof file === 'string' && /^evidence\/(?:[a-z\d][\w.-]*\/)*[a-z\d][\w.-]*\.(?:json|md)$/i.test(file) &&
    !/[\r\n]|\/(?:private|review|review_evidence|local-only)\//i.test(file);
  const validPin = pin => typeof pin === 'string' && pin.length === 64 && /^[a-f\d]+$/i.test(pin);
  const keyOf = entity => entity?.kind + ':' + entity?.id;
  const sourcesOf = entity => list(entity?.details?.sources);
  const pinsOf = entity => [...list(entity?.evidence), ...sourcesOf(entity)];
  const samePin = (a, b) => a?.file === b?.file && validPin(a?.sha256) && validPin(b?.sha256) && a.sha256.toLowerCase() === b.sha256.toLowerCase();
  const localized = (value, lang) => text(value?.[lang]) || text(value?.en) || text(value?.zh) || text(value);
  const title = (entity, lang) => localized(entity?.details?.content?.title, lang) || localized(entity?.details?.title, lang) || text(entity?.id);

  const evidenceCache = new Map();
  let solutionIndex;
  async function request(file) {
    const response = await root.fetch('./' + file, {
      method: 'GET', mode: 'same-origin', credentials: 'omit', redirect: 'error', cache: 'no-cache',
    });
    if (!response.ok) throw new Error('Public record unavailable');
    return response;
  }
  function evidence(ref) {
    const key = ref.file + ':' + ref.sha256;
    if (!evidenceCache.has(key)) {
      const pending = request(ref.file).then(async response => {
        const bytes = await response.arrayBuffer();
        const digest = new Uint8Array(await root.crypto.subtle.digest('SHA-256', bytes));
        const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
        if (hex !== ref.sha256) throw new Error('Evidence hash mismatch');
        return JSON.parse(new TextDecoder().decode(bytes));
      }).catch(() => { evidenceCache.delete(key); return null; });
      evidenceCache.set(key, pending);
    }
    return evidenceCache.get(key);
  }
  function solutionGroups() {
    return solutionIndex ??= request('data/solution-results.json').then(r => r.json()).catch(() => { solutionIndex = null; return null; });
  }
  function uniqueIndex(items, matches) {
    const rows = list(items);
    const index = rows.findIndex(matches);
    return index >= 0 && !rows.some((row, i) => i !== index && matches(row)) ? index : -1;
  }

  // The contribution compiler binds a candidate directly to /verification, even without a verification entity.
  const typedPointer = /^\/verification(?:\/metrics(?:\/(?:0|[1-9]\d*))?)?$/;
  function typedRows(doc, {ref, candidate, owner, lang, tx}, pair) {
    const v = doc.verification;
    if (!Array.isArray(v?.metrics)) return;
    if (doc.patch_sha256 && (doc.patch_sha256 !== v.tested_patch_sha256 ||
        (candidate?.details?.target?.commit && candidate.details.target.commit !== v.tested_commit))) return;
    let scope = text(v.scope) || text(doc.scope) || text(owner.scope);
    if (!scope) return;
    if (doc.original_relation === 'not_established') scope += tx(' · 与原任务的关系待核实', ' · Relation to original task unestablished');
    if (doc.original_relation === 'independent') scope += tx(' · 独立验证', ' · Independent verification');
    const mode = v.execution === 'native' ? tx('原生验证', 'Native verification') : v.execution === 'offline' ? tx('离线验证', 'Offline verification') : '';
    const stage = [title(candidate || owner, lang), mode].filter(Boolean).join(' · ');
    v.metrics.forEach((m, i) => {
      const base = '/verification/metrics/' + i;
      if (base !== ref.pointer && !base.startsWith(ref.pointer + '/')) return;
      if (!text(m?.id) || !text(m.unit) || uniqueIndex(v.metrics, row => row?.id === m.id) < 0) return;
      pair(m.id, localized(m.label, lang) || m.id, m.unit, base + '/before', base + '/after', stage, scope);
    });
  }

  const wy = '/diagnostic_evidence/ascend_wy_solve';
  const pairedWY = wy + '/paired_operator_and_original_workload';
  const stockControl = 'Both devices synchronous in-process without operator overrides';
  function wyRows(doc, {candidate, lang, tx}, pair) {
    const result = at(doc, wy);
    const matched = result?.paired_full;
    if (!at(doc, pairedWY) || matched?.observed_runtime_and_config_match_except_private_solve !== true) return;
    const complete = (label, observed) => Number.isSafeInteger(observed) && observed > 0 &&
      list(doc.coverage).some(c => c?.label === label && c.expected === observed && c.observed === observed);
    if (!complete('Fixed final-prefill histories', matched.bitwise_repeat_rows) ||
        !complete('Candidate token scores', matched.per_target_vs_b?.targets)) return;
    // The headline /checks were measured with different scheduling. Join only the explicitly named, synchronous stock control.
    const baseline = uniqueIndex(doc.controls, c => c?.test === stockControl);
    const stage = title(candidate, lang);
    const scope = tx('双侧同步进程内执行，仅改变 Ascend 第 0 层 WY solve。', 'Both stacks synchronous in-process, changing only the Ascend layer-0 WY solve. ') + text(doc.scope);
    if (baseline >= 0) {
      for (const [id, label] of [['target_logprob_mae', 'MAE'], ['target_logprob_p99', 'P99']]) {
        const i = uniqueIndex(result.acceptance?.checks, c => c?.report === 'target-scores' && c.name === id);
        if (i >= 0) pair(id, tx('跨栈目标 logprob ', 'Cross-stack target logprob ') + label, 'nat',
          '/controls/' + baseline + '/' + id, wy + '/acceptance/checks/' + i + '/value', stage, scope);
      }
    }
    if (matched.per_target_vs_cpu?.targets !== matched.per_target_vs_b.targets) return;
    for (const id of ['mae', 'p99']) {
      pair('cpu-fp32-' + id, tx('对 CPU FP32 的目标 logprob ', 'Target logprob vs CPU FP32 ') + id.toUpperCase(), 'nat',
        wy + '/paired_full/original_vs_cpu/' + id, wy + '/paired_full/candidate_vs_cpu/' + id,
        stage, scope + tx(' · CPU FP32 诊断参考', ' · CPU FP32 diagnostic reference'));
    }
  }

  const variantRoot = '/operator_optimization/kernel_check/variants/';
  function variantRows(doc, {candidate, ref, candidates, lang, tx}, pair) {
    const op = doc.operator_optimization;
    if (op?.kind !== 'operator-optimization' || op.schema_version !== 1 || op.end_to_end?.status !== 'measured') return;
    const {runs, comparison_conditions: conditions} = op.end_to_end;
    const baseline = op.kernel_check?.baseline;
    const variants = list(op.variants);
    const selected = uniqueIndex(variants, v => v?.candidate_id === candidate.id);
    const stock = uniqueIndex(variants, v => v?.name === baseline);
    if (selected < 0 || stock < 0 || selected === stock || !text(baseline) || !text(conditions)) return;
    const name = variants[selected].name;
    if (!text(name) || uniqueIndex(variants, v => v?.name === name) < 0 || ref.pointer !== variantRoot + escapeKey(name)) return;
    const stockCandidate = candidates.get(variants[stock].candidate_id);
    if (!at(doc, variantRoot + escapeKey(baseline)) || !sourcesOf(stockCandidate).some(s => samePin(ref, s) && s.pointer === variantRoot + escapeKey(baseline))) return;
    const fields = list(runs?.fields), before = runs?.rows?.[baseline], after = runs?.rows?.[name];
    if (!Array.isArray(before) || !Array.isArray(after) || before.length !== fields.length || after.length !== fields.length) return;
    const stage = title(candidate, lang) + (candidate.details.decision === 'not-selected' ? tx(' · 未采用', ' · Not selected') : '');
    const scope = tx('原任务端到端 · ', 'Original workload, end to end · ') + conditions;
    for (const metric of ['MAE', 'P99']) {
      const index = uniqueIndex(fields, field => field === metric + ' vs other stack (nat)');
      if (index < 0) continue;
      const pointer = '/operator_optimization/end_to_end/runs/rows/';
      pair('cross-stack-' + metric.toLowerCase(), tx('跨栈 ', 'Cross-stack ') + metric, 'nat',
        pointer + escapeKey(baseline) + '/' + index, pointer + escapeKey(name) + '/' + index, stage, scope);
    }
  }

  // H11 has a narrower, measured scale-only replay. Its earlier broad FP32 intervention used another oracle.
  function rmsScaleRows(doc, {candidate, lang, tx}, pair) {
    const root = '/operator_verdicts/H11_rms_scale_only';
    const replay = at(doc, root);
    if (!text(replay?.fixture) || !text(replay.oracle) || !text(doc.operator_verdicts?.unit)) return;
    const rows = list(replay.rows);
    for (const phase of ['prefill', 'first-decode']) {
      const i = uniqueIndex(rows, r => r?.phase === phase);
      if (i < 0 || !Number.isFinite(rows[i].before?.error) || rows[i].before.error !== rows[i].patched?.before) continue;
      const path = root + '/rows/' + i;
      const scope = [tx('Ascend 算子回放', 'Ascend operator replay'), replay.fixture, replay.oracle].join(' · ');
      pair('absolute-rmse-' + phase, tx('算子输出绝对 RMSE', 'Operator output absolute RMSE'), doc.operator_verdicts.unit,
        path + '/absolute_rmse_before', path + '/absolute_rmse_after', title(candidate, lang) + ' · ' + phase, scope);
    }
  }

  // Only read both halves of indexed rows that this same verification pins. Relative-only groups have no raw baseline.
  function indexedRows(group, spec, verification, doc, {ref, candidate, lang}, pair) {
    if (!pointerOK(group.baseline) || !pointerOK(spec.pointer) || group.baseline === spec.pointer) return;
    const covers = p => sourcesOf(verification).some(s => samePin(s, ref) && pointerOK(s.pointer) && (p === s.pointer || p.startsWith(s.pointer + '/')));
    for (const metric of list(group.metrics)) {
      if (!pointerOK(metric?.path) || metric.relative) continue;
      const before = group.baseline + metric.path, after = spec.pointer + metric.path;
      if (covers(before) && covers(after)) pair(metric.recordMetric || metric.path, localized(metric.label, lang), text(metric.unit), before, after,
        title(candidate, lang), [localized(group.label, lang), text(verification.scope)].filter(Boolean).join(' · '));
    }
  }

  /**
   * Call on detail expansion with raw relations.entities rows and relations.links (the whole graph or the case subset).
   * Resolves to {rows, sources}. Each row carries its metric id, label, unit, raw before/after, stage, scope,
   * candidateId, verificationId, and source with file, sha256, pointer, beforePointer and afterPointer.
   * sources are catalog links and pins, also returned when there are no readable pairs.
   */
  async function loadCaseEvidence(caseRow, entities = [], links = [], {lang = 'zh'} = {}) {
    if (caseRow?.kind !== 'case' || !text(caseRow.id)) return {rows: [], sources: []};
    const edges = list(links);
    const includes = new Set(edges.filter(l => l?.relation === 'includes' && l.from?.kind === 'case' && l.from.id === caseRow.id).map(l => keyOf(l.to)));
    const members = list(entities).filter(e => e && includes.has(keyOf(e)));
    const candidates = new Map(members.filter(e => e.kind === 'candidate').map(e => [e.id, e]));
    const files = new Map();
    for (const member of [caseRow, ...members]) for (const source of pinsOf(member)) {
      if (!publicFile(source?.file) || !validPin(source.sha256)) continue;
      const sha256 = source.sha256.toLowerCase();
      if (!files.has(source.file)) files.set(source.file, {file: source.file, sha256, pointer: pointerOK(source.pointer) ? source.pointer : ''});
      else {
        const prior = files.get(source.file);
        if (prior?.sha256 !== sha256) files.set(source.file, null);
        else if (!prior.pointer && pointerOK(source.pointer)) prior.pointer = source.pointer;
      }
    }
    const sources = [...files.values()].filter(Boolean);
    const jobs = [], legacy = [];
    const tx = (zh, en) => lang === 'en' ? en : zh;
    function queue(source, owner, candidate, read, verification = null) {
      const ref = files.get(source.file);
      if (!ref || !samePin(ref, source) || !ref.file.endsWith('.json') || !pointerOK(source.pointer)) return;
      jobs.push({ref: {...ref, pointer: source.pointer}, owner, candidate, verification, read, lang, tx, candidates});
    }
    for (const owner of members.filter(e => e.kind === 'candidate' || e.kind === 'verification')) {
      const verification = owner.kind === 'verification' ? owner : null;
      const bindings = verification ? edges.filter(l => l?.relation === 'verifies' && l.from?.kind === 'verification' && l.from.id === owner.id &&
        l.to?.kind === 'candidate' && candidates.has(l.to.id)).map(l => candidates.get(l.to.id)) : [owner];
      const candidate = bindings.length === 1 ? bindings[0] : null;
      for (const source of sourcesOf(owner)) {
        if (!pointerOK(source?.pointer) || !source.file) continue;
        if (typedPointer.test(source.pointer) && bindings.length <= 1) queue(source, owner, candidate, typedRows, verification);
        else if (candidate && verification && source.pointer === wy + '/acceptance' &&
            sourcesOf(candidate).some(s => samePin(s, source) && s.pointer === pairedWY)) queue(source, owner, candidate, wyRows, verification);
        else if (!verification && source.pointer.startsWith(variantRoot)) queue(source, owner, candidate, variantRows);
      }
      if (verification && candidate && sourcesOf(verification).some(s => /^evidence\/[^/]+\.json$/.test(s?.file) && samePin(files.get(s.file), s) && !typedPointer.test(s.pointer))) {
        legacy.push({verification, candidate});
      }
    }
    for (const edge of edges.filter(l => l?.relation === 'addresses' && l.from?.kind === 'candidate' && l.to?.kind === 'issue')) {
      const candidate = candidates.get(edge.from.id);
      if (candidate?.id !== 'qwen36-nb-20261123-rms-h11-candidate') continue;
      const issue = members.find(e => e.kind === 'issue' && e.id === edge.to.id);
      for (const source of sourcesOf(issue)) if (source?.pointer === '/issues/H11' &&
          source.file === 'evidence/submissions/qwen36-contribution-update-v3.json' && pinsOf(candidate).some(s => samePin(source, s))) {
        queue(source, issue, candidate, rmsScaleRows);
      }
    }
    let unavailable = false;
    if (legacy.length) {
      const definitions = await solutionGroups();
      if (!definitions) unavailable = true;
      for (const group of list(own(definitions, caseRow.id) ? definitions[caseRow.id] : null)) {
        for (const {verification, candidate} of legacy) {
          const spec = group?.results?.[verification.id];
          const source = sourcesOf(verification).find(s => s?.file === group?.file && pointerOK(s?.pointer) && pointerOK(spec?.pointer) &&
            (s.pointer === spec.pointer || s.pointer.startsWith(spec.pointer + '/') || spec.pointer.startsWith(s.pointer + '/')));
          if (source) queue(source, verification, candidate, (...args) => indexedRows(group, spec, verification, ...args), verification);
        }
      }
    }
    const groups = await Promise.all(jobs.map(async job => {
      const doc = await evidence(job.ref);
      const rows = [];
      if (!doc) { unavailable = true; return rows; }
      if (at(doc, job.ref.pointer) == null) return rows;
      job.read(doc, job, (id, label, unit, beforePointer, afterPointer, stage, scope) => {
        const before = at(doc, beforePointer), after = at(doc, afterPointer);
        if (Number.isFinite(before) && Number.isFinite(after) && label && stage && scope) rows.push({id, label, unit, before, after, stage, scope,
          candidateId: job.candidate?.id || '', verificationId: job.verification?.id || '', source: {...job.ref, beforePointer, afterPointer}});
      });
      return rows;
    }));
    const distinct = new Map();
    for (const row of groups.flat()) {
      const key = JSON.stringify([row.candidateId, row.source.file, row.source.beforePointer, row.source.afterPointer]);
      if (!distinct.has(key) || row.verificationId) distinct.set(key, row);
    }
    const result = {rows: [...distinct.values()], sources};
    if (unavailable) result.unavailable = true;
    return result;
  }

  const api = {loadCaseEvidence};
  root.NumericBridgeComparisonCaseEvidence = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
