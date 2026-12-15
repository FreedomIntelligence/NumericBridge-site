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

test('deriveBoard classifies Wave 1-8 hyphenated metrics by subject and filters noisy compare_repairs pairs', () => {
  const evaluations = {
    updated_at: '2026-12-15',
    evaluations: [
      {
        id: 'ev-wave8-sft',
        date: '2026-12-14',
        model: 'Qwen3.5-0.8B',
        title: 'Qwen3.5-0.8B PyTorch LoRA SFT on NVIDIA A100 and RTX 5090',
        execution_mode: 'stock',
        sides: [
          { id: 'a', hardware: 'NVIDIA A100-SXM4-80GB' },
          { id: 'b', hardware: 'NVIDIA GeForce RTX 5090' },
        ],
        comparisons: [{
          id: 'c1',
          side_ids: ['a', 'b'],
          title: 'Qwen3.5-0.8B LoRA SFT',
          metrics: [
            { id: 'target-logprob-mae', label: 'target-logprob-mae', value: 0.042, unit: 'nat' },
            { id: 'target-logprob-p99', label: 'target-logprob-p99', value: 0.25, unit: 'nat' },
            { id: 'gradient-cosine', label: 'gradient-cosine', value: 0.992, unit: 'cosine' },
            { id: 'update-cosine-sgd', label: 'update-cosine-sgd', value: 0.985, unit: 'ratio' },
            { id: 'top1-agreement', label: 'top1-agreement', value: 0.975, unit: 'fraction' },
            { id: 'decisive-top1-flips', label: 'decisive-top1-flips', value: 2, unit: 'count' },
            { id: 'top1-agreements', label: 'Top-1 agreements', value: 45, unit: 'positions' },
          ],
        }],
      },
      {
        id: 'ev-gap-hygiene',
        date: '2026-12-14',
        model: 'Qwen2.5-0.5B',
        title: 'Qwen2.5-0.5B RL policy trial on RTX 5090',
        execution_mode: 'operator_policy',
        acceptance: { verdict: 'gap' },
        baseline: {
          verdict: 'fail',
          metrics: [
            { id: 'advantage-max-abs', value: 0, unit: 'absolute' },
            { id: 'target-nll-abs-difference', value: 0.002, unit: 'nat/token' },
            { id: 'target-logprob-mae', value: 0.12, unit: 'nat' },
            { id: 'a-bias-max-abs', value: 0.1171875, unit: 'parameter value' },
          ],
        },
        sides: [{ id: 'a', hardware: 'NVIDIA RTX 5090' }, { id: 'b', hardware: 'NVIDIA H200' }],
        comparisons: [{
          id: 'c2',
          side_ids: ['a', 'b'],
          metrics: [
            { id: 'advantage-max-abs', label: 'advantage-max-abs', value: 0, unit: 'absolute' },
            { id: 'target-nll-abs-difference', label: 'target-nll-abs-difference', value: 0.009, unit: 'nat/token' },
            { id: 'target-logprob-mae', label: 'target-logprob-mae', value: 0.03, unit: 'nat' },
            { id: 'a-bias-max-abs', label: 'a-bias-max-abs', value: 0, unit: 'parameter value' },
          ],
        }],
      },
      {
        id: 'ev-fail-skip',
        date: '2026-12-14',
        model: 'Qwen3.5-0.8B',
        execution_mode: 'patched',
        acceptance: { verdict: 'fail' },
        baseline: { verdict: 'fail', metrics: [{ id: 'target-logprob-mae', value: 0.2, unit: 'nat' }] },
        sides: [{ id: 'a', hardware: 'NVIDIA A100' }, { id: 'b', hardware: 'CPU' }],
        comparisons: [{
          id: 'c3',
          side_ids: ['a', 'b'],
          metrics: [{ id: 'target-logprob-mae', label: 'target-logprob-mae', value: 0.25, unit: 'nat' }],
        }],
      },
    ],
  };
  const board = deriveBoard(evaluations, { repairs: [], library_groups: [] }, { entities: [], links: [] });

  // Wave 1-8 hyphenated metrics route cleanly to each metric's own subject without p99/count pollution.
  // NVIDIA A100 has 0.042 (ev-wave8-sft, ignoring p99=0.25) and 0.25 (ev-fail-skip) => mean 0.146.
  assert.equal(board.summary.compare['目标分数']['NVIDIA A100'].logprob_mae.n, 2);
  assert.ok(Math.abs(board.summary.compare['目标分数']['NVIDIA A100'].logprob_mae.mean - 0.146) < 1e-12);
  assert.equal(board.summary.compare['梯度']['NVIDIA A100'].cosine.mean, 0.992);
  assert.equal(board.summary.compare['参数/优化器更新']['RTX 5090'].cosine.mean, 0.985);
  assert.equal(board.summary.compare['词表分布']['RTX 5090'].top1.mean, 0.975);
  assert.equal(board.summary.compare['目标分数']['NVIDIA A100'].max_abs, undefined);

  // compare_repairs keeps improved gap pairs (logprob_mae & bias max_abs) and drops advantage 0->0, regressed gap nll_abs, and fail runs.
  assert.deepEqual(board.summary.compare_repairs['目标分数']['RTX 5090'].logprob_mae, { n: 1, before: 0.12, after: 0.03 });
  assert.equal(board.summary.compare_repairs['目标分数']['RTX 5090'].nll_abs, undefined);
  assert.deepEqual(board.summary.compare_repairs['参数/优化器更新']['RTX 5090'].max_abs, { n: 1, before: 0.1171875, after: 0 });
  assert.equal(board.summary.compare_repairs['目标分数']?.['NVIDIA A100'], undefined);
});

