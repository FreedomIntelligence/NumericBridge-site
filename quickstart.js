(() => {
  'use strict';

  const get = id => document.getElementById(id);
  const form = get('qs-form');
  const otherWorkload = get('other-workload');
  const diffusionWorkload = get('diffusion-workload');
  const workloadName = get('workload-name');
  const onePlatform = get('one-platform');
  const twoPlatforms = get('two-platforms');
  const platformB = get('platform-b');
  const modelSource = get('model-source');
  const limits = get('limits');
  const customReq = get('custom-requirements');
  const preview = get('prompt');
  const copy = get('qs-copy');
  const status = get('qs-status');
  const translations = Array.from(document.querySelectorAll('[data-en]'), element => ({element, zh: element.textContent}));
  const placeholders = Array.from(document.querySelectorAll('[data-en-placeholder]'), element => ({element, zh: element.placeholder}));
  let revision = 0;
  const text = (zh, en) => document.documentElement.lang === 'en' ? en : zh;
  // Prevent user text from closing an outer XML section tag while preserving inline angle brackets.
  const sanitizeBoundary = value => value.replace(/<\s*\//g, '< /');

  const workflowGuide = 'https://raw.githubusercontent.com/FreedomIntelligence/NumericBridge/main/skills/numericbridge/SKILL.md';

  function fieldName(field) {
    if (field.type === 'radio') return field.closest('fieldset').querySelector('legend').textContent;
    const label = field.labels?.[0];
    const name = label?.querySelector('span')?.textContent || label?.textContent || '';
    const platform = field.closest('.platform')?.querySelector('legend').textContent;
    return platform ? platform + ' · ' + name : name;
  }

  function buildPrompt(requiredFields) {
    const taskLines = [];
    for (const field of requiredFields) {
      if (field.type === 'radio' && !field.checked) continue;
      const value = field.type === 'radio' ? field.labels[0].textContent.trim() : field.value.trim();
      taskLines.push(fieldName(field) + text('：', ': ') + sanitizeBoundary(value));
    }
    const sourceVal = modelSource.value.trim();
    if (sourceVal) taskLines.push(fieldName(modelSource) + text('：', ': ') + sanitizeBoundary(sourceVal));

    const constraintLines = [
      fieldName(limits) + text('：', ': ') + (limits.value.trim() ? sanitizeBoundary(limits.value.trim()) : text('无额外限制', 'No additional constraints')),
    ];
    const customVal = customReq.value.trim();
    if (customVal) constraintLines.push(fieldName(customReq) + text('：', ': ') + sanitizeBoundary(customVal));

    const profileNote = diffusionWorkload.checked
      ? text('在原始工作负载上按固定验收档位 nb-diffusion-v1（冻结共享初始噪声，比对 DiT 单步输出 diffusion-step、终态 latent 及像素/帧 SSIM/PSNR）复验。若验收未通过，在授权范围内继续诊断、修复并复验；非原版执行（patched 或 operator_policy）须保留原版基线数据。',
        'Verify the original workload against the fixed nb-diffusion-v1 acceptance criterion (frozen shared initial noise, DiT single-step diffusion-step, final diffusion-latent, and pixel/frame SSIM/PSNR). If acceptance fails, continue within your grant to diagnose, repair, and re-verify; keep stock baseline measurements whenever reporting patched or operator_policy results.')
      : text('在原始工作负载上按固定的验收标准（nb-default-v1）复验。若验收未通过，在授权范围内继续诊断、修复并复验；非原版执行（patched 或 operator_policy）须保留原版基线数据。',
        'Verify the original workload against the fixed acceptance criterion (nb-default-v1). If acceptance fails, continue within your grant to diagnose, repair, and re-verify; keep stock baseline measurements whenever reporting patched or operator_policy results.');

    const execLines = [
      text('通过所填的访问方式核对硬件型号，在已授权的账号、队列和设备配额内执行。优先用 tools/bootstrap_case.py 一键建案并查标准采集方案（tools/recipe_lookup.py），开跑前用 tools/check_env_parity.py 核对双端库版本并用 --jobs 2 并行采集，长日志通过 tools/summarize_log.py 落盘摘要；若缺少运行条件，给出本地可行的步骤，并说明还需要什么。',
        'Confirm the device models using the access details above, then work within the authorized accounts, queues and device quotas. Prefer tools/bootstrap_case.py to initialize the case and look up standard recipes (tools/recipe_lookup.py), verify cross-side library parity with tools/check_env_parity.py before capture, run independent sides concurrently (--jobs 2), and condense verbose logs with tools/summarize_log.py; if a prerequisite is missing, give the steps that can run locally and explain what else is needed.'),
    ];

    if (onePlatform.checked) {
      execLines.push(text('单平台卡与 CPU 对比时，先运行 tools/cpu_reference.py plan 确认 CPU 参考精度（fp64/fp32）与内存余量；针对 vLLM/SGLang 等加速卡引擎，CPU 端默认走 PyTorch/Transformers/Diffusers 原生 eager 参考，不要强行编译引擎 CPU 后端。',
        'For single-platform accelerator-vs-CPU comparison, run tools/cpu_reference.py plan first to select CPU reference precision (fp64/fp32) within host RAM; for accelerator-focused serving engines such as vLLM or SGLang, use native PyTorch/Transformers/Diffusers eager CPU as the numerical reference instead of porting the serving engine to CPU.'));
    }

    execLines.push(
      text('获得后台运行授权后，可在授权范围内继续任务。传输证据时，只把获准的内容发送到指定目的地。',
        'Continue in the background when authorized for this task. Transfer only the approved evidence to its authorized destination.'),
      text('需要背景资料时，可查阅工作目录中的相关材料或参考 NumericBridge 公开案例。',
        'For background, consult relevant workspace files or the public NumericBridge cases.') + ' https://numericbridge.com/#/cases',
    );

    const lines = [
      '<numericbridge_request>',
      '<workflow_pin>',
      text('请用最新的 NumericBridge 仓库在下列两端运行相同的模型和工作负载，比较数值结果并记录差异。',
        'Use the latest NumericBridge repository to run the same model and workload on both devices, compare the numerical results and record any differences.'),
      text('开始前先拉取或更新到最新的 NumericBridge 仓库（https://github.com/FreedomIntelligence/NumericBridge.git，main 分支），记录实际检出的 commit SHA 后再执行。',
        'Before starting, clone or update to the latest NumericBridge repository (https://github.com/FreedomIntelligence/NumericBridge.git, main branch) and record the checked-out commit SHA.'),
      text('按需查阅 NumericBridge 的详细工作流说明：', 'Consult the NumericBridge workflow guide if you need more detail: ') + workflowGuide,
      '</workflow_pin>',
      '<task_spec>',
      ...taskLines,
      '</task_spec>',
      '<constraints>',
      ...constraintLines,
      '</constraints>',
      '<execution_rules>',
      ...execLines,
      '</execution_rules>',
      '<acceptance_and_delivery>',
      profileNote,
      text('确认属于上游库缺陷时，按 NumericBridge 统一 PR 格式记录贡献决策（contribution-decisions.json）并附带社区 PR 稿（patch_candidate，仅指向官方上游主仓与真实维护分支，不指向 NumericBridge 自有仓或个人 fork）；提交社区审核时仅送 NumericBridge 收件箱，不直接向上游仓库开 PR。',
        'For confirmed upstream library defects, record contribution-decisions.json and attach a patch_candidate PR draft following the unified NumericBridge PR format (targeting only the official upstream repository and a real maintained branch, never FreedomIntelligence/NumericBridge or a personal fork); when submitting for community review, send only to NumericBridge intake and never open upstream PRs directly.'),
      text('在本地交付结果、复现配置和证据路径。如果中途暂停，保存检查点，说明阻塞原因和下一步。',
        'Deliver the results, reproducible configuration and evidence paths locally. If paused, save a checkpoint with the blocker and next action.'),
      '</acceptance_and_delivery>',
      '</numericbridge_request>',
    ];
    return lines.join('\n');
  }

  function refreshPrompt() {
    revision++;
    get('workload-name-field').hidden = !otherWorkload.checked;
    workloadName.disabled = !otherWorkload.checked;
    platformB.hidden = !twoPlatforms.checked;
    platformB.disabled = !twoPlatforms.checked;
    get('platform-a-title').textContent = twoPlatforms.checked
      ? text('算力平台 A', 'Compute platform A') : text('算力平台', 'Compute platform');
    const fields = Array.from(form.querySelectorAll('[required]:enabled'));
    const missing = fields.find(field => field.validity.valueMissing || !field.value.trim());
    preview.value = missing ? '' : buildPrompt(fields);
    copy.disabled = Boolean(missing);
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
