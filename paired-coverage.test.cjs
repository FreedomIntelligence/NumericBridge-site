'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { buildRepairRegister, deriveBoard } = require('./board-data.js');

const pair = (label, unit, before, after, id = label) => ({ id, label, unit, before, after });
const repair = (id, hardware, metrics, status = 'validated') => ({
  id, title: 'Title ' + id, date: '2026-11-20', status, environment: { hardware },
  validation: { scope: 'Original workload', metrics }, evidence: [{ url: 'evidence/shared.json' }],
});
const entity = (kind, id, details = {}) => ({ kind, id, details });
const edge = (relation, fromKind, fromId, toKind, toId) => ({
  relation, from: { kind: fromKind, id: fromId }, to: { kind: toKind, id: toId },
});
const source = (id, pointer) => ({ kind: 'repair', id, pointer });
const fileSource = pointer => ({ file: 'evidence/shared.json', pointer, sha256: 'a'.repeat(64) });
function directGraph(rows) {
  return {
    entities: rows.flatMap(r => [
      entity('verification', 'v-' + r.id, { outcome: 'partial', sources: [source(r.id, '/validation/metrics')] }),
      entity('candidate', 'c-' + r.id, { decision: 'not-recorded', sources: [source(r.id, '/repair')] }),
    ]),
    links: rows.map(r => edge('verifies', 'verification', 'v-' + r.id, 'candidate', 'c-' + r.id)),
  };
}
function fileCheck(graph, name, issueId, pointer, title = '', decision = 'not-recorded') {
  const arm = fileSource(pointer);
  graph.entities.push(entity('candidate', 'c-' + name, { decision, sources: [arm] }),
    entity('verification', 'v-' + name, { title, outcome: 'scoped-checks-passed', sources: [arm, fileSource('/acceptance')] }));
  graph.links.push(edge('addresses', 'candidate', 'c-' + name, 'issue', issueId),
    edge('verifies', 'verification', 'v-' + name, 'candidate', 'c-' + name));
}
function freezeTree(obj) {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) Object.values(Object.freeze(obj)).forEach(freezeTree);
  return obj;
}

test('public API is pure, offline and returns each published repair, including an empty validation', () => {
  const records = [repair('r', 'Ascend910_9382', [pair('梯度最大绝对误差', '梯度值', 1, 0)]), repair('empty', 'unspecified', [])];
  const graph = directGraph([records[0]]);
  const membership = edge('includes', 'case', 'published-case', 'repair', 'r');
  graph.links.push(membership, membership, edge('includes', 'case', 'unrelated', 'candidate', 'c-r'));
  const doc = freezeTree({ repairs: records });
  freezeTree(graph);
  const expected = buildRepairRegister(doc, graph);
  assert.deepEqual(expected[0], {
    id: 'r', title: 'Title r', date: '2026-11-20', status: 'validated', scope: 'Original workload',
    platforms: ['Ascend 910C'], caseIds: ['published-case'], verificationIds: ['v-r'], inMean: true,
    pairs: [{ id: '梯度最大绝对误差', label: '梯度最大绝对误差', unit: '梯度值', before: 1, after: 0, subject: '梯度', key: 'max_abs' }],
  });
  assert.deepEqual(expected[1].pairs, []);
  assert.deepEqual(expected[1].platforms, []);
  assert.equal(expected[1].inMean, false);
  const context = { window: {} }; // No fetch, document, timers, or CommonJS shim.
  vm.runInNewContext(readFileSync(join(__dirname, 'board-data.js'), 'utf8'), context);
  assert.deepEqual(JSON.parse(JSON.stringify(context.window.buildRepairRegister(doc, graph))), expected);
  expected[0].pairs[0].before = 123;
  assert.equal(doc.repairs[0].validation.metrics[0].before, 1);
  assert.deepEqual(buildRepairRegister(), []);
});

test('each repair gets exactly one vote per cell, including repeated readings, sources and verification links', () => {
  const grad = (before, after) => pair('Adapter gradient maximum absolute difference', 'absolute', before, after);
  const a = repair('a', 'Ascend 910C', [grad(2, 2), grad(10, 4)]), b = repair('b', 'Ascend 910C', [grad(18, 8)]);
  const pending = repair('pending', 'Ascend 910C', [grad(100, 90)], 'investigating');
  const joint = repair('joint', 'Ascend 910C ↔ NVIDIA B200', [grad(100, 90)]);
  const unknown = repair('unknown', 'unrecorded', [grad(100, 90)]);
  const rows = [a, a, b, pending, joint, unknown], graph = directGraph([a, b, pending, joint, unknown]);
  graph.entities.push(entity('verification', 'further-rerun', { outcome: 'partial', sources: [source('a', '/validation/acceptance')] }));
  graph.links.push(graph.links[0], edge('verifies', 'verification', 'further-rerun', 'candidate', 'c-a'));
  const board = deriveBoard({}, { repairs: rows }, graph);
  assert.deepEqual(board.repairRegister, buildRepairRegister(rows, graph));
  assert.deepEqual(board.repairRegister.filter(r => r.inMean).map(r => r.id), ['a', 'b']);
  assert.deepEqual(board.summary.compare_repairs, { 梯度: { 'Ascend 910C': { max_abs: { n: 2, before: 12, after: 5.5 } } } });
});

