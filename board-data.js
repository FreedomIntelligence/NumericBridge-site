/* Derive the board dataset from the site's own published records.
 *
 * Note on word boundaries: Python's `\b` is Unicode-aware, so `\bloss\b` does
 * not match inside "loss值". JavaScript's `\w` is ASCII-only and would match
 * there, silently reclassifying rows — hence the explicit lookarounds below.
 */
(function (global) {
  "use strict";

  var NB = "[^\\p{L}\\p{N}_]"; // Unicode-aware non-word, standing in for \b
  function rx(source) { return new RegExp(source, "u"); }

  var PLATFORMS = [
    [rx("ascend\\s*910c|ascend910_9382|ascend910c|\\b910_9382\\b|\\b910c\\b|^\\s*(?:ascend\\s+npu(?:\\s*\\(device sku not recorded in this lane\\))?|ascend910 as reported by retained native npu-smi; one logical device 0)\\s*$"), "Ascend 910C", "npu"],
    [rx("ascend\\s*910b"), "Ascend 910B", "npu"],
    [rx("ascend|npu"), "Ascend NPU", "npu"],
    [rx("h200|h20z"), "NVIDIA H200", "gpu"],
    [rx("h800"), "NVIDIA H800", "gpu"],
    [rx("h100"), "NVIDIA H100", "gpu"],
    [rx("(?<![a-z0-9_])a100(?![a-z0-9_])"), "NVIDIA A100", "gpu"],
    [rx("(?<![a-z0-9_])a800(?![a-z0-9_])"), "NVIDIA A800", "gpu"],
    [rx("5090"), "RTX 5090", "gpu"],
    [rx("5060"), "RTX 5060", "gpu"],
    [rx("4090"), "RTX 4090", "gpu"],
    [rx("(?<![a-z0-9_])b(?:200|20z)(?![a-z0-9_])"), "NVIDIA B200", "gpu"],
    [rx("nvidia|cuda|geforce"), "NVIDIA GPU", "gpu"],
    [rx("cpu|aarch64|x86_64|macos|wsl|xeon"), "CPU", "cpu"],
  ];
  function sanitizeDisplay(text) {
    if (typeof text !== "string") return "";
    return text.replace(/\bNVIDIA\s+H20Z\b/gi, "NVIDIA H200").replace(/\bH20Z\b/gi, "NVIDIA H200");
  }
  function platformOf(text) {
    var low = (text || "").toLowerCase();
    for (var i = 0; i < PLATFORMS.length; i++)
      if (PLATFORMS[i][0].test(low)) return [PLATFORMS[i][1], PLATFORMS[i][2]];
    return [((text || "未记录").trim().slice(0, 26) || "未记录"), "other"];
  }
  // Discovery groups device SKUs, never allocation sizes, UUIDs or TP/EP.
  // Preserve all explicit accelerator SKUs in a cross-platform record.
  function hardwarePlatforms(text) {
    var low=String(text || "").toLowerCase();
    var names=PLATFORMS.filter(function (entry) { return entry[0].test(low); })
      .map(function (entry) { return entry[1]; });
    if (names.indexOf("Ascend 910C")>=0 || names.indexOf("Ascend 910B")>=0)
      names=names.filter(function (name) { return name!=="Ascend NPU"; });
    if (names.some(function (name) { return name!=="NVIDIA GPU" && /^(NVIDIA |RTX )/.test(name); }))
      names=names.filter(function (name) { return name!=="NVIDIA GPU"; });
    // CPU offload in an accelerator environment is not a CPU platform result.
    if (names.some(function (name) { return name!=="CPU"; }))
      names=names.filter(function (name) { return name!=="CPU"; });
    return names.length ? names : [String(text || "未记录").trim() || "未记录"];
  }
  function displayHardware(text) {
    var raw = String(text || "").trim();
    if (!raw) return "";
    var countMatch = raw.match(/^\s*(\d+)\s*(?:×|x(?=\s)|张|块|卡)\s*/i);
    var names = hardwarePlatforms(raw);
    if (!names.length) return raw;
    if (names.length === 1 && names[0] !== raw) {
      if (countMatch && Number(countMatch[1]) > 1 && names[0] !== "CPU") {
        return countMatch[1] + " × " + names[0];
      }
      return names[0];
    }
    if (names.length > 1) return names.join(" / ");
    return raw;
  }

  // What quantity the comparison is about.
  var SUBJECTS = [
    ["distribution", rx("词表|分布|distribution|logits|probability mass|top-?k"), "词表分布"],
    ["score", rx("目标分数|target score|nll|logprob|目标 logprob|score"), "目标分数"],
    ["gradient", rx("梯度|gradient|grad(?![\\p{L}\\p{N}_])"), "梯度"],
    ["update", rx("存储更新|参数更新|optimizer|adamw|sgd|更新|update"), "参数/优化器更新"],
    ["checkpoint", rx("checkpoint|检查点|恢复|resume|restore"), "Checkpoint 往返"],
    ["tensor", rx("观测张量|activation|tensor|张量|hidden"), "张量/激活"],
    ["loss", rx("(?<=^|" + NB + ")loss(?![\\p{L}\\p{N}_])|损失"), "Loss"],
  ];
  // What single difference the comparison isolates.
  var AXES = [
    ["precision", rx("fp32|bf16|fp16|精度|dtype"), "跨精度"],
    // KV partitioning is an execution difference, but "Native final KV: …" used to
    // reach the reference axis first on the word "native", filing the two largest
    // readings in the corpus under the wrong axis. Match the partitioning first.
    ["exec_mode", rx("分块|chunk\\d|chunk[0-9-]|chunked|partition|paged|prefill|连续训练|恢复|resume|continuous|modes?(?![\\p{L}\\p{N}_])|hooks|observer|on/?off|开关"), "跨执行模式"],
    ["reference", rx("独立|参考|reference|原生|native"), "原生 ↔ 独立参考"],
    ["skills", rx("skills"), "Skills 开关"],
  ];
  function match(table, text) {
    var low = (text || "").toLowerCase();
    for (var i = 0; i < table.length; i++)
      if (table[i][1].test(low)) return [table[i][0], table[i][2]];
    return [null, null];
  }

  function unitFamily(unit) {
    var u = String(unit || "").trim().toLowerCase();
    if (u === "nat" || u === "nats" || u === "nat/token" || u === "nats/token" || u === "nats per token") return "nat";
    if (u === "ratio" || u === "cosine" || u === "fraction" || u === "dimensionless" || u === "无量纲" || u === "1") return "dimensionless";
    return u;
  }

  var METRICS = [
    ["max_abs", rx("最大绝对误差|max(imum)? absolute (error|difference)"), "最大绝对误差", "lower"],
    ["rmse", rx("^rmse|均方根"), "RMSE", "lower"],
    ["l2", rx("^l2 误差|^l2 error|l2 范数误差"), "L2 误差", "lower"],
    ["cosine", rx("余弦相似度|cosine similarity"), "余弦相似度", "higher"],
    ["nll_abs", rx("nll (绝对差|absolute difference)|目标 nll"), "NLL 绝对差", "lower"],
    ["logprob_mae", rx("logprob mae|logprob 平均绝对|target logprob"), "logprob MAE", "lower"],
    // "Top-1" is a prefix of "Top-100", so require no following digit. Only the
    // fraction form is kept: the raw "agreements / positions" count is a
    // different quantity and must not share a column with a ratio.
    ["top1", rx("top-?1(?![0-9]).*(agreement fraction|一致率|一致比例)"), "Top-1 一致率", "higher"],
  ];
  function metricKey(label, unit, id, value) {
    var low = (label || "").toLowerCase();
    var text = (low + " " + String(id || "").toLowerCase()).trim();
    var uFam = unitFamily(unit);
    for (var i = 0; i < METRICS.length; i++) {
      if (!METRICS[i][1].test(low)) continue;
      var k = METRICS[i][0];
      if (k === "max_abs" && /advantage/.test(text)) continue;
      if (k === "logprob_mae" && /p99|max[-_ ]?abs|\bmax\b|rel/.test(low) && !/mae|平均绝对/.test(low)) continue;
      return [k, METRICS[i][2], METRICS[i][3]];
    }
    var hasVal = isNum(value);
    if (/logprob[-_ ]mae|mae[-_ ]logprob/.test(text) && (!unit || uFam === "nat") && (!hasVal || value >= 0))
      return ["logprob_mae", "logprob MAE", "lower"];
    if (/(?:^|[-_ ])cosine(?:$|[-_ ])/.test(text) && !/rmse|mae|diff|err/.test(text)
        && (!unit || uFam === "dimensionless") && (!hasVal || (value >= -1 && value <= 1)))
      return ["cosine", "余弦相似度", "higher"];
    if (/top[-_ ]?(?:1(?![0-9])|one)[-_ ]agreement(?:[-_ ]fraction)?/.test(text)
        && (!unit || uFam === "dimensionless") && (!hasVal || (value >= 0 && value <= 1)))
      return ["top1", "Top-1 一致率", "higher"];
    if (/nll[-_ ]abs(?:olute)?(?:[-_ ](?:error|difference))?/.test(text) && !/rel|ratio|fraction/.test(text)
        && (!unit || uFam === "nat") && (!hasVal || value >= 0))
      return ["nll_abs", "NLL 绝对差", "lower"];
    if (/(?:^|[-_ ])max[-_ ]abs(?:olute)?(?:[-_ ](?:error|difference))?(?:$|[-_ ])/.test(text)
        && !/rel|ratio|percent|norm|advantage|p99|logprob/.test(text)
        && uFam !== "dimensionless" && !/^(?:count|positions?|tokens?|ms|runs?)$/.test(uFam)
        && (!hasVal || value >= 0))
      return ["max_abs", "最大绝对误差", "lower"];
    if (/(?:^|[-_ ])rmse(?:$|[-_ ])/.test(text) && !/rel|ratio|percent|norm|p99|max|min|latency/.test(text)
        && uFam !== "dimensionless" && (!hasVal || value >= 0))
      return ["rmse", "RMSE", "lower"];
    return [null, null, null];
  }
  var SUBJECT_KEY_BY_NAME = {
    "词表分布": "distribution", "目标分数": "score", "梯度": "gradient",
    "参数/优化器更新": "update", "Checkpoint 往返": "checkpoint", "张量/激活": "tensor", "Loss": "loss",
  };
  function metricSubject(m, fallback) {
    if (fallback === "Checkpoint 往返") return fallback;
    var low = ((m.label || "") + " " + (m.id || "")).toLowerCase();
    if (/logprob|\bnll\b/.test(low)) return "目标分数";
    if (/grad|梯度/.test(low)) return "梯度";
    if (/update|更新|optim|adamw|sgd|bias|merge/.test(low)) return "参数/优化器更新";
    if (/logit|top[-_ ]?(?:1(?![0-9])|one)|词表/.test(low)) return "词表分布";
    if (/hidden|activ|张量/.test(low)) return "张量/激活";
    return fallback && fallback !== "未分类" ? fallback : null;
  }

  var FRAMEWORKS = ["vLLM", "SGLang", "Diffusers", "LMDeploy", "TRL", "PEFT", "verl",
                    "NeMo RL", "AReaL", "ROLL", "ms-swift", "LlamaFactory", "Axolotl",
                    "OpenRLHF", "slime", "Megatron-Bridge", "Megatron-LM", "Megatron",
                    "MindSpeed", "FlashInfer", "TransformerEngine",
                    "Transformers", "Accelerate", "PyTorch"];
  function frameworksOf(sides) {
    var found = [];
    sides.forEach(function (side) {
      (side.libraries || []).forEach(function (lib) {
        FRAMEWORKS.forEach(function (fw) {
          if (fw.toLowerCase() === String(lib.name == null ? "" : lib.name).toLowerCase()
              && found.indexOf(fw) < 0) found.push(fw);
        });
      });
    });
    // PyTorch/Transformers are near-universal; name them only when nothing sharper exists.
    var sharp = found.filter(function (f) {
      return f !== "PyTorch" && f !== "Transformers" && f !== "Accelerate";
    });
    return sharp.length ? sharp : found.slice(0, 1);
  }

  function isPlainObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }
  /* Nested settings as ordered groups, so the UI never prints an object dump. */
  function flattenSettings(settings, limit) {
    limit = limit || 30;
    // A settings value can be an object (a file manifest entry, say). Naming it
    // by its identifying field keeps the panel readable; dumping every key —
    // or letting String() produce "[object Object]" — does not.
    function scalar(value) {
      if (value === null || value === undefined) return "null";
      if (Array.isArray(value)) return value.map(scalar).join(", ");
      if (isPlainObject(value)) {
        var keys = Object.keys(value);
        var id = ["name", "path", "file", "id", "label"].filter(function (k) {
          return typeof value[k] === "string";
        })[0];
        if (id) return String(value[id]);
        return keys.slice(0, 3).map(function (k) {
          var v = value[k];
          return k + "=" + (isPlainObject(v) || Array.isArray(v) ? "…" : String(v));
        }).join(" ");
      }
      return String(value);
    }
    function render(value) {
      if (Array.isArray(value)) {
        if (value.length > 8)
          return "[" + value.length + " 项] " + value.slice(0, 6).map(scalar).join(", ") + " …";
        return value.map(scalar).join(", ");
      }
      return scalar(value);
    }
    var groups = [];
    function walk(mapping, path) {
      var fields = [];
      Object.keys(mapping).forEach(function (key) {
        var value = mapping[key];
        if (isPlainObject(value) && Object.keys(value).length) walk(value, path.concat([key]));
        else fields.push([key, render(value)]);
      });
      if (fields.length) groups.push({ group: path.join(" · "), fields: fields.slice(0, limit) });
    }
    walk(settings, []);
    // Python sorts on (group != "", group): the unnamed root group comes first.
    groups.sort(function (a, b) {
      var ka = a.group !== "" ? 1 : 0, kb = b.group !== "" ? 1 : 0;
      if (ka !== kb) return ka - kb;
      return a.group < b.group ? -1 : a.group > b.group ? 1 : 0;
    });
    return groups.slice(0, 10);
  }

  /* Counter.most_common(): count desc, first-seen order preserved on ties. */
  function mostCommon(items) {
    var counts = new Map();
    items.forEach(function (x) { counts.set(x, (counts.get(x) || 0) + 1); });
    return Array.from(counts.entries()).sort(function (a, b) { return b[1] - a[1]; });
  }
  function median(values) {
    var s = values.slice().sort(function (a, b) { return a - b; }), n = s.length;
    if (!n) return null;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  }
  function mean(values) {
    return values.reduce(function (sum, value) { return sum + value; }, 0) / values.length;
  }
  var isNum = function (v) { return typeof v === "number" && isFinite(v); };

  // Repair pairs have stricter units and statistic requirements than discovery
  // rows. A known subject with a null key is still useful for browsing.
  var REPAIR_STATS = [
    ["max_abs", /最大绝对(?:误差|差异?)|\bmax(?:imum)? absolute (?:error|difference)\b/],
    ["rmse", /\brmse\b|均方根(?:误差|差异)/],
    ["l2", /\bl2 (?:error|difference)\b|l2\s*(?:范数)?误差/],
    ["cosine", /余弦相似度|\bcosine similarity\b/],
    ["nll_abs", /\bnll\s*(?:绝对差异?|absolute difference\b)/],
    ["logprob_mae", /平均绝对(?:误差|差异)|mean absolute (?:error|difference)\b|\bmae\b/],
    ["top1", /top-?1(?!\d)\s*(?:agreement fraction\b|一致率|一致比例)/],
  ];
  // A maximum of RMSEs, a percentile, or a relative/count metric has its
  // own estimand even when the label also contains a familiar statistic.
  var OTHER_STAT = /\b(?:max(?:imum)?|min(?:imum)?|mean|median|percentile|p\d+|relative|worst|rmse|mae|count|overflows?|ratio|rate|latency|switch|flag|norms?)\b|最大|最小|平均|分位|中位|相对误差|相对差|数量|溢出|延迟|开关|范数/;
  var REPAIR_UNITS = {
    "目标分数": ["nat/token", "nat"], "梯度": ["梯度值", "absolute"],
    "参数/优化器更新": ["参数值", "absolute"], "词表分布": ["logit", "absolute"], "张量/激活": ["张量值"],
  };
  function repairMeasure(m) {
    var label = String(m.label || "").toLowerCase(), unit = m.unit;
    var score = /\bnll\b|logprob/.test(label);
    var top1 = /top-?1(?!\d)/.test(label);
    var subject = null;
    if (score) subject = "目标分数";
    else if (/梯度|\bgradients?\b/.test(label)) subject = "梯度";
    else if (/更新|\bupdates?\b/.test(label)) subject = "参数/优化器更新";
    else if (/\blogits?\b/.test(label) || top1) subject = "词表分布";
    else if (unit === "张量值") subject = "张量/激活";
    var match = REPAIR_STATS.find(function (stat) { return stat[1].test(label); });
    var key = null;
    if (match) {
      var rest = label.replace(match[1], "");
      if (!OTHER_STAT.test(rest) && !REPAIR_STATS.some(function (stat) { return stat[1].test(rest); })) key = match[0];
    }
    var dimensionless = ["无量纲", "dimensionless", "1"].includes(unit);
    var compatible;
    if (key === "cosine") compatible = subject && (dimensionless || unit === "cosine");
    else if (key === "top1") compatible = subject === "词表分布" && (dimensionless || unit === "fraction");
    else if (key === "nll_abs") compatible = score && unit === "nat/token";
    else if (key === "logprob_mae") compatible = /logprob/.test(label) && REPAIR_UNITS["目标分数"].includes(unit);
    else compatible = subject && REPAIR_UNITS[subject].includes(unit);
    var lo = key === "cosine" ? -1 : 0, hi = key === "cosine" || key === "top1" ? 1 : Infinity;
    if (!compatible || m.before < lo || m.after < lo || m.before > hi || m.after > hi) key = null;
    return { subject: subject, key: key };
  }

  function canonicalPlatforms(text) {
    return hardwarePlatforms(text).filter(function (name) {
      return PLATFORMS.some(function (entry) { return entry[1] === name; });
    });
  }
  function numericPairs(repair) {
    var metrics = repair.validation?.metrics;
    return Array.isArray(metrics) ? metrics.filter(function (m) { return m && isNum(m.before) && isNum(m.after); }) : [];
  }
  function repairHardware(repair) {
    var hardware = String(repair.environment?.hardware || "");
    var sides = hardware.split(/↔|⇔|<->|\s+(?:vs\.?|versus)\s+/i).map(canonicalPlatforms);
    var platforms = new Set(sides.flat());
    // A declared environment can describe only the first device in a rerun.
    // Explicit SKUs in the validation scope and readings identify its peers.
    [repair.validation?.scope].concat(numericPairs(repair).map(function (m) { return m.label; })).forEach(function (text) {
      canonicalPlatforms(text).forEach(function (name) {
        if (/^(?:Ascend 910|NVIDIA [HB]\d|RTX \d)/.test(name)) platforms.add(name);
      });
    });
    return { names: Array.from(platforms), single: platforms.size === 1 && sides.every(function (side) { return side.length === 1; }) };
  }

  function addToSet(map, id, value) {
    if (!map.has(id)) map.set(id, new Set());
    map.get(id).add(value);
  }
  function repairAttribution(records, relations) {
    var entities = new Map((relations.entities || []).map(function (e) { return [e.kind + ":" + e.id, e]; }));
    var cases = new Map(), documents = new Map(), addresses = new Map(), verifies = new Map();
    (relations.links || []).forEach(function (link) {
      var from = link.from, to = link.to;
      if (!from || !to) return;
      if (link.relation === "includes" && from.kind === "case" && to.kind === "repair") addToSet(cases, to.id, from.id);
      if (link.relation === "documents" && from.kind === "issue" && to.kind === "repair") addToSet(documents, from.id, to.id);
      if (link.relation === "addresses" && from.kind === "candidate" && to.kind === "issue") addToSet(addresses, from.id, to.id);
      if (link.relation === "verifies" && from.kind === "verification" && to.kind === "candidate") addToSet(verifies, from.id, to.id);
    });
    var verified = new Map();
    verifies.forEach(function (candidateIds, verificationId) {
      var details = entities.get("verification:" + verificationId)?.details;
      if (!details || !["scoped-checks-passed", "partial"].includes(details.outcome)) return;
      var candidates = Array.from(candidateIds, function (id) { return entities.get("candidate:" + id); });
      var accepted = candidates.filter(function (c) {
        return c?.details && !["not-selected", "selected-for-further-study"].includes(c.details.decision);
      });
      var sources = details.sources || [];
      var direct = sources.filter(function (s) { return s.kind === "repair"; });
      if (direct.length) {
        direct.forEach(function (s) {
          if (!["/validation/metrics", "/validation/acceptance"].includes(s.pointer)) return;
          // A mixed-candidate check needs a direct candidate-to-repair source
          // to assign its reading. Historical scoped follow-ups can point
          // directly to a different repair than the original patch.
          var ownCandidate = accepted.some(function (c) {
            return (c.details.sources || []).some(function (p) { return p.kind === "repair" && p.id === s.id && p.pointer === "/repair"; });
          });
          if (accepted.length === candidates.length || ownCandidate) addToSet(verified, s.id, verificationId);
        });
        return;
      }
      // File-backed publications tie a passed verification to a candidate's
      // measured branch and to the repair documented by its issue. Several
      // candidates, including rejected alternatives, can share one artifact.
      if (details.outcome !== "scoped-checks-passed") return;
      accepted.forEach(function (candidate) {
        var files = new Set(sources.filter(function (s) {
          return s.file && /^\/.+/.test(s.pointer || "") && !/\/acceptance(?:\/|$)/.test(s.pointer) && (candidate.details.sources || []).some(function (p) {
            return p.file === s.file && p.pointer === s.pointer && p.sha256 === s.sha256;
          });
        }).map(function (s) { return s.file; }));
        if (!files.size) return;
        var ownRepairs = (candidate.details.sources || []).filter(function (s) { return s.kind === "repair" && s.pointer === "/repair"; });
        var matches = new Set();
        (addresses.get(candidate.id) || []).forEach(function (issueId) {
          if (!entities.has("issue:" + issueId)) return;
          (documents.get(issueId) || []).forEach(function (id) {
            var repair = records.get(id);
            if (!repair || (ownRepairs.length && !ownRepairs.some(function (s) { return s.id === id; }))) return;
            if ((repair.evidence || []).some(function (ref) { return files.has(ref.url); })) matches.add(id);
          });
        });
        // The same EOS patch has a separate repair and rerun for each GPU/NPU.
        var devices = canonicalPlatforms(details.title);
        var scoped = Array.from(matches).filter(function (id) {
          return !devices.length || devices.some(function (device) { return repairHardware(records.get(id)).names.includes(device); });
        });
        if (scoped.length === 1) addToSet(verified, scoped[0], verificationId);
      });
    });
    return { cases: cases, verified: verified };
  }

  // One row per published repair, including investigations and records with
  // no finite pairs. A non-null pair.key marks a reading used in the mean.
  function buildRepairRegister(repairs, relations) {
    var records = new Map();
    (Array.isArray(repairs) ? repairs : repairs?.repairs || []).forEach(function (r) {
      if (r?.id && !records.has(r.id)) records.set(r.id, r);
    });
    var links = repairAttribution(records, relations || {});
    return Array.from(records.values(), function (r) {
      var hardware = repairHardware(r), validation = r.validation || {};
      var ids = Array.from(links.verified.get(r.id) || []);
      var eligible = r.status === "validated" && ids.length && hardware.single;
      var pairs = numericPairs(r).map(function (m) {
        var measure = repairMeasure(m);
        return { id: m.id || "", label: m.label || "", unit: m.unit || "", before: m.before, after: m.after,
          subject: measure.subject, key: eligible ? measure.key : null };
      });
      return { id: r.id, title: r.title || r.id, date: r.date || "", status: r.status || "", scope: validation.scope || "",
        platforms: hardware.names, caseIds: Array.from(links.cases.get(r.id) || []), verificationIds: ids,
        inMean: pairs.some(function (m) { return m.key !== null; }), pairs: pairs };
    });
  }

  function compareRepairs(register) {
    var grouped = new Map();
    register.forEach(function (repair) {
      var measured = new Map();
      repair.pairs.forEach(function (m) {
        if (!m.key) return;
        var id = JSON.stringify([m.subject, repair.platforms[0], m.key]);
        if (!measured.has(id)) measured.set(id, []);
        measured.get(id).push(m);
      });
      // One vote per repair in a cell, including records with multiple readings.
      measured.forEach(function (values, id) {
        if (!grouped.has(id)) grouped.set(id, []);
        grouped.get(id).push({
          before: mean(values.map(function (m) { return m.before; })),
          after: mean(values.map(function (m) { return m.after; })),
        });
      });
    });
    var compare = {};
    grouped.forEach(function (values, id) {
      var parts = JSON.parse(id), subject = parts[0], platform = parts[1], key = parts[2];
      if (!compare[subject]) compare[subject] = {};
      if (!compare[subject][platform]) compare[subject][platform] = {};
      compare[subject][platform][key] = {
        n: values.length, before: mean(values.map(function (m) { return m.before; })),
        after: mean(values.map(function (m) { return m.after; })),
      };
    });
    return compare;
  }

  function deriveUpstream(upstream) {
    var doc = upstream && typeof upstream === "object" ? upstream : {};
    var items = Array.isArray(doc.contributions) ? doc.contributions : [];
    var events = Array.isArray(doc.events) ? doc.events : [];
    var byId = new Map();
    events.forEach(function (ev) {
      if (!byId.has(ev.contribution_id)) byId.set(ev.contribution_id, []);
      byId.get(ev.contribution_id).push(ev);
    });
    var contributions = items.map(function (item, idx) {
      var evs = (byId.get(item.id) || []).slice().sort(function (a, b) {
        return String(a.date || "").localeCompare(String(b.date || ""));
      });
      var latest = evs[evs.length - 1] || null;
      var find = function (st) { return evs.find(function (e) { return e.status === st; }) || null; };
      var sub = find("submitted"), mrg = find("merged"), rel = find("released"), cls = find("closed");
      var rawStatus = latest ? latest.status : "submitted";
      var phase = item.lifecycle_phase || "";
      var effectiveState = (rawStatus === "merged" || rawStatus === "released" || phase === "merged" || phase === "released")
        ? "merged"
        : (rawStatus === "closed" || phase === "closed" || phase === "closed_retained" || phase === "closed_superseded")
          ? "closed"
          : "review";
      var state = effectiveState;
      return Object.assign({}, item, {
        events: evs,
        status: rawStatus,
        state: state,
        submitted_at: sub ? sub.date : null,
        merged_at: mrg ? mrg.date : null,
        released_at: rel ? rel.date : null,
        closed_at: cls ? cls.date : null,
        observed_at: latest ? latest.observed_at : null,
        merge_commit: (mrg && mrg.commit) || (rel && rel.commit) || null,
        release_tag: (rel && rel.release) || (mrg && mrg.release) || null,
        _order: idx,
      });
    });
    var sortDate = function (c) {
      return String(c.merged_at || c.submitted_at || c.released_at || c.discovered_at || "");
    };
    contributions.sort(function (a, b) {
      return sortDate(b).localeCompare(sortDate(a))
        || String(b.submitted_at || "").localeCompare(String(a.submitted_at || ""))
        || (b._order - a._order);
    });
    contributions.forEach(function (c) { delete c._order; });
    var projects = [];
    contributions.forEach(function (c) {
      if (c.project && projects.indexOf(c.project) < 0) projects.push(c.project);
    });
    return {
      updated_at: doc.updated_at || "",
      contributions: contributions,
      counts: {
        total: contributions.length,
        merged: contributions.filter(function (c) { return c.state === "merged"; }).length,
        review: contributions.filter(function (c) { return c.state === "review"; }).length,
        closed: contributions.filter(function (c) { return c.state === "closed"; }).length,
      },
      projects: projects,
    };
  }

  function deriveBoard(data, repairs, relations, upstream, searchIndex) {
    var evaluations = data.evaluations || [];
    var rows = [], compareEntries = [], unclassified = {};
    var bump = function (k) { unclassified[k] = (unclassified[k] || 0) + 1; };

    evaluations.forEach(function (ev) {
      var sides = {};
      (ev.sides || []).forEach(function (s) { sides[s.id] = s; });
      var sideList = Object.keys(sides).map(function (k) { return sides[k]; });
      sideList.forEach(function (side) {
        var p = platformOf(side.hardware || "");
        side._platform = p[0]; side._kind = p[1];
      });
      var fws = frameworksOf(sideList);

      (ev.comparisons || []).forEach(function (cmp) {
        var picked = (cmp.side_ids || []).map(function (id) { return sides[id]; })
                                         .filter(Boolean);
        var text = [cmp.title || "", cmp.scope || "", ev.title || ""]
          .concat(picked.map(function (s) { return s.label || ""; })).join(" ");

        var sub = match(SUBJECTS, text), subjectKey = sub[0], subject = sub[1];

        var kinds = new Set(picked.map(function (s) { return s._kind; }));
        var platforms = [];
        picked.forEach(function (s) {
          if (platforms.indexOf(s._platform) < 0) platforms.push(s._platform);
        });
        var axisKey, axis;
        if (kinds.size > 1) { axisKey = "platform"; axis = "跨平台"; }
        else {
          var ax = match(AXES, text); axisKey = ax[0]; axis = ax[1];
          if (!axisKey) bump("axis");
        }

        var metrics = {}, perSubMetrics = {};
        (cmp.metrics || []).forEach(function (m) {
          var mk = metricKey(m.label || "", m.unit || "", m.id || "", m.value), key = mk[0], better = mk[2];
          if (key === null || !isNum(m.value)) return;
          var value = Number(m.value), old = metrics[key];
          // Several source metrics can share one canonical id; keep the worst
          // reading so a row never looks better than it is.
          if (old === undefined
              || (better === "lower" && value > old.value)
              || (better === "higher" && value < old.value))
            metrics[key] = { value: value, unit: m.unit || "", label: m.label || "", better: better };
          var mSub = metricSubject(m, subject);
          if (mSub) {
            if (!perSubMetrics[mSub]) perSubMetrics[mSub] = {};
            var prevSub = perSubMetrics[mSub][key];
            if (prevSub === undefined
                || (better === "lower" && value > prevSub)
                || (better === "higher" && value < prevSub))
              perSubMetrics[mSub][key] = value;
          }
        });
        if (!subjectKey) {
          var inferredSubs = Object.keys(perSubMetrics);
          if (inferredSubs.length) {
            subject = inferredSubs[0];
            subjectKey = SUBJECT_KEY_BY_NAME[subject] || null;
          }
          if (!subjectKey) bump("subject");
        }
        var compareSubjects = Object.keys(perSubMetrics);
        if (compareSubjects.length) {
          compareEntries.push({ platforms: platforms, bySubject: perSubMetrics });
        }

        var observed = 0, expected = 0;
        (cmp.coverage || []).forEach(function (c) {
          observed += c.observed || 0; expected += c.expected || 0;
        });

        rows.push({
          eval_id: ev.id, date: ev.date || "", task: ev.task || "",
          status: ev.status || "", model: (ev.model || {}).name || "",
          eval_title: sanitizeDisplay(ev.title || ""), title: sanitizeDisplay(cmp.title || ev.title || ""),
          scope: sanitizeDisplay(cmp.scope || ""),
          subject: subject || "未分类", subject_key: subjectKey || "other",
          compare_subjects: compareSubjects,
          axis: axis || "未分类", axis_key: axisKey || "other",
          platforms: platforms, pair: platforms.join(" ↔ ") || "—",
          frameworks: fws, metrics: metrics,
          coverage: { observed: observed, expected: expected,
                      ratio: expected ? observed / expected : null },
          sides: picked.map(function (s) {
            return {
              label: sanitizeDisplay(s.label || ""), platform: s._platform, hardware: sanitizeDisplay(s.hardware || ""),
              libraries: (s.libraries || []).slice(0, 8).map(function (l) {
                return (l.name + " " + (l.version || "")).trim();
              }),
              settings: flattenSettings(s.settings || {}),
            };
          }),
          notes: (ev.notes || []).slice(0, 4).map(function (n) {
            return sanitizeDisplay(typeof n === "string" ? n : (n.text || n.label || ""));
          }),
          evidence: (ev.evidence || []).slice(0, 3).map(function (x) {
            return { label: x.label || "", url: x.url || "" };
          }),
        });
      });
    });

    // Hero: a worked example that overturns the naive assumption. Pulled from
    // the records rather than written by hand, so it cannot drift from them.
    var hero = null;
    evaluations.forEach(function (ev) {
      if (ev.id !== "gemma4-h100-ascend-partitions-20261107") return;
      var pick = {};
      (ev.comparisons || []).forEach(function (cmp) {
        (cmp.metrics || []).forEach(function (m) {
          if ((m.label || "").indexOf("Native KV global maximum absolute error") === 0)
            pick[cmp.title] = m.value;
          if ((cmp.title || "").indexOf("Within-process control: gpu-full-r1 vs gpu-full-r2") === 0
              && m.label === "Target maximum absolute difference")
            pick.control = m.value;
        });
      });
      var at = function (k) { return pick[k] === undefined ? null : pick[k]; };
      hero = {
        eval_id: ev.id, model: (ev.model || {}).name || "",
        bars: [
          { label: "同一张 H100 · 重复跑", value: at("control"), note: "位级一致", kind: "same" },
          { label: "跨平台 · 同为 token 路径", value: at("Native final KV: gpu-token vs npu-token"),
            note: "H100 ↔ Ascend", kind: "cross" },
          { label: "同一张 H100 · 换 KV 分块", value: at("Native final KV: gpu-token vs gpu-chunk63-65"),
            note: "token vs chunk63-65", kind: "worse" },
          { label: "同一张 Ascend · 换 KV 分块", value: at("Native final KV: npu-token vs npu-chunk63-65"),
            note: "token vs chunk63-65", kind: "worse" },
        ],
        unit: "KV 最大绝对误差",
      };
    });

    // Repairs carry one headline metric with its direction, so the figure never
    // draws a higher-is-better reading on the same axis as an error.
    var higher = rx("相似度|similarity|一致率|agreement|covered|通过|cosine|psnr|ssim|completed|accuracy");
    var errMetricPat = /err|mae|rmse|abs|diff|nll|nat|kl|js|l2|gap|logprob|drift|div|rel|nonfinite|overflow|fail/i;
    var normPrefixPat = /^(?:scores|replay-scores|replay|default-dispatch-replay|stock|gradients|updates-ab|old-logprobs|logprobs|worst|sampled|initial-rollout|old|tensor|stored)-/;
    var normSuffixPat = /-(?:lower-bound|sgd|adaptive)$/;
    function normMetricId(id) {
      var s = String(id || "");
      var prev;
      do {
        prev = s;
        s = s.replace(normPrefixPat, "").replace(normSuffixPat, "");
      } while (s !== prev);
      return s;
    }
    var LIB_NAMES = {
      "huggingface/transformers": "Transformers", "transformers": "Transformers",
      "huggingface/peft": "PEFT", "peft": "PEFT",
      "huggingface/diffusers": "Diffusers", "diffusers": "Diffusers",
      "huggingface/trl": "TRL", "trl": "TRL",
      "huggingface/accelerate": "Accelerate", "accelerate": "Accelerate",
      "pytorch/pytorch": "PyTorch", "pytorch": "PyTorch", "torch": "PyTorch",
      "ascend/pytorch": "torch_npu", "torch_npu": "torch_npu",
      "vllm-project/vllm": "vLLM", "vllm": "vLLM",
      "vllm-project/vllm-ascend": "vLLM-Ascend", "vllm-ascend": "vLLM-Ascend",
      "sgl-project/sglang": "SGLang", "sglang": "SGLang",
      "flashinfer-ai/flashinfer": "FlashInfer", "flashinfer": "FlashInfer",
      "nvidia-nemo/rl": "NeMo RL", "nemo-rl": "NeMo RL",
      "nvidia-nemo/megatron-bridge": "Megatron-Bridge",
      "nvidia/megatron-lm": "Megatron-LM",
      "nvidia/transformerengine": "TransformerEngine",
      "areal-project/areal": "AReaL", "areal": "AReaL",
      "alibaba/roll": "ROLL", "roll": "ROLL",
      "modelscope/ms-swift": "ms-swift", "ms-swift": "ms-swift",
      "hiyouga/llamafactory": "LlamaFactory", "llamafactory": "LlamaFactory",
      "openrlhf/openrlhf": "OpenRLHF", "openrlhf": "OpenRLHF",
      "axolotl-ai-cloud/axolotl": "Axolotl", "axolotl": "Axolotl",
      "internlm/lmdeploy": "LMDeploy", "lmdeploy": "LMDeploy",
      "thudm/slime": "slime", "slime": "slime",
    };
    function canonicalLibraryName(raw) {
      var s = String(raw || "").trim();
      if (!s) return "其它";
      var key = s.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(LIB_NAMES, key)) return LIB_NAMES[key];
      return s.indexOf("/") >= 0 ? s.split("/").pop() : s;
    }
    function matchBaselinePairs(ev) {
      if (!ev || (ev.execution_mode !== "patched" && ev.execution_mode !== "operator_policy")) return [];
      var base = ev.baseline;
      if (!base || (base.verdict !== "fail" && base.verdict !== "noise_limited")) return [];
      var bms = (base.metrics || []).filter(function (m) {
        return typeof m?.id === "string" && m.id.trim() && isNum(m.value) && typeof m.unit === "string" && m.unit.trim();
      });
      if (!bms.length) return [];
      var ams = [];
      (ev.comparisons || []).forEach(function (comp) {
        (comp?.metrics || []).forEach(function (m) {
          if (typeof m?.id === "string" && isNum(m.value)) ams.push(m);
        });
      });
      var bmap = new Map();
      bms.forEach(function (m) { if (!bmap.has(m.id)) bmap.set(m.id, m); });
      var pairs = [], usedB = new Set(), usedA = new Set();
      ams.forEach(function (m) {
        if (usedB.has(m.id)) return;
        var b = bmap.get(m.id);
        if (!b || b.unit !== m.unit) return;
        usedB.add(m.id); usedA.add(m.id);
        pairs.push({ id: m.id, label: m.label || m.id, unit: m.unit, before: b.value, after: m.value });
      });
      bms.forEach(function (bm) {
        if (usedB.has(bm.id)) return;
        var bn = normMetricId(bm.id);
        var bFam = unitFamily(bm.unit);
        var cands = ams.filter(function (am) {
          if (usedA.has(am.id) || unitFamily(am.unit) !== bFam) return false;
          var an = normMetricId(am.id);
          return an === bn || am.id.endsWith("-" + bm.id) || bm.id.endsWith("-" + am.id);
        });
        if (cands.length === 1) {
          var am = cands[0];
          usedB.add(bm.id); usedA.add(am.id);
          pairs.push({ id: bm.id, label: am.label || bm.label || bm.id, unit: bm.unit, before: bm.value, after: am.value });
        }
      });
      return pairs;
    }
    function bestErrorReduction(metrics) {
      var best = null;
      (metrics || []).forEach(function (m) {
        var b = m?.before, a = m?.after;
        if (isNum(b) && isNum(a) && b > 0 && a >= 0 && a < b) {
          var txt = (m.id || "") + " " + (m.label || "") + " " + (m.unit || "");
          if (errMetricPat.test(txt) && !higher.test(txt)) {
            var pct = (1 - a / b) * 100;
            if (best === null || pct > best) best = pct;
          }
        }
      });
      return best;
    }
    function enrichRepairHeadline(rp) {
      var pairs = ((rp.validation || {}).metrics || []).filter(function (m) {
        return isNum(m.before) && isNum(m.after);
      });
      var pickM = null;
      if (rp.source_kind === "v5-solution") {
        var improving = pairs.filter(function (m) {
          var lbl = (m.label || m.id || "");
          var isHigh = higher.test(lbl);
          return isHigh ? (m.after > m.before) : (m.before > 0 && m.after >= 0 && m.after < m.before);
        });
        var pool = improving.length ? improving : pairs;
        var errPool = pool.filter(function (m) { return !higher.test(m.label || m.id || "") && errMetricPat.test((m.id || "") + " " + (m.label || "")); });
        var chosen = errPool.length ? errPool : pool;
        chosen.forEach(function (m) {
          if (pickM === null || Math.abs(m.before) > Math.abs(pickM.before)) pickM = m;
        });
      } else {
        pairs.forEach(function (m) {                       // Python max(): keeps the first maximum
          if (pickM === null || Math.abs(m.before) > Math.abs(pickM.before)) pickM = m;
        });
      }
      rp.headline = pickM === null ? null : {
        label: pickM.label || pickM.id || "", unit: pickM.unit || "",
        before: pickM.before, after: pickM.after,
        better: higher.test(pickM.label || pickM.id || "") ? "higher" : "lower",
      };
      rp.lib = rp.affected_library || rp.library_group_id || "其它";
    }
    var legacyRepairs = (repairs && repairs.repairs) || [];
    legacyRepairs.forEach(enrichRepairHeadline);

    var entities = relations && relations.entities;
    var evalById = new Map();
    evaluations.forEach(function (e) { if (e && e.id) evalById.set(e.id, e); });
    var caseEntityById = new Map();
    (Array.isArray(entities) ? entities : []).forEach(function (e) {
      if (e && e.kind === "case") caseEntityById.set(e.id, e);
    });
    var caseEvalIds = new Map(), caseRepairIds = new Map(), evalToCaseId = new Map();
    (relations && Array.isArray(relations.links) ? relations.links : []).forEach(function (l) {
      if (l && l.relation === "includes" && l.from && l.from.kind === "case" && l.to) {
        var cid = l.from.id;
        if (l.to.kind === "comparison") {
          if (!caseEvalIds.has(cid)) caseEvalIds.set(cid, []);
          caseEvalIds.get(cid).push(l.to.id);
          evalToCaseId.set(l.to.id, cid);
        } else if (l.to.kind === "repair") {
          if (!caseRepairIds.has(cid)) caseRepairIds.set(cid, []);
          caseRepairIds.get(cid).push(l.to.id);
        }
      }
    });

    var existingRepairIds = new Set(legacyRepairs.map(function (r) { return r.id; }));
    var v5Repairs = [];
    if (searchIndex && Array.isArray(searchIndex.cases)) {
      searchIndex.cases.forEach(function (c) {
        if (!c || c.category === "workflow-benchmark") return;
        var cid = c.id;
        var ent = caseEntityById.get(cid);
        var linkedEvals = (caseEvalIds.get(cid) || []).map(function (eid) { return evalById.get(eid); }).filter(Boolean);
        var dates = linkedEvals.map(function (e) { return e.date || ""; }).filter(Boolean).sort();
        var latestDate = dates.length ? dates[dates.length - 1] : "";
        var modelName = ent?.details?.request?.model || (linkedEvals.length ? linkedEvals[linkedEvals.length - 1].model : "") || "";
        var hwList = [];
        linkedEvals.forEach(function (e) {
          (e.sides || []).forEach(function (s) {
            if (s && s.hardware) {
              var disp = displayHardware(s.hardware);
              if (disp && hwList.indexOf(disp) < 0) hwList.push(disp);
            }
          });
        });
        (c.solutions || []).forEach(function (sol) {
          if (!sol || !sol.id || existingRepairIds.has(sol.id)) return;
          var vs = sol.verification_summary;
          if (!vs || vs.patched?.verdict !== "pass") return;
          var metrics = (vs.metrics || []).filter(function (m) { return isNum(m?.before) && isNum(m?.after); }).map(function (m) {
            return {
              id: m.id || "",
              label: m.label || m.id || "",
              unit: m.unit || "",
              before: m.before,
              after: m.after,
            };
          });
          if (!metrics.length) return;
          existingRepairIds.add(sol.id);
          var libName = canonicalLibraryName(sol.target && sol.target.library);
          var rp = {
            id: sol.id,
            case_id: cid,
            source_kind: "v5-solution",
            title: sanitizeDisplay(sol.title || sol.id),
            date: latestDate,
            status: "validated",
            affected_library: libName,
            model: { name: sanitizeDisplay(modelName) },
            environment: {
              hardware: sanitizeDisplay(hwList.join(" ↔ ")),
              libraries: sol.target && sol.target.library ? [{ name: libName, version: sol.target.version || "" }] : [],
            },
            problem: {
              summary: sanitizeDisplay(vs.baseline?.summary || ""),
              observed: sanitizeDisplay(vs.baseline?.summary || ""),
            },
            repair: {
              summary: sanitizeDisplay(sol.change || sol.summary || ""),
              after_summary: sanitizeDisplay(vs.patched?.summary || ""),
            },
            validation: {
              scope: sanitizeDisplay(vs.scope || ""),
              metrics: metrics,
            },
            evidence: (sol.evidence || []).map(function (e) { return { url: e.file || e.url || "", label: e.file || "" }; }),
          };
          enrichRepairHeadline(rp);
          v5Repairs.push(rp);
        });
      });
    }
    var combinedRepairsList = legacyRepairs.concat(v5Repairs);
    var combinedRepairsDoc = repairs ? Object.assign({}, repairs, {
      repairs: combinedRepairsList,
      legacy_count: legacyRepairs.length,
      v5_count: v5Repairs.length,
    }) : repairs;

    // Deduplicated corpus-wide error-reduction summary across legacy repairs, v5 verified solutions, and paired baseline evaluations.
    var legacyCaseIds = new Set();
    caseRepairIds.forEach(function (rids, cid) {
      if (rids.some(function (rid) { return legacyRepairs.some(function (r) { return r.id === rid; }); })) {
        legacyCaseIds.add(cid);
      }
    });
    var improvementReductions = [];
    var countedCases = new Set(legacyCaseIds);
    legacyRepairs.forEach(function (r) {
      if (r.status !== "validated") return;
      var pct = bestErrorReduction(r.validation && r.validation.metrics);
      if (pct !== null) improvementReductions.push(pct);
    });
    v5Repairs.forEach(function (vr) {
      if (vr.case_id && legacyCaseIds.has(vr.case_id)) return;
      var pct = bestErrorReduction(vr.validation && vr.validation.metrics);
      if (pct !== null) {
        improvementReductions.push(pct);
        if (vr.case_id) countedCases.add(vr.case_id);
      }
    });
    var pairedEvalCount = 0;
    evaluations.forEach(function (ev) {
      var pairs = matchBaselinePairs(ev);
      if (!pairs.length) return;
      pairedEvalCount++;
      var cid = evalToCaseId.get(ev.id) || ev.id;
      if (countedCases.has(cid)) return;
      var pct = bestErrorReduction(pairs);
      if (pct !== null) {
        improvementReductions.push(pct);
        countedCases.add(cid);
      }
    });
    var improvementSummary = {
      count: improvementReductions.length,
      avg_reduction_pct: improvementReductions.length ? mean(improvementReductions) : null,
      verified_repairs: combinedRepairsList.filter(function (r) { return r.status === "validated"; }).length,
      paired_evaluations: pairedEvalCount,
    };

    var facet = function (field) {
      return mostCommon(rows.map(function (r) { return r[field]; }));
    };
    // Compare view: per platform × subject × metric, how far that platform sat
    // from its counterpart. Route each canonical metric to its own subject so
    // multi-subject evaluations populate every relevant subject cleanly.
    var agg = new Map();
    compareEntries.forEach(function (entry) {
      new Set(entry.platforms).forEach(function (plat) {
        Object.keys(entry.bySubject).forEach(function (subj) {
          var subMetrics = entry.bySubject[subj];
          Object.keys(subMetrics).forEach(function (key) {
            var k = plat + "\u0000" + subj + "\u0000" + key;
            if (!agg.has(k)) agg.set(k, []);
            agg.get(k).push(subMetrics[key]);
          });
        });
      });
    });
    var compare = {};
    agg.forEach(function (values, k) {
      var parts = k.split("\u0000"), plat = parts[0], subject = parts[1], key = parts[2];
      var better = "lower";
      METRICS.forEach(function (m) { if (m[0] === key) better = m[3]; });
      if (!compare[subject]) compare[subject] = {};
      if (!compare[subject][plat]) compare[subject][plat] = {};
      compare[subject][plat][key] = {
        n: values.length, mean: mean(values), median: median(values),
        worst: better === "lower" ? Math.max.apply(null, values) : Math.min.apply(null, values),
        better: better,
      };
    });

    var metricsTotal = 0;
    evaluations.forEach(function (e) {
      (e.comparisons || []).forEach(function (c) { metricsTotal += (c.metrics || []).length; });
    });

    var community = Array.isArray(entities) ? {
      cases: entities.filter(function (e) { return e.kind === "case" && e.details?.category !== "workflow-benchmark"; }).length,
      issues: entities.filter(function (e) { return e.kind === "issue"; }).length,
      confirmed_defects: entities.filter(function (e) { return e.kind === "issue" && e.details?.classification === "confirmed-defect"; }).length,
    } : null;
    var upstreamBoard = deriveUpstream(upstream);
    var repairRegister = buildRepairRegister(repairs, relations);
    var compareRepairsMap = compareRepairs(repairRegister);
    // Enrich compare_repairs with paired baseline-to-after evaluation readings (one vote per evaluation per cell).
    function evalPairKeyAndSubject(pair, fallbackSubject) {
      var low = ((pair.label || "") + " " + (pair.id || "")).toLowerCase();
      if (/advantage/.test(low)) return null;
      var uFam = unitFamily(pair.unit);
      var key = null;
      if (/logprob.*mae|mae.*logprob/.test(low) && uFam === "nat") key = "logprob_mae";
      else if (/cosine|余弦/.test(low) && uFam === "dimensionless") key = "cosine";
      else if (/top[-_ ]?(?:1(?![0-9])|one).*(agreement|一致)/.test(low) && uFam === "dimensionless") key = "top1";
      else if (/nll.*abs|abs.*nll|nll\s*绝对/.test(low) && !/rel|ratio|fraction/.test(low) && uFam === "nat") key = "nll_abs";
      else if (!/rel|ratio|percent|相对|logprob/.test(low) && uFam !== "dimensionless") {
        if (/max.*abs|最大绝对/.test(low)) key = "max_abs";
        else if (/\brmse\b|均方根/.test(low)) key = "rmse";
        else if (/\bl2\b/.test(low)) key = "l2";
      }
      if (!key) return null;
      var lo = key === "cosine" ? -1 : 0, hi = (key === "cosine" || key === "top1") ? 1 : Infinity;
      if (pair.before < lo || pair.after < lo || pair.before > hi || pair.after > hi) return null;
      var subj = null;
      if (/logprob|\bnll\b/.test(low)) subj = "目标分数";
      else if (/grad|梯度/.test(low)) subj = "梯度";
      else if (/update|更新|optim|bias|merge|weight/.test(low)) subj = "参数/优化器更新";
      else if (/logit|top[-_ ]?(?:1(?![0-9])|one)|词表/.test(low)) subj = "词表分布";
      else if (/hidden|tensor|activ|张量/.test(low)) subj = "张量/激活";
      else if (fallbackSubject && fallbackSubject !== "未分类") subj = fallbackSubject;
      return subj ? { subject: subj, key: key } : null;
    }
    var evalCompareBuckets = new Map();
    evaluations.forEach(function (ev) {
      var accVerdict = ev.acceptance && ev.acceptance.verdict;
      if (accVerdict === "fail") return;
      var pairs = matchBaselinePairs(ev);
      if (!pairs.length) return;
      var evPlatforms = [];
      (ev.sides || []).forEach(function (s) {
        var p = platformOf(s.hardware || "")[0];
        if (p && p !== "未记录" && evPlatforms.indexOf(p) < 0) evPlatforms.push(p);
      });
      if (!evPlatforms.length) return;
      var evSubj = match(SUBJECTS, (ev.title || "") + " " + (ev.summary || ""))[1];
      var perCell = new Map();
      pairs.forEach(function (pair) {
        var meta = evalPairKeyAndSubject(pair, evSubj);
        if (!meta) return;
        var higher = meta.key === "cosine" || meta.key === "top1";
        var devB = higher ? 1 - pair.before : Math.abs(pair.before);
        var devA = higher ? 1 - pair.after : Math.abs(pair.after);
        // Skip already-exact 0->0 control checks that had no error to repair.
        if (devB === 0 && devA === 0) return;
        // Partial ("gap") runs only contribute metrics that actually improved.
        if (accVerdict === "gap" && devA >= devB) return;
        evPlatforms.forEach(function (plat) {
          var ck = JSON.stringify([meta.subject, plat, meta.key]);
          if (!perCell.has(ck)) perCell.set(ck, []);
          perCell.get(ck).push(pair);
        });
      });
      perCell.forEach(function (vals, ck) {
        if (!evalCompareBuckets.has(ck)) evalCompareBuckets.set(ck, []);
        evalCompareBuckets.get(ck).push({
          before: mean(vals.map(function (v) { return v.before; })),
          after: mean(vals.map(function (v) { return v.after; })),
        });
      });
    });
    evalCompareBuckets.forEach(function (vals, ck) {
      var parts = JSON.parse(ck), subject = parts[0], platform = parts[1], key = parts[2];
      if (!compareRepairsMap[subject]) compareRepairsMap[subject] = {};
      if (!compareRepairsMap[subject][platform]) compareRepairsMap[subject][platform] = {};
      var prev = compareRepairsMap[subject][platform][key];
      var nPrev = prev ? prev.n : 0;
      var bSum = (prev ? prev.before * nPrev : 0) + vals.reduce(function (s, v) { return s + v.before; }, 0);
      var aSum = (prev ? prev.after * nPrev : 0) + vals.reduce(function (s, v) { return s + v.after; }, 0);
      var nTot = nPrev + vals.length;
      compareRepairsMap[subject][platform][key] = { n: nTot, before: bSum / nTot, after: aSum / nTot };
    });

    var summary = {
      updated_at: data.updated_at || "",
      compare: compare, compare_repairs: compareRepairsMap,
      evaluations: evaluations.length, comparisons: rows.length,
      metrics_total: metricsTotal,
      tasks: facet("task"), subjects: facet("subject"), axes: facet("axis"),
      platforms: mostCommon([].concat.apply([], rows.map(function (r) { return r.platforms; }))),
      frameworks: mostCommon([].concat.apply([], rows.map(function (r) { return r.frameworks; }))),
      metric_columns: METRICS.map(function (m) {
        return { key: m[0], label: m[2], better: m[3],
                 count: rows.filter(function (r) { return m[0] in r.metrics; }).length };
      }),
      unclassified: unclassified,
      partial: rows.filter(function (r) { return r.status === "partial"; }).length,
      cross_platform: rows.filter(function (r) { return r.axis_key === "platform"; }).length,
      hero: hero,
      community: community,
      improvement: improvementSummary,
      upstream: upstreamBoard.counts,
    };
    return { summary: summary, rows: rows, repairs: combinedRepairsDoc, repairRegister: repairRegister, upstream: upstreamBoard };
  }

  // The board and case library use the same catalog bytes within a page load.
  const catalogRequests = new Map();
  function loadCatalogDocument(url) {
    if (!catalogRequests.has(url)) {
      const controller = new AbortController();
      const filename = url.split("/").at(-1);
      // Keep the deadline active until the body is read, not just until headers arrive.
      const timeout = setTimeout(() => controller.abort(), 15000);
      const request = fetch(url, { cache: "no-cache", signal: controller.signal }).then(async response => {
        if (!response.ok) throw new Error(filename + ": HTTP " + response.status);
        const text = await response.text();
        return { text, document: JSON.parse(text) };
      }).catch(error => {
        if (catalogRequests.get(url) === request) catalogRequests.delete(url);
        if (controller.signal.aborted) throw new Error(filename + ": request timed out", { cause: error });
        throw error;
      }).finally(() => clearTimeout(timeout));
      catalogRequests.set(url, request);
    }
    return catalogRequests.get(url);
  }
  function forgetCatalogDocument(url) { catalogRequests.delete(url); }

  function buildBoard(base) {
    base = base || "./data/";
    var get = function (name) {
      return loadCatalogDocument(base + name).then(entry => entry.document);
    };
    var getOptional = function (name) {
      return fetch(base + name, { cache: "no-cache" }).then(function (r) {
        if (r.status === 404) return null;
        if (!r.ok) throw new Error(name + ": HTTP " + r.status);
        return r.json();
      });
    };
    return Promise.all([
      get("evaluations.json"),
      get("repairs.json"),
      get("content.json"),
      get("relations.json"),
      getOptional("upstream.json"),
      get("search-index.json").catch(function () { return null; }),
    ])
      .then(function (documents) {
        var board=deriveBoard(documents[0], documents[1], documents[3], documents[4], documents[5]);
        board.content=Object.fromEntries(documents[2].records.map(function (entry) {
          return [entry.kind+":"+entry.id,entry.content];
        }));
        [["comparison",documents[0].evaluations],["repair",documents[1].repairs]].forEach(function (group) {
          group[1].forEach(function (record) {
            if(record.content)board.content[group[0]+":"+record.id]=record.content;
          });
        });
        return board;
      });
  }

  // The optional snapshot is metadata only. Only the published contribution URL
  // can authorize a lookup; the snapshot never supplies a link or a record.
  const PUBLIC_PR_MAX_AGE = 15 * 60 * 1000;
  const PUBLIC_PR_URLS = [
    ["github", /^https:\/\/github\.com\/[a-z0-9-]{1,39}\/([a-z0-9_.-]{1,100})\/pull\/[1-9][0-9]{0,11}$/i],
    ["gitcode", /^https:\/\/gitcode\.com\/[a-z0-9_-]{1,100}\/([a-z0-9_.-]{1,100})\/merge_requests\/[1-9][0-9]{0,11}$/i],
  ];
  function publicPRKey(url, forge) {
    if (typeof url !== "string") return null;
    for (const [provider, pattern] of PUBLIC_PR_URLS) {
      if (forge !== undefined && forge !== provider) continue;
      const match = pattern.exec(url);
      if (match && match[0] === url && match[1] !== "." && match[1] !== "..") return url.toLowerCase();
    }
    return null;
  }
  function publicPRTime(value, utcOnly = false) {
    if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(value) || value !== value.trim()) return NaN;
    if (utcOnly && !/(?:Z|\+00:00)$/.test(value)) return NaN;
    const time = Date.parse(value);
    return Number.isFinite(time) && new Date(value.slice(0, 10)).toISOString().slice(0, 10) === value.slice(0, 10) ? time : NaN;
  }
  function parsePublicPRStatus(doc, allowed) {
    if (!isPlainObject(doc) || doc.schema_version !== 1 || !isPlainObject(doc.pull_requests)) return null;
    const refreshedAt = publicPRTime(doc.refreshed_at, true);
    if (!Number.isFinite(refreshedAt)) return null;
    const records = new Map(), seen = new Set();
    Object.entries(doc.pull_requests).forEach(([url, row]) => {
      const key = publicPRKey(url);
      if (!key || !allowed.has(key)) return;
      // Conflicting case variants cannot choose the displayed status by order.
      if (seen.has(key)) { records.delete(key); return; }
      seen.add(key);
      if (!isPlainObject(row) || !["open", "draft", "merged", "closed"].includes(row.state)
          || !["passing", "failing", "pending", "unknown"].includes(row.checks)) return;
      const updatedAt = publicPRTime(row.updated_at), fetchedAt = publicPRTime(row.fetched_at);
      if (!Number.isFinite(updatedAt) || !Number.isFinite(fetchedAt)) return;
      records.set(key, { state: row.state, checks: row.checks, updatedAt, fetchedAt });
    });
    return { refreshedAt, records };
  }
  async function loadPublicPRStatus(contributions) {
    const allowed = new Set(contributions.map(c => publicPRKey(c.url, c.forge)).filter(Boolean));
    if (!allowed.size) return null;
    try {
      const response = await fetch("/data/public-pr-status.json", {
        method: "GET", mode: "same-origin", credentials: "omit", redirect: "error", cache: "no-cache",
      });
      if (!response.ok) return null;
      return parsePublicPRStatus(await response.json(), allowed);
    } catch {
      return null;
    }
  }
  function publicPRStatusIsStale(snapshot, row, now = Date.now()) {
    return now - Math.min(snapshot.refreshedAt, row.fetchedAt) >= PUBLIC_PR_MAX_AGE;
  }
  const publicPRStatus = { key: publicPRKey, load: loadPublicPRStatus, isStale: publicPRStatusIsStale };

  global.NumericBridgeCatalog = { load: loadCatalogDocument, forget: forgetCatalogDocument };
  global.NumericBridgePublicPRStatus = publicPRStatus;
  global.deriveBoard = deriveBoard;
  global.buildBoard = buildBoard;
  global.buildRepairRegister = buildRepairRegister;
  global.NumericBridgeHardware = { hardwarePlatforms: hardwarePlatforms, displayHardware: displayHardware };
  if (typeof module !== "undefined" && module.exports)
    module.exports = { deriveBoard: deriveBoard, buildBoard: buildBoard, buildRepairRegister: buildRepairRegister,
      hardwarePlatforms: hardwarePlatforms, displayHardware: displayHardware, publicPRStatus: publicPRStatus };
})(typeof window !== "undefined" ? window : globalThis);
