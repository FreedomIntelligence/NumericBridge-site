'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function loadSearch() {
  const ctx = { globalThis: {} };
  ctx.globalThis = ctx;
  vm.runInNewContext(fs.readFileSync(require.resolve('./search.js'), 'utf8'), ctx);
  return ctx.NumericBridgeSearch;
}

function makeIndex() {
  return {
    schema_version: 1,
    kind: 'numericbridge-search-index',
    policy_version: 2,
    observation_date: '2026-12-12',
    sources: [],
    hardware_rules: [
      { pattern: 'ascend\\s*910c', name: 'Ascend 910C', family: 'npu' },
      { pattern: 'h200', name: 'NVIDIA H200', family: 'gpu' },
    ],
    aliases: {
      hardware: { 'ascend 910c': 'Ascend 910C' },
      model: { 'qwen3.8-27b': 'Qwen/Qwen3.8-27B' },
      model_size: {},
      library: { roll: 'ROLL', diffusers: 'Diffusers' },
      task: { rl: 'rl', diffusion: 'diffusion' },
    },
    cases: [
      {
        id: 'case-a-no-solution',
        title: 'Baseline eval without solution',
        category: 'precision-evaluation',
        scope: 'Baseline only',
        content: {},
        source: { file: 'data/relations.json', sha256: '0'.repeat(64) },
        evidence: [],
        configurations: [{
          id: 'cfg-a',
          record: { kind: 'comparison', id: 'eval-a', date: '2026-12-12' },
          date: '2026-12-12',
          hardware: 'Ascend 910C',
          platforms: ['Ascend 910C'],
          model: 'Qwen/Qwen3.8-27B',
          model_size: '27b',
          tasks: ['rl'],
          libraries: [{ name: 'ROLL', version: '0.4.0', keys: ['roll'] }],
          keys: { hardware: ['ascend 910c'], model: ['qwen/qwen3.8-27b'], model_identity: ['qwen/qwen3.8-27b'], library: ['roll'] },
          recommendations: [],
          recommendation_gaps: [],
        }],
        issues: [],
        solutions: [],
        search_text: 'ascend 910c qwen/qwen3.8-27b roll rl',
      },
      {
        id: 'case-z-v5-verified-solution',
        title: 'ROLL FSDP2 generate bug with community fix',
        category: 'repair-investigation',
        scope: 'ROLL RL',
        content: {},
        source: { file: 'data/relations.json', sha256: '0'.repeat(64) },
        evidence: [],
        configurations: [{
          id: 'cfg-z',
          record: { kind: 'comparison', id: 'eval-z', date: '2026-12-11' },
          date: '2026-12-11',
          hardware: 'Ascend 910C',
          platforms: ['Ascend 910C'],
          model: 'Qwen/Qwen3.8-27B',
          model_size: '27b',
          tasks: ['rl'],
          libraries: [{ name: 'ROLL', version: '0.4.0', keys: ['roll'] }],
          keys: { hardware: ['ascend 910c'], model: ['qwen/qwen3.8-27b'], model_identity: ['qwen/qwen3.8-27b'], library: ['roll'] },
          recommendations: [],
          recommendation_gaps: [],
        }],
        issues: [{
          id: 'v5-issue-1',
          title: 'FSDP2 generate bypasses root hooks',
          classification: 'confirmed-defect',
          observed: 'Tensor/DTensor mixing error',
          record_ids: [],
        }],
        solutions: [{
          id: 'v5-sol-1',
          title: 'Register generate with FSDP2',
          solution_type: 'patch',
          verification_summary: {
            execution: 'native',
            metrics: [{ id: 'failed-ranks', before: 2, after: 0, unit: 'rank' }],
          },
          upstream_status: { state: 'not_fixed_upstream', fixed_upstream: false },
          issue_ids: ['v5-issue-1'],
          verification_ids: [],
        }],
        search_text: 'ascend 910c qwen/qwen3.8-27b roll rl dtensor generate',
      },
    ],
  };
}

test('search retains v5 case-scoped issues, ranks verified solutions first, and accepts diffusion task', () => {
  const Search = loadSearch();
  const idx = makeIndex();
  const res = Search.search(idx, { hardware: 'Ascend 910C', model: 'qwen3.8-27b', library: 'roll', task: 'rl' });
  assert.equal(res.status, 'matched');
  assert.deepEqual(Array.from(res.matches, m => m.id), ['case-z-v5-verified-solution', 'case-a-no-solution']);
  assert.equal(res.matches[0].issues.length, 1);
  assert.equal(res.matches[0].issues[0].id, 'v5-issue-1');

  const diffRes = Search.search(idx, { hardware: 'Ascend 910C', model: 'H3', library: 'diffusers', task: 'diffusion' });
  assert.equal(diffRes.normalized_request.task, 'diffusion');
});

test('cases configurationIssues exposes v5 comparison-backed issues on partial filters and marks passing v5 fixes as fixed', () => {
  const Cases = require('./cases.js');
  const searchIdx = makeIndex();
  const evaluations = {
    evaluations: [{
      id: 'eval-z',
      date: '2026-12-11',
      task: 'rl',
      model: { name: 'Qwen/Qwen3.8-27B' },
      sides: [{ id: 'a', hardware: 'Ascend 910C', libraries: [{ name: 'ROLL', version: '0.4.0' }] }],
      comparisons: [],
    }],
  };
  const repairs = { repairs: [] };
  const relations = {
    entities: [
      { kind: 'case', id: 'case-z-v5-verified-solution', details: { title: 'ROLL FSDP2 generate bug', category: 'repair-investigation', request: { hardware: 'Ascend 910C', model: 'Qwen/Qwen3.8-27B', framework: 'ROLL', task: 'rl' } } },
      { kind: 'issue', id: 'v5-issue-1', details: { title: 'FSDP2 generate bypasses root hooks', classification: 'confirmed-defect' } },
      { kind: 'candidate', id: 'v5-sol-1', details: { title: 'Register generate with FSDP2', solution_type: 'patch', target: { library: 'alibaba/ROLL', version: 'main' }, evidence_level: 'runtime-tested-in-scope', decision: 'not-recorded' } },
    ],
    links: [
      { relation: 'includes', from: { kind: 'case', id: 'case-z-v5-verified-solution' }, to: { kind: 'comparison', id: 'eval-z' } },
      { relation: 'includes', from: { kind: 'case', id: 'case-z-v5-verified-solution' }, to: { kind: 'issue', id: 'v5-issue-1' } },
      { relation: 'includes', from: { kind: 'case', id: 'case-z-v5-verified-solution' }, to: { kind: 'candidate', id: 'v5-sol-1' } },
      { relation: 'addresses', from: { kind: 'candidate', id: 'v5-sol-1' }, to: { kind: 'issue', id: 'v5-issue-1' } },
    ],
  };
  const index = Cases.buildIndex(relations, evaluations, repairs, searchIdx);
  const byFrameworkOnly = Cases.configurationIssues(index, { library: 'ROLL' });
  assert.equal(byFrameworkOnly.length, 1);
  assert.equal(byFrameworkOnly[0].issue.id, 'v5-issue-1');
  assert.equal(byFrameworkOnly[0].resolution.status, 'fixed');
  assert.equal(byFrameworkOnly[0].resolution.solution.id, 'v5-sol-1');
});
