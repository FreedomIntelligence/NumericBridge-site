(() => {
  'use strict';

  const get = id => document.getElementById(id);
  const form = get('qs-form');
  const goal = get('goal');
  const twoPlatforms = get('two-platforms');
  const platformB = get('platform-b');
  const preview = get('prompt');
  const copy = get('qs-copy');
  const example = get('qs-example');
  const status = get('qs-status');
  const translations = Array.from(document.querySelectorAll('[data-en]'), element => ({element, zh: element.textContent}));
  const placeholders = Array.from(document.querySelectorAll('[data-en-placeholder]'), element => ({element, zh: element.placeholder}));
  let revision = 0;
  const text = (zh, en) => document.documentElement.lang === 'en' ? en : zh;

  const workflowGuide = 'https://raw.githubusercontent.com/FreedomIntelligence/NumericBridge/7970aef5534029dd7968f8ef4e5547de06744c05/skills/numericbridge/SKILL.md';

  function fieldName(field) {
    if (field === goal) return text('任务目标', 'Task goal');
    if (field.type === 'radio') return field.closest('fieldset').querySelector('legend').textContent;
    const name = field.labels[0].querySelector('span').textContent;
    const platform = field.closest('.platform')?.querySelector('legend').textContent;
    return platform ? platform + ' · ' + name : name;
  }

  function buildPrompt(fields) {
    const lines = [text('请用 NumericBridge 帮我完成以下任务。',
      'Help me complete the following task using NumericBridge.'), '', goal.value.trim(), ''];
    for (const field of fields) {
      if (field.type === 'radio' && !field.checked) continue;
      const value = field.type === 'radio' ? field.labels[0].textContent.trim() : field.value.trim();
      lines.push(fieldName(field) + text('：', ': ') + value);
    }
    lines.push('', text('先根据任务确定交付物和验证方法，再在已授权的账号、队列和设备配额内执行。若缺少运行条件，给出本地可行的步骤，并说明还需要什么。',
      'Identify the deliverable and how to verify it, then work within the authorized accounts, queues and device quotas. If a prerequisite is missing, give the steps that can run locally and explain what else is needed.'),
      text('获得后台运行授权后，可在授权范围内继续任务。传输证据时，只把获准的内容发送到指定目的地。',
        'Continue in the background when authorized for this task. Transfer only the approved evidence to its authorized destination.'),
      text('需要背景资料时，可查阅工作目录中的相关材料或参考 NumericBridge 公开案例。',
        'For background, consult relevant workspace files or the public NumericBridge cases.') + ' https://numericbridge.com/#/cases',
      text('按上述目标交付。对于标准 A/B 评测，在原始工作负载上按固定验收标准复验。',
        'Deliver the requested outcome. For a standard A/B evaluation, verify the original workload against its fixed acceptance criterion.'),
      text('在本地交付结果、复现配置和证据路径。如果中途暂停，保存检查点，说明阻塞原因和下一步。',
        'Deliver the results, reproducible configuration and evidence paths locally. If paused, save a checkpoint with the blocker and next action.'),
      '', text('按需查阅 NumericBridge 的详细工作流说明。', 'Consult the NumericBridge workflow guide if you need more detail.'), workflowGuide);
    return lines.join('\n');
  }

  function refreshPrompt() {
    revision++;
    platformB.hidden = !twoPlatforms.checked;
    platformB.disabled = !twoPlatforms.checked;
    const fields = Array.from(form.querySelectorAll('.requirements [required]:enabled'));
    const missing = [goal, ...fields].find(field => field.validity.valueMissing || !field.value.trim());
    preview.value = missing ? '' : buildPrompt(fields);
    copy.disabled = Boolean(missing);
    example.hidden = Boolean(goal.value.trim());
    const nextField = missing ? fieldName(missing) : '';
    const message = missing ? text('请填写「' + nextField + '」。', 'Complete “' + nextField + '”.') : '';
    if (status.textContent !== message) status.textContent = message;
  }

  function renderLanguage() {
    document.title = text('快速开始', 'Quick Start') + ' · NumericBridge';
    for (const {element, zh} of translations) element.textContent = text(zh, element.dataset.en);
    for (const {element, zh} of placeholders) element.placeholder = text(zh, element.dataset.enPlaceholder);
    refreshPrompt();
  }

  form.addEventListener('submit', event => event.preventDefault());
  form.addEventListener('input', refreshPrompt);
  example.addEventListener('click', () => {
    goal.value = text('帮我在自己的算力平台上用 Qwen/Qwen3-0.6B 跑通一次推理，并整理可复用的启动配置。',
      'Run an inference example with Qwen/Qwen3-0.6B on my compute platform and provide a reusable launch configuration.');
    refreshPrompt();
    goal.focus();
  });
  document.addEventListener('nb-language-change', renderLanguage);
  copy.addEventListener('click', async () => {
    refreshPrompt();
    if (copy.disabled) return;
    const attempt = revision;
    try {
      await navigator.clipboard.writeText(preview.value);
      if (attempt === revision) status.textContent = text('已复制提示词', 'Prompt copied');
    } catch {
      if (attempt !== revision) return;
      preview.focus();
      preview.select();
      status.textContent = text('已选中提示词，请使用系统复制操作。', 'Prompt selected. Use your device’s Copy action.');
    }
  });
  renderLanguage();
})();