test('compare bar width scales linearly to row max and emits clear delta labels', () => {
  const { readFileSync } = require('node:fs');
  const { join } = require('node:path');
  const vm = require('node:vm');
  const html = readFileSync(join(__dirname, 'index.html'), 'utf8');
  const start = html.indexOf('function cmpBarWidth(');
  const end = html.indexOf('const cmpBar =');
  assert.ok(start > 0 && end > start);
  const ctx = {
    devOf: (k, v) => (k === 'cosine' || k === 'top1') ? 1 - v : Math.abs(v),
    tx: (zh) => zh,
  };
  vm.runInNewContext(html.slice(start, end), ctx);
  assert.equal(ctx.cmpBarWidth(0.2487, 0.2487), '100.0%');
  assert.equal(ctx.cmpBarWidth(0.0287, 0.2487), '11.5%');
  assert.equal(ctx.cmpBarWidth(0, 0.2487), '0%');
  assert.equal(ctx.cmpBarWidth(1e-9, 1.0), '2.0%');
  // Machine-epsilon noise rows (e.g. cosine=0.999999 across all platforms) stay near-zero instead of drawing a 100% bar.
  assert.equal(ctx.cmpBarWidth(1e-6, 1e-6), '2.0%');
  assert.equal(ctx.cmpDeltaText('logprob_mae', 0.2487, 0.0287), '−88.5%');
  assert.equal(ctx.cmpDeltaText('max_abs', 0.125, 0), '清零');
  assert.equal(ctx.cmpDeltaText('cosine', 0.90, 0.998), '−98.0%');
  assert.equal(ctx.cmpDeltaText('logprob_mae', 0.1, 0.1), '');
  // Compare table hides legacy unnormalized l2 / rmse and orders scale-invariant metrics first.
  const orderMatch = html.match(/const CMP_METRIC_ORDER = (\[[^\]]+\]);/);
  assert.ok(orderMatch);
  const order = JSON.parse(orderMatch[1]);
  assert.deepEqual(order, ['logprob_mae', 'cosine', 'top1', 'nll_abs', 'max_abs']);
  assert.ok(!order.includes('l2') && !order.includes('rmse'));
});
