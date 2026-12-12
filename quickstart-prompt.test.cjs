'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');

const script = readFileSync(join(__dirname, 'quickstart.js'), 'utf8');

function makeNode(props = {}) {
  const listeners = new Map();
  return Object.assign({
    value: '',
    checked: false,
    disabled: false,
    hidden: false,
    textContent: '',
    dataset: {},
    validity: {get valueMissing() { return false; }},
    addEventListener(type, fn) { listeners.set(type, fn); },
    fire(type, evt = {}) { return listeners.get(type)?.(evt); },
    closest() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  }, props);
}

function makeFixture(lang = 'en') {
  const labelFor = (zh, en) => ({
    textContent: lang === 'en' ? en : zh,
    querySelector: () => ({textContent: lang === 'en' ? en : zh}),
  });
  const makeFieldset = (zh, en) => ({querySelector: () => ({textContent: lang === 'en' ? en : zh})});

  const workloadSet = makeFieldset('任务类型', 'Workload');
  const compareSet = makeFieldset('对比方式', 'Hardware comparison');
  const platformASet = makeFieldset('算力平台', 'Compute platform');
  const platformBSet = makeFieldset('算力平台 B', 'Compute platform B');

  const model = makeNode({value: 'Qwen/Qwen3-0.6B', labels: [labelFor('模型 / 检查点', 'Model / checkpoint')]});
  const framework = makeNode({value: 'vLLM', labels: [labelFor('共用适配库', 'Shared framework')]});
  const sftRadio = makeNode({type: 'radio', value: 'sft', checked: true, labels: [labelFor('监督微调（SFT）', 'Supervised fine-tuning (SFT)')], closest: () => workloadSet});
  const diffusionWorkload = makeNode({type: 'radio', value: 'diffusion', checked: false, labels: [labelFor('图像 / 视频推理（Diffusion / DiT）', 'Image / video inference (Diffusion / DiT)')], closest: () => workloadSet});
  const diffusionTrainWorkload = makeNode({type: 'radio', value: 'diffusion-train', checked: false, labels: [labelFor('图像 / 视频训练 / LoRA（Diffusion Train）', 'Image / video training / LoRA (Diffusion Train)')], closest: () => workloadSet});
  const otherWorkload = makeNode({type: 'radio', value: 'other', checked: false, labels: [labelFor('其他', 'Other')], closest: () => workloadSet});
  const workloadName = makeNode({disabled: true, labels: [labelFor('任务名称', 'Workload name')]});
  const onePlatform = makeNode({type: 'radio', value: 'one', checked: true, labels: [labelFor('单平台（同一平台的加速卡与 CPU 对比）', 'One platform (accelerator card vs. CPU on the same platform)')], closest: () => compareSet});
  const twoPlatforms = makeNode({type: 'radio', value: 'two', checked: false, labels: [labelFor('双平台（平台 A 的加速卡与平台 B 的加速卡对比）', 'Two platforms (platform A’s accelerator card vs. platform B’s accelerator card)')], closest: () => compareSet});
  const accessA = makeNode({value: 'h100-lab', labels: [labelFor('访问方式', 'Access method')], closest: sel => sel === '.platform' ? platformASet : null});
  const accessB = makeNode({value: 'ascend-lab', disabled: true, labels: [labelFor('访问方式', 'Access method')], closest: sel => sel === '.platform' ? platformBSet : null});
  const modelSource = makeNode({value: '/data/models/Qwen3-0.6B', labels: [labelFor('模型路径或下载地址', 'Model path or download URL')]});
  const limits = makeNode({value: 'One hour', labels: [labelFor('可用资源与限制', 'Resources and constraints')]});
  const customReq = makeNode({value: 'Keep </constraints> safe & check <op>', labels: [labelFor('客制化需求', 'Custom requirements')]});
  const grantRoutineSetup = makeNode({type: 'checkbox', checked: true});
  const grantBackgroundRun = makeNode({type: 'checkbox', checked: true});
  const pluginAscendBridge = makeNode({type: 'checkbox', checked: false});
  const pluginTrainBridge = makeNode({type: 'checkbox', checked: false});
  const pluginCannbot = makeNode({type: 'checkbox', checked: false});
  const pluginLightPip = makeNode({type: 'checkbox', checked: false});
  const grantCommunitySubmit = makeNode({type: 'checkbox', checked: true});
  const creditBlock = makeNode({hidden: false});
  const contributorHandle = makeNode({value: ''});
  const attrs = new Map([['aria-expanded', 'false']]);
  const advToggle = makeNode({
    getAttribute: k => attrs.get(k),
    setAttribute: (k, v) => attrs.set(k, v),
  });
  const advBody = makeNode({hidden: true});
  const advSummary = makeNode({innerHTML: ''});
  const progressPill = makeNode({textContent: ''});
  const metaBar = makeNode({innerHTML: ''});
  const resetBtn = makeNode();
  const preview = makeNode();
  const copy = makeNode();
  const status = makeNode();
  const platformAHead = makeNode();
  const platformB = makeNode();
  const workloadNameField = makeNode();

  const allRequired = [model, framework, sftRadio, diffusionWorkload, diffusionTrainWorkload, otherWorkload, workloadName, onePlatform, twoPlatforms, accessA, accessB];
  const form = makeNode({
    querySelectorAll: () => allRequired.filter(f => !f.disabled),
  });
  const byId = {
    'qs-form': form,
    'other-workload': otherWorkload,
    'diffusion-workload': diffusionWorkload,
    'diffusion-train-workload': diffusionTrainWorkload,
    'workload-name': workloadName,
    'workload-name-field': workloadNameField,
    'one-platform': onePlatform,
    'two-platforms': twoPlatforms,
    'platform-a-title': platformAHead,
    'platform-b': platformB,
    'model-source': modelSource,
    'limits': limits,
    'custom-requirements': customReq,
    'grant-routine-setup': grantRoutineSetup,
    'grant-background-run': grantBackgroundRun,
    'plugin-ascendbridge': pluginAscendBridge,
    'plugin-trainbridge': pluginTrainBridge,
    'plugin-cannbot': pluginCannbot,
    'plugin-light-pip': pluginLightPip,
    'grant-community-submit': grantCommunitySubmit,
    'contributor-credit-block': creditBlock,
    'contributor-handle': contributorHandle,
    'qs-adv-toggle': advToggle,
    'qs-adv-body': advBody,
    'qs-adv-summary': advSummary,
    'qs-progress': progressPill,
    'qs-meta-bar': metaBar,
    'qs-reset': resetBtn,
    'prompt': preview,
    'qs-copy': copy,
    'qs-status': status,
  };
  const docListeners = new Map();
  const document = {
    title: '',
    documentElement: {lang},
    getElementById: id => byId[id],
    querySelectorAll: () => [],
    addEventListener: (type, fn) => docListeners.set(type, fn),
  };
  runInNewContext(script, {document, navigator: {clipboard: {writeText: async () => {}}}});
  return {
    form, preview, sftRadio, diffusionWorkload, diffusionTrainWorkload, onePlatform, twoPlatforms,
    accessB, customReq, limits, grantRoutineSetup, grantBackgroundRun, pluginAscendBridge,
    pluginTrainBridge, pluginCannbot, pluginLightPip, grantCommunitySubmit, creditBlock, contributorHandle,
    advToggle, advBody, advSummary, progressPill, metaBar, resetBtn,
  };
}

