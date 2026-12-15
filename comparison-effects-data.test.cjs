'use strict';
const assert = require('node:assert/strict');
const {createHash, webcrypto} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const {buildIndex} = require('./cases.js');
const {buildRepairRegister, hardwarePlatforms} = require('./board-data.js');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const scripts = ['comparison-register.js', 'comparison-case-evidence.js', 'comparison-effects-data.js']
  .map(file => readFileSync(join(__dirname, file), 'utf8'));
function harness(serve) {
  const calls = [];
  let active = 0, peak = 0;
  const window = {NumericBridgeHardware: {hardwarePlatforms}, crypto: webcrypto, fetch: async (url, options) => {
    assert.equal(options.mode, 'same-origin');
    assert.equal(options.redirect, 'error');
    calls.push(url);
    peak = Math.max(peak, ++active);
    try {
      await new Promise(setImmediate);
      const bytes = await serve(url);
      return bytes == null ? new Response(null, {status: 404}) : new Response(bytes);
    } finally { active--; }
  }};
  const context = vm.createContext({window, TextDecoder});
  scripts.forEach(s => vm.runInContext(s, context));
  return {window, calls, peak: () => peak, collect: window.NumericBridgeEffectsData.collect};
}
const entity = (kind, id, details = {}, extra = {}) => ({kind, id, details, ...extra});
const edge = (relation, from, to) => ({relation, from: {kind: from.kind, id: from.id}, to: {kind: to.kind, id: to.id}});
const publicCase = (id, category) => entity('case', id, {title: {zh: '案例 ' + id, en: id}, request: {model: 'Measured model'}, category});
const repair = (id, hardware, metrics, status) => ({kind: 'repair', id, status, title: id, date: '2026-11-18',
  environment: {hardware}, validation: {scope: 'Fixed batch', metrics}});
const metric = (id, before, after, scope) => ({id, label: 'Gradient RMSE', unit: 'absolute', before, after, scope});
function catalog(entities, links, repairs = []) {
  const graph = {entities, links};
  return [buildIndex(graph, {evaluations: []}, {repairs}), buildRepairRegister(repairs, graph)];
}
function publishedCandidate(id, files, value = 0) {
  const doc = JSON.stringify({scope: id + ' replay', verification: {execution: 'offline', metrics: [metric('error', 1, value)]}});
  const file = 'evidence/submissions/' + id + '.json';
  files.set('./' + file, doc);
  const ref = {file, sha256: hash(doc)};
  return entity('candidate', id, {title: id, decision: 'not-selected', sources: [{...ref, pointer: '/verification'}]}, {evidence: [ref]});
}

