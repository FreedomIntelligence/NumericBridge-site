(() => {
  'use strict';

  const get = id => document.getElementById(id);
  const form = get('qs-form');
  const goal = get('goal');
  const preview = get('prompt');
  const copy = get('qs-copy');
  const example = get('qs-example');
  const status = get('qs-status');
  const languageButton = get('qs-language');
  const translations = Array.from(document.querySelectorAll('[data-en]'), element => ({element, zh: element.textContent}));
  const placeholders = Array.from(document.querySelectorAll('[data-en-placeholder]'), element => ({element, zh: element.placeholder}));
  let language = new URLSearchParams(location.search).get('lang');
  try {
    language ||= localStorage.getItem('nb-lang');
    const theme = localStorage.getItem('nf-theme');
    if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  } catch { /* Preferences are optional. */ }
  language = language === 'en' ? 'en' : 'zh';
  let revision = 0;
  const text = (zh, en) => language === 'en' ? en : zh;

  // The public workflow accepts a plain-language task and optional handoff details.
  function buildPrompt() {
    const request = goal.value.trim();
    if (!request) return '';
    const lines = [text('请使用 NumericBridge Workflow v0.2.0，从 numericbridge Skill 开始处理以下任务。',
      'Use NumericBridge Workflow v0.2.0, starting with the numericbridge skill, for the following task.'), '', request];
    const context = [];
    for (const label of form.querySelectorAll('details label')) {
      const field = label.control;
      const value = field.value.trim();
      if (!value) continue;
      const platform = label.closest('fieldset')?.querySelector('legend').textContent;
      const fieldName = label.querySelector('span').textContent;
      const name = platform ? platform + ' · ' + fieldName : fieldName;
      const answer = field.tagName === 'SELECT' ? field.selectedOptions[0].textContent : value;
      context.push(name + text('：', ': ') + answer);
    }
    if (context.length) lines.push('', ...context);
    lines.push('', text('请在已授权的资源范围内工作。若需补充运行条件，先准备本地方案，并列出缺少的信息。',
      'Work within the authorized resources. If a prerequisite is missing, prepare a local plan and identify what is needed.'),
      text('需要背景资料时，请查阅工作目录中的相关材料并参考 NumericBridge 公开案例。',
        'When you need background material, consult relevant files in the workspace and public NumericBridge cases.'),
      text('按上述目标交付。对于标准 A/B 评测，在原始工作负载上按固定验收标准复验。',
        'Deliver the requested outcome. For a standard A/B evaluation, verify the original workload against its fixed acceptance criterion.'),
      text('在本地交付结果、复现配置和证据路径。如果中途暂停，保存检查点，说明阻塞原因和下一步。',
        'Deliver the results, reproducible configuration and evidence paths locally. If paused, save a checkpoint with the blocker and next action.'));
    return lines.join('\n');
  }

  function refreshPrompt() {
    revision++;
    preview.value = buildPrompt();
    copy.disabled = !preview.value;
    example.hidden = Boolean(preview.value);
    status.textContent = '';
  }

  function renderLanguage() {
    document.documentElement.lang = text('zh-CN', 'en');
    document.title = text('快速开始', 'Quick Start') + ' · NumericBridge';
    for (const {element, zh} of translations) element.textContent = text(zh, element.dataset.en);
    for (const {element, zh} of placeholders) element.placeholder = text(zh, element.dataset.enPlaceholder);
    languageButton.textContent = text('EN', '中');
    languageButton.setAttribute('aria-label', text('Switch to English', '切换到中文'));
    for (const link of document.querySelectorAll('[data-home]')) link.href = './?lang=' + language;
    document.querySelector('[data-cases]').href = './?lang=' + language + '#/cases';
    get('qs-install').href = 'https://github.com/FreedomIntelligence/NumericBridge/blob/workflow-v0.2.0/' +
      text('README.zh-CN.md#快速开始', 'README.md#getting-started');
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
  languageButton.addEventListener('click', () => {
    language = text('en', 'zh');
    try { localStorage.setItem('nb-lang', language); } catch { /* The URL carries the preference too. */ }
    const url = new URL(location.href);
    url.searchParams.set('lang', language);
    history.replaceState(history.state, '', url);
    renderLanguage();
  });
  copy.addEventListener('click', async () => {
    const attempt = ++revision;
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