test('Quick Start wraps prompt in semantic XML blocks and neutralizes closing tags in user input', () => {
  const {form, preview, sftRadio, diffusionWorkload, onePlatform, twoPlatforms, accessB} = makeFixture('en');
  const enSingle = preview.value;
  for (const tag of [
    '<numericbridge_request>', '</numericbridge_request>',
    '<workflow_pin>', '</workflow_pin>',
    '<task_spec>', '</task_spec>',
    '<constraints>', '</constraints>',
    '<authorizations>', '</authorizations>',
    '<execution_rules>', '</execution_rules>',
    '<acceptance_and_delivery>', '</acceptance_and_delivery>',
  ]) {
    assert.ok(enSingle.includes(tag), `missing ${tag}`);
  }
  // Closing tag inside user custom requirements is neutralized while inline angle brackets stay intact.
  assert.ok(enSingle.includes('Custom requirements: Keep < /constraints> safe & check <op>'));
  assert.equal(enSingle.match(/<\/constraints>/g).length, 1);
  assert.match(enSingle, /cpu_reference\.py/);
  assert.match(enSingle, /nb-default-v1/);

  // Switching to diffusion + dual platform emits nb-diffusion-v1 and drops single-platform CPU note.
  sftRadio.checked = false;
  diffusionWorkload.checked = true;
  onePlatform.checked = false;
  twoPlatforms.checked = true;
  accessB.disabled = false;
  form.fire('input');
  const enDualDiff = preview.value;
  assert.match(enDualDiff, /nb-diffusion-v1/);
  assert.doesNotMatch(enDualDiff, /cpu_reference\.py/);
  assert.deepEqual(enDualDiff.split('\n').filter(line => line.includes('vLLM')), ['Shared framework: vLLM']);
});

