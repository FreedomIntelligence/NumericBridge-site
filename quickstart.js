(() => {
  'use strict';

  const get = id => document.getElementById(id);
  const form = get('qs-form');
  const otherWorkload = get('other-workload');
  const diffusionWorkload = get('diffusion-workload');
  const diffusionTrainWorkload = get('diffusion-train-workload');
  const workloadName = get('workload-name');
  const onePlatform = get('one-platform');
  const twoPlatforms = get('two-platforms');
  const platformB = get('platform-b');
  const modelSource = get('model-source');
  const limits = get('limits');
  const customReq = get('custom-requirements');
  const grantRoutineSetup = get('grant-routine-setup');
  const grantBackgroundRun = get('grant-background-run');
  const pluginAscendBridge = get('plugin-ascendbridge');
  const pluginTrainBridge = get('plugin-trainbridge');
  const pluginCannbot = get('plugin-cannbot');
  const pluginLightPip = get('plugin-light-pip');
  const grantCommunitySubmit = get('grant-community-submit');
  const creditBlock = get('contributor-credit-block');
  const contributorHandle = get('contributor-handle');
  const advToggle = get('qs-adv-toggle');
  const advBody = get('qs-adv-body');
  const advSummary = get('qs-adv-summary');
  const progressPill = get('qs-progress');
  const checklist = get('qs-checklist');
  const frameState = get('qs-frame-state');
  const metaBar = get('qs-meta-bar');
  const resetBtn = get('qs-reset');
  const preview = get('prompt');
  const copy = get('qs-copy');
  const status = get('qs-status');
  const translations = Array.from(document.querySelectorAll('[data-en]'), element => ({element, zh: element.textContent}));
  const placeholders = Array.from(document.querySelectorAll('[data-en-placeholder]'), element => ({element, zh: element.placeholder}));
  let revision = 0;
  let copyTimer = null;
  const text = (zh, en) => document.documentElement.lang === 'en' ? en : zh;
  const escapeHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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

    const profileNote = diffusionTrainWorkload?.checked
      ? text('在原始工作负载上按固定验收档位 nb-diffusion-train-v1（冻结同一训练批次、时间步 t 与共享噪声 ε，禁用 dropout 与打乱，比对前向 diffusion-step、objective loss、gradients/postclip-gradients 与单步 updates）复验。若验收未通过，在授权范围内继续诊断、修复并复验；非原版执行（patched 或 operator_policy）须保留原版基线数据。',
        'Verify the original workload against the fixed nb-diffusion-train-v1 acceptance criterion (frozen shared training batch, timestep t, and noise epsilon, dropout/shuffling disabled, comparing forward diffusion-step, objective loss, gradients/postclip-gradients, and single-step updates). If acceptance fails, continue within your grant to diagnose, repair, and re-verify; keep stock baseline measurements whenever reporting patched or operator_policy results.')
      : diffusionWorkload.checked
        ? text('在原始工作负载上按固定验收档位 nb-diffusion-v1（冻结共享初始噪声，比对 DiT 单步输出 diffusion-step、终态 latent 及像素/帧 SSIM/PSNR）复验。若验收未通过，在授权范围内继续诊断、修复并复验；非原版执行（patched 或 operator_policy）须保留原版基线数据。',
          'Verify the original workload against the fixed nb-diffusion-v1 acceptance criterion (frozen shared initial noise, DiT single-step diffusion-step, final diffusion-latent, and pixel/frame SSIM/PSNR). If acceptance fails, continue within your grant to diagnose, repair, and re-verify; keep stock baseline measurements whenever reporting patched or operator_policy results.')
        : text('在原始工作负载上按固定的验收标准（nb-default-v1）复验。若验收未通过，在授权范围内继续诊断、修复并复验；非原版执行（patched 或 operator_policy）须保留原版基线数据。',
          'Verify the original workload against the fixed acceptance criterion (nb-default-v1). If acceptance fails, continue within your grant to diagnose, repair, and re-verify; keep stock baseline measurements whenever reporting patched or operator_policy results.');

    const routineAllowed = grantRoutineSetup ? grantRoutineSetup.checked : true;
    const backgroundAllowed = grantBackgroundRun ? grantBackgroundRun.checked : true;
    const optedPlugins = [];
    if (pluginAscendBridge?.checked) optedPlugins.push('ascendbridge');
    if (pluginTrainBridge?.checked) optedPlugins.push('trainbridge');
    if (pluginCannbot?.checked) optedPlugins.push('cannbot');
    if (pluginLightPip?.checked) optedPlugins.push('msprobe/flaggems(pip-no-deps)');

    const submitAllowed = grantCommunitySubmit ? grantCommunitySubmit.checked : true;
    const rawCredit = contributorHandle ? contributorHandle.value.trim() : '';
    const safeCredit = sanitizeBoundary(rawCredit);
    const creditMode = !safeCredit ? 'anonymous' : (/^@[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(safeCredit) ? 'github' : 'nickname');

    const authLines = [
      text(
        `运行权限：routine-setup=${routineAllowed ? 'allow' : 'deny'}；background-run=${backgroundAllowed ? 'allow' : 'deny'}`,
        `Execution permissions: routine-setup=${routineAllowed ? 'allow' : 'deny'}; background-run=${backgroundAllowed ? 'allow' : 'deny'}`,
      ),
      text(
        `提效插件：默认启用内置摘要（tools/summarize_log.py、tools/summarize_profile.py）及环境已预装零开销工具（先运行 tools/discover_plugins.py 探测）；按需授权插件=${optedPlugins.length ? optedPlugins.join(', ') : 'none（仅用默认路径与已预装轻量工具，不克隆或安装外部插件）'}。由 Agent 自主选择是否调用，单次失败即回退默认方案，且所有产出须经 NumericBridge 独立复验。`,
        `Efficiency plugins: built-in summarizers (tools/summarize_log.py, tools/summarize_profile.py) and preinstalled zero-overhead tools are active by default (probe with tools/discover_plugins.py); opt-in plugins=${optedPlugins.length ? optedPlugins.join(', ') : 'none (use default path and preinstalled lightweight tools only; do not clone or install external plugins)'}. Agent chooses autonomously, falls back to the default path after 1 plugin/install failure, and verifies all outputs independently via NumericBridge.`,
      ),
    ];

    if (submitAllowed) {
      const creditText = creditMode === 'anonymous'
        ? text('匿名（anonymous）', 'anonymous')
        : text(`${safeCredit}（attribution_mode=${creditMode}；社区转提上游 PR 时将在尾注带上该贡献者署名）`,
          `${safeCredit} (attribution_mode=${creditMode}; credited by maintainers when filing upstream PRs)`);
      authLines.push(
        text(
          `社区投稿授权：auto_submit_sanitized（用户已在启动时端到端授权：任务达标且通过 anonymize_scan.py 隐私扫描确认无未脱敏敏感信息后，直接提交脱敏案例与 patch_candidate 至 NumericBridge 社区收件箱，无需停下来二次询问确认；仍严禁直接向上游仓库开 PR）。投稿人署名：${creditText}`,
          `Community submission: auto_submit_sanitized (upfront end-to-end authorization granted; once local work is complete and anonymize_scan.py passes with zero unredacted secrets, submit the sanitized case and patch_candidate directly to NumericBridge intake without pausing for a second confirmation; never open upstream PRs directly). Contributor attribution: ${creditText}`,
        ),
      );
    } else {
      authLines.push(
        text(
          '社区投稿授权：local_only（仅本地交付结果、复现配置与证据路径，不准备也不提交社区投稿稿）。',
          'Community submission: local_only (deliver results, reproducible configuration, and evidence paths locally only; do not prepare or submit a community contribution).',
        ),
      );
    }

    const execLines = [
      text('通过所填的访问方式核对硬件型号，在已授权的账号、队列和设备配额内执行。优先用 tools/bootstrap_case.py 一键建案并查标准采集方案（tools/recipe_lookup.py），开跑前用 tools/check_env_parity.py 核对双端库版本并用 --jobs 2 并行采集，长日志与性能 Trace 通过 tools/summarize_log.py 和 tools/summarize_profile.py 落盘摘要；若缺少运行条件，给出本地可行的步骤，并说明还需要什么。',
        'Confirm the device models using the access details above, then work within the authorized accounts, queues and device quotas. Prefer tools/bootstrap_case.py to initialize the case and look up standard recipes (tools/recipe_lookup.py), verify cross-side library parity with tools/check_env_parity.py before capture, run independent sides concurrently (--jobs 2), and condense verbose logs/traces with tools/summarize_log.py and tools/summarize_profile.py; if a prerequisite is missing, give the steps that can run locally and explain what else is needed.'),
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

    const communityDeliveryLine = submitAllowed
      ? text('确认属于上游库缺陷时，按 NumericBridge 统一 PR 格式记录贡献决策（contribution-decisions.json）并附带社区 PR 稿（patch_candidate，仅指向官方上游主仓与真实维护分支，不指向 NumericBridge 自有仓或个人 fork）；任务达标并通过 anonymize_scan.py 隐私扫描后，按上方预先授权直接提交脱敏稿至 NumericBridge 社区收件箱（带上已填署名），不直接向上游仓库开 PR。',
        'For confirmed upstream library defects, record contribution-decisions.json and attach a patch_candidate PR draft following the unified NumericBridge PR format (targeting only the official upstream repository and a real maintained branch, never FreedomIntelligence/NumericBridge or a personal fork); once complete and anonymize_scan.py passes cleanly, submit the sanitized package directly to NumericBridge intake under the upfront authorization above (with the configured attribution) and never open upstream PRs directly.')
      : text('确认属于上游库缺陷时，在本地记录 contribution-decisions.json 与最小修复补丁即可，按上方 local_only 授权不向社区或上游仓库提交。',
        'For confirmed upstream library defects, record contribution-decisions.json and the minimal patch locally only; per the local_only preference above, do not submit to community intake or upstream repositories.');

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
      '<authorizations>',
      ...authLines,
      '</authorizations>',
      '<execution_rules>',
      ...execLines,
      '</execution_rules>',
      '<acceptance_and_delivery>',
      profileNote,
      communityDeliveryLine,
      text('在本地交付结果、复现配置和证据路径。如果中途暂停，保存检查点，说明阻塞原因和下一步。',
        'Deliver the results, reproducible configuration and evidence paths locally. If paused, save a checkpoint with the blocker and next action.'),
      '</acceptance_and_delivery>',
      '</numericbridge_request>',
    ];
    return lines.join('\n');
  }

  function updateSummaryUI(fields, missing) {
    const routineAllowed = grantRoutineSetup ? grantRoutineSetup.checked : true;
    const backgroundAllowed = grantBackgroundRun ? grantBackgroundRun.checked : true;
    const optedPlugins = [];
    if (pluginAscendBridge?.checked) optedPlugins.push('AscendBridge');
    if (pluginTrainBridge?.checked) optedPlugins.push('TrainBridge');
    if (pluginCannbot?.checked) optedPlugins.push('CANNBot');
    if (pluginLightPip?.checked) optedPlugins.push('msProbe/FlagGems');

    if (advSummary) {
      const pills = [
        `<span class="pill">${escapeHtml(text('环境准备', 'Setup'))} ${routineAllowed ? '✓' : '✕'}</span>`,
        `<span class="pill">${escapeHtml(text('后台运行', 'Background'))} ${backgroundAllowed ? '✓' : '✕'}</span>`,
        optedPlugins.length
          ? `<span class="pill is-accent">${escapeHtml(text(`已选 ${optedPlugins.length} 个扩展插件`, `${optedPlugins.length} opt-in plugin(s)`))}</span>`
          : `<span class="pill">${escapeHtml(text('仅零开销默认插件', 'Zero-overhead defaults'))}</span>`,
      ];
      advSummary.innerHTML = pills.join('');
    }

    const groups = new Map();
    for (const field of fields) {
      const key = field.type === 'radio' ? field.name : field.id;
      const prev = groups.get(key);
      const ok = field.type === 'radio' ? ((prev && prev.ok) || field.checked) : Boolean(!field.validity.valueMissing && field.value.trim());
      if (!prev) {
        groups.set(key, {key, field, ok, label: fieldName(field)});
      } else {
        prev.ok = ok;
      }
    }
    const items = Array.from(groups.values());
    const total = items.length;
    const done = items.filter(item => item.ok).length;
    const ready = total > 0 && done === total;

    if (progressPill) {
      progressPill.textContent = ready
        ? text(`${done} / ${total} 就绪`, `${done} / ${total} Ready`)
        : `${done} / ${total}`;
      if (progressPill.classList) progressPill.classList.toggle('is-ready', ready);
    }

    if (frameState) {
      frameState.textContent = ready
        ? text('已就绪 · 可复制', 'Ready to copy')
        : text(`待填齐 ${total - done} 项必填`, `${total - done} required left`);
      if (frameState.classList) frameState.classList.toggle('is-ready', ready);
    }

    if (checklist) {
      checklist.hidden = ready;
      if (ready) {
        checklist.innerHTML = '';
      } else {
        const nextKey = missing ? (missing.type === 'radio' ? missing.name : missing.id) : '';
        checklist.innerHTML = items.map(item => {
          const cls = item.ok ? 'check-chip is-done' : (item.key === nextKey ? 'check-chip is-next' : 'check-chip');
          const mark = item.ok ? '✓' : '○';
          return `<button type="button" class="${cls}" data-focus-key="${escapeHtml(item.key)}"><span class="chip-mark">${mark}</span><span>${escapeHtml(item.label)}</span></button>`;
        }).join('');
      }
    }

    if (metaBar) {
      if (missing) {
        metaBar.innerHTML = '';
        return;
      }
      const profileId = diffusionTrainWorkload?.checked
        ? 'nb-diffusion-train-v1'
        : diffusionWorkload.checked
          ? 'nb-diffusion-v1'
          : 'nb-default-v1';
      const submitAllowed = grantCommunitySubmit ? grantCommunitySubmit.checked : true;
      const handle = contributorHandle ? contributorHandle.value.trim() : '';
      const submitBadge = submitAllowed
        ? text(`自动脱敏投稿 · ${handle || '匿名'}`, `Auto-submit · ${handle || 'anonymous'}`)
        : text('仅本地交付', 'Local only');
      const charCount = preview.value.length;
      metaBar.innerHTML = [
        `<span class="pill is-accent">${escapeHtml(profileId)}</span>`,
        `<span class="pill">${escapeHtml(submitBadge)}</span>`,
        `<span class="pill">${escapeHtml(text(`${charCount} 字符`, `${charCount} chars`))}</span>`,
      ].join('');
    }
  }

  function refreshPrompt() {
    revision++;
    get('workload-name-field').hidden = !otherWorkload.checked;
    workloadName.disabled = !otherWorkload.checked;
    platformB.hidden = !twoPlatforms.checked;
    platformB.disabled = !twoPlatforms.checked;
    if (creditBlock && grantCommunitySubmit) {
      creditBlock.hidden = !grantCommunitySubmit.checked;
      if (contributorHandle) contributorHandle.disabled = !grantCommunitySubmit.checked;
    }
    get('platform-a-title').textContent = twoPlatforms.checked
      ? text('算力平台 A', 'Compute platform A') : text('算力平台', 'Compute platform');
    const fields = Array.from(form.querySelectorAll('[required]:enabled'));
    const missing = fields.find(field => field.validity.valueMissing || !field.value.trim());
    preview.value = missing ? '' : buildPrompt(fields);
    copy.disabled = Boolean(missing);
    const nextField = missing ? fieldName(missing) : '';
    const message = missing ? text('请填写「' + nextField + '」。', 'Complete “' + nextField + '”.') : '';
    if (status.textContent !== message) status.textContent = message;
    if (status.classList) status.classList.remove('is-ok');
    if (copyTimer) {
      clearTimeout(copyTimer);
      copyTimer = null;
    }
    if (copy.classList) copy.classList.remove('is-copied');
    updateSummaryUI(fields, missing);
  }

  function renderLanguage() {
    document.title = text('快速开始', 'Quick Start') + ' · NumericBridge';
    for (const {element, zh} of translations) element.textContent = text(zh, element.dataset.en);
    for (const {element, zh} of placeholders) element.placeholder = text(zh, element.dataset.enPlaceholder);
    refreshPrompt();
  }

  if (checklist) {
    checklist.addEventListener('click', event => {
      const btn = event.target?.closest?.('[data-focus-key]');
      if (!btn) return;
      const key = btn.dataset.focusKey;
      const target = get(key) || form.querySelector(`[name="${key}"]`);
      if (target && typeof target.focus === 'function') target.focus();
    });
  }
  if (advToggle && advBody) {
    advToggle.addEventListener('click', () => {
      const open = advToggle.getAttribute('aria-expanded') === 'true';
      advToggle.setAttribute('aria-expanded', open ? 'false' : 'true');
      advBody.hidden = open;
    });
  }
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      if (typeof form.reset === 'function') form.reset();
      if (advToggle && advBody) {
        advToggle.setAttribute('aria-expanded', 'false');
        advBody.hidden = true;
      }
      refreshPrompt();
    });
  }

  form.addEventListener('submit', event => event.preventDefault());
  form.addEventListener('input', refreshPrompt);
  form.addEventListener('change', refreshPrompt);
  document.addEventListener('nb-language-change', renderLanguage);
  copy.addEventListener('click', async () => {
    refreshPrompt();
    if (copy.disabled) return;
    const attempt = revision;
    try {
      await navigator.clipboard.writeText(preview.value);
      if (attempt === revision) {
        status.textContent = text('已复制提示词', 'Prompt copied');
        if (status.classList) status.classList.add('is-ok');
        if (copy.classList) {
          copy.classList.add('is-copied');
          if (copyTimer) clearTimeout(copyTimer);
          copyTimer = setTimeout(() => copy.classList.remove('is-copied'), 1800);
        }
      }
    } catch {
      if (attempt !== revision) return;
      preview.focus();
      preview.select();
      status.textContent = text('已选中提示词，请使用系统复制操作。', 'Prompt selected. Use your device’s Copy action.');
    }
  });
  renderLanguage();
})();
