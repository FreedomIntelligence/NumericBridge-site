'use strict';
const assert = require('node:assert/strict');
const {createHash, webcrypto} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const moduleSource = readFileSync(join(__dirname, 'comparison-case-evidence.js'), 'utf8');
const typedFile = 'evidence/submissions/example-fix.json';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const pin = (file, bytes) => ({file, sha256: hash(bytes)});
const subject = (kind, id, ref, pointer) => ({kind, id, scope: 'Scoped replay', evidence: [ref],
  details: {title: id, sources: pointer ? [{...ref, pointer}] : []}});
const edge = (relation, a, b) => ({relation, from: {kind: a.kind, id: a.id}, to: {kind: b.kind, id: b.id}});
const memberEdges = (c, members) => members.map(e => edge('includes', c, e));
function harness(serve) {
  const calls = [];
  const window = {crypto: webcrypto, fetch: async (url, options) => {
    calls.push({url, options});
    const bytes = await serve(url.slice(2));
    if (bytes == null) return {ok: false};
    const body = Buffer.from(bytes);
    return {ok: true, json: async () => JSON.parse(body), arrayBuffer: async () => Uint8Array.from(body).buffer};
  }};
  vm.runInNewContext(moduleSource, {window, TextDecoder});
  // Normalize the result to this realm's arrays for node:assert comparisons.
  return {calls, load: async (...args) => structuredClone(await window.NumericBridgeComparisonCaseEvidence.loadCaseEvidence(...args))};
}
function contribution(doc, {file = typedFile, pointer = '/verification'} = {}) {
  const bytes = JSON.stringify(doc);
  const ref = pin(file, bytes);
  const c = subject('case', 'contribution-example', ref);
  const candidate = subject('candidate', 'example-fix', ref, pointer);
  return {bytes, ref, c, candidate, args: [c, [candidate], memberEdges(c, [candidate]), {lang: 'en'}]};
}
const metric = (id, before, after, unit = 'nat') => ({id, before, after, unit});

// Shape emitted by community/contribution_input.py: a candidate with a source at /verification and no standalone verification.
test('typed published patch pairs are lazy, hash checked, and attributed to their tested scope', async () => {
  assert.equal(typeof require('./comparison-case-evidence.js').loadCaseEvidence, 'function');
  const v = {execution: 'offline', tested_commit: '1'.repeat(40), tested_patch_sha256: '2'.repeat(64),
    baseline: {verdict: 'fail'}, patched: {verdict: 'pass'}, coverage: {observed: 2, expected: 2},
    metrics: [metric('score-error', 0.000035, 0), metric('runtime-seconds', 1.3, 1.45, 's')]};
  const fixture = contribution({patch_sha256: v.tested_patch_sha256, original_relation: 'not_established', scope: 'Two fixed inputs', verification: v});
  fixture.candidate.details.target = {commit: v.tested_commit};
  const h = harness(file => file === typedFile ? fixture.bytes : null);
  assert.equal(h.calls.length, 0);
  const [result, again] = await Promise.all([h.load(...fixture.args), h.load(...fixture.args)]);
  assert.deepEqual(again, result);
  assert.deepEqual(h.calls.map(c => c.url), ['./' + typedFile]);
  assert.deepEqual({...h.calls[0].options}, {method: 'GET', mode: 'same-origin', credentials: 'omit', redirect: 'error', cache: 'no-cache'});
  assert.deepEqual(result.rows.map(r => [r.id, r.before, r.after, r.unit]), [['score-error', .000035, 0, 'nat'], ['runtime-seconds', 1.3, 1.45, 's']]);
  const row = result.rows[0];
  assert.equal(row.candidateId, fixture.candidate.id);
  assert.equal(row.verificationId, '');
  assert.match(row.stage, /Offline verification/);
  assert.match(row.scope, /Two fixed inputs.*original task unestablished/);
  assert.deepEqual(row.source, {...fixture.ref, pointer: '/verification', beforePointer: '/verification/metrics/0/before', afterPointer: '/verification/metrics/0/after'});
  assert.ok(result.sources.some(s => s.file === typedFile && s.sha256 === fixture.ref.sha256));
});