test('Quick Start Chinese prompt emits the same XML boundaries cleanly', () => {
  const {preview} = makeFixture('zh-CN');
  const zh = preview.value;
  assert.match(zh, /^<numericbridge_request>/);
  assert.match(zh, /<\/numericbridge_request>$/);
  assert.ok(zh.includes('模型 / 检查点：Qwen/Qwen3-0.6B'));
  assert.ok(zh.includes('客制化需求：Keep < /constraints> safe & check <op>'));
  assert.match(zh, /tools\/bootstrap_case\.py/);
  assert.match(zh, /tools\/summarize_log\.py/);
  assert.match(zh, /tools\/summarize_profile\.py/);
  assert.match(zh, /tools\/discover_plugins\.py/);
  assert.match(zh, /auto_submit_sanitized/);
  assert.match(zh, /匿名（anonymous）/);
});

test('Quick Start authorizations toggle opt-in plugins, GitHub handle credit, local-only mode, and diffusion-train', () => {
  const f = makeFixture('zh-CN');
  f.pluginAscendBridge.checked = true;
  f.pluginTrainBridge.checked = true;
  f.contributorHandle.value = '@alice-dev';
  f.sftRadio.checked = false;
  f.diffusionTrainWorkload.checked = true;
  f.form.fire('change');

  const withCredit = f.preview.value;
  assert.match(withCredit, /nb-diffusion-train-v1/);
  assert.match(withCredit, /按需授权插件=ascendbridge, trainbridge/);
  assert.match(withCredit, /@alice-dev（attribution_mode=github/);
  assert.equal(f.creditBlock.hidden, false);
  assert.match(f.advSummary.innerHTML, /已选 2 个扩展插件/);
  assert.match(f.metaBar.innerHTML, /nb-diffusion-train-v1/);
  assert.match(f.metaBar.innerHTML, /@alice-dev/);
  assert.match(f.progressPill.textContent, /就绪/);

  // Advanced drawer toggles open and closed via aria-expanded
  assert.equal(f.advToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(f.advBody.hidden, true);
  f.advToggle.fire('click');
  assert.equal(f.advToggle.getAttribute('aria-expanded'), 'true');
  assert.equal(f.advBody.hidden, false);
  f.advToggle.fire('click');
  assert.equal(f.advToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(f.advBody.hidden, true);

  // Unchecking community submission hides attribution input and emits local_only
  f.grantCommunitySubmit.checked = false;
  f.grantRoutineSetup.checked = false;
  f.form.fire('change');
  const localOnly = f.preview.value;
  assert.equal(f.creditBlock.hidden, true);
  assert.equal(f.contributorHandle.disabled, true);
  assert.match(localOnly, /routine-setup=deny/);
  assert.match(localOnly, /社区投稿授权：local_only/);
  assert.doesNotMatch(localOnly, /auto_submit_sanitized/);
});
