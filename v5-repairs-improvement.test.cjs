'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { deriveBoard } = require('./board-data.js');

test('deriveBoard merges verified v5 solutions into repairs and computes deduplicated corpus-wide error reduction', () => {
  const legacyRepair = {
    id: 'legacy-fix-1',
    title: 'Legacy PEFT fix',
    date: '2026-11-20',
    status: 'validated',
    affected_library: 'PEFT',
    environment: { hardware: 'CPU' },
    validation: {
      scope: 'Legacy scope',
      metrics: [{ id: 'grad-mae', label: 'Gradient MAE', unit: 'absolute', before: 1.0, after: 0.0 }],
    },
  };
  const evaluations = {
    updated_at: '2026-12-14',
    evaluations: [
      {
        id: 'ev-v5',
        date: '2026-12-14',
        model: 'CogVideoX-2B',
        execution_mode: 'patched',
        baseline: { verdict: 'fail', summary: 'Stock H20Z failed', metrics: [{ id: 'scaled-l2', value: 1e-4, unit: 'ratio' }] },
        sides: [{ id: 'a', hardware: 'NVIDIA H20Z' }, { id: 'b', hardware: 'CPU' }],
        comparisons: [{ id: 'c1', side_ids: ['a', 'b'], metrics: [{ id: 'scaled-l2', label: 'Scaled L2', value: 1e-8, unit: 'ratio' }] }],
      },
      {
        id: 'ev-policy',
        date: '2026-12-13',
        model: 'Qwen3-0.6B',
        execution_mode: 'operator_policy',
        baseline: { verdict: 'fail', summary: 'Stock failed', metrics: [{ id: 'target-logprob-mae', value: 0.5, unit: 'nat/token' }] },
        sides: [{ id: 'a', hardware: 'NVIDIA H200' }, { id: 'b', hardware: 'NVIDIA A100' }],
        comparisons: [{ id: 'c2', side_ids: ['a', 'b'], metrics: [{ id: 'scores-target-logprob-mae', label: 'Logprob MAE', value: 0.1, unit: 'nat/token' }] }],
      },
    ],
  };
  const relations = {
    entities: [
      { kind: 'case', id: 'case-legacy', details: { request: { model: 'Legacy' } } },
      { kind: 'case', id: 'case-v5', details: { request: { model: 'CogVideoX-2B' } } },
      { kind: 'case', id: 'case-policy', details: { request: { model: 'Qwen3-0.6B' } } },
    ],
    links: [
      { relation: 'includes', from: { kind: 'case', id: 'case-legacy' }, to: { kind: 'repair', id: 'legacy-fix-1' } },
      { relation: 'includes', from: { kind: 'case', id: 'case-v5' }, to: { kind: 'comparison', id: 'ev-v5' } },
      { relation: 'includes', from: { kind: 'case', id: 'case-policy' }, to: { kind: 'comparison', id: 'ev-policy' } },
    ],
  };
  const searchIndex = {
    cases: [
      {
        id: 'case-v5',
        solutions: [
          {
            id: 'v5-cogvideox-vae-dtype',
            title: 'Cast CogVideoX latents on NVIDIA H20Z',
            change: 'Cast latents to self.vae.dtype before scaling.',
            target: { library: 'huggingface/diffusers', version: 'main' },
            evidence: [{ file: 'evidence/submissions/cogvideox.json' }],
            verification_summary: {
              scope: 'NVIDIA H20Z FP16 DiT + FP32 VAE',
              baseline: { verdict: 'fail', summary: 'Stock H20Z crashed' },
              patched: { verdict: 'pass', summary: 'Patched passed' },
              metrics: [
                { id: 'completed-decode', unit: 'runs', before: 0, after: 1 },
                { id: 'scaled-input-relative-l2', unit: 'ratio', before: 2e-4, after: 2e-8 },
              ],
            },
          },
          {
            id: 'v5-unverified-skip',
            title: 'Unverified draft',
            target: { library: 'huggingface/diffusers' },
            verification_summary: {
              baseline: { verdict: 'fail' },
              patched: { verdict: 'fail' },
              metrics: [{ id: 'err', unit: 'ratio', before: 1.0, after: 0.9 }],
            },
          },
        ],
      },
    ],
  };

  const board = deriveBoard(evaluations, { repairs: [legacyRepair], library_groups: [] }, relations, null, searchIndex);

  assert.equal(board.repairs.repairs.length, 2);
  assert.equal(board.repairs.legacy_count, 1);
  assert.equal(board.repairs.v5_count, 1);

  const v5 = board.repairs.repairs[1];
  assert.equal(v5.id, 'v5-cogvideox-vae-dtype');
  assert.equal(v5.case_id, 'case-v5');
  assert.equal(v5.lib, 'Diffusers');
  assert.equal(v5.date, '2026-12-14');
  assert.equal(v5.model.name, 'CogVideoX-2B');
  assert.doesNotMatch(JSON.stringify([v5.title, v5.environment, v5.problem, v5.validation.scope]), /H20Z/i);
  assert.equal(v5.headline.label, 'scaled-input-relative-l2');
  assert.equal(v5.headline.better, 'lower');

  // 3 distinct improvements: legacy (100%), v5 (99.99%), policy eval via normalized prefix match (80%)
  // ev-v5 shares case-v5 with v5-cogvideox-vae-dtype so it is NOT double-counted!
  assert.equal(board.summary.improvement.count, 3);
  assert.equal(board.summary.improvement.verified_repairs, 2);
  assert.equal(board.summary.improvement.paired_evaluations, 2);
  assert.ok(Math.abs(board.summary.improvement.avg_reduction_pct - ((100 + 99.99 + 80) / 3)) < 1e-4);

  // NVIDIA A100 is classified as its own platform (not generic NVIDIA GPU),
  // H20Z is sanitized in board.rows display text, and paired baseline evals populate compare_repairs!
  assert.ok(board.rows.some(r => r.platforms.includes('NVIDIA A100')));
  assert.doesNotMatch(JSON.stringify(board.rows), /H20Z/i);
  assert.deepEqual(board.summary.compare_repairs['目标分数']['NVIDIA A100'].logprob_mae, {
    n: 1,
    before: 0.5,
    after: 0.1,
  });
});