test('duplicate, non-numeric, missing, and out-of-pointer pairs cannot become readings', async () => {
  const doc = {verification: {metrics: [metric('zero', 0, -1), metric('ambiguous', 1, 2), metric('ambiguous', 2, 1),
    metric('boolean', false, 0), metric('text', '3.4', 2.2), metric('missing', null, 0), metric('no-unit', 0, 1, '')]}};
  for (const [pointer, expected] of [['/verification/metrics', ['zero']], ['/verification/metrics/1', []], ['/verification/metrics/9', []], ['/unrelated', []]]) {
    const f = contribution(doc, {pointer});
    const result = await harness(() => f.bytes).load(...f.args);
    assert.deepEqual(result.rows.map(m => m.id), expected);
    assert.equal(result.sources.length, 1);
  }
  const stale = contribution({patch_sha256: '1'.repeat(64), verification: {...doc.verification, tested_patch_sha256: '2'.repeat(64)}});
  assert.deepEqual((await harness(() => stale.bytes).load(...stale.args)).rows, []);
});

test('source-less, unrelated, conflicting, private and non-local files never trigger an evidence read', async () => {
  const f = contribution({verification: {metrics: [metric('delta', 1, 0)]}});
  const h = harness(() => { throw new Error('Unexpected fetch'); });
  assert.deepEqual(await h.load(null), {rows: [], sources: []});
  assert.deepEqual((await h.load(f.c, [f.candidate], [])).rows, []);
  const wrongCase = subject('case', 'different-case', f.ref);
  assert.deepEqual((await h.load(f.c, [f.candidate], memberEdges(wrongCase, [f.candidate]))).rows, []);
  const unpinned = {...f.candidate, details: {sources: [{file: typedFile, pointer: '/verification'}]}};
  assert.deepEqual((await h.load(f.c, [unpinned], memberEdges(f.c, [unpinned]))).rows, []);
  const conflict = {...f.candidate, evidence: [{...f.ref, sha256: '3'.repeat(64)}]};
  assert.deepEqual(await h.load(f.c, [conflict], memberEdges(f.c, [conflict])), {rows: [], sources: []});
  for (const file of ['review/fix.json', 'evidence/private/fix.json', 'evidence/review/fix.json', 'https://public.example/evidence/fix.json',
    '/data/receipts.json', 'evidence/submissions/../x.json', 'evidence/submissions/%2efix.json', 'evidence/submissions/x.json?a=1', 'evidence/a.json\n']) {
    const unsafe = contribution({}, {file});
    assert.deepEqual(await h.load(...unsafe.args), {rows: [], sources: []}, file);
  }
  assert.equal(h.calls.length, 0);
});

test('bad bytes and a failed fetch return source links and can be retried using the original pin', async () => {
  const f = contribution({verification: {metrics: [metric('m', 2, 1)]}});
  let next;
  const h = harness(() => next);
  for (next of [null, f.bytes + ' ']) {
    const {rows, sources} = await h.load(...f.args);
    assert.deepEqual(rows, []);
    assert.equal(sources[0].sha256, f.ref.sha256);
  }
  next = f.bytes;
  assert.equal((await h.load(...f.args)).rows.length, 1);
  assert.equal(h.calls.length, 3);
});

const wy = '/diagnostic_evidence/ascend_wy_solve';
const stockName = 'Both devices synchronous in-process without operator overrides';
function wyFixture(controls, matched = true) {
  const file = 'evidence/submissions/scope.json';
  const doc = {scope: '4 histories and 8 scores', controls, checks: [{name: 'target_logprob_mae', value: .99}],
    coverage: [{label: 'Fixed final-prefill histories', expected: 4, observed: 4}, {label: 'Candidate token scores', expected: 8, observed: 8}],
    diagnostic_evidence: {ascend_wy_solve: {paired_operator_and_original_workload: {},
      paired_full: {observed_runtime_and_config_match_except_private_solve: matched, bitwise_repeat_rows: 4, per_target_vs_b: {targets: 8}},
      acceptance: {checks: [{report: 'target-scores', name: 'target_logprob_p99', value: .35}, {report: 'target-scores', name: 'target_logprob_mae', value: .09}]}}}};
  const body = JSON.stringify(doc), ref = pin(file, body), c = subject('case', 'wy-case', ref);
  const candidate = subject('candidate', 'wy-fix', ref, wy + '/paired_operator_and_original_workload');
  const verify = subject('verification', 'wy-native', ref, wy + '/acceptance');
  const members = [candidate, verify];
  return {body, args: [c, members, [...memberEdges(c, members), edge('verifies', verify, candidate)]]};
}