test('both named arms and unresolved hardware stay out of single-platform cells', () => {
  const reading = pair('Gradient maximum absolute error', 'absolute', 2, 1);
  const records = [repair('host-device', 'CPU ↔ Ascend 910C', [reading]),
    repair('missing-peer', 'Ascend 910C vs unknown device', [reading]),
    repair('two-arms', 'Ascend 910C', [reading]),
    repair('no-env', '', [pair('NVIDIA B200 gradient RMSE', 'absolute', 1, 0)])];
  records[2].validation.scope = 'Matched comparison of Ascend 910C and NVIDIA B200';
  const register = buildRepairRegister(records, directGraph(records));
  assert.deepEqual(register.map(r => r.platforms), [
    ['CPU', 'Ascend 910C'], ['Ascend 910C'], ['Ascend 910C', 'NVIDIA B200'], ['NVIDIA B200'],
  ]);
  assert.ok(register.every(r => r.pairs.length === 1 && !r.inMean));
});

test('single-device file-backed verification uses candidate, issue, evidence file and measured branch', () => {
  const reading = pair('Gradient RMSE', '梯度值', 0.5, 0.125);
  const ids = ['accepted', 'rejected', 'further', 'partial', 'other-branch', 'other-file', 'other-hash', 'case-only'];
  const rows = ids.map(id => repair(id, 'Ascend 910C', [reading]));
  rows.find(r => r.id === 'other-file').evidence = [{ url: 'evidence/elsewhere.json' }];
  const graph = { entities: [], links: [] };
  for (const id of ids) {
    graph.entities.push(entity('issue', 'issue-' + id));
    graph.links.push(edge('includes', 'case', 'shared-case', 'repair', id));
    if (id !== 'case-only') graph.links.push(edge('documents', 'issue', 'issue-' + id, 'repair', id));
    fileCheck(graph, id, 'issue-' + id, '/formal/' + id, '',
      id === 'rejected' ? 'not-selected' : id === 'further' ? 'selected-for-further-study' : 'not-recorded');
  }
  graph.entities.find(e => e.id === 'v-partial').details.outcome = 'partial';
  graph.entities.find(e => e.id === 'v-other-branch').details.sources = [fileSource('/other-result'), fileSource('/acceptance')];
  graph.entities.find(e => e.id === 'v-other-hash').details.sources = [{ ...fileSource('/formal/other-hash'), sha256: 'b'.repeat(64) }];
  fileCheck(graph, 'second-check', 'issue-accepted', '/formal/second-run');
  const board = deriveBoard({}, { repairs: rows }, graph);
  assert.deepEqual(board.repairRegister.filter(r => r.verificationIds.length).map(r => r.id), ['accepted']);
  assert.deepEqual(board.repairRegister[0].verificationIds, ['v-accepted', 'v-second-check']);
  assert.deepEqual(board.summary.compare_repairs, { 梯度: { 'Ascend 910C': { rmse: { n: 1, before: 0.5, after: 0.125 } } } });
  for (const r of board.repairRegister) assert.equal(r.pairs[0].key, r.id === 'accepted' ? 'rmse' : null);
});

test('a shared issue, artifact and candidate still require a uniquely attributable rerun', () => {
  const eos = pair('Supervised EOS targets', 'targets', 0, 100);
  const rows = [repair('device-A', 'Ascend 910C', [eos]), repair('device-B', 'NVIDIA B200', [eos])];
  const graph = { entities: [entity('issue', 'i'), entity('candidate', 'c', { decision: 'not-recorded',
    sources: [fileSource('/formal/A'), fileSource('/formal/B')] })], links: [edge('addresses', 'candidate', 'c', 'issue', 'i')] };
  for (const r of rows) graph.links.push(edge('documents', 'issue', 'i', 'repair', r.id));
  for (const [id, title, pointer] of [['A', 'Verified on Ascend 910C', '/formal/A'], ['B', 'Verified on NVIDIA B200', '/formal/B'], ['ambiguous', '', '/formal/A']]) {
    graph.entities.push(entity('verification', id, { title, outcome: 'scoped-checks-passed', sources: [fileSource(pointer)] }));
    graph.links.push(edge('verifies', 'verification', id, 'candidate', 'c'));
  }
  const register = buildRepairRegister(rows, graph);
  assert.deepEqual(register.map(r => r.verificationIds), [['A'], ['B']]);
  assert.deepEqual(register.map(r => [r.pairs[0].before, r.pairs[0].after, r.pairs[0].key]), [[0, 100, null], [0, 100, null]]);
});