test('deriveBoard pairs stock/replay cosine & unit-family synonyms and populates compare_repairs cleanly', () => {
  const evaluations = {
    updated_at: '2026-12-14',
    evaluations: [
      {
        id: 'ev-bridge-cos',
        date: '2026-12-14',
        model: 'SmolLM2-135M',
        title: 'SmolLM2-135M RL on NVIDIA H20Z and RTX 5090',
        execution_mode: 'patched',
        baseline: {
          verdict: 'fail',
          summary: 'Stock H20Z cosine failed',
          metrics: [
            { id: 'stock-tensor-gradient-cosine', value: 0.92, unit: 'cosine' },
            { id: 'stock-update-cosine-sgd', value: 0.94, unit: 'ratio' },
          ],
        },
        sides: [
          { id: 'a', hardware: 'NVIDIA H20Z', libraries: [{ name: 'Diffusers', version: '0.37' }] },
          { id: 'b', hardware: 'NVIDIA A100-SXM4-80GB', libraries: [{ name: 'Diffusers', version: '0.37' }] },
        ],
        comparisons: [{
          id: 'c1',
          side_ids: ['a', 'b'],
          metrics: [
            { id: 'replay-gradient-cosine', label: 'Gradient cosine', value: 1.0, unit: 'ratio' },
            { id: 'replay-stored-update-cosine', label: 'Update cosine', value: 0.999, unit: 'cosine' },
          ],
        }],
      },
    ],
  };
  const board = deriveBoard(evaluations, { repairs: [], library_groups: [] }, { entities: [], links: [] });
  assert.equal(board.summary.improvement.paired_evaluations, 1);
  assert.ok(board.rows[0].frameworks.includes('Diffusers'));
  assert.deepEqual(board.rows[0].platforms, ['NVIDIA H200', 'NVIDIA A100']);
  assert.deepEqual(board.summary.compare_repairs['梯度']['NVIDIA A100'].cosine, {
    n: 1,
    before: 0.92,
    after: 1.0,
  });
  assert.deepEqual(board.summary.compare_repairs['参数/优化器更新']['NVIDIA H200'].cosine, {
    n: 1,
    before: 0.94,
    after: 0.999,
  });
});

test('deriveUpstream honors live lifecycle_phase on first paint without waiting for public-pr-status.json', () => {
  const upstream = {
    updated_at: '2026-12-15',
    contributions: [
      { id: 'pr1', url: 'https://github.com/areal-project/areal/pull/2139', project: 'AReaL', lifecycle_phase: 'merged' },
      { id: 'pr2', url: 'https://github.com/huggingface/transformers/pull/52042', project: 'Transformers', lifecycle_phase: 'closed_retained' },
      { id: 'pr3', url: 'https://github.com/sgl-project/sglang/pull/58263', project: 'SGLang', lifecycle_phase: 'open' },
      { id: 'pr4', url: 'https://github.com/huggingface/peft/pull/4324', project: 'PEFT', lifecycle_phase: 'issue_review' },
    ],
    events: [
      { contribution_id: 'pr1', status: 'submitted', date: '2026-12-14' },
      { contribution_id: 'pr2', status: 'submitted', date: '2026-12-13' },
      { contribution_id: 'pr3', status: 'submitted', date: '2026-12-15' },
      { contribution_id: 'pr4', status: 'submitted', date: '2026-12-12' },
    ],
  };
  const board = deriveBoard({ evaluations: [] }, { repairs: [] }, { entities: [], links: [] }, upstream);
  assert.deepEqual(board.summary.upstream, { total: 4, merged: 1, review: 2, closed: 1 });
});