test('counts unique public cases, follows actual register eligibility, retains distinct repair scopes and zero', async () => {
  assert.equal(typeof require('./comparison-effects-data.js').collect, 'function');
  const c = publicCase('measured'), empty = publicCase('empty'), workflow = publicCase('workflow', 'workflow-benchmark');
  const scopeA = {...metric('rmse', 1, 0, 'Phase A'), before_reference: 'Raw A', after_reference: 'Oracle A'};
  const scopeB = metric('rmse', 1, 0, 'Phase B');
  const a = repair('cpu/rerun', 'CPU', [scopeA, {...scopeA}, scopeB, metric('invalid', '2', 1)], 'validated');
  const b = repair('npu', 'Ascend 910C', [scopeB], 'investigating');
  const orphan = repair('orphan', 'CPU', [scopeB], 'validated');
  const accepted = entity('candidate', 'a', {sources: [{kind: 'repair', id: a.id, pointer: '/repair'}]});
  const check = entity('verification', 'v', {outcome: 'scoped-checks-passed', sources: [{kind: 'repair', id: a.id, pointer: '/validation/metrics'}]});
  const rejected = entity('candidate', 'b', {decision: 'not-selected', sources: [{kind: 'repair', id: b.id, pointer: '/repair'}]});
  const ignored = publishedCandidate('workflow-file', new Map());
  const args = catalog([c, {...c}, empty, workflow, accepted, check, rejected, ignored],
    [...[a, a, b, accepted, check, rejected].map(e => edge('includes', c, e)), edge('verifies', check, accepted), edge('includes', workflow, ignored)], [a, b, orphan]);
  const h = harness(() => null);
  const result = structuredClone(await h.collect(...args));
  assert.deepEqual([result.total, result.cases.length, result.unavailable], [2, 1, 0]);
  const [entry] = result.cases;
  assert.equal(entry.title, '案例 measured');
  assert.equal(entry.model, 'Measured model');
  assert.equal(entry.inMean, true);
  assert.deepEqual(entry.groups.map(g => [g.href, g.platforms, g.pairs.length, g.pairs[0].after]), [
    ['#/repairs?id=cpu%2Frerun', ['CPU'], 1, 0], ['#/repairs?id=cpu%2Frerun', ['CPU'], 1, 0], ['#/repairs?id=npu', ['Ascend 910C'], 1, 0]]);
  assert.match(entry.groups[0].scope, /Phase A.*Raw A.*Oracle A/);
  assert.match(entry.groups[1].scope, /Phase B/);
  assert.match(entry.groups[2].title, /未采用.*调查中/);
  assert.equal(h.calls.length, 0);
});

test('loads only eligible evidence on demand, bounds simultaneous files, coalesces calls and preserves candidate provenance', async () => {
  const files = new Map(), entities = [], links = [];
  for (let i = 0; i < 9; i++) {
    const c = publicCase('case-' + i);
    entities.push(c);
    for (let j = 0; j < (i < 3 ? 5 : 1); j++) {
      const option = publishedCandidate('candidate-' + i + '-' + j, files);
      entities.push(option); links.push(edge('includes', c, option));
    }
    const control = entity('candidate', 'control-' + i, {sources: [{file: 'evidence/no-pair.json', sha256: 'a'.repeat(64), pointer: '/unpaired_control'}]});
    entities.push(control); links.push(edge('includes', c, control));
  }
  const args = catalog(entities, links);
  const h = harness(url => files.get(url));
  assert.equal(h.calls.length, 0);
  const first = h.collect(...args, {lang: 'en'});
  assert.strictEqual(first, h.collect(...args, {lang: 'en'}));
  const result = structuredClone(await first);
  assert.deepEqual([result.total, result.cases.length, result.unavailable], [9, 9, 0]);
  assert.equal(result.cases.flatMap(c => c.groups).length, files.size);
  assert.ok(h.peak() > 1 && h.peak() <= 4);
  assert.deepEqual(h.calls.slice().sort(), [...files.keys()].sort());
  for (const c of result.cases) for (const g of c.groups) {
    assert.equal(c.inMean, false);
    assert.match(g.title, /Offline verification.*Not selected/);
    assert.deepEqual(g.platforms, []);
    assert.equal(g.pairs.length, 1);
    const [p] = g.pairs;
    assert.equal(g.href, './' + p.source.file);
    assert.equal(p.source.sha256, hash(files.get(g.href)));
    assert.equal(p.source.beforePointer, '/verification/metrics/0/before');
    assert.equal(p.source.afterPointer, '/verification/metrics/0/after');
    assert.equal(p.after, 0);
  }
  await h.collect(...args);
  assert.equal(h.calls.length, files.size);
});

test('reports unavailable cases once, retains readable groups and retries only the missing or corrupt bytes', async () => {
  const files = new Map(), c = publicCase('one');
  const candidates = ['valid', 'corrupt', 'missing'].map(id => publishedCandidate(id, files));
  const h = harness(url => fixed ? files.get(url) : url.includes('corrupt') ? files.get(url) + ' ' : url.includes('missing') ? null : files.get(url));
  let fixed = false;
  const args = catalog([c, ...candidates], candidates.map(e => edge('includes', c, e)));
  const first = structuredClone(await h.collect(...args));
  assert.equal(first.unavailable, 1);
  assert.equal(first.cases[0].groups.length, 1);
  assert.equal(first.cases[0].groups[0].pairs[0].candidateId, 'valid');
  fixed = true;
  const second = structuredClone(await h.collect(...args));
  assert.equal(second.unavailable, 0);
  assert.equal(second.cases[0].groups.length, 3);
  assert.equal(h.calls.length, 5);
  await h.collect(...args);
  assert.equal(h.calls.length, 5);
});