test('WY selects the unique synchronous stock control by identity and checks matched configurations', async () => {
  const wrong = {test: 'Other scheduling', target_logprob_mae: .88, target_logprob_p99: .98};
  const stock = {test: stockName, target_logprob_mae: .12, target_logprob_p99: .46};
  for (const [controls, matched, count] of [[[wrong, stock], true, 2], [[wrong], true, 0], [[stock, stock], true, 0], [[stock], false, 0]]) {
    const f = wyFixture(controls, matched);
    const {rows} = await harness(() => f.body).load(...f.args);
    assert.equal(rows.length, count);
    if (count) {
      assert.deepEqual(rows.map(r => [r.before, r.after]), [[.12, .09], [.46, .35]]);
      assert.match(rows[0].source.beforePointer, /^\/controls\/1\//);
      assert.equal(rows[0].source.afterPointer, wy + '/acceptance/checks/1/value');
      assert.equal(rows[0].verificationId, 'wy-native');
    }
  }
  const f = wyFixture([stock], true);
  f.args[2].pop();
  assert.deepEqual((await harness(() => f.body).load(...f.args)).rows, []);
});

test('field-named end-to-end runs keep rejected Gemma variants and use their own stock run', async () => {
  const file = 'evidence/submissions/gemma.json';
  const body = JSON.stringify({acceptance: {metrics: {target_logprob_mae: 10}}, operator_optimization: {kind: 'operator-optimization', schema_version: 1,
    kernel_check: {baseline: 'native', variants: {native: {}, widened: {}}},
    variants: [{name: 'native', candidate_id: 'control'}, {name: 'widened', candidate_id: 'attempt'}],
    end_to_end: {status: 'measured', comparison_conditions: 'Same frozen batches', runs: {
      fields: ['P99 vs other stack (nat)', 'another control', 'MAE vs other stack (nat)'], rows: {native: [.4, .99, .06], widened: [.5, .98, .07]}}}}});
  const ref = pin(file, body), c = subject('case', 'gemma', ref);
  const stock = subject('candidate', 'control', ref, '/operator_optimization/kernel_check/variants/native');
  const candidate = subject('candidate', 'attempt', ref, '/operator_optimization/kernel_check/variants/widened');
  candidate.details.decision = 'not-selected';
  const members = [candidate, stock], links = memberEdges(c, members);
  const h = harness(() => body);
  const {rows} = await h.load(c, members, links, {lang: 'en'});
  assert.deepEqual(rows.map(r => [r.unit, r.before, r.after]), [['nat', .06, .07], ['nat', .4, .5]]);
  assert.ok(rows.every(r => r.candidateId === 'attempt' && r.stage.includes('Not selected') && r.scope.includes('Same frozen batches')));
  assert.deepEqual((await h.load(c, [candidate], links)).rows, []);
});

test('indexed historical results require both metric pointers in the verification and retain explicit zero', async () => {
  const file = 'evidence/retained.json';
  const body = JSON.stringify({before: {mae: .08, hidden: 12}, after: {mae: 0, hidden: 3}, elsewhere: {mae: 100}});
  const ref = pin(file, body), c = subject('case', 'retained', ref), candidate = subject('candidate', 'policy', ref);
  const verify = subject('verification', 'replay', ref, '/before/mae');
  verify.details.sources.push({...ref, pointer: '/after/mae'});
  const metrics = [{label: {en: 'MAE'}, unit: 'nat', path: '/mae'}, {label: {en: 'Out of scope'}, path: '/hidden'}];
  const group = {file, label: {en: 'Shared workload'}, baseline: '/before', results: {replay: {pointer: '/after'}}, metrics};
  const index = {retained: [group, {...group, baseline: '/elsewhere'}, {...group, metrics: [{...metrics[0], relative: true}]}]};
  const h = harness(f => f === file ? body : f === 'data/solution-results.json' ? JSON.stringify(index) : null);
  const members = [candidate, verify];
  const {rows} = await h.load(c, members, [...memberEdges(c, members), edge('verifies', verify, candidate)], {lang: 'en'});
  assert.deepEqual(h.calls.map(c => c.url), ['./data/solution-results.json', './' + file]);
  assert.deepEqual(rows.map(r => [r.before, r.after, r.scope]), [[.08, 0, 'Shared workload · Scoped replay']]);
});

// Opt in with a locally assembled publication. Read only the released graph and requested public JSON files.
const site = process.env.NUMERICBRIDGE_CATALOG_SITE;
test('published Nov 23–24 cases resolve to exact pointers and reproduce their pinned raw readings', {skip: !site}, async t => {
  const {loadCaseEvidence} = require('./comparison-case-evidence.js');
  const {entities, links} = JSON.parse(readFileSync(join(site, 'data/relations.json')));
  const fetch = t.mock.method(globalThis, 'fetch', async url => new Response(readFileSync(join(site, url))));
  const load = id => loadCaseEvidence(entities.find(e => e.id === id && e.kind === 'case'), entities, links, {lang: 'en'});
  const controls = await load('case-qwen3-17b-native-prefix-reconstructed-910c-b20z-20261123');
  assert.deepEqual(controls.rows, []);
  assert.ok(controls.sources.some(s => s.file.endsWith('qwen3-17b-native-prefix-reconstructed-910c-b20z-20261123.json')));
  assert.equal(fetch.mock.callCount(), 0);
  const qwen = await load('case-qwen38-27b-bf16-text-910c-b200-20261124');
  assert.deepEqual(qwen.rows.map(r => [r.before, r.after]), [[.10374482154846192, .09417160034179688], [.4673447513580314, .31502511024475016],
    [.09534039974212646, .09767566204071045], [.5922276973724359, .7366446018218993]]);
  const gemma = await load('case-gemma4-bf16-910c-b200-20261124');
  assert.equal(gemma.rows.length, 10);
  assert.equal(new Set(gemma.rows.map(r => r.candidateId)).size, 5);
  assert.ok(gemma.rows.every(r => r.stage.includes('Not selected') && r.unit === 'nat'));
  assert.deepEqual(gemma.rows.filter(r => r.candidateId === 'gemma4-rms-native-fp32-20261124').map(r => [r.before, r.after]), [[.0619386, .0632188], [.4834863, .4925977]]);
  const moe = await load('case-qwen36-35b-a3b-vllm-b200-910c-20261123');
  assert.deepEqual(moe.rows.map(r => [r.before, r.after]), [[.0018684741162732946, .0000034322182115266318], [.0014912663860043476, 0]]);
  assert.ok(moe.rows.every(r => r.source.beforePointer.includes('H11_rms_scale_only') && r.scope.includes('operator replay')));
  assert.equal(fetch.mock.callCount(), 3);
  const legacy = await load('case-qwen35-cross-platform-rmsnorm-policy');
  assert.ok(legacy.rows.some(r => r.verificationId === 'verification-qwen35-rmsnorm-sft' && r.unit === 'nat/token'));
  for (const {rows} of [qwen, gemma, moe, legacy]) for (const {before, after, source} of rows) {
    const bytes = readFileSync(join(site, source.file));
    assert.equal(hash(bytes), source.sha256);
    const doc = JSON.parse(bytes);
    const read = p => p.split('/').slice(1).reduce((v, k) => v[k.replaceAll('~1', '/').replaceAll('~0', '~')], doc);
    assert.equal(before, read(source.beforePointer));
    assert.equal(after, read(source.afterPointer));
  }
});