test('two candidates in one verification cannot license the rejected candidate’s direct repair pointer', () => {
  const rows = ['passed', 'rejected'].map(id => repair(id, 'CPU', [pair('Input gradient RMSE', 'absolute', 1, 0)]));
  const graph = directGraph(rows);
  graph.entities.find(e => e.id === 'c-rejected').details.decision = 'not-selected';
  graph.entities[0].details.sources.push(source('rejected', '/validation/metrics'));
  graph.links.push(edge('verifies', 'verification', 'v-passed', 'candidate', 'c-rejected'));
  assert.deepEqual(buildRepairRegister(rows, graph).map(r => r.inMean), [true, false]);
});

test('LFM gradients and settings keep both published endpoints; metric dimensions and nested statistics stay explicit', () => {
  const lfm = [pair('Accelerator backward loss divisor', 'factor', 34, 1, 'backward-divisor'),
    pair('Maximum difference from the corrected adapter gradient', 'value', 0.03899908275343478, 1.8742866814136505e-7, 'adapter-grad-error')];
  const raw = [
    ...lfm, pair('Target positions', 'targets', 0, 100), pair('CPU offload switch', 'flag', 0, 1),
    pair('Gradient RMSE kernel latency', 'ms', 12, 8), pair('BF16 overflow count', 'coordinates', 496, 0),
    pair('Maximum per-coordinate RMSE vs FP64 with final BF16 rounding', 'output units', 0.00260093, 1.83944e-7),
    pair('Maximum per-coordinate gradient RMSE', '梯度值', 1, 0), pair('Target logprob P99 absolute error', 'nat/token', 3, 0),
    pair('RMSE of gradient cosine similarity', 'absolute', 0.8, 0.1), pair('Gradient norm maximum absolute error', '梯度值', 1, 0),
    pair('Gradient cosine similarity', '梯度值', 0, 1), pair('Gradient cosine similarity', '无量纲', 0, 2),
    pair('Gradient maximum absolute error', '梯度值', -1, 0), pair('Top-1 agreement fraction', 'fraction', -0.1, 1),
  ];
  const valid = [pair('Gradient cosine similarity', '无量纲', -0.2, 1), pair('Target logprob MAE', 'nat/token', 3, 0),
    pair('Top-1 agreement fraction', 'fraction', 0.125, 1)];
  const bad = [pair('Gradient RMSE', '梯度值', Infinity, 0), pair('Gradient RMSE', '梯度值', '2', 0), pair('Gradient RMSE', '梯度值', null, 0)];
  const row = repair('opaque-id', 'Ascend 910C', [...raw, ...valid, ...bad]);
  const [record] = buildRepairRegister([row], directGraph([row]));
  assert.deepEqual(record.pairs.slice(0, 2), [{ ...lfm[0], subject: null, key: null }, { ...lfm[1], subject: '梯度', key: null }]);
  assert.deepEqual(record.pairs.slice(0, raw.length).map(p => [p.unit, p.before, p.after, p.key]), raw.map(p => [p.unit, p.before, p.after, null]));
  assert.deepEqual(record.pairs.slice(raw.length).map(p => p.key), ['cosine', 'logprob_mae', 'top1']);
});