test('unsafe returned source paths resolve to the encoded internal case link', async () => {
  const c = publicCase('case/id?details'), candidate = publishedCandidate('fix', new Map());
  const unsafe = ['https://elsewhere.test/evidence/a.json', '//elsewhere.test/a.json', 'evidence/../a.json',
    'evidence/private/data.json', 'evidence/a.json#new', 'evidence/a.json\n', 'evidence/a%2fb.json'];
  const h = harness(() => null);
  h.window.NumericBridgeComparisonCaseEvidence.loadCaseEvidence = async () => ({rows: unsafe.map((file, i) => ({
    id: String(i), stage: 'Local', scope: 'Replay', candidateId: candidate.id, label: 'Error', before: 1, after: 0, source: {file}}))});
  const result = structuredClone(await h.collect(...catalog([c, candidate], [edge('includes', c, candidate)])));
  assert.equal(result.cases[0].groups.length, unsafe.length);
  assert.ok(result.cases[0].groups.every(g => g.href === '#/cases/case%2Fid%3Fdetails'));
});

test('includes paired baseline-to-after metrics for non-stock patched and operator_policy evaluations', async () => {
  const c = publicCase('policy-case');
  const stockCase = publicCase('stock-case');
  const evalNonStock = {
    id: 'eval-policy', title: 'Operator policy eval', date: '2026-12-11', task: 'inference',
    execution_mode: 'operator_policy', summary: 'Paired BF16 scoring',
    baseline: {verdict: 'fail', summary: 'Stock failed MAE', metrics: [{id: 'mae', value: 0.25, unit: 'nat'}, {id: 'only-base', value: 1, unit: 'nat'}]},
    sides: [{id: 'a', hardware: 'Ascend 910C', libraries: [{name: 'SGLang', version: '0.5'}]},
            {id: 'b', hardware: 'NVIDIA H200', libraries: [{name: 'SGLang', version: '0.5'}]}],
    comparisons: [{id: 'eval-policy', metrics: [{id: 'mae', label: 'MAE', value: 0.01, unit: 'nat'}, {id: 'mismatch-unit', value: 0.5, unit: 'pct'}]}],
    acceptance: {verdict: 'pass'},
  };
  const evalStock = {
    id: 'eval-stock', title: 'Stock eval', date: '2026-12-11', task: 'inference',
    execution_mode: 'stock', summary: 'Stock run',
    sides: evalNonStock.sides, comparisons: evalNonStock.comparisons, acceptance: {verdict: 'pass'},
  };
  const graph = {
    entities: [c, stockCase],
    links: [
      {relation: 'includes', from: {kind: 'case', id: c.id}, to: {kind: 'comparison', id: evalNonStock.id}},
      {relation: 'includes', from: {kind: 'case', id: stockCase.id}, to: {kind: 'comparison', id: evalStock.id}},
    ],
  };
  const idx = buildIndex(graph, {evaluations: [evalNonStock, evalStock]}, {repairs: []});
  const reg = buildRepairRegister([], graph);
  const h = harness(() => null);
  const result = structuredClone(await h.collect(idx, reg, {lang: 'en'}));
  assert.deepEqual([result.total, result.cases.length, result.unavailable], [2, 1, 0]);
  assert.equal(result.cases[0].id, 'policy-case');
  assert.equal(result.cases[0].groups.length, 1);
  assert.equal(result.cases[0].groups[0].title, 'Operator policy vs. stock baseline');
  assert.deepEqual(result.cases[0].groups[0].pairs, [{id: 'mae', label: 'MAE', before: 0.25, after: 0.01, unit: 'nat'}]);
});