// Set NUMERICBRIDGE_CATALOG_SITE to the published 2026-11-26 site snapshot for the golden comparison.
const site = process.env.NUMERICBRIDGE_CATALOG_SITE;
test('2026-11-26 catalog: all records and source pairs, LFM reference arms, exact historical means', { skip: !site }, () => {
  const json = (...parts) => JSON.parse(readFileSync(join(site, ...parts), 'utf8'));
  const repairs = json('data', 'repairs.json'), relations = json('data', 'relations.json');
  const { repairRegister: register, summary } = deriveBoard({}, repairs, relations);
  assert.equal(register.length, 29);
  assert.equal(register.filter(r => r.caseIds.length).length, 26);
  assert.equal(register.filter(r => r.pairs.length).length, 26);
  assert.equal(register.flatMap(r => r.pairs).length, 73);
  const verified = register.filter(r => r.status === 'validated' && r.verificationIds.length);
  assert.equal(verified.length, 18);
  assert.equal(verified.filter(r => r.platforms.length === 1).length, 17);
  assert.equal(register.filter(r => r.inMean).length, 13);
  assert.equal(register.flatMap(r => r.pairs).filter(p => p.key).length, 33);
  const byId = new Map(register.map(r => [r.id, r]));
  const lfm = byId.get('transformers-backward-lfm25-12b-sft-20261120');
  assert.deepEqual(lfm.platforms, ['Ascend 910C']);
  assert.deepEqual(lfm.caseIds, ['case-lfm25-12b-sft-20261120']);
  assert.equal(lfm.verificationIds.length, 2);
  assert.deepEqual(lfm.pairs.map(p => [p.id, p.unit, p.before, p.after, p.key]), [
    ['backward-divisor', 'factor', 34, 1, null], ['adapter-grad-error', 'value', 0.03899908275343478, 1.8742866814136505e-7, null],
  ]);
  const comparisons = json('evidence', 'submissions', 'lfm25-12b-sft-20261120.json').comparisons;
  // Before compares native against corrected. After compares corrected against FP64.
  assert.equal(lfm.pairs[1].before, comparisons['ascend-installed-ab'].gradient_maxabs);
  assert.equal(lfm.pairs[1].after, comparisons['ascend-installed-fp64'].gradient_maxabs);
  assert.deepEqual(byId.get('transformers-qwen35-2b-sft-token-mean-20261120').platforms, ['Ascend 910C', 'NVIDIA B200']);
  assert.deepEqual(byId.get('peft-0200-qwen35-weighted-bias-20261024').verificationIds, ['verification-qwen35-weighted-lora-bias']);
  assert.deepEqual(byId.get('mindspeed-selective-projection-20261021').verificationIds, []);
  assert.equal(byId.get('transformers-530-qwen35-token-mean-20261024').inMean, false);
  assert.equal(byId.get('qwen36-bf16-convolution-product-policy-v3').pairs[0].key, null);
  assert.deepEqual(byId.get('flashinfer-mnnvl-pr-10052').caseIds, []);
  for (const row of repairs.repairs) {
    const project = ({ label, unit, before, after }) => [label, unit, before, after];
    assert.deepEqual(byId.get(row.id).pairs.map(project), row.validation.metrics.map(project), row.id);
  }
  const golden = [
    ['梯度', 'CPU', 'max_abs', 7, 11.279982176310313, 4.429673921002575e-7],
    ['梯度', 'Ascend 910C', 'cosine', 1, 0.07177318770899976, 0.998692234664261],
    ['梯度', 'Ascend 910C', 'rmse', 1, 0.0007440127807722619, 0.000038042921997408873],
    ['梯度', 'NVIDIA H200', 'max_abs', 1, 0.0015920773148536682, 7.450580596923828e-9],
    ['参数/优化器更新', 'CPU', 'max_abs', 6, 0.024506547621859952, 1.5522043343938845e-9],
    ['参数/优化器更新', 'Ascend 910C', 'rmse', 1, 0.0013107354012305518, 0.00023884099048028886],
    ['参数/优化器更新', 'Ascend 910C', 'max_abs', 1, 0.00390625, 0.00390625],
    ['参数/优化器更新', 'NVIDIA H200', 'max_abs', 1, 0.0003258325159549713, 1.862645149230957e-9],
    ['张量/激活', 'CPU', 'max_abs', 3, 2.796169549892495, 1.3814730710307957e-7],
    ['词表分布', 'CPU', 'max_abs', 1, 0.12348369508981705, 5.960464477539063e-8],
    ['词表分布', 'CPU', 'rmse', 1, 0.018204872510839642, 6.498900616537927e-9],
    ['词表分布', 'NVIDIA H200', 'max_abs', 1, 0.3125, 0],
    ['目标分数', 'CPU', 'logprob_mae', 1, 0.006720593988269109, 1.7546466774669461e-9],
    ['目标分数', 'CPU', 'nll_abs', 1, 0.0011539648998306618, 1.9100365733493163e-10],
    ['目标分数', 'Ascend 910C', 'logprob_mae', 1, 10.637649923563004, 0.026155292987823486],
    ['目标分数', 'Ascend 910C', 'max_abs', 1, 13.952625274658203, 0.11327171325683594],
    ['目标分数', 'Ascend 910C', 'nll_abs', 1, 10.637649923563004, 0.00041621923446655273],
    ['目标分数', 'NVIDIA H200', 'logprob_mae', 1, 0.08365431764963059, 0],
    ['目标分数', 'NVIDIA H200', 'nll_abs', 1, 0.07835774192323886, 0],
  ];
  const expected = {};
  for (const [subject, platform, key, n, before, after] of golden) {
    ((expected[subject] ||= {})[platform] ||= {})[key] = { n, before, after };
  }
  assert.deepEqual(summary.compare_repairs, expected);
});