test('matches prefixed baseline/after IDs uniquely and includes verified v5 solution summaries', async () => {
  const cPref = publicCase('prefixed-case');
  const cV5 = publicCase('v5-case');
  const evPref = {
    id: 'ev-pref',
    date: '2026-12-12',
    execution_mode: 'patched',
    summary: 'Patched NVIDIA H20Z replay',
    baseline: {
      verdict: 'fail',
      summary: 'Stock H20Z failed',
      metrics: [{id: 'target-logprob-mae', label: 'MAE', value: 0.2, unit: 'nat/token'}],
    },
    sides: [{id: 'a', hardware: 'NVIDIA H200'}],
    comparisons: [{
      id: 'cmp-1',
      side_ids: ['a'],
      metrics: [{id: 'scores-target-logprob-mae', label: 'Scores MAE', value: 0.01, unit: 'nat/token'}],
    }],
  };
  const graph = {
    entities: [cPref, cV5],
    links: [edge('includes', cPref, {kind: 'comparison', id: 'ev-pref'})],
  };
  const searchMeta = {
    cases: [{
      id: 'v5-case',
      configurations: [],
      issues: [],
      solutions: [{
        id: 'v5-sol-1',
        title: 'Cast CogVideoX latents to VAE dtype',
        verification_summary: {
          scope: 'NVIDIA H20Z decode',
          baseline: {verdict: 'fail', summary: 'Failed in FP16'},
          patched: {verdict: 'pass', summary: 'Passed in FP32'},
          metrics: [{id: 'scaled-input-relative-l2', unit: 'ratio', before: 1.9e-4, after: 2.5e-8}],
        },
      }],
    }],
  };
  const idx = buildIndex(graph, {evaluations: [evPref]}, {repairs: []}, searchMeta);
  const reg = buildRepairRegister([], graph);
  const h = harness(() => null);
  const result = structuredClone(await h.collect(idx, reg, {lang: 'en'}));
  assert.deepEqual([result.total, result.cases.length, result.unavailable], [2, 2, 0]);
  const byId = new Map(result.cases.map(c => [c.id, c]));
  assert.deepEqual(byId.get('prefixed-case').groups[0].pairs, [
    {id: 'target-logprob-mae', label: 'Scores MAE', before: 0.2, after: 0.01, unit: 'nat/token'},
  ]);
  assert.doesNotMatch(byId.get('prefixed-case').groups[0].scope, /H20Z/i);
  assert.equal(byId.get('v5-case').groups[0].title, 'Cast CogVideoX latents to VAE dtype');
  assert.doesNotMatch(byId.get('v5-case').groups[0].scope, /H20Z/i);
  assert.deepEqual(byId.get('v5-case').groups[0].pairs, [
    {id: 'scaled-input-relative-l2', label: 'scaled-input-relative-l2', before: 1.9e-4, after: 2.5e-8, unit: 'ratio'},
  ]);
});

// Set NUMERICBRIDGE_CATALOG_SITE to the frozen November 26 publication for this golden audit.
const site = process.env.NUMERICBRIDGE_CATALOG_SITE;
test('published catalog: 19 of 145 cases, 10 in means, exact examples for all nine additional cases', {skip: !site}, async () => {
  const json = name => JSON.parse(readFileSync(join(site, 'data', name + '.json')));
  const relations = json('relations'), repairs = json('repairs');
  const index = buildIndex(relations, json('evaluations'), repairs, json('search-index'));
  const register = buildRepairRegister(repairs, relations);
  const h = harness(path => readFileSync(join(site, path)));
  const {total, cases, unavailable} = structuredClone(await h.collect(index, register, {lang: 'en'}));
  assert.deepEqual([total, cases.length, cases.filter(c => c.inMean).length, unavailable], [145, 19, 10, 0]);
  const extra = [
    ['case-qwen38-27b-bf16-text-910c-b200-20261124', 'target_logprob_mae', .10374482154846192, .09417160034179688],
    ['case-gemma4-bf16-910c-b200-20261124', 'cross-stack-mae', .0619386, .0632188],
    ['case-qwen36-35b-a3b-vllm-b200-910c-20261123', 'absolute-rmse-first-decode', .0014912663860043476, 0],
    ['case-lfm25-12b-sft-20261120', 'adapter-grad-error', .03899908275343478, 1.8742866814136505e-7],
    ['case-qwen35-08b-sft-eos-padding-20261120', 'eos-active', 0, 100],
    ['case-qwen35-2b-sft-token-mean-20261120', 'b200-objective-gap', .0027679437189167544, .000001049658768792483],
    ['case-qwen35-cross-platform-rmsnorm-policy', 'gradient-l2', .006179175212679883, .005948786426022055],
    ['case-qwen35-token-mean', 'gradient-max-abs', 1.076171875, 0],
    ['case-radam-unrectified-zero-gradient', 'parameters-nonfinite-mismatches', 496, 0],
  ];
  const byId = new Map(cases.map(c => [c.id, c]));
  assert.deepEqual(cases.filter(c => !c.inMean).map(c => c.id).sort(), extra.map(x => x[0]).sort());
  for (const [id, metricId, before, after] of extra) {
    assert.ok(byId.get(id).groups.some(g => g.pairs.some(p => p.id === metricId && p.before === before && p.after === after)), id);
  }
  const [qwen, gemma] = cases;
  assert.equal(qwen.id, extra[0][0]);
  assert.deepEqual(qwen.groups.map(g => g.platforms), [['Ascend 910C', 'NVIDIA B200'], ['Ascend 910C']]);
  assert.deepEqual(qwen.groups[0].pairs.map(p => [p.id, p.before, p.after]), [
    ['target_logprob_mae', .10374482154846192, .09417160034179688], ['target_logprob_p99', .4673447513580314, .31502511024475016]]);
  assert.match(qwen.groups[1].scope, /CPU FP32 diagnostic reference/);
  assert.deepEqual(qwen.groups[1].pairs.map(p => [p.before, p.after]), [[.09534039974212646, .09767566204071045], [.5922276973724359, .7366446018218993]]);
  assert.equal(gemma.groups.length, 5);
  assert.ok(gemma.groups.every(g => g.title.endsWith(' · Not selected')));
  assert.match(byId.get(extra[3][0]).groups.find(g => g.pairs[0].id === 'adapter-grad-error').scope, /native and corrected gradients.*corrected gradients with the CPU FP64/);
  for (const id of [extra[4][0], extra[5][0]]) assert.deepEqual(byId.get(id).groups.map(g => g.platforms), [['Ascend 910C'], ['NVIDIA B200']]);
  assert.match(byId.get(extra[7][0]).groups[0].title, /Investigating/);
  const mind = byId.get('case-mindspeed-zero-centered-rmsnorm');
  assert.match(mind.groups.find(g => g.href.includes('repairs?id=mindspeed-selective-projection')).title, /Not selected/);
  for (const c of cases) for (const g of c.groups) for (const p of g.pairs.filter(p => p.source)) {
    const bytes = readFileSync(join(site, p.source.file)), doc = JSON.parse(bytes);
    assert.equal(hash(bytes), p.source.sha256);
    const read = pointer => pointer.split('/').slice(1).reduce((v, k) => v[k.replaceAll('~1', '/').replaceAll('~0', '~')], doc);
    assert.deepEqual([p.before, p.after], [read(p.source.beforePointer), read(p.source.afterPointer)]);
  }
  assert.equal(h.calls.length, new Set(h.calls).size);
  assert.equal(h.calls.filter(path => path.startsWith('./data/')).join(), './data/solution-results.json');
});
