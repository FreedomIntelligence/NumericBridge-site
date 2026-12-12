/* Precision case library, built from explicit record relations. */
(function (global) {
  'use strict';
  const {hardwarePlatforms}=typeof module!=='undefined'&&module.exports?require('./board-data.js'):global.NumericBridgeHardware;
  const Search=typeof module!=='undefined'&&module.exports?require('./search.js'):global.NumericBridgeSearch;
  const key = (kind, id) => kind + ':' + id;
  const choiceKey = value => String(value).trim().toLowerCase().replace(/\s+/g, ' ');
  const choiceGroups = {
    hardware:[['nvidia','NVIDIA',/\bnvidia\b|\brtx\b/i],['ascend','Ascend',/\bascend/i],['moore','Moore Threads',/moore threads|摩尔线程|\bmtt[ -]+s\d+/i],
      ['amd','AMD',/\bamd\b|\bradeon\b/i],['intel','Intel',/\bintel\b|\bgaudi\b/i],['apple','Apple',/\bapple\b/i],['cpu','CPU',/\bcpu\b/i]],
    model:[['qwen','Qwen',/qwen/i],['deepseek','DeepSeek',/deepseek/i],['gemma','Gemma',/gemma/i],
      ['meta','Llama',/llama/i],['huggingface','SmolLM',/smollm/i],['openai','GPT',/\bgpt/i],['nvidia','Nemotron',/nemotron/i]]
  };
  const choiceGroup = (field, value) => choiceGroups[field]?.find(([, , pattern]) => pattern.test(value));
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let acknowledgmentRequest;
  function loadAcknowledgments() {
    return acknowledgmentRequest ||= fetch('./data/acknowledgments.json').then(response=>{
      if(!response.ok)throw new Error('Acknowledgments unavailable');
      return response.json();
    }).then(data=>data.entries).catch(error=>{acknowledgmentRequest=null;throw error;});
  }
  const creditName = ({mode,name}) => mode==='github'&&/^@[a-z\d]+(?:-[a-z\d]+)*$/i.test(name)
    ? `<a class="link" href="https://github.com/${encodeURIComponent(name.slice(1))}">${esc(name)}</a>` : esc(name);
  async function mountAcknowledgments(root,lang) {
    const tx=(zh,en)=>lang==='en'?en:zh;
    const request={};root._creditsRequest=request;
    const active=()=>!root.hidden&&root._creditsRequest===request;
    const title=`<h1 class="h2">${tx('社区鸣谢','Community acknowledgments')}</h1>`;
    const write=html=>{if(active())root.innerHTML=`<div class="wrap lc-report">${title}${html}</div>`;};
    write(`<p role="status">${tx('正在读取…','Loading…')}</p>`);
    try {
      const [entries,index]=await Promise.all([loadAcknowledgments(),loadIndex()]);
      const cases=new Map(index.cases.map(({row})=>[row.id,row.details.title]));
      const people=new Map();
      for(const row of entries){
        if(!cases.has(row.case_id)||!['nickname','github'].includes(row.mode))continue;
        const id=`${row.mode}:${row.mode==='github'?row.name.toLowerCase():row.name}`;
        if(!people.has(id))people.set(id,{person:row,rows:[]});
        people.get(id).rows.push(row);
      }
      write(people.size?[...people.values()].map(({person,rows})=>`<section class="lc-report-section"><h2>${creditName(person)}</h2><ul>${rows.map(row=>`<li><a class="link" href="#/cases/${encodeURIComponent(row.case_id)}">${esc(cases.get(row.case_id))}</a> · ${esc(row.contribution[lang==='en'?'en':'zh'])}</li>`).join('')}</ul></section>`).join(''):`<p>${tx('暂无已公开的社区署名。','No public community credits yet.')}</p>`);
    } catch {write(`<p>${tx('暂时无法读取社区鸣谢。','Unable to load community acknowledgments.')}</p>`);}
  }
  const releaseVersion=/^v?\d+(?:\.\d+)+(?:[-.]?(?:a|b|rc|dev|post)\d*)*(?:\+(?:cpu|cu\d+|rocm[\d.]+))?$/i;
  const commitVersion=/^[a-f0-9]{7,64}$/i;
  // Parse display labels only. Filtering still uses the exact stored version.
  function versionParts({version,commit}) {
    const raw=String(version??'').trim();
    if(releaseVersion.test(raw))return {number:raw.replace(/^v/i,''),kind:'release'};
    const source=raw.match(/^(.+?)(?:\s*\/\s*source\s*@\s*|\s*@\s*|\s+from source archive\s+|\+g)[a-f0-9]{7,64}$/i);
    const number=source?.[1].replace(/^ascend-v/i,'v');
    if(number&&releaseVersion.test(number))return {number:/^ascend-/i.test(raw)?'Ascend '+number.slice(1):number.replace(/^v/i,''),kind:'source'};
    const build=raw.match(/^(.+)\+empty$/i)?.[1];
    if(build&&releaseVersion.test(build))return {number:build.replace(/^v/i,''),kind:'build'};
    const annotated=raw.match(/^(.+?)\s+\((?:source directory identity|main, .+)\)(?:\s+\[GCC [\d.]+\])?$/i)?.[1];
    if(annotated&&releaseVersion.test(annotated))return {number:annotated,kind:/source directory/i.test(raw)?'source':'release'};
    return {number:'',kind:source||commitVersion.test(raw)||commitVersion.test(commit??'')||/^(?:\S+ )?source(?:\b|@)/i.test(raw)?'source':''};
  }
  const seriesKey=value=>choiceKey(value).replace(/[- ](?=\d)/g,'');
  const architectureType=value=>String(value||'').match(/(?:^|[^a-z\d])(dense|moe|n[- ]?gram)(?=$|[^a-z\d])/i)?.[1].toLowerCase().replace(/[- ]/g,'');
  function modelIdentity(indexed,model={}) {
    const metadata=[model.architecture,indexed.model_architecture,indexed.model_group].filter(v=>typeof v==='string'&&v&&choiceKey(v)!=='unclassified');
    const types=new Set(metadata.map(architectureType).filter(Boolean));
    const name=indexed.model||model.name||'';
    // Editorial classification confirmed for this checkpoint only. It does not confer verification status.
    const flashNext=/^(?:qwen\/)?qwen3\.8-flash-next$/i.test(name.trim());
    const type=types.size===1?[...types][0]:!types.size&&flashNext?'ngram':'';
    const base=(indexed.model_series||indexed.model_family||metadata.at(-1)||'').split(/\s*[·+/]\s*/)[0].replace(/(?:^|[\s-]+)(?:dense|moe|n[- ]?gram)$/i,'').trim();
    // A checkpoint can carry a more precise generation than its architecture
    // group. Only use an explicit size-delimited name from the same family.
    const checkpoint=name.split('/').at(-1).match(/^([a-z][a-z\d]*(?:[ -]?\d+)?(?:\.\d+)*)(?=-\d+(?:\.\d+)?[bB](?:$|[-_\s]))/i)?.[1];
    const generationStem=value=>seriesKey(value).match(/^([a-z]+)\d+(?:\.\d+)*$/)?.[1];
    const series=checkpoint&&generationStem(base)&&generationStem(checkpoint)===generationStem(base)&&seriesKey(checkpoint)!==seriesKey(base)?checkpoint:(base||name);
    const traits=[...new Set(metadata.flatMap(value=>value.split(/\s*[·+/]\s*/).slice(1)).filter(s=>s&&!architectureType(s)))];
    return {series,type,traits};
  }
  function buildIndex(relations, evaluations, repairs, searchMetadata=null) {
    const records = new Map(), members = new Map();
    for (const [kind, rows] of [['comparison', evaluations.evaluations], ['repair', repairs.repairs], ['entity', relations.entities]]) {
      for (const row of rows) records.set(key(kind === 'entity' ? row.kind : kind, row.id), row);
    }
    for (const link of relations.links) if (link.relation === 'includes') {
      const list = members.get(link.from.id) || []; list.push(link.to); members.set(link.from.id, list);
    }
    const cases = relations.entities.filter(r => r.kind === 'case').map(row => {
      const entries = members.get(row.id) || [];
      const observations = entries.filter(r => ['comparison', 'repair'].includes(r.kind)).map(r => ({kind:r.kind, record:records.get(key(r.kind,r.id))}));
      const category = row.details.category || (entries.some(r => r.kind === 'repair') ? 'repair-investigation' : 'precision-evaluation');
      const configurations = observations.flatMap(({kind,record:r}) => (kind === 'comparison' ? r.sides : [r.environment]).map(side => ({
        hardware:side.hardware, platforms:hardwarePlatforms(side.hardware), model:r.model?.name, libraries:side.libraries || [], settings:side.settings || {}, sideId:side.id, recordId:r.id, kind,
        tasks:r.tasks?.length ? r.tasks : (r.task ? [r.task] : (row.details.request.task ? [row.details.request.task] : []))
      })));
      const count = kind => entries.filter(e => e.kind === kind).length;
      const search = [row.id,row.details.title,row.scope,...Object.values(row.details.request),...entries.map(e => records.get(key(e.kind,e.id))?.details?.title),
        ...configurations.flatMap(c => [c.hardware,...c.platforms,c.model,...c.libraries.flatMap(l => [l.name,l.version])])].join(' ').toLowerCase();
      return {row, category, entries, observations, configurations, search,
        counts:{issue:count('issue'),candidate:count('candidate'),verification:count('verification'),measurement:count('measurement')}};
    });
    if(searchMetadata){
      // The raw evaluation can veto older compiled recommendation data. Keep
      // the configuration for discovery and apply the veto to all consumers.
      searchMetadata={...searchMetadata,cases:searchMetadata.cases.map(c=>({...c,configurations:c.configurations.map(config=>{
        const {kind,id,recommendation_eligible}=config.record;
        if(recommendation_eligible!==false&&!(kind==='comparison'&&records.get(key(kind,id))?.recommendation_eligible===false))return config;
        return {...config,record:{...config.record,recommendation_eligible:false},recommendations:[]};
      })}))};
      const configs=new Map(searchMetadata.cases.flatMap(c=>c.configurations).map(c=>[c.id,c]));
      for(const c of cases)for(const config of c.configurations){
        config.searchConfig=configs.get(`${config.kind}:${config.recordId}:${config.sideId??0}`);
        if(config.searchConfig){
          config.platforms=config.searchConfig.platforms;
          const record=records.get(key(config.kind,config.recordId));
          Object.assign(config,modelIdentity(config.searchConfig,record?.model));
        }
        config.searchContext={aliases:searchMetadata.aliases,hardware_rules:searchMetadata.hardware_rules};
      }
    }
    return {relations,records,cases,search:searchMetadata,content:searchMetadata?.content||{}};
  }
  function retrieve(index,filters,options={}) {
    return Search.search(index.search,Object.fromEntries([...configurationFields.map(k=>[k,filters[k]||'']),['query',filters.q||'']]),options);
  }
  function filterCases(index, filters) {
    if (filters.version && !filters.library) return [];
    return index.cases.filter(c => (!filters.category || c.category === filters.category) &&
      (!filters.q || c.search.includes(filters.q.trim().toLowerCase())) &&
      c.configurations.some(config => configurationMatches(config,filters)));
  }
  const configurationFields=['hardware','model','model_size','library','version','task'];
  function configurationDifferences(config,filters) {
    const seriesDifference=filters.series&&seriesKey(config.series||'')!==seriesKey(filters.series)?['series']:[];
    if(config.searchConfig&&filters.hardwareMode==='platform'){
      const request=Search.normalizeRequest(Object.fromEntries(configurationFields.map(k=>[k,filters[k]||''])),config.searchContext);
      return [...seriesDifference,...Search.configurationDifferences(config.searchConfig,request)];
    }
    return [...seriesDifference,...configurationFields.filter(field=>filters[field] && !(
      field==='library' ? config.libraries.some(lib=>lib.name===filters.library) :
      field==='version' ? filters.library && config.libraries.some(lib=>lib.name===filters.library&&lib.version===filters.version) :
      field==='task' ? config.tasks.includes(filters.task) :
      field==='hardware' && filters.hardwareMode==='platform' ? config.platforms.includes(filters.hardware)||config.hardware===filters.hardware : config[field]===filters[field]))];
  }
  function configurationMatches(config,filters) {
    return !(filters.version&&!filters.library) && configurationDifferences(config,filters).length===0;
  }
  function assessCoverage(index,filters) {
    // Coverage ignores display-category and keyword filters. A case association
    // is not proof that every candidate was validated in the selected runtime.
    const request=Object.fromEntries(configurationFields.map(k=>[k,filters[k]||'']));
    request.hardwareMode=filters.hardwareMode;
    const selected=configurationFields.filter(k=>request[k]);
    const exact=filterCases(index,request);
    const complete=['hardware','model','library'].every(k=>request[k]);
    const workflowOnly=exact.length>0&&exact.every(c=>c.category==='workflow-benchmark');
    const status=!selected.length?'browse':!exact.length?'unrecorded':workflowOnly?'workflow-only':complete?'recorded':'partial-selection';
    const related=exact.length||selected.length<2?[]:index.cases.filter(c=>c.category!=='workflow-benchmark').map(c=>{
      const configs=c.configurations.map(config=>({config,missing:configurationDifferences(config,request)})).sort((a,b)=>a.missing.length-b.missing.length);
      return {case:c,...configs[0],matched:selected.length-(configs[0]?.missing.length||0)};
    }).filter(row=>row.matched>0&&row.missing.length>0).sort((a,b)=>b.matched-a.matched||a.case.row.id.localeCompare(b.case.row.id)).slice(0,3);
    return {status,complete,exact,related,selected};
  }
  function recommendConfiguration(index,filters) {
    if(index.search){
      const result=retrieve(index,filters,{allow_alternatives:!!filters.allowAlternatives}).recommendation;if(!result)return null;
      const c=index.cases.find(c=>c.row.id===result.case_id),raw=result.configuration;
      const config=c.configurations.find(config=>config.recordId===raw.record.id&&config.kind===raw.record.kind&&
        `${config.kind}:${config.recordId}:${config.sideId??0}`===raw.id);
      const canonical=name=>index.search.aliases.library[choiceKey(name)]||name;
      return {case:c,config,record:index.records.get(key(raw.record.kind,raw.record.id)),
        library:config.libraries.find(lib=>canonical(lib.name)===canonical(filters.library)),
        solution:result.candidate_id?index.records.get(key('candidate',result.candidate_id)):null,
        verification:result.verification_id?index.records.get(key('verification',result.verification_id)):null,
        scope:result.scope,differences:result.differences};
    }
    if (!['hardware','model','library'].every(field=>filters[field])) return null;
    // Hardware, model, library and task are fixed. Only the requested version
    // may fall back to a different recorded version of the same library.
    const stack={...filters,version:'',category:'',q:''},options=[];
    for (const c of index.cases.filter(c=>c.category!=='workflow-benchmark')) {
      for (const config of c.configurations.filter(config=>configurationMatches(config,stack))) {
        const record=c.observations.find(o=>o.kind===config.kind&&o.record.id===config.recordId).record;
        const library=config.libraries.find(lib=>lib.name===filters.library);
        const versionKnown=lib=>typeof lib.commit==='string'&&/^[a-f0-9]{40}$/i.test(lib.commit)||
          typeof lib.version==='string'&&!!lib.version.trim()&&!/^(unknown|not[- ]recorded|unspecified|latest|main|master|head|selected source|未记录|未知)$/i.test(lib.version.trim());
        if (!config.libraries.every(versionKnown)) continue;
        const add=(solution,verification)=>options.push({case:c,config,record,library,solution,verification,
          scope:verification?.scope||record.summary,
          differences:configurationDifferences(config,filters)});
        if (config.kind==='comparison') {
          // Collection alone is not a recommendation. Only an explicit whole-
          // record "passed" decision is supported; unknown acceptance stays out.
          const rows=record.comparisons?.filter(row=>row.side_ids?.includes(config.sideId))||[];
          const acceptancePassed=value=>value==='passed'||!!value&&typeof value==='object'&&(typeof value.passed==='boolean'?value.passed:/^(?:pass|passed|gap)$/i.test(String(value.verdict||'').trim()));
          if (record.recommendation_eligible!==false&&record.status==='completed'&&acceptancePassed(record.acceptance)&&
              record.scope_status!=='partial'&&record.whole_task_completed!==false&&
              rows.length&&rows.every(row=>row.metrics?.length&&Array.isArray(row.coverage)&&row.coverage.length&&
                row.coverage.some(count=>Number.isFinite(count.expected)&&count.expected>0)&&
                row.coverage.every(count=>Number.isFinite(count.observed)&&Number.isFinite(count.expected)&&count.expected>=0&&count.observed===count.expected))) add(null,null);
          continue;
        }
        if(record.status!=='validated'||!record.validation?.metrics?.length||!record.validation?.checks?.length||
            !Number.isFinite(record.validation.coverage?.expected)||record.validation.coverage.expected<=0||
            record.validation.coverage.observed!==record.validation.coverage.expected)continue;
        for (const entry of c.entries.filter(e=>e.kind==='candidate')) {
          const solution=index.records.get(key(entry.kind,entry.id)),d=solution.details;
          if (d.evidence_level!=='runtime-tested-in-scope'||['not-selected','selected-for-further-study'].includes(d.decision)||d.target.library!==filters.library) continue;
          if (d.target.version&&d.target.version!==library.version) continue;
          if (d.target.commit&&d.target.commit!==library.commit) continue;
          const verification=c.entries.filter(e=>e.kind==='verification').map(e=>index.records.get(key(e.kind,e.id))).find(v=>
            v.details.outcome==='scoped-checks-passed'&&
            v.details.sources.some(s=>s.kind==='repair'&&s.id===record.id&&s.pointer==='/validation/metrics')&&
            index.relations.links.some(l=>l.relation==='uses_workload'&&l.from.kind==='verification'&&l.from.id===v.id&&l.to.kind==='workload'&&
              index.records.get(key('workload',l.to.id))?.details.sources.some(s=>s.kind==='repair'&&s.id===record.id&&s.pointer==='/environment'))&&
            index.relations.links.some(l=>l.relation==='verifies'&&l.from.kind==='verification'&&l.from.id===v.id&&l.to.kind==='candidate'&&l.to.id===solution.id));
          if (verification) add(solution,verification);
        }
      }
    }
    return options.sort((a,b)=>a.differences.length-b.differences.length||Number(!!b.solution)-Number(!!a.solution)||
      (b.record.date||'').localeCompare(a.record.date||'')||a.record.id.localeCompare(b.record.id)||a.config.hardware.localeCompare(b.config.hardware))[0]||null;
  }
  function configurationIssues(index,filters) {
    const exactScope=Boolean(filters.hardware&&(filters.model||filters.series)&&filters.library);
    const found=new Map();
    for (const c of filterCases(index,{...filters,category:'',q:''}).filter(c=>c.category!=='workflow-benchmark')) {
      for (const entry of c.entries.filter(e=>e.kind==='issue')) {
        const issue=index.records.get(key(entry.kind,entry.id));
        if (!issue||found.has(issue.id)) continue;
        if (!exactScope&&issue.details.classification==='unconfirmed-hypothesis') continue;
        const documented=index.relations.links.filter(l=>l.relation==='documents'&&l.from.kind==='issue'&&l.from.id===issue.id&&l.to.kind==='repair').map(l=>l.to.id);
        let config=documented.length
          ? c.configurations.find(config=>config.kind==='repair'&&documented.includes(config.recordId)&&configurationMatches(config,filters))
          : null;
        if (!config&&!documented.length) {
          config=c.configurations.find(config=>configurationMatches(config,filters));
        }
        if (!config) continue;
        const record=index.records.get(key(config.kind,config.recordId))||null;
        const targets=index.relations.links.filter(l=>l.relation==='addresses'&&l.to.kind==='issue'&&l.to.id===issue.id&&l.from.kind==='candidate').map(l=>index.records.get(key('candidate',l.from.id))?.details.target.library).filter(Boolean);
        found.set(issue.id,{issue,case:c,config,record,libraries:[...new Set(record?.affected_library?[record.affected_library]:targets)]});
      }
    }
    const statusRank={fixed:0,partial:1,unresolved:2,unconfirmed:3};
    const classRank={'confirmed-defect':0,'numerical-discrepancy':1,'unconfirmed-hypothesis':2};
    const canonicalLib=name=>choiceKey(index.search?.aliases?.library?.[choiceKey(name)]||name);
    const wantedLib=filters.library?canonicalLib(filters.library):'';
    const targetRank=row=>{
      if(!wantedLib||!row.libraries.length)return 0;
      const direct=row.libraries.some(name=>{
        const short=String(name).split('/').at(-1);
        return canonicalLib(name)===wantedLib||canonicalLib(short)===wantedLib;
      });
      return direct?0:1;
    };
    return [...found.values()].map(row=>({...row,resolution:issueResolution(index,row)})).sort((a,b)=>
      targetRank(a)-targetRank(b)||
      (statusRank[a.resolution.status]??9)-(statusRank[b.resolution.status]??9)||
      (classRank[a.issue.details.classification]??9)-(classRank[b.issue.details.classification]??9)||
      (b.config.date||'').localeCompare(a.config.date||'')||
      a.issue.id.localeCompare(b.issue.id));
  }
  function issueResolution(index, {issue,case:c,config,record}) {
    // Resolution belongs to this issue and runtime, never to the whole case.
    if(issue.details.classification==='unconfirmed-hypothesis')return {status:'unconfirmed'};
    const links=index.relations.links;
    const linked=(relation,fromKind,fromId,toKind,toId)=>links.some(l=>l.relation===relation&&
      l.from.kind===fromKind&&l.from.id===fromId&&l.to.kind===toKind&&l.to.id===toId);
    const canonical=name=>index.search?.aliases.library[choiceKey(name)]||name;
    let partial=null;
    for(const entry of c.entries.filter(e=>e.kind==='candidate')) {
      const solution=index.records.get(key('candidate',entry.id)),d=solution.details;
      if(!linked('addresses','candidate',solution.id,'issue',issue.id)||d.evidence_level!=='runtime-tested-in-scope'||d.decision==='not-selected')continue;
      const library=config?.libraries.find(lib=>canonical(lib.name)===canonical(d.target.library)&&
        (!d.target.version||d.target.version===lib.version)&&(!d.target.commit||d.target.commit===lib.commit));
      if(!library)continue;
      let support=config.searchConfig?.recommendations.find(r=>r.candidate_id===solution.id);
      if(!index.search){
        const isolated={...index,cases:[{...c,configurations:[config],entries:c.entries.filter(e=>e.kind!=='candidate'||e.id===solution.id)}]};
        const result=recommendConfiguration(isolated,{hardware:config.hardware,model:config.model,library:library.name,version:library.version,task:config.tasks[0]});
        if(result?.solution?.id===solution.id)support={verification_id:result.verification.id};
      }
      if(support)return {status:'fixed',solution,verification:index.records.get(key('verification',support.verification_id))};
      const verification=record&&config.kind==='repair'?c.entries.filter(e=>e.kind==='verification').map(e=>index.records.get(key('verification',e.id))).find(v=>
        v.details.outcome==='partial'&&linked('verifies','verification',v.id,'candidate',solution.id)&&
        v.details.sources.some(s=>s.kind==='repair'&&s.id===record.id&&['/validation/metrics','/validation/acceptance'].includes(s.pointer))&&
        links.some(l=>l.relation==='uses_workload'&&l.from.kind==='verification'&&l.from.id===v.id&&l.to.kind==='workload'&&
          index.records.get(key('workload',l.to.id))?.details.sources.some(s=>
            s.kind==='repair'&&s.id===record.id&&s.pointer==='/environment'||
            s.file&&s.sha256&&v.details.sources.some(vs=>vs.file===s.file&&vs.sha256===s.sha256)))):null;
      if(verification)partial={status:'partial',solution,verification};
    }
    const searchCase=index.search?.cases?.find(sc=>sc.id===c.row.id);
    if(searchCase?.solutions?.length){
      const v5Match=searchCase.solutions.find(s=>
        (s.issue_ids||[]).includes(issue.id)&&(
          s.solution_type==='upgrade'||
          s.verification_summary?.patched?.verdict==='pass'||
          ((s.verification_summary?.metrics?.length||0)>0&&s.verification_summary?.patched?.verdict!=='fail')
        )
      );
      if(v5Match){
        const solution=index.records.get(key('candidate',v5Match.id))||{id:v5Match.id,details:{solution_type:v5Match.solution_type,target:v5Match.target||{}}};
        return {status:'fixed',solution,verification:null,v5:v5Match};
      }
    }
    // Partial checks establish neither complete resolution nor universal improvement.
    return partial||{status:'unresolved'};
  }
  function issueSolutions(index,c,filters,issueId) {
    const issue=c.entries.some(e=>e.kind==='issue'&&e.id===issueId)?index.records.get(key('issue',issueId)):null;
    if(!issue)return null;
    const row=configurationIssues(index,filters).find(r=>r.issue.id===issueId&&r.case.row.id===c.row.id);
    const resolution=row?.resolution||(c.configurations[0]?issueResolution(index,{issue,case:c,config:c.configurations[0],record:null}):{status:issue.details.classification==='unconfirmed-hypothesis'?'unconfirmed':'unresolved'});
    const solutions=c.entries.filter(e=>e.kind==='candidate'&&index.relations.links.some(l=>l.relation==='addresses'&&
      l.from.kind==='candidate'&&l.from.id===e.id&&l.to.kind==='issue'&&l.to.id===issueId)).map(e=>index.records.get(key('candidate',e.id)));
    const primary=resolution.status==='fixed'?resolution.solution:null;
    return {issue,resolution,primary,config:row?.config,alternatives:solutions.filter(s=>s.id!==primary?.id)};
  }
  let loading;
  let solutionResultIndex;
  let upstreamStatusCache;
  const solutionEvidence=new Map();
  async function fetchCaseData(path) {
    const response=await fetch('./'+path,{cache:'no-cache'});
    if(!response.ok)throw new Error('HTTP '+response.status);
    return response;
  }
  function loadUpstreamByCase() {
    if(upstreamStatusCache)return upstreamStatusCache;
    upstreamStatusCache=Promise.all([
      fetchCaseData('data/upstream.json').then(r=>r.json()).catch(()=>null),
      fetchCaseData('data/public-pr-status.json').then(r=>r.json()).catch(()=>null),
    ]).then(([up,prStatus])=>{
      const map=new Map();
      const prs=prStatus?.pull_requests||{};
      const eventsById=new Map();
      for(const ev of (up?.events||[])){
        if(!eventsById.has(ev.contribution_id))eventsById.set(ev.contribution_id,[]);
        eventsById.get(ev.contribution_id).push(ev);
      }
      for(const c of (up?.contributions||[])){
        if(!c?.case_id)continue;
        const live=prs[c.url]?.state||prs[(c.url||'').toLowerCase()]?.state;
        const evs=eventsById.get(c.id)||[];
        const base=live||evs.at(-1)?.status||'open';
        const ti=c.tracking_issue;
        const state=base==='closed'&&ti&&ti.state==='open'?'issue_review':base==='submitted'?'open':base;
        if(!map.has(c.case_id))map.set(c.case_id,[]);
        map.get(c.case_id).push({state,url:c.url,number:c.number,project:c.project,repository:c.repository,tracking_issue:ti||null});
      }
      return map;
    }).catch(()=>new Map());
    return upstreamStatusCache;
  }
  function loadSolutionResults() {
    return solutionResultIndex??=(fetchCaseData('data/solution-results.json').then(response=>response.json())
      .catch(error=>{solutionResultIndex=null;throw error;}));
  }
  function loadSolutionEvidence(file,sha256) {
    if(!/^evidence\/[a-z0-9][a-z0-9._-]*\.json$/i.test(file)||!sha256)return Promise.reject(new Error('Missing evidence pin'));
    const cacheKey=key(file,sha256);
    if(!solutionEvidence.has(cacheKey))solutionEvidence.set(cacheKey,fetchCaseData(file).then(async response=>{
      const bytes=await response.arrayBuffer();
      const hash=Array.from(new Uint8Array(await global.crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
      if(hash!==sha256)throw new Error('Evidence hash mismatch');
      return JSON.parse(new TextDecoder().decode(bytes));
    }).catch(error=>{solutionEvidence.delete(cacheKey);throw error;}));
    return solutionEvidence.get(cacheKey);
  }
  function pointerValue(doc,pointer) {
    return pointer.split('/').slice(1).reduce((value,part)=>{
      const field=part.replace(/~1/g,'/').replace(/~0/g,'~');
      return value!=null&&Object.hasOwn(value,field)?value[field]:undefined;
    },doc);
  }
  const sourceCovers=(source,pointer)=>source.pointer===pointer||pointer.startsWith(source.pointer+'/');
  const reportLink=(c,kind,id,filters={},issue='',solution='')=>{
    const params=new URLSearchParams({[kind]:id});
    for(const field of [...configurationFields,'series'])if(filters[field])params.set(field,filters[field]);
    if(filters.allowAlternatives)params.set('alternatives','1');
    if(filters.showingExample)params.set('example','1');
    if(Number.isSafeInteger(filters.evaluationPage)){
      params.set('from','evaluations');
      if(!filters.library)params.set('library','');
      params.set('page',filters.evaluationPage+1);
      if(filters.category)params.set('category',filters.category);
    }
    if(issue)params.set('issue',issue);
    if(solution)params.set('solution',solution);
    return `#/report/${encodeURIComponent(c.row.id)}?${params}`;
  };
  // Only reuse recommendation entries explicitly compiled for the matched configuration.
  // A series is a discovery filter, never a new scope for an evidence claim.
  function seriesRecommendations(index,filters) {
    const groups=new Map(),namedCheckpoints=new Map();
    const canonical=name=>index.search.aliases.library[choiceKey(name)]||name;
    for(const c of index.cases){
      if(c.category==='workflow-benchmark')continue;
      for(const config of c.configurations){
        const metadata=config.searchConfig;
        if(!metadata||metadata.record?.recommendation_eligible===false||!configurationMatches(config,{...filters,model:''}))continue;
        const type=({dense:'Dense',moe:'MoE',ngram:'N-gram'})[config.type];
        const base=type||'unknown';
        if((base==='unknown'||base==='N-gram')&&metadata.model){
          if(!namedCheckpoints.has(base))namedCheckpoints.set(base,new Set());
          namedCheckpoints.get(base).add(metadata.model);
        }
        const exactFrameworks=new Set(metadata.frameworks.map(canonical));
        const libraries=config.libraries.filter(lib=>exactFrameworks.has(canonical(lib.name))&&
          (!filters.library||canonical(lib.name)===canonical(filters.library))&&(!filters.version||lib.version===filters.version));
        const record=index.records.get(key(config.kind,config.recordId));
        const rows=[];
        for(const support of metadata.recommendations){
          const binding=support.verification_id&&support.candidate_id?verificationBindings(index,c).find(b=>
            b.verification.id===support.verification_id&&b.solution.id===support.candidate_id&&
            b.verification.details.sources.some(s=>s.kind==='repair'&&s.id===config.recordId&&s.pointer==='/validation/metrics')):null;
          if(config.kind==='repair'&&!binding)continue;
          const intervention=config.settings.precision_intervention;
          const adaptation=[intervention,binding?.solution.details.title,binding?.solution.details.strategy]
            .filter(v=>typeof v==='string'&&v).join(' ');
          // Special features come only from structured architecture metadata and
          // are promoted to a separate group only with matching adaptation evidence.
          const traits=type?(config.traits||[]).filter(trait=>adaptation&&choiceKey(adaptation).includes(choiceKey(trait))):[];
          const architecture=traits.length?[base,...traits].join(' · '):base;
          for(const library of libraries){
            if(support.library_keys?.length&&!support.library_keys.includes(choiceKey(canonical(library.name))))continue;
            rows.push({architecture,c,config,record,library,binding,scope:support.scope});
          }
        }
        if(!rows.length&&!groups.has(base))groups.set(base,new Map());
        for(const row of rows){
          if(!groups.has(row.architecture))groups.set(row.architecture,new Map());
          const signature=JSON.stringify([metadata.id,canonical(row.library.name),row.library.version,row.binding?.solution.id]);
          groups.get(row.architecture).set(signature,row);
        }
      }
    }
    return [...groups].sort(([a],[b])=>a==='unknown'?1:b==='unknown'?-1:a.localeCompare(b))
      .map(([architecture,rows])=>({architecture,checkpoints:[...(namedCheckpoints.get(architecture)||[])],rows:[...rows.values()].sort((a,b)=>
        Number(!!b.binding)-Number(!!a.binding)||(b.record.date||'').localeCompare(a.record.date||'')||a.record.id.localeCompare(b.record.id))}));
  }
  const verificationBindings=(index,c)=>{
    const members=new Set(c.entries.map(e=>key(e.kind,e.id)));
    return index.relations.links.flatMap(link=>link.relation==='verifies'&&link.from.kind==='verification'&&link.to.kind==='candidate'&&
      members.has(key('verification',link.from.id))&&members.has(key('candidate',link.to.id))?
      [{verification:index.records.get(key('verification',link.from.id)),solution:index.records.get(key('candidate',link.to.id))}]:[]);
  };
  const caseRepairs=c=>new Map(c.observations.filter(o=>o.kind==='repair').map(o=>[o.record.id,o.record]));
  async function resolveResultGroup(group,bindings,repairs,tx) {
    const rows=bindings.filter(({verification})=>Object.hasOwn(group.results,verification.id));
    if(!rows.length)return null;
    const pins=new Set(rows.flatMap(({verification})=>verification.details.sources.filter(s=>s.file===group.file).map(s=>s.sha256)));
    if(pins.size!==1)throw new Error('Expected one evidence pin');
    const evidence=await loadSolutionEvidence(group.file,[...pins][0]);
    const columns=rows.map(({solution,verification})=>{
      const spec=group.results[verification.id],sources=verification.details.sources;
      const metrics=group.metrics.map(({label,unit,path,recordMetric,relative})=>{
        const before=relative?1:pointerValue(evidence,group.baseline+path);
        let after;
        if(spec.repair&&sources.some(s=>s.kind==='repair'&&s.id===spec.repair&&s.pointer==='/validation/metrics')){
          const metric=repairs.get(spec.repair)?.validation?.metrics?.find(m=>m.id===recordMetric);
          if(metric?.before===before)after=metric.after;
        }else if(spec.pointer&&sources.some(s=>s.file===group.file&&sourceCovers(s,spec.pointer+path))){
          after=pointerValue(evidence,spec.pointer+path);
        }
        return {label:tx(label.zh,label.en),unit,before,after};
      });
      if(!metrics.every(m=>Number.isFinite(m.before)&&Number.isFinite(m.after)))throw new Error('Incomplete candidate measurements');
      return {solution,verification,metrics};
    });
    return {label:tx(group.label.zh,group.label.en),columns};
  }
  const indexFiles=['relations','evaluations','repairs','content','frameworks','search-index'];
  const indexUrl=name=>'./data/'+name+'.json';
  function loadIndex(renewed=false) {
    if (!loading) loading = Promise.all(indexFiles.map(async name=>({name,...await global.NumericBridgeCatalog.load(indexUrl(name))})))
      .then(async entries=>{
        const metadata=entries.at(-1).document;
        const pins=new Map(metadata.sources.map(source=>[source.file,source.sha256]));
        const checked=await Promise.all(entries.slice(0,-1).map(async entry=>{
          const hash=Array.from(new Uint8Array(await global.crypto.subtle.digest('SHA-256',new TextEncoder().encode(entry.text)))).map(v=>v.toString(16).padStart(2,'0')).join('');
          return pins.get('data/'+entry.name+'.json')===hash;
        }));
        if(checked.some(ok=>!ok)){
          for(const name of indexFiles)global.NumericBridgeCatalog.forget(indexUrl(name));
          if(!renewed){loading=null;return loadIndex(true);}
          throw new Error('Search metadata does not match the current catalog.');
        }
        return buildIndex(...entries.slice(0,3).map(entry=>entry.document),metadata);
      }).catch(error => {loading=null; throw error;});
    return loading;
  }
  async function loadCoverage() {
    const {search} = await loadIndex();
    const configs = search.cases.filter(c => c.category !== 'workflow-benchmark').flatMap(c => c.configurations);
    const unique = values => [...new Set(values)].sort((a,b) => a.localeCompare(b,'en',{numeric:true}));
    const hardware = new Map();
    for (const platform of unique(configs.flatMap(c => c.platforms))) {
      const [key,label] = choiceGroup('hardware',platform) || ['other',''];
      if (!hardware.has(key)) hardware.set(key,{key,label,platforms:[]});
      hardware.get(key).platforms.push(platform);
    }
    const order = [...choiceGroups.hardware.map(([key]) => key),'other'];
    return {
      hardware: order.flatMap(key => hardware.has(key) ? [hardware.get(key)] : []),
      frameworks: Object.fromEntries(['inference','sft','rl','diffusion'].map(task =>
        [task,unique(configs.filter(c => c.tasks.includes(task)).flatMap(c => c.frameworks))]))
    };
  }
  async function mount(root, hash, options={}, retry=false) {
    const tx=(zh,en)=>options.lang==='en'?en:zh;
    const icon=name=>`<svg class="ico" aria-hidden="true"><use href="#nf-i-${name}"/></svg>`;
    root._lifecycleCleanup?.();
    const stamp={},mountHash=location.hash,returnFocus=root._caseReturnFocus;
    root._caseReturnFocus=null;
    root._lifecycleRequest=stamp;
    const active=()=>root._lifecycleRequest===stamp&&!root.hidden;
    const mounting=()=>active()&&location.hash===mountHash;
    root._lifecycleCleanup=()=>{root._lifecycleRequest=null;};
    root.innerHTML=`<div class="wrap lc-page"><header class="lc-intro"><h1 class="work-title"><span class="work-title-mark">${icon('book')}</span><span>${tx('精度案例库','Precision Case Library')}</span></h1><a class="link" href="#/records">${tx('查看全部记录','Browse all records')} →</a></header>
      <div class="lc-discovery lc-skeleton" aria-busy="true"><div class="lc-demand" aria-hidden="true"><i></i><i></i><i></i></div><div class="lc-problems"><p role="status">${tx('正在准备配置和案例索引…','Preparing configurations and the case index…')}</p><div aria-hidden="true"><i></i><i></i></div></div></div></div>`;
    let index,acknowledgments=[],refreshCredits,upstreamByCase=new Map(),refreshUpstream;
    loadAcknowledgments().then(entries=>{
      if(active()&&Array.isArray(entries)){acknowledgments=entries;refreshCredits?.();}
    }).catch(()=>{});
    loadUpstreamByCase().then(map=>{
      if(active()&&map instanceof Map){upstreamByCase=map;refreshUpstream?.();}
    }).catch(()=>{});
    try {index=await loadIndex();} catch(error) {
      if(!mounting())return;
      root.innerHTML=`<div class="wrap lc-error" role="alert"><h1>${tx('案例库暂时无法读取','Case library unavailable')}</h1><p>${esc(error.message?.endsWith(': request timed out')?tx('加载数据超时，请检查网络后重试。','Loading the catalog timed out. Check your connection and try again.'):error.message)}</p><button class="btn" data-retry>${tx('重试','Retry')}</button></div>`;
      const button=root.querySelector('[data-retry]');
      button.onclick=()=>mount(root,hash,options,true);
      if(retry&&document.activeElement===document.body)button.focus({preventScroll:true});
      return;
    }
    if(!mounting())return;
    const state=Object.fromEntries(configurationFields.map(k=>[k,hash.q.get(k)||'']));
    try{Object.assign(state,Search.normalizeRequest(Object.fromEntries(configurationFields.map(k=>[k,state[k]])),index.search));delete state.query;}
    catch(error){root.innerHTML=`<div class="wrap lc-error"><h1>${tx('请核对检索条件','Check the search request')}</h1><p>${esc(error.message)}</p><a href="#/cases">${tx('清除条件重新选择','Clear filters and choose again')}</a></div>`;return;}
    // 'model' retains its previous exact/architecture-filter semantics.
    state.series=state.model?'':(hash.q.get('series')||'').trim();
    state.q='';
    let allowAlternatives=hash.q.get('alternatives')==='1';
    state.hardwareMode='platform';
    const requested=hash.arg||hash.q.get('id')||'',requestedIssue=hash.q.get('issue')||'';
    let selected='',selectedIssue='',selectedSolutionId='';
    let caseReturn=requested?history.state?.numericBridgeCaseReturn:null;
    if(!state.library)state.version='';
    const get=(kind,id)=>index.records.get(key(kind,id));
    const description=(kind,row)=>Search.describe(index,kind,row.id,options.lang||'zh',
      {title:row.details?.title||row.title||row.id});
    const compareEvaluations=({record:a},{record:b})=>(b.date||'').localeCompare(a.date||'')||a.id.localeCompare(b.id);
    const badge=(text,cls='')=>`<span class="lc-badge ${cls}">${esc(text)}</span>`;
    const verificationLabels={
      'scoped-checks-passed':tx('检查通过','Checks passed'),partial:tx('部分检查通过','Some checks passed'),
      'mixed-results':tx('指标有取舍','Mixed results'),'not-adopted':tx('未采用','Not adopted'),
      'not-runtime-tested':tx('未运行验证','Not runtime tested'),
      'further-testing':tx('待进一步验证','Further testing planned'),
      'no-verification':tx('暂无验证记录','No verification recorded')};
    const verificationBadge=outcome=>{
      const passed=outcome==='scoped-checks-passed',untested=outcome==='not-runtime-tested';
      const icon=passed?'<path d="m3 7 3 3 5-6"/>':untested?'<circle cx="7" cy="7" r="5"/><path d="M7 4v3l2 1"/>':'';
      const tone=passed?' lc-verification-passed':untested?' lc-verification-untested':'';
      return `<span class="lc-verification${tone}">${icon?`<svg viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${icon}</svg>`:''}${esc(verificationLabels[outcome]||outcome)}</span>`;
    };
    const resolutionBadge=r=>badge({fixed:tx('有实测方案','Tested fix'),partial:tx('部分验证','Partially verified'),unresolved:tx('待修复','Open'),unconfirmed:tx('待确认','Unconfirmed')}[r.status],`lc-resolution lc-resolution-${r.status}`);
    const resolutionNote=r=>r.status==='fixed'?(['patch','backport'].includes(r.solution?.details?.solution_type)?tx('需本地补丁','Local patch required'):r.solution?.details?.solution_type==='upgrade'?tx('官方已修复 · 可升级','Fixed upstream · Upgrade'):''):
      '';
    const unique=values=>[...new Set(values.filter(v=>v!==null&&v!==undefined&&v!==''))].sort((a,b)=>String(a).localeCompare(String(b)));
    const catalogCases=index.cases.filter(c=>c.category!=='workflow-benchmark');
    const configs=catalogCases.flatMap(c=>c.configurations);
    const canonical=(field,value)=>index.search.aliases[field]?.[choiceKey(value)]||value;
    const defaultFramework=canonical('library','vLLM');
    const resetFilters=()=>{for(const field of configurationFields)state[field]='';state.series='';state.library=defaultFramework;};
    const example=hash.q.get('example')==='1'&&index.search.cases.flatMap(c=>c.configurations.filter(config=>config.recommendations.length))
      .sort((a,b)=>(b.date||'').localeCompare(a.date||'')||a.id.localeCompare(b.id))
      .flatMap(config=>config.libraries.filter(lib=>config.frameworks.includes(canonical('library',lib.name))&&
        config.recommendations.some(support=>!support.library_keys||support.library_keys.some(k=>lib.keys.includes(k))))
        .map(lib=>({hardware:config.platforms[0],model:config.model,model_size:'',library:canonical('library',lib.name),version:lib.version||'',task:config.tasks[0]||''})))
      .find(request=>recommendConfiguration(index,request));
    let showingExample=!!example&&hash.q.get('example')==='1'&&configurationFields.every(field=>state[field]===example[field]);
    if(!requested&&!hash.q.size)resetFilters();
    const labels={hardware:tx('硬件平台','Hardware'),model:tx('模型','Model'),model_size:tx('参数量','Parameter count'),library:tx('框架','Framework'),task:tx('任务','Task'),version:tx('框架版本','Framework version')};
    const selectorKeys=['hardware','model','library','version'];
    const frameworkGroups=[['sft',tx('训练','Training')],['inference',tx('推理','Inference')],['rl','RL'],['diffusion',tx('扩散/视频','Diffusion')]];
    const taskLabel=value=>({inference:tx('推理','Inference'),sft:'SFT',rl:'RL',diffusion:tx('扩散/视频','Diffusion')}[value]||value);
    const display=(field,value)=>field==='model'&&value==='unclassified'?tx('未分类','Unclassified'):
      field==='model_size'?({tiny:tx('Tiny / 自定义','Tiny / custom'),unknown:tx('未记录','Not recorded')}[value]||
        (/^\d+$/.test(value)?new Intl.NumberFormat().format(BigInt(value)):value)):value;
    function libraryVersion(lib) {
      const {number,kind}=versionParts(lib);
      if(kind==='source')return number?`${number} · ${tx('源码','Source')}`:tx('源码版本','Source build');
      return kind==='build'?`${number} · ${tx('构建版','Build')}`:number;
    }
    const requestedVersion=value=>libraryVersion({version:value})||tx('指定版本','Selected version');
    root.innerHTML=`<div class="wrap lc-page">
      <header class="lc-intro"><h1 class="work-title" tabindex="-1"><span class="work-title-mark">${icon('book')}</span><span>${tx('精度案例库','Precision Case Library')}</span></h1><a class="link" href="#/records">${tx('查看全部记录','Browse all records')} <span aria-hidden="true">→</span></a></header>
      <div class="lc-discovery"><aside class="lc-demand" aria-label="${tx('目标配置','Target configuration')}"><div class="lc-demand-head"><h2>${icon('sliders')}${tx('目标配置','Target configuration')}</h2><button type="button" class="btn sm ghost" data-reset>${icon('cycle')}${tx('重置','Reset')}</button></div><div class="lc-selectors"></div></aside>
      <section class="lc-results" aria-label="${tx('配置结果','Configuration results')}"><section class="lc-recommendation" aria-live="polite"></section><section class="lc-problems lc-related"><h2>${tx('相关问题','Related issues')}</h2><div class="lc-module-body"><div class="lc-list"></div></div></section><section class="lc-problems" data-model-records></section></section></div>
      <dialog class="lc-option-dialog" aria-labelledby="lc-option-title"><div class="lc-modal-bar"><h2 id="lc-option-title"></h2><button type="button" class="iconbtn" data-options-close aria-label="${tx('关闭选项','Close options')}">×</button></div><div class="lc-option-body"><label class="lc-option-search"><svg class="lc-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><span class="sr">${tx('搜索选项','Search options')}</span><input type="search" data-options-search placeholder="${tx('搜索或输入名称','Search or enter a name')}"></label><div class="lc-option-grid" data-options-list></div></div></dialog>
      <dialog class="lc-case-dialog" aria-labelledby="lc-case-title"><div class="lc-modal-bar"><span>${tx('案例详情','Case detail')}</span><div class="lc-detail-actions"><button class="btn sm" type="button" data-copy>${tx('复制链接','Copy link')}</button><button type="button" class="iconbtn" data-detail-close aria-label="${tx('关闭案例详情','Close case detail')}">×</button></div></div><article class="lc-detail" id="lc-detail"></article></dialog><dialog class="lc-evidence-drawer" aria-labelledby="lc-evidence-title"><div class="lc-modal-bar"><h2 id="lc-evidence-title" tabindex="-1">${tx('实测配置','Tested settings')}</h2><button type="button" class="iconbtn" data-evidence-close aria-label="${tx('关闭配置','Close settings')}">×</button></div><div class="lc-evidence-body" data-evidence-body></div></dialog></div>`;
    const list=root.querySelector('.lc-list'),detail=root.querySelector('.lc-detail'),dialog=root.querySelector('.lc-case-dialog'),optionDialog=root.querySelector('.lc-option-dialog');
    const cleanHardware=raw=>globalThis.NumericBridgeHardware?.displayHardware?globalThis.NumericBridgeHardware.displayHardware(raw):raw;
    const syncLegendSelection=field=>{
      const box=root.querySelector(`[data-choices="${field}"]`);
      const summary=box?.closest('.lc-select-field')?.querySelector('legend .lc-selection');
      if(!summary)return;
      summary.hidden=!!box.querySelector(`[data-choose-field="${field}"][aria-pressed="true"]:not([hidden])`);
    };
    const previewWidths=new WeakMap();
    const previewResize=new ResizeObserver(entries=>{
      for(const {target} of entries){
        const width=target.clientWidth;
        if(width===previewWidths.get(target))continue;
        previewWidths.set(target,width);
        fitPreviewChoices(target);
        const field=target.dataset.choices||target.closest('[data-choices]')?.dataset.choices;
        if(field==='library'||field==='version')syncLegendSelection(field);
      }
    });
    let lastTrigger=null,activeField='',optionReturn=null,detailHash='',closingDetail=false,copyAttempt;
    const heading=root.querySelector('.lc-intro h1');
    const evidenceDrawer=root.querySelector('.lc-evidence-drawer');
    const updateLock=()=>document.body.classList.toggle('locked',dialog.open||optionDialog.open||evidenceDrawer.open);
    let evidenceTrigger=null;
    evidenceDrawer.querySelector('[data-evidence-close]').onclick=()=>evidenceDrawer.close();
    evidenceDrawer.addEventListener('close',()=>{updateLock();if(evidenceTrigger?.isConnected)evidenceTrigger.focus({preventScroll:true});evidenceTrigger=null;});
    evidenceDrawer.addEventListener('click',event=>{
      if(event.target!==evidenceDrawer)return;
      const {left,right,top,bottom}=evidenceDrawer.getBoundingClientRect();
      if(event.clientX<left||event.clientX>right||event.clientY<top||event.clientY>bottom)evidenceDrawer.close();
    });
    const caseButtons=()=>[...root.querySelectorAll('[data-case]')];
    const matchingButtons=(id,issue)=>caseButtons().filter(button=>button.dataset.case===id&&(button.dataset.issue||'')===issue);
    const focusVisible=(element,preventScroll=true)=>{
      if(!element?.isConnected||!element.getClientRects().length)return false;
      element.focus({preventScroll});
      return document.activeElement===element;
    };
    const focusCaseReturn=({id,issue,ordinal},trigger)=>{
      const matches=matchingButtons(id,issue),opener=matches[ordinal??0];
      // A list remount can re-collapse the group that contained the opener.
      const group=ordinal!=null&&opener?.closest('details:not([open])');
      if(group)group.open=true;
      if(!focusVisible(trigger)&&!focusVisible(opener,ordinal==null)&&!matches.some(button=>focusVisible(button)))focusVisible(heading);
    };
    root._lifecycleCleanup=()=>{
      if(!active())return;
      if(caseReturn?.hash===location.hash)root._caseReturnFocus=caseReturn;
      previewResize.disconnect();root._lifecycleRequest=null;
      if(optionDialog.open)optionDialog.close();if(dialog.open)dialog.close();updateLock();
    };
    document.fonts.ready.then(()=>{if(active())root.querySelectorAll('[data-preview-rows]').forEach(fitPreviewChoices);});
    dialog.addEventListener('close',()=>{
      if(!active()||dialog.open)return;
      updateLock();
      if(location.hash!==detailHash)return;
      copyAttempt=null;refreshCredits=null;
      list.querySelectorAll('[data-case]').forEach(b=>b.setAttribute('aria-expanded','false'));
      focusCaseReturn({id:selected,issue:selectedIssue},lastTrigger);
      // A locally opened detail has a real list entry immediately behind it.
      // Shared links do not: closing one must never send the visitor away.
      if(caseReturn){closingDetail=true;history.back();return;}
      selected=selectedIssue=selectedSolutionId='';writeURL();
    });
    root.querySelector('[data-detail-close]').onclick=()=>dialog.close();
    const copyLink=dialog.querySelector('[data-copy]');
    const resetCopy=()=>{copyAttempt=null;copyLink.textContent=tx('复制链接','Copy link');};
    copyLink.onclick=async()=>{
      const attempt=copyAttempt={},url=location.href;
      let text;
      try{await navigator.clipboard.writeText(url);text=tx('已复制','Copied');}
      catch(_){text=tx('请复制地址栏链接','Copy the address-bar URL');}
      if(active()&&dialog.open&&attempt===copyAttempt&&location.href===url)copyLink.textContent=text;
    };
    root.querySelector('[data-options-close]').onclick=()=>optionDialog.close();
    optionDialog.addEventListener('close',()=>{
      if(!active()||optionDialog.open)return;
      updateLock();
      const restore=optionReturn;optionReturn=null;
      if(restore&&!focusVisible(restore.trigger))focusChoice(restore.field);
    });
    for(const modal of [dialog,optionDialog])modal.addEventListener('click',event=>{const rect=modal.getBoundingClientRect();if(event.target===modal&&(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom))modal.close();});
    function valuesFor(field) {
      if(field==='hardware')return unique(configs.flatMap(c=>c.platforms));
      if(field==='model')return unique([...new Map(configs.filter(c=>c.series).map(c=>[seriesKey(c.series),c.series])).values()]);
      if(field==='version')return unique(configs.filter(c=>c.searchConfig?.frameworks.includes(state.library)&&
        (!state.task||c.tasks.includes(state.task)))
        .flatMap(c=>c.libraries.filter(lib=>canonical('library',lib.name)===state.library).map(lib=>lib.version)));
      return [];
    }
    const rankedChoices=(field,values,task='')=>values.map(value=>({value,count:filterCases({cases:catalogCases},
      {hardwareMode:state.hardwareMode,task,[field==='model'?'series':field]:value}).length}))
      .sort((a,b)=>b.count-a.count||a.value.localeCompare(b.value)).map(row=>row.value);
    const previews=Object.fromEntries(['hardware','model'].map(field=>[field,rankedChoices(field,valuesFor(field)).slice(0,field==='hardware'?5:4)]));
    const frameworkCatalog=new Map(frameworkGroups.map(([task])=>[task,unique(configs.filter(c=>c.tasks.includes(task)).flatMap(c=>c.searchConfig?.frameworks||[]))]));
    const frameworkPreviews=new Map([...frameworkCatalog].map(([task,values])=>[task,rankedChoices('library',values,task)]));
    const selectionLabel=text=>text?`<span class="lc-selection" title="${esc(text)}">${esc(text)}</span>`:'';
    function hardwareMark(value) {
      const vendor=choiceGroup('hardware',value)?.[0];
      if(vendor==='nvidia')return '<img class="lc-vendor-logo" src="./assets/nvidia.svg" alt="" aria-hidden="true" width="22" height="22">';
      if(vendor==='ascend')return '<img class="lc-vendor-logo" src="./assets/ascend-mark.svg" alt="" aria-hidden="true" width="22" height="22">';
      if(vendor==='moore')return '<img class="lc-vendor-logo" src="./assets/moore-threads-mark.png" alt="" aria-hidden="true" width="22" height="22">';
      if(value==='CPU')return '<svg class="lc-vendor-logo" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M8 1v4m8-4v4M8 19v4m8-4v4M1 8h4m-4 8h4m14-8h4m-4 8h4"/></svg>';
      return '';
    }
    function modelMark(value) {
      if(!value)return '';
      const family=choiceGroup('model',value)?.[0];
      if(family==='nvidia')return hardwareMark('NVIDIA');
      if(family)return `<svg class="lc-model-logo" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><use href="./assets/model-logos.svg#${family}"></use></svg>`;
      return '<svg class="lc-model-logo" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9ZM4 7.5l8 4.5 8-4.5M12 12v9"/></svg>';
    }
    function moreChoice(field) {
      return `<button class="pill lc-choice lc-more" type="button" data-selector-more="${field}" aria-label="${tx('更多','More')} ${labels[field]}" aria-haspopup="dialog" title="${tx('更多选项','More options')}">…</button>`;
    }
    function bindChoices(box,field) {
      box.querySelectorAll('[data-choose-field]').forEach(button=>button.onclick=()=>choose(field,button.dataset.value,button.dataset.task,button.hasAttribute('data-model-series')));
      box.querySelector('[data-selector-more]')?.addEventListener('click',event=>openOptions(field,event.currentTarget));
    }
    function fitPreviewChoices(row) {
      const maxRows=Number(row.dataset.previewRows);
      const focused=row.contains(document.activeElement)?document.activeElement:null;
      const buttons=[...row.children],toggle=buttons.pop();
      for(const button of buttons)button.hidden=false;
      toggle.hidden=true;
      const tops=buttons.map(button=>button.offsetTop);
      const rows=[...new Set(tops)];
      if(rows.length>maxRows){
        const lastRow=rows[maxRows-1];
        buttons.forEach((button,i)=>{button.hidden=tops[i]>lastRow;});
        toggle.hidden=false;
        // Make room for the overflow button on the last visible row.
        let last=tops.lastIndexOf(lastRow);
        while(last>=0&&toggle.offsetTop>lastRow)buttons[last--].hidden=true;
      }
      const summary=row.previousElementSibling?.querySelector('.lc-selection');
      if(summary)summary.hidden=buttons.some(button=>!button.hidden&&button.getAttribute('aria-pressed')==='true');
      if(focused){
        const next=focused.hidden?(!toggle.hidden?toggle:buttons.find(b=>!b.hidden&&b.getAttribute('aria-pressed')==='true')||buttons.find(b=>!b.hidden)):focused;
        if(next!==document.activeElement)next?.focus({preventScroll:true});
      }
    }
    function paintFrameworks(box,query,expanded) {
      const term=choiceKey(query),alias=choiceKey(canonical('library',query));
      const choice=(task,library,label=library)=>`<button class="pill lc-choice" type="button" data-choose-field="library" data-task="${task}" data-value="${esc(library)}" aria-pressed="${state.library===library&&(state.task===task||(!state.task&&!!library))}"><span>${esc(label)}</span></button>`;
      const matches=list=>list.filter(name=>!term||choiceKey(name)===alias||choiceKey(name).includes(term));
      const groups=frameworkGroups.map(([task,label])=>{
        const names=matches((expanded?frameworkCatalog:frameworkPreviews).get(task));
        const all=expanded&&!term?choice(task,'',tx('全部','All')):'';
        if(!names.length&&!all)return '';
        const summary=!expanded&&state.task===task?selectionLabel(state.library||tx('全部','All')):'';
        const more=tx(`更多${label}框架`,`More ${label} frameworks`);
        const toggle=expanded?'':`<button class="pill lc-choice lc-more" type="button" data-framework-toggle="${task}" aria-haspopup="dialog" aria-label="${more}" title="${more}" hidden>…</button>`;
        return `<section class="lc-framework-group" data-framework-task="${task}" aria-label="${label}"><div class="lc-field-label"><h3>${label}</h3>${summary}</div><div class="pills"${expanded?'':' data-preview-rows="3"'}>${all}${names.map(name=>choice(task,name)).join('')}${toggle}</div></section>`;
      }).join('');
      const top=expanded&&(state.library||state.task)?choice('','',tx('清除框架筛选','Clear framework filter')):'';
      box.innerHTML=(top?`<div class="pills">${top}</div>`:'')+groups+
        (query&&!groups?`<p class="lc-placeholder">${tx('没有匹配的框架','No matching frameworks')}</p>`:'');
      if(expanded)box.scrollTop=0;
      bindChoices(box,'library');
      for(const row of box.querySelectorAll('[data-preview-rows]')){
        const toggle=row.lastElementChild;
        toggle.onclick=()=>openOptions('library',toggle);
        fitPreviewChoices(row);
        previewResize.observe(row);
      }
      if(!expanded)syncLegendSelection('library');
    }
    function paintChoices(field,expanded=false) {
      const box=expanded?root.querySelector('[data-options-list]'):root.querySelector(`[data-choices="${field}"]`);
      const query=expanded?root.querySelector('[data-options-search]').value.trim():'';
      if(field==='library')return paintFrameworks(box,query,expanded);
      if(field==='version'){
        const labels=new Map();
        for(const value of valuesFor(field)){
          if(!versionParts({version:value}).number)continue;
          const label=libraryVersion({version:value});
          labels.set(label,[...(labels.get(label)||[]),value]);
        }
        const term=choiceKey(query);
        const choice=(value,label)=>`<button class="pill lc-choice" type="button" data-choose-field="version" data-value="${esc(value)}" aria-pressed="${state.version===value}">${esc(label)}</button>`;
        const versions=[...labels].filter(([label,values])=>values.length===1&&(!term||choiceKey(label).includes(term)));
        const clear=choice('',tx('不限','Any'));
        const choices=versions.map(([label,[value]])=>choice(value,label)).join('');
        if(!expanded){
          if(!state.library||!versions.length&&!state.version){
            box.innerHTML=`<span class="lc-version-empty">${state.library?tx('暂无可选版本号','No version numbers available'):tx('先选择框架','Select a framework first')}</span>`;
            return;
          }
          box.innerHTML=clear+choices+(versions.length?moreChoice(field):'');
          bindChoices(box,field);
          if(versions.length){
            box.dataset.previewRows='1';
            fitPreviewChoices(box);
            previewResize.observe(box);
          }
          syncLegendSelection('version');
          return;
        }
        const custom=releaseVersion.test(query)&&![...labels.values()].flat().some(value=>
          choiceKey(versionParts({version:value}).number)===choiceKey(query.replace(/^v/i,'')))?choice(query,tx('使用','Use')+' '+requestedVersion(query)):'';
        box.innerHTML=`<div class="pills">${clear}${choices}${custom}</div>`+
          (!versions.length&&!custom?`<p class="lc-placeholder">${query?tx('没有匹配的版本','No matching versions'):tx('暂无可选版本号','No version numbers available')}</p>`:'');
        box.scrollTop=0;
        bindChoices(box,field);
        return;
      }
      const all=expanded?valuesFor(field):previews[field];
      const term=choiceKey(query);
      const platforms=field==='hardware'&&query?Search.hardwarePlatforms(query,index.search):[];
      const alias=canonical(field,platforms.length===1?platforms[0]:query);
      const sameChoice=(a,b)=>choiceKey(a)===choiceKey(b);
      const values=all.filter(value=>!term||sameChoice(value,alias)||choiceKey(value).includes(term)||
        choiceKey(display(field,value)).includes(term)||
        choiceKey(choiceGroup(field,value)?.[1]||'').includes(term));
      if(expanded&&state[field]&&!values.includes(state[field])&&!query&&field!=='model')values.push(state[field]);
      const choice=(value,label=display(field,value),asSeries=field==='model'&&!!value)=>`<button class="pill lc-choice" type="button" data-choose-field="${field}" data-value="${esc(value)}"${asSeries?` data-model-series="${esc(value)}"`:''} aria-pressed="${asSeries?seriesKey(state.series)===seriesKey(value):state[field]===value&&(field!=='model'||!state.series)}">${field==='hardware'?hardwareMark(value):field==='model'?modelMark(value):''}<span>${esc(label)}</span></button>`;
      const clear=choice('',tx('不限','Any'));
      // Old exact-model selection is still available through search, never as a primary pill.
      const exactModels=field==='model'&&expanded&&term?unique(configs.map(c=>c.searchConfig).filter(c=>
        c?.model&&!all.some(value=>sameChoice(value,c.model))&&[c.model,...(c.keys.model_identity??[])].some(name=>choiceKey(name).includes(term))
      ).map(c=>c.model)):[];
      const custom=field!=='model'&&query&&![...all,...exactModels].some(value=>sameChoice(value,alias))?choice(query,tx('使用','Use')+' '+query):'';
      if(expanded&&choiceGroups[field]){
        const groups=new Map(choiceGroups[field].map(([id,label])=>[id,{label,values:[]}]));
        groups.set('other',{label:field==='hardware'?tx('其他硬件','Other hardware'):tx('其他模型','Other models'),values:[]});
        for(const value of values)groups.get(choiceGroup(field,value)?.[0]||'other').values.push(value);
        box.innerHTML=`<div class="pills">${clear}${custom}</div>`+[...groups].filter(([, group])=>group.values.length)
          .map(([id, group])=>`<section class="lc-option-group" aria-labelledby="lc-group-${id}"><h3 id="lc-group-${id}">${esc(group.label)}</h3><div class="pills">${group.values.map(value=>choice(value)).join('')}</div></section>`).join('');
        if(exactModels.length)box.insertAdjacentHTML('beforeend',`<section class="lc-option-group" aria-labelledby="lc-exact-models"><h3 id="lc-exact-models">${tx('具体型号','Specific models')}</h3><div class="pills">${exactModels.map(value=>choice(value,display(field,value),false)).join('')}</div></section>`);
      }else{
        const buttons=clear+values.map(value=>choice(value)).join('')+custom;
        box.innerHTML=expanded?`<div class="pills">${buttons}</div>`:buttons+moreChoice(field);
      }
      if(expanded)box.scrollTop=0;
      bindChoices(box,field);
    }
    function refreshSelectors() {
      previewResize.disconnect();
      root.querySelector('.lc-selectors').innerHTML=selectorKeys.map((field,i)=>{
        const selectedValue=field==='model'?(state.series||state.model):state[field];
        const hasValue=selectedValue||field==='library'&&state.task;
        const outsidePreview=previews[field]&&hasValue&&!previews[field].includes(selectedValue);
        const summary=field==='version'&&state.version?requestedVersion(state.version):
          field==='model'&&state.model_size?[state.model,display('model_size',state.model_size)].filter(Boolean).join(' · '):
          outsidePreview||field==='library'&&!state.task?selectedValue:'';
        const controls=`<div class="${field==='library'?'lc-framework-options':'pills'}" data-choices="${field}"></div>`;
        return `<fieldset class="lc-select-field${hasValue?' has-value':''}"><legend><span class="lc-field-label"><span><span class="lc-field-step">0${i+1}</span>${labels[field]}${field==='version'?` <small>${tx('可选','Optional')}</small>`:''}</span>${selectionLabel(summary)}</span></legend>${controls}</fieldset>`;
      }).join('');
      for(const field of selectorKeys)paintChoices(field);
    }
    function openOptions(field,trigger=null) {
      if(optionDialog.open)return;
      optionReturn={trigger,field};
      activeField=field;optionDialog.dataset.field=field;root.querySelector('#lc-option-title').textContent=labels[field];
      root.querySelector('[data-options-search]').value='';paintChoices(field,true);
      optionDialog.showModal();updateLock();root.querySelector('[data-options-search]').focus({preventScroll:true});
      if(trigger?.dataset.frameworkToggle){
        const list=optionDialog.querySelector('[data-options-list]');
        const group=list.querySelector(`[data-framework-task="${trigger.dataset.frameworkToggle}"]`);
        if(group)list.scrollTop=group.getBoundingClientRect().top-list.getBoundingClientRect().top+list.scrollTop;
      }
    }
    root.querySelector('[data-options-search]').oninput=()=>paintChoices(activeField,true);
    function focusChoice(field) {
      const choices=[...root.querySelectorAll(`.lc-selectors [data-choose-field="${field}"]`)].filter(button=>
        !button.hidden&&(field!=='library'||!state.task||button.dataset.task===state.task));
      const button=choices.find(button=>button.getAttribute('aria-pressed')==='true')||
        root.querySelector(`.lc-selectors [data-selector-more="${field}"]:not([hidden])`)||
        (field==='library'&&(root.querySelector(`.lc-selectors [data-framework-toggle="${state.task}"]:not([hidden])`)||
          root.querySelector('.lc-selectors [data-framework-toggle]:not([hidden])')))||choices[0];
      if(!focusVisible(button))focusVisible(root.querySelector('[data-reset]'));
    }
    function choose(field,value,task='',asSeries=false) {
      const request=Object.fromEntries(configurationFields.map(k=>[k,state[k]]));request[field]=asSeries?'':value;
      if(field==='library'){request.task=task;request.version='';}
      if(field==='model')request.model_size='';
      try{const normalized=Search.normalizeRequest(request,index.search);for(const k of configurationFields)state[k]=normalized[k];}
      catch(error){
        root.querySelector('[data-options-list]').innerHTML=`<p class="lc-error" role="alert">${esc(error.message)}</p>`;
        if(optionDialog.open)root.querySelector('[data-options-search]').focus({preventScroll:true});
        return;
      }
      if(field==='model')state.series=asSeries?value:'';
      allowAlternatives=false;showingExample=false;
      if(optionDialog.open){optionReturn=null;optionDialog.close();updateLock();}
      render();focusChoice(field);
    }
    function writeURL(push=false) {
      const query=new URLSearchParams();
      for(const [k,v] of Object.entries(state))if(k!=='hardwareMode'&&(v||k==='category'))query.set(k,v);
      if(!query.size&&!state.library)query.set('library','');
      if(allowAlternatives)query.set('alternatives','1');
      if(showingExample)query.set('example','1');
      if(selected&&selectedIssue)query.set('issue',selectedIssue);
      if(selected&&selectedSolutionId)query.set('solution',selectedSolutionId);
      const url='#/cases'+(selected?'/'+encodeURIComponent(selected):'')+'?'+query.toString();
      history[push?'pushState':'replaceState']({...history.state,numericBridgeCaseReturn:caseReturn||null,numericBridgeEvaluation:{filter:evaluationFilter,page:evaluationPage},numericBridgeIssuePage:issuePage,numericBridgeRecommendationTab:recommendationTab},'',url);
      if(selected)detailHash=location.hash;
    }
    function solutionAction({solution_type:type,target}) {
      const version=libraryVersion(target),library=[target.library,version].filter(Boolean).join(' ');
      if(type==='patch'||type==='backport')return tx(`给 ${library} 打补丁`,`Apply a patch to ${library}`);
      if(type==='upgrade')return versionParts(target).number?tx(`升级到 ${library}`,`Upgrade to ${library}`):
        tx(`改用含修复的 ${target.library} 源码`,`Use the ${target.library} source with the fix`);
      if(type==='configuration')return tx(`调整 ${library} 的运行设置`,`Change ${library} runtime settings`);
      return tx(`调整 ${library} 的计算精度`,`Change how ${library} computes in different precisions`);
    }
    const metricNumber=new Intl.NumberFormat(options.lang==='en'?'en':'zh-CN',{maximumSignificantDigits:5});
    const formatMetric=n=>n!==0&&(Math.abs(n)<.001||Math.abs(n)>=1e6)?n.toExponential(3):metricNumber.format(n);
    const metricAcronyms={rope:'RoPE',fsdp2:'FSDP2',fsdp:'FSDP',bf16:'BF16',fp16:'FP16',fp32:'FP32',fp8:'FP8',int8:'INT8',gpu:'GPU',npu:'NPU',cpu:'CPU',http:'HTTP',api:'API',nan:'NaN',lora:'LoRA',kl:'KL',rmsnorm:'RMSNorm',dtensor:'DTensor',vllm:'vLLM',tp:'TP',pp:'PP',dp:'DP',moe:'MoE',sft:'SFT',rl:'RL',grpo:'GRPO'};
    const formatMetricLabel=raw=>{
      const s=String(raw||'').trim();
      if(!s||/\s/.test(s)||/[^\x00-\x7f]/.test(s))return s;
      return s.split(/[-_]+/).filter(Boolean).map((w,i)=>{
        const low=w.toLowerCase();
        if(metricAcronyms[low])return metricAcronyms[low];
        return i===0?w[0].toUpperCase()+w.slice(1):w;
      }).join(' ');
    };
    function renderMetric({label,unit,before,after,peers=[]}) {
      const values=[before,after,...peers];
      const magnitude=Math.max(...values.map(Math.abs))||1;
      const scaled=values.map(n=>n/magnitude);
      const low=Math.min(0,...scaled),high=Math.max(0,...scaled);
      const position=n=>100*(n/magnitude-low)/(high-low||1);
      const origin=position(0);
      const point=(n,phase,text)=>{
        const end=position(n),span=Math.abs(end-origin);
        return `<div class="lc-metric-point lc-metric-${phase}"><span>${text}</span><strong>${formatMetric(n)}</strong><span class="lc-metric-track" aria-hidden="true" style="--zero:${origin}%;--start:${Math.min(origin,end)}%;--span:${span}%"><i></i></span></div>`;
      };
      return `<figure class="lc-metric"><figcaption>${esc(formatMetricLabel(label))}${unit?` <small>${esc(unit)}</small>`:''}</figcaption>${point(before,'before',tx('基线','Baseline'))}${point(after,'after',tx('本方案','This option'))}</figure>`;
    }
    function showCase(c,issueId='',solutionId='') {
      if(!c) {detail.innerHTML=`<div class="lc-empty"><h2>${tx('没有匹配案例','No matching cases')}</h2><p>${tx('调整筛选条件，或切换分类查看其他记录。','Adjust the filters or select another category.')}</p></div>`;return;}
      const {row,entries}=c,d=row.details;
      const reportFilters={...state,allowAlternatives,showingExample};
      const recommendation=recommendConfiguration(index,{...state,allowAlternatives});
      const filters=recommendation?{...state,version:recommendation.library.version||''}:state;
      const focused=issueSolutions(index,c,filters,issueId);
      const issues=focused?[]:entries.filter(e=>e.kind==='issue').map(e=>get(e.kind,e.id));
      const resolutionRows=issues.length?configurationIssues(index,filters):[];
      const solutions=focused?focused.alternatives:entries.filter(e=>e.kind==='candidate').map(e=>get(e.kind,e.id));
      const primary=focused?focused.primary||focused.resolution.solution:recommendation?.case.row.id===row.id?recommendation.solution:null;
      const solutionRows=primary?[primary,...solutions.filter(s=>s.id!==primary.id)]:solutions;
      const repairs=caseRepairs(c),allBindings=verificationBindings(index,c);
      const bindings=allBindings.filter(({solution})=>solutionRows.some(row=>row.id===solution.id));
      const linkedVerifications=solution=>bindings.filter(binding=>binding.solution.id===solution.id).map(binding=>binding.verification);
      const effects=bindings.flatMap(({solution,verification})=>{
        // Acceptance-only sources can be shared across candidates; they do not bind the metric pairs to a candidate.
        const ids=new Set(verification.details.sources.filter(s=>s.kind==='repair'&&s.pointer==='/validation/metrics').map(s=>s.id));
        return [...ids].flatMap(id=>{
          const record=repairs.get(id);
          const metrics=record?.validation?.metrics?.filter(m=>Number.isFinite(m.before)&&Number.isFinite(m.after));
          return metrics?.length?[{solution,verification,record,metrics}]:[];
        });
      }).sort((a,b)=>Number(b.record.id===focused?.config?.recordId)-Number(a.record.id===focused?.config?.recordId));
      const environmentLabel=config=>[config.platforms.join(' / ')||config.hardware,config.model,
        config.searchConfig?.model_size&&config.searchConfig.model_size!=='unknown'?display('model_size',config.searchConfig.model_size):'',
        config.searchConfig?.model_revision?'Revision: '+config.searchConfig.model_revision:'',...config.tasks.map(taskLabel)].filter(Boolean).join(' · ');
      const requestedSolution=solutionRows.find(s=>s.id===solutionId);
      selectedSolutionId=requestedSolution?.id||'';
      let selectedSolution=requestedSolution||solutionRows[0],groups=[],pending=bindings.length>0;
      let failedVerifications=new Set();
      const searchCase=index.search?.cases?.find(sc=>sc.id===c.row.id);
      const searchSolutionsById=new Map((searchCase?.solutions||[]).map(s=>[s.id,s]));
      const searchIssuesById=new Map((searchCase?.issues||[]).map(i=>[i.id,i]));
      const upstreamStatusFor=(solution,searchSol)=>{
        const sd=solution.details||{};
        const stype=sd.solution_type;
        const us=searchSol?.upstream_status;
        const fixedIn=us?.fixed_in||sd.upstream?.fixed_in||(stype==='upgrade'?(sd.target?.version||sd.target?.commit):null);
        const casePrs=upstreamByCase.get(c.row.id)||[];
        const targetRepo=(sd.target?.library||'').toLowerCase();
        const matchedPr=casePrs.find(p=>targetRepo&&(p.repository||'').toLowerCase()===targetRepo)||casePrs[0]||null;
        if(stype==='upgrade'||us?.fixed_upstream||matchedPr?.state==='merged'){
          const ver=fixedIn?tx(`（${fixedIn}）`,` (${fixedIn})`):'';
          return {tone:'fixed',text:tx(`官方已修复${ver}`,`Fixed upstream${ver}`),
            link:matchedPr?.state==='merged'?{href:matchedPr.url,label:`${matchedPr.project} ${matchedPr.number}`}:null};
        }
        if(matchedPr?.state==='issue_review'){
          const ti=matchedPr.tracking_issue;
          return {tone:'review',text:tx('上游 Issue 审核中 · 暂用社区方案','Issue triage · Community fix'),
            link:ti?{href:ti.url,label:`Issue ${ti.number}`}:null};
        }
        if(matchedPr?.state==='open'){
          return {tone:'review',text:tx('上游 PR 审核中 · 暂用社区方案','Upstream PR open · Community fix'),
            link:{href:matchedPr.url,label:`${matchedPr.project} ${matchedPr.number}`}};
        }
        if(stype==='configuration'||stype==='numerical-policy'){
          return {tone:'unfixed',text:tx('上游暂未修复 · 推荐配置方案','Not fixed upstream · Recommended config'),link:null};
        }
        return {tone:'unfixed',text:tx('上游暂未修复 · 社区方案','Not yet fixed upstream · Community fix'),link:null};
      };
      const renderUpstreamPill=u=>{
        if(!u)return '';
        const link=u.link?` <a class="lc-upstream-link" href="${esc(u.link.href)}" target="_blank" rel="noopener">${esc(u.link.label)} ↗</a>`:'';
        return `<span class="lc-upstream-pill lc-upstream-${u.tone}">${esc(u.text)}${link}</span>`;
      };
      const solutionDetails=new Map(solutionRows.map(solution=>{
        const sd=solution.details,copy=description('candidate',solution),action=solutionAction(sd);
        const searchSol=searchSolutionsById.get(solution.id);
        const v5Ver=searchSol?.verification_summary||null;
        const checks=linkedVerifications(solution),outcomes=new Set(checks.map(v=>v.details.outcome));
        if(sd.decision==='not-selected')outcomes.add('not-adopted');
        if(sd.decision==='selected-for-further-study')outcomes.add('further-testing');
        if(v5Ver?.patched?.verdict==='pass'){
          outcomes.add('scoped-checks-passed');
        }else if(!checks.length){
          outcomes.add(sd.evidence_level==='source-inspected'?'not-runtime-tested':'no-verification');
        }
        const summary=copy.summary||searchSol?.change||(copy.title!==action?action:'');
        return [solution.id,{title:copy.title||action,summary,checks,outcomes,searchSol,v5Ver}];
      }));
      const renderSolution=(solution,single=false)=>{
        const {title,summary,checks,outcomes,searchSol,v5Ver}=solutionDetails.get(solution.id);
        const matched=groups.flatMap(({label,columns})=>columns.filter(col=>col.solution.id===solution.id).map(col=>({label,
          verification:col.verification.id,metrics:col.metrics.map((metric,i)=>({...metric,peers:columns.map(peer=>peer.metrics[i].after)}))})));
        const replaced=new Set(matched.map(result=>result.verification));
        const v5Measurements=v5Ver?.metrics?.length?[{
          label:[v5Ver.scope,v5Ver.execution==='native'?tx('原生复验','Native verification'):v5Ver.execution==='offline'?tx('离线回归','Offline regression'):''].filter(Boolean).join(' · '),
          metrics:v5Ver.metrics.map(m=>({label:m.id,unit:m.unit,before:m.before,after:m.after,peers:[]})),
          verdictRows:[
            v5Ver.baseline?.summary?{cls:'before',label:tx('修复前','Before'),text:v5Ver.baseline.summary}:null,
            v5Ver.patched?.summary?{cls:'after',label:tx('修复后','After'),text:v5Ver.patched.summary}:null,
          ].filter(Boolean)
        }]:[];
        const measurements=[...matched,...effects.filter(e=>e.solution.id===solution.id&&!replaced.has(e.verification.id)).map(({record,metrics})=>({metrics,label:environmentLabel(c.configurations.find(config=>config.kind==='repair'&&config.recordId===record.id))})),...v5Measurements];
        const results=measurements.map(({label,metrics,verdictRows})=>`<div class="lc-solution-measurements">${label?`<p>${esc(label)}</p>`:''}${verdictRows?.length?`<div class="lc-v5-verdict">${verdictRows.map(v=>`<div class="lc-v5-verdict-row"><i class="lc-v5-dot ${v.cls}" aria-hidden="true"></i><b>${esc(v.label)}</b><span>${esc(v.text)}</span></div>`).join('')}</div>`:''}<div class="lc-metrics">${metrics.map(renderMetric).join('')}</div></div>`).join('');
        const status=checks.some(v=>failedVerifications.has(v.id))?tx('部分实测结果暂不可用','Some measured results are unavailable'):
          !results?(checks.length&&pending?tx('正在读取结果…','Loading results…'):
            outcomes.has('not-runtime-tested')?verificationLabels['not-runtime-tested']:tx('暂无实测指标','No measured metrics available')):'';
        const reports=checks.map((check,i)=>`<a class="lc-entry-action" href="${esc(reportLink(c,'verification',check.id,reportFilters,issueId,solution.id))}">${tx('查看复验明细','View verification details')}${checks.length>1?` ${i+1}`:''} ${icon('arrow')}</a>`).join('');
        const upstreamPill=renderUpstreamPill(upstreamStatusFor(solution,searchSol));
        const badges=`<span class="lc-verification-list">${upstreamPill}${single&&outcomes.size?[...outcomes].map(verificationBadge).join(''):''}</span>`;
        const desc=single&&summary?`<p class="lc-solution-summary">${esc(summary)}</p>`:'';
        return {
          header:`<div class="lc-solution-head-wrap"><div class="lc-solution-head"><div class="lc-solution-title-group"><h4 id="lc-selected-solution">${esc(title)}</h4>${badges}</div>${reports}</div>${desc}</div>`,
          evidence:results+(status?`<p class="lc-solution-action" role="status">${status}</p>`:'')
        };
      };
      const choices=solutionRows.length>1?`<div class="lc-solution-choices" role="group" aria-label="${tx('修复方案','Fix options')}">${solutionRows.map(solution=>{
        const {title,summary,outcomes}=solutionDetails.get(solution.id);
        const heading=`<span class="lc-solution-head"><strong>${esc(title)}</strong><span class="lc-verification-list">${[...outcomes].map(verificationBadge).join('')}</span></span>`;
        const content=heading+(summary?`<span class="lc-solution-summary">${esc(summary)}</span>`:'');
        return `<button type="button" class="lc-solution-choice" aria-controls="lc-solution-result" aria-pressed="${solution===selectedSolution}" data-pick-solution="${esc(solution.id)}">${content}</button>`;
      }).join('')}</div>`:'';
      const singleSolution=solutionRows.length===1;
      const initialSolution=selectedSolution&&renderSolution(selectedSolution,singleSolution);
      const solutionSection=selectedSolution||focused||issues.length?`<section class="lc-section" data-solutions><h3>${tx('方案与结果','Fix options & results')}</h3>${selectedSolution?`${choices}<div id="lc-solution-result" class="lc-solution" role="region" aria-labelledby="lc-selected-solution" data-solution="${esc(selectedSolution.id)}"${pending?' aria-busy="true"':''}>${initialSolution.header}${initialSolution.evidence}</div>`:`<p class="lc-muted">${tx('暂无修复方案','No fix option recorded')}</p>`}</section>`:'';
      const shownRecords=new Set([focused?.config?.recordId,...effects.map(e=>e.record.id)].filter(Boolean));
      const rawConfigs=focused&&shownRecords.size?c.configurations.filter(config=>config.kind==='repair'&&shownRecords.has(config.recordId)):c.configurations;
      const seenConfigs=new Set();
      const shownConfigs=rawConfigs.filter(config=>{
        const sig=environmentLabel(config)+'|'+config.libraries.map(lib=>`${lib.name}=${libraryVersion(lib)}`).join(',');
        if(seenConfigs.has(sig))return false;
        seenConfigs.add(sig);return true;
      });
      const configurations=shownConfigs.length?`<section class="lc-section lc-configurations"><h3>${tx('测试环境','Test environment')}</h3>${shownConfigs.map(config=>`<div><p>${esc(environmentLabel(config))}</p><ul>${config.libraries.map(lib=>`<li><b>${esc(lib.name)}</b>${libraryVersion(lib)?` <span>${esc(libraryVersion(lib))}</span>`:''}</li>`).join('')}</ul></div>`).join('')}</section>`:'';
      const request=`<dl class="lc-request">${[['hardware',tx('硬件','Hardware')],['model',tx('模型','Model')],['framework',tx('库 / 框架','Library / framework')],['task',tx('任务','Task')]].map(([k,label])=>`<div><dt>${label}</dt><dd>${esc((k==='task'?taskLabel(d.request[k]):k==='hardware'?cleanHardware(d.request[k]):d.request[k])??tx('未记录','Not recorded'))}</dd></div>`).join('')}</dl>`;
      const copy=description(focused?'issue':'case',focused?.issue||row);
      const comparisons=focused?[]:c.observations.filter(o=>o.kind==='comparison').sort(compareEvaluations);
      const summaries=!solutionRows.length&&!issues.length?[...new Set(comparisons.map(({record})=>description('comparison',record).summary||record.summary).filter(text=>text&&text!==copy.summary))]:[];
      const comparisonLinks=comparisons.map(({record})=>`<li><a class="lc-entry-action" href="${esc(reportLink(c,'comparison',record.id,reportFilters))}">${esc(description('comparison',record).title)} ${icon('arrow')}</a></li>`).join('');
      const result=summaries.length||comparisonLinks?`<section class="lc-section"><h3>${tx('评测结果','Evaluation results')}</h3>${summaries.map(text=>`<p>${esc(text)}</p>`).join('')}${comparisonLinks?`<ul class="lc-report-links">${comparisonLinks}</ul>`:''}</section>`:'';
      const issueFactsHtml=(searchIss,omitObserved='')=>{
        if(!searchIss)return '';
        const rows=[
          searchIss.trigger?[tx('触发条件','Trigger'),searchIss.trigger]:null,
          searchIss.observed&&searchIss.observed!==omitObserved?[tx('实测现象','Observed'),searchIss.observed]:null,
          searchIss.expected?[tx('预期行为','Expected'),searchIss.expected]:null,
        ].filter(Boolean);
        return rows.length?`<dl class="lc-issue-facts">${rows.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`:'';
      };
      const focusedFacts=focused?issueFactsHtml(searchIssuesById.get(focused.issue.id),copy.summary):'';
      const issueSection=issues.length?`<section class="lc-section"><h3><span>${tx('问题','Issues')}</span></h3>${issues.map(issue=>{
        const text=description('issue',issue),r=resolutionRows.find(row=>row.issue.id===issue.id);
        const searchIss=searchIssuesById.get(issue.id);
        const summary=text.summary||searchIss?.observed||'';
        return `<div class="lc-issue">${r?resolutionBadge(r.resolution):''}<h4>${esc(text.title)}</h4>${summary?`<p>${esc(summary)}</p>`:''}${issueFactsHtml(searchIss,summary)}</div>`;
      }).join('')}</section>`:'';
      const thanks=()=>acknowledgments.filter(row=>row.case_id===c.row.id&&['nickname','github'].includes(row.mode)).map(row=>`<p class="lc-detail-scope">${tx('感谢','Thanks to')} ${creditName(row)}${tx('：',': ')}${esc(row.contribution[options.lang==='en'?'en':'zh'])}</p>`).join('');
      detail.innerHTML=`<header class="lc-detail-head"><h2 id="lc-case-title" tabindex="-1">${esc(copy.title)}</h2>${focused?resolutionBadge(focused.resolution):''}</header>${copy.summary?`<p class="lc-detail-scope">${esc(copy.summary)}</p>`:''}${focusedFacts}${thanks()}${issueSection}${solutionSection}${result}${configurations||request}`;
      const creditAnchor=copy.summary?detail.firstElementChild.nextElementSibling:detail.firstElementChild;
      refreshCredits=()=>{if(dialog.open&&location.hash===detailHash&&creditAnchor.isConnected)creditAnchor.insertAdjacentHTML('afterend',thanks());};
      const body=detail.querySelector('#lc-solution-result');
      refreshUpstream=()=>{
        if(!dialog.open||location.hash!==detailHash||!body?.isConnected||!selectedSolution)return;
        const {header}=renderSolution(selectedSolution,singleSolution);
        if(body.firstElementChild)body.firstElementChild.outerHTML=header;
      };
      const buttons=[...detail.querySelectorAll('[data-pick-solution]')];
      for(const button of buttons)button.onclick=()=>{
        if(button.dataset.pickSolution===selectedSolution.id)return;
        selectedSolution=solutionRows.find(solution=>solution.id===button.dataset.pickSolution);
        for(const choice of buttons)choice.setAttribute('aria-pressed',String(choice===button));
        const {header,evidence}=renderSolution(selectedSolution);
        body.dataset.solution=selectedSolutionId=selectedSolution.id;
        body.innerHTML=header+evidence;
        resetCopy();writeURL();
      };
      const finishResults=()=>{
        pending=false;
        if(!active()||!body.isConnected||!dialog.open||location.hash!==detailHash)return;
        // Keep the existing report links and their focus when evidence arrives.
        const header=body.firstElementChild;
        while(header.nextSibling)header.nextSibling.remove();
        const {evidence}=renderSolution(selectedSolution,singleSolution);
        header.insertAdjacentHTML('afterend',evidence);
        body.removeAttribute('aria-busy');
      };
      if(body&&bindings.length)loadSolutionResults().then(async data=>{
        const definitions=data[row.id]||[];
        const all=await Promise.allSettled(definitions.map(group=>resolveResultGroup(group,allBindings,repairs,tx)));
        groups=all.flatMap(result=>result.status==='fulfilled'&&result.value?[result.value]:[]);
        failedVerifications=new Set(all.flatMap((result,i)=>result.status==='rejected'?Object.keys(definitions[i].results):[]));
        finishResults();
      }).catch(()=>{failedVerifications=new Set(bindings.map(({verification})=>verification.id));finishResults();});
    }
    function openCase(c,trigger,issueId='',solutionId='') {
      if(!c||closingDetail||dialog.open||selected)return;
      const issue=trigger?.dataset.issue||issueId;
      selected=c.row.id;selectedIssue=c.entries.some(entry=>entry.kind==='issue'&&entry.id===issue)?issue:'';
      lastTrigger=trigger||null;
      if(trigger)caseReturn={hash:location.hash,id:selected,issue:selectedIssue,ordinal:matchingButtons(selected,selectedIssue).indexOf(trigger)};
      resetCopy();showCase(c,selectedIssue,solutionId);
      const missing=configurationDifferences(c.configurations.find(config=>configurationMatches(config,state))||c.configurations.map(config=>({config,n:configurationDifferences(config,state).length})).sort((a,b)=>a.n-b.n)[0].config,state);
      if(missing.length)detail.insertAdjacentHTML('afterbegin',`<p class="lc-near-warning">${tx('配置差异','Configuration differences')}: ${missing.map(k=>esc(labels[k])).join(' · ')}</p>`);
      dialog.showModal();updateLock();dialog.scrollTop=0;detail.querySelector('#lc-case-title').focus({preventScroll:true});writeURL(!!trigger);
      list.querySelectorAll('[data-case]').forEach(b=>b.setAttribute('aria-expanded',String(b.dataset.case===selected&&b.dataset.issue===selectedIssue)));
    }
    const evaluationsPerPage=8;
    let issuePage=history.state?.numericBridgeIssuePage||0;
    let recommendationTab=history.state?.numericBridgeRecommendationTab||'';
    const returnedPage=Number(hash.q.get('evaluation_page'));
    const fromEvaluation=Number.isSafeInteger(returnedPage)&&returnedPage>0;
    let evaluationFilter=fromEvaluation?JSON.stringify([...configurationFields,'series'].map(field=>state[field])):history.state?.numericBridgeEvaluation?.filter||'';
    let evaluationPage=fromEvaluation?returnedPage-1:evaluationFilter?history.state.numericBridgeEvaluation.page:0;
    let evidenceRows=[];
    function openSettings(row,trigger) {
      const {config,adaptation}=row;
      const data=config.searchConfig;
      const facts=entries=>`<dl class="lc-evidence-facts">${entries.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`;
      const section=(title,body)=>body?`<section><h3>${esc(title)}</h3>${body}</section>`:'';
      const libraries=config.libraries.map(lib=>[lib.name,[lib.version,lib.commit].filter(Boolean).join(' · ')]).filter(([,value])=>value);
      const settings=runtimeSettings(config.settings);
      const cleanHardware = (raw) => globalThis.NumericBridgeHardware?.displayHardware ? globalThis.NumericBridgeHardware.displayHardware(raw) : raw;
      const identity=[[tx('硬件','Hardware'),cleanHardware(config.hardware)],
        [tx('参数量','Parameter count'),data.model_size&&data.model_size!=='unknown'?display('model_size',data.model_size):''],['Revision',data.model_revision]].filter(([,value])=>value);
      const body=evidenceDrawer.querySelector('[data-evidence-body]');
      body.innerHTML=`<p class="lc-evidence-model">${esc(data.model)}</p>${facts(identity)}
        ${section(tx('适配','Adaptation'),adaptation.length?`<p>${esc([...new Set(adaptation)].join(' · '))}</p>`:'')}
        ${section(tx('实测依赖','Tested dependencies'),libraries.length?facts(libraries):'')}
        ${section(tx('运行参数','Runtime settings'),settings.length?facts(settings):'')}`;
      evidenceTrigger=trigger;evidenceDrawer.showModal();updateLock();body.scrollTop=0;
      evidenceDrawer.querySelector('#lc-evidence-title').focus({preventScroll:true});
    }
    function scopedModule(groups) {
      const choices=groups.flatMap(({architecture,rows,checkpoints})=>{
        const models=new Map();
        for(const row of rows){
          const name=row.config.searchConfig.model;
          if(!models.has(name))models.set(name,[]);
          models.get(name).push(row);
        }
        for(const checkpoint of checkpoints)if(!models.has(checkpoint))models.set(checkpoint,[]);
        return models.size?[...models].map(([checkpoint,configs])=>({architecture,checkpoint,configs})):[{architecture,checkpoint:'',configs:[]}];
      }).sort((a,b)=>Number(!!b.configs.length)-Number(!!a.configs.length));
      if(!choices.length)return moduleEmpty(tx('暂无已验证配置','No verified configuration yet'));
      const key=({architecture,checkpoint})=>JSON.stringify([architecture,checkpoint]);
      const selected=Math.max(0,choices.findIndex(choice=>key(choice)===recommendationTab));
      recommendationTab=key(choices[selected]);
      const tabs=choices.length>1?`<div class="lc-rec-tabs" role="tablist" aria-label="${tx('推荐型号','Recommended checkpoints')}">${choices.map((choice,i)=>`<button type="button" role="tab" id="lc-rec-tab-${i}" aria-controls="lc-rec-panel-${i}" aria-selected="${i===selected}" tabindex="${i===selected?0:-1}" data-rec-choice="${esc(key(choice))}"><span>${esc(choice.checkpoint||architectureLabel(choice.architecture))}</span>${choice.checkpoint&&groups.length>1?`<small>${esc(architectureLabel(choice.architecture))}</small>`:''}</button>`).join('')}</div>`:'';
      const panels=choices.map(({architecture,checkpoint,configs},i)=>{
        const tested=configs.map(({config,library,binding,scope})=>{
          const data=config.searchConfig;
          const framework=canonical('library',library.name);
          const version=[framework,library.version].filter(Boolean).join(' ');
          // List versions from this exact environment, excluding the framework already shown above.
          const dependencies=[...new Set(config.libraries.filter(lib=>lib.version&&
            !(choiceKey(canonical('library',lib.name))===choiceKey(framework)&&lib.version===library.version))
            .map(lib=>lib.name+' '+lib.version))];
          const size=data.model_size&&!['unknown','tiny'].includes(data.model_size)&&!choiceKey(checkpoint).includes(choiceKey(data.model_size))?display('model_size',data.model_size):'';
          const intervention=data.settings?.precision_intervention;
          const adaptation=[binding?description('candidate',binding.solution).title:'',binding?scope:'',typeof intervention==='string'?intervention:''].filter(Boolean);
          const previewId=evidenceRows.push({config,adaptation})-1;
          const label=tx('查看配置','View settings');
          const rawHardware=cleanHardware(config.hardware);
          const hardwareLabel=rawHardware.replace(/^\s*\d+\s*(?:×\s*|x\s+|张\s*|块\s*|卡\s+)/i,'').trim()||rawHardware;
          return `<li class="lc-scoped-config" data-checkpoint="${esc(checkpoint)}" data-framework-version="${esc(library.version||'')}">
            <div class="lc-scoped-top"><div class="lc-scoped-stack">
              <span class="lc-scoped-hardware" title="${esc(config.hardware)}">${esc(hardwareLabel)}${size?' · '+esc(size):''}</span><span class="lc-scoped-version">${esc(version)}</span></div>
              <button type="button" class="lc-entry-action" data-evidence-preview="${previewId}" aria-haspopup="dialog" aria-label="${esc([label,config.hardware,version].filter(Boolean).join(' · '))}">${label} ${icon('arrow')}</button></div>
            ${dependencies.length?`<div class="lc-scoped-dependencies"><span>${tx('实测依赖','Tested dependencies')}</span><ul>${dependencies.map(dep=>`<li>${esc(dep)}</li>`).join('')}</ul></div>`:''}
            ${adaptation.length?`<p class="lc-scoped-adaptation"><b>${tx('适配','Adaptation')}</b> ${esc([...new Set(adaptation)].join(' · '))}</p>`:''}</li>`;
        }).join('');
        const archTag=`<span class="lc-arch-tag">${esc(architectureLabel(architecture))}</span>`;
        const entry=configs.length?`<article class="lc-scoped-recommendation"><div class="lc-scoped-head"><h4>${esc(checkpoint)}</h4>${archTag}</div><ul class="lc-scoped-configs">${tested}</ul></article>`:`<div class="lc-scoped-head lc-scoped-head-empty">${checkpoint?`<p class="lc-architecture-checkpoint">${esc(checkpoint)}</p>`:''}${archTag}</div>${moduleEmpty(tx('暂无已验证配置','No verified configuration yet'))}`;
        return `<div class="lc-rec-panel" id="lc-rec-panel-${i}"${tabs?` role="tabpanel" aria-labelledby="lc-rec-tab-${i}"`:''} tabindex="0"${i===selected?'':' hidden'}><section class="lc-architecture" data-architecture="${esc(architecture)}">${entry}</section></div>`;
      }).join('');
      return tabs+panels;
    }
    const architectureLabel=architecture=>architecture==='unknown'?tx('架构未标注','Architecture not labeled'):architecture;
    const moduleEmpty=text=>`<p class="lc-module-empty">${esc(text)}</p>`;
    function render(syncURL=true) {
      const filterKey=JSON.stringify([...configurationFields,'series'].map(field=>state[field]));
      if(filterKey!==evaluationFilter){evaluationFilter=filterKey;evaluationPage=0;issuePage=0;recommendationTab='';}
      refreshSelectors();
      evidenceRows=[];
      const grouped=state.series?seriesRecommendations(index,state):null;
      const lookup=grouped?null:retrieve(index,state,{limit:1,allow_alternatives:allowAlternatives});
      const recommendation=grouped?null:recommendConfiguration(index,{...state,allowAlternatives});
      const issues=configurationIssues(index,recommendation?{...state,version:recommendation.library.version||''}:state);
      const ready=['hardware','model','library'].every(field=>state[field]);
      const section=root.querySelector('.lc-recommendation');
      section.innerHTML=`<h2 id="lc-recommendation-title">${tx('推荐配置','Recommended configuration')}${showingExample?` <span class="lc-badge" data-example-label>${tx('示例','Example')}</span>`:''}</h2><div class="lc-module-body"${grouped?' data-tabbed-recommendations':''}>`+(grouped?scopedModule(grouped):recommendation?(()=>{
        const {case:c,config,library,solution}=recommendation;
        const version=libraryVersion(library),requested=requestedVersion(state.version);
        const details=solution?'':`<button class="lc-entry-action" type="button" data-case="${esc(c.row.id)}" aria-haspopup="dialog">${tx('配置与验证详情','Configuration & verification')} ${icon('arrow')}</button>`;
        const primaryLibKey=choiceKey(canonical('library',library.name));
        const companionLibs=config.libraries.filter(lib=>!(choiceKey(canonical('library',lib.name))===primaryLibKey&&(lib.version||'')===(library.version||'')));
        return `<div class="lc-recommend-head"><h3>${esc(library.name)}${version?` <span class="lc-recommend-version">${esc(version)}</span>`:''}${solution?` <span class="lc-recommend-patch">${icon('wrench')}${tx('本地修复','local fix')}</span>`:''}</h3>${details}</div>
          ${recommendation.differences.includes('version')?`<p class="lc-version-change">${version&&version!==requested?`${tx('版本调整','Version change')}: ${esc(requested)} → ${esc(version)}`:tx('已显示其他版本的记录','Showing records for a different version')}</p>`:''}
          <dl class="lc-recommend-config"><div><dt>${icon('chip')}${tx('硬件','Hardware')}</dt><dd title="${esc(config.hardware)}">${esc(state.hardware)}</dd></div><div><dt>${icon('layers')}${tx('实测模型','Tested model')}</dt><dd>${esc(config.model)}</dd></div><div><dt>${icon('target')}${tx('任务','Task')}</dt><dd>${esc(taskLabel(state.task||config.tasks[0]||tx('未记录','Not recorded')))}</dd></div></dl>
          ${companionLibs.length?`<section class="lc-stack" aria-label="${tx('库版本搭配','Library version combination')}"><h4>${tx('库版本搭配','Library version combination')}</h4><dl class="lc-recommend-config">${companionLibs.map(lib=>`<div><dt>${esc(lib.name)}</dt><dd>${esc(libraryVersion(lib)||'—')}</dd></div>`).join('')}</dl></section>`:''}`;
      })():moduleEmpty(ready&&lookup.recommendation_gaps.includes('specific-model-required-for-recommendation')?
        tx('暂时没有适用于整个模型系列的推荐配置','No recommended configuration for the entire model family yet'):
        tx('暂时没有推荐配置','No recommended configuration yet')))+`</div>`;
      if(!recommendation&&lookup?.alternatives.length)section.querySelector('.lc-module-body').insertAdjacentHTML('beforeend',`<button class="btn sm" type="button" data-show-alternatives>${tx('查看其他版本','View other versions')}</button>`);
      section.querySelector('[data-show-alternatives]')?.addEventListener('click',()=>{
        allowAlternatives=true;render();
        const target=section.querySelector('h2');target.tabIndex=-1;focusVisible(target);
      });
      const tabs=[...section.querySelectorAll('[role="tab"]')];
      function selectRecommendation(tab){
        recommendationTab=tab.dataset.recChoice;
        for(const other of tabs){
          other.setAttribute('aria-selected',String(other===tab));other.tabIndex=other===tab?0:-1;
          section.querySelector('#'+other.getAttribute('aria-controls')).hidden=other!==tab;
        }
        if(!selected)writeURL();
      }
      for(const [i,tab] of tabs.entries()){
        tab.onclick=()=>selectRecommendation(tab);
        tab.onkeydown=event=>{
          const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:event.key==='ArrowLeft'?(i+tabs.length-1)%tabs.length:event.key==='ArrowRight'?(i+1)%tabs.length:-1;
          if(next<0)return;
          event.preventDefault();selectRecommendation(tabs[next]);tabs[next].focus();
        };
      }
      // A shared issue URL should select the page containing that issue.
      const issuesPerPage=5;
      const issuePageCount=Math.max(1,Math.ceil(issues.length/issuesPerPage));
      const linkedIssueIdx=!syncURL&&requestedIssue?issues.findIndex(({issue})=>issue.id===requestedIssue):-1;
      if(linkedIssueIdx>=0)issuePage=Math.floor(linkedIssueIdx/issuesPerPage);
      issuePage=Math.max(0,Math.min(issuePage,issuePageCount-1));
      const issueStart=issuePage*issuesPerPage;
      list.innerHTML=issues.slice(issueStart,issueStart+issuesPerPage).map(({issue,case:c,config,libraries,resolution})=>{
        const versions=libraries.map(name=>{
          const lib=config.libraries.find(lib=>lib.name===name||canonical('library',lib.name)===canonical('library',name));
          const displayName=lib?.name||name.split('/').at(-1);
          return [displayName,lib&&libraryVersion(lib)].filter(Boolean).join(' ');
        });
        const text=description('issue',issue);
        const note=resolutionNote(resolution);
        const hwHint=!state.hardware&&config.hardware?cleanHardware(config.hardware).replace(/^\s*\d+\s*(?:×\s*|x\s+|张\s*|块\s*|卡\s+)/i,'').trim():'';
        const meta=[config.model,hwHint,...(versions.length?versions:[state.library]),note].filter(Boolean).map(esc).join(' · ');
        return `<button class="lc-problem" type="button" data-case="${esc(c.row.id)}" data-issue="${esc(issue.id)}" aria-haspopup="dialog" aria-expanded="false"><strong>${esc(text.title)}</strong><span class="lc-problem-meta">${meta}</span>${resolutionBadge(resolution)}<span class="lc-row-arrow" title="${tx('查看详情','View details')}">${icon('arrow')}</span></button>`;
      }).join('');
      const issueBody=list.parentElement;
      issueBody.querySelector('.lc-module-empty')?.remove();
      if(!issues.length)issueBody.insertAdjacentHTML('beforeend',moduleEmpty(tx('暂时没有相关的问题','No related issues yet')));
      const related=issueBody.parentElement;
      const relatedHeading=related.querySelector('h2');
      if(relatedHeading)relatedHeading.innerHTML=`${tx('相关问题','Related issues')} <span class="lc-count">${issues.length}</span>`;
      related.classList.toggle('lc-issue-paged',issuePageCount>1);
      related.querySelector('[data-issue-pages]')?.remove();
      if(issuePageCount>1){
        related.insertAdjacentHTML('beforeend',`<nav class="lc-pagination lc-issue-pagination" data-issue-pages aria-label="${tx('相关问题分页','Related issue pages')}">
          <button class="btn sm" type="button" data-issue-page="prev" ${issuePage===0?'disabled':''}>${tx('上一页','Previous')}</button>
          <span role="status" tabindex="-1">${tx(`第 ${issuePage+1} / ${issuePageCount} 页`,`Page ${issuePage+1} of ${issuePageCount}`)}</span>
          <button class="btn sm" type="button" data-issue-page="next" ${issuePage===issuePageCount-1?'disabled':''}>${tx('下一页','Next')}</button></nav>`);
        related.querySelectorAll('[data-issue-page]').forEach(button=>button.onclick=()=>{
          const direction=button.dataset.issuePage;
          issuePage+=direction==='next'?1:-1;
          render();
          focusVisible(related.querySelector(`[data-issue-page="${direction}"]:not(:disabled)`)||related.querySelector('[data-issue-pages] [role="status"]'));
        });
      }
      const records=root.querySelector('[data-model-records]');
      const evaluations=filterCases(index,state).filter(c=>c.category!=='workflow-benchmark').flatMap(c=>{
        const matches=new Map();
        for(const config of c.configurations){
          if(config.kind==='comparison'&&configurationMatches(config,state))matches.set(config.recordId,config);
        }
        return [...matches.values()].map(config=>({c,config,record:get('comparison',config.recordId)}));
      }).sort(compareEvaluations);
      const evaluationList=items=>items.length?`<ul class="lc-evaluation-links">${items.map(({c,config,record})=>{
        const size=config.searchConfig.model_size;
        const title=description('comparison',record).title;
        const titleKey=choiceKey(title);
        const modelText=config.model||'';
        const shortModel=modelText.split('/').at(-1);
        const modelInTitle=modelText&&(titleKey.includes(choiceKey(modelText))||(shortModel&&titleKey.includes(choiceKey(shortModel))));
        const sizeText=size&&size!=='unknown'&&!(size!=='tiny'&&choiceKey(modelText).includes(choiceKey(size)))?display('model_size',size):'';
        const sides=[...new Set((record.sides||[]).map(s=>cleanHardware(s.hardware)).filter(Boolean))];
        const sideCovered=s=>{
          const core=s.replace(/^\s*(?:\d+\s*[×x]\s*)?(?:NVIDIA|Ascend|AMD|Intel|Moore Threads)\s+/i,'').trim();
          return titleKey.includes(choiceKey(s))||(core&&titleKey.includes(choiceKey(core)));
        };
        const sidesText=sides.length&&!sides.every(sideCovered)?sides.join(' ↔ '):'';
        const tasksText=config.tasks.map(taskLabel).filter(t=>t&&!titleKey.includes(choiceKey(t))).join(' / ');
        const subParts=[
          modelInTitle?'':modelText,
          sizeText&&!titleKey.includes(choiceKey(sizeText))?sizeText:'',
          sidesText,
          tasksText
        ].filter(Boolean);
        const href=reportLink(c,'comparison',record.id,{...state,allowAlternatives,showingExample,evaluationPage});
        return `<li><a class="lc-evaluation-entry" data-evaluation-detail="${esc(record.id)}" href="${esc(href)}"><span class="lc-evaluation-mark">${icon('book')}</span><span class="lc-evaluation-copy"><strong>${esc(title)}</strong>${subParts.length?`<small>${esc(subParts.join(' · '))}</small>`:''}</span><span class="lc-entry-action"><span>${tx('查看明细','View details')}</span>${icon('arrow')}</span></a></li>`;
      }).join('')}</ul>`:'';
      const tiny=evaluations.filter(({config})=>config.searchConfig.model_size==='tiny');
      const primary=evaluations.filter(({config})=>config.searchConfig.model_size!=='tiny');
      const ordered=[...primary,...tiny],pageCount=Math.max(1,Math.ceil(ordered.length/evaluationsPerPage));
      evaluationPage=Math.max(0,Math.min(evaluationPage,pageCount-1));
      const first=evaluationPage*evaluationsPerPage;
      records.innerHTML=`<h2>${tx('评测记录','Evaluations')} <span class="lc-count">${evaluations.length}</span></h2>${ordered.length?
        `<div class="lc-evaluation-page${pageCount>1?' lc-multipage':''}">${evaluationList(ordered.slice(first,first+evaluationsPerPage))}</div>`:
        moduleEmpty(tx('暂时没有相关的评测记录','No matching evaluation records yet'))}
        ${pageCount>1?`<nav class="lc-pagination" aria-label="${tx('评测记录分页','Evaluation pages')}">
          <button class="btn sm" type="button" data-evaluation-page="prev" ${evaluationPage===0?'disabled':''}>${tx('上一页','Previous')}</button>
          <span role="status" tabindex="-1">${tx(`第 ${evaluationPage+1} / ${pageCount} 页`,`Page ${evaluationPage+1} of ${pageCount}`)}</span>
          <button class="btn sm" type="button" data-evaluation-page="next" ${evaluationPage===pageCount-1?'disabled':''}>${tx('下一页','Next')}</button>
        </nav>`:''}`;
      records.querySelectorAll('[data-evaluation-page]').forEach(button=>button.onclick=()=>{
        const direction=button.dataset.evaluationPage;
        evaluationPage+=direction==='next'?1:-1;
        render();
        focusVisible(records.querySelector(`[data-evaluation-page="${direction}"]:not(:disabled)`)||records.querySelector('.lc-pagination [role="status"]'));
      });
      root.querySelectorAll('[data-case]').forEach(button=>button.onclick=()=>openCase(index.cases.find(c=>c.row.id===button.dataset.case),button));
      root.querySelectorAll('[data-evidence-preview]').forEach(button=>button.onclick=()=>openSettings(evidenceRows[Number(button.dataset.evidencePreview)],button));
      if(syncURL)writeURL();
    }
    root.querySelector('[data-reset]').onclick=()=>{resetFilters();evaluationPage=0;issuePage=0;recommendationTab='';state.q='';allowAlternatives=false;showingExample=false;render();};
    render(false);
    const requestedCase=requested&&index.cases.find(c=>c.row.id===requested);
    if(requestedCase)openCase(requestedCase,null,requestedIssue,hash.q.get('solution'));
    else {
      caseReturn=null;writeURL();
      const evaluationId=hash.q.get('evaluation_focus');
      if(fromEvaluation&&evaluationId)focusVisible([...root.querySelectorAll('[data-evaluation-detail]')].find(el=>el.dataset.evaluationDetail===evaluationId)||heading);
      else if(returnFocus?.hash===mountHash)focusCaseReturn(returnFocus);
      else if(retry&&document.activeElement===document.body)focusVisible(heading);
    }
  }

  const runtimeSettings=(value,prefix='')=>Object.entries(value||{}).flatMap(([name,v])=>{
    if(/sha\d*|checksum|hash|revision|commit|(?:^|_)path(?:$|_)/i.test(name))return [];
    const label=prefix?`${prefix} / ${name}`:name;
    if(v&&typeof v==='object'&&!Array.isArray(v))return runtimeSettings(v,label);
    if(Array.isArray(v))return v.every(item=>['number','string','boolean'].includes(typeof item))?[[label,v.join(', ')]]:[];
    return v==null?[]:[[label,String(v)]];
  });

  async function mountReport(root,hash,{lang='zh',copyLink}={}) {
    const tx=(zh,en)=>lang==='en'?en:zh;
    const request={};root._reportRequest=request;
    const active=()=>root._reportRequest===request&&!root.hidden;
    const comparisonId=hash.q.get('comparison'),verificationId=hash.q.get('verification');
    const fromList=!!comparisonId&&hash.q.get('from')==='evaluations';
    const backParams=new URLSearchParams();
    const fields=[...configurationFields,'series','alternatives','example',...(fromList?['category']:['issue','solution'])];
    for(const field of fields)if(hash.q.get(field)||fromList&&field==='library'&&hash.q.has(field))backParams.set(field,hash.q.get(field));
    if(fromList){
      const page=Number(hash.q.get('page'));
      if(Number.isSafeInteger(page)&&page>0)backParams.set('evaluation_page',page);
      backParams.set('evaluation_focus',comparisonId);
    }
    const back=`#/cases${!fromList&&hash.arg?'/'+encodeURIComponent(hash.arg):''}${backParams.size?'?'+backParams:''}`;
    const backLink=`<a class="lc-entry-action lc-report-back" href="${esc(back)}"><span aria-hidden="true">←</span> ${fromList?tx('返回评测记录','Back to evaluations'):tx('返回案例详情','Back to case detail')}</a>`;
    const paint=html=>{if(active())root.innerHTML=`<article class="wrap lc-report">${backLink}${html}</article>`;};
    const noReport=()=>paint(`<h1>${tx('未找到记录明细','Record details not found')}</h1>`);
    paint(`<p role="status">${tx('正在读取明细…','Loading details…')}</p>`);
    let index;
    try{index=await loadIndex();}catch{if(active())paint(`<h1>${tx('无法读取实测报告','Unable to load the measured report')}</h1>`);return;}
    if(!active())return;
    const c=index.cases.find(({row})=>row.id===hash.arg);
    if(!c||Boolean(comparisonId)===Boolean(verificationId))return noReport();
    const comparison=comparisonId&&c.observations.find(o=>o.kind==='comparison'&&o.record.id===comparisonId)?.record;
    const bindings=verificationId?verificationBindings(index,c):[];
    const binding=bindings.find(b=>b.verification.id===verificationId&&(!hash.q.get('solution')||b.solution.id===hash.q.get('solution')));
    if(!comparison&&!binding)return noReport();

    const describe=(kind,row)=>Search.describe(index,kind,row.id,lang,{title:row.details?.title||row.title,summary:row.summary});
    const section=(title,content)=>content?`<section class="lc-report-section"><h2>${title}</h2>${content}</section>`:'';
    const list=rows=>rows?.length?`<ul>${rows.map(text=>`<li>${esc(text)}</li>`).join('')}</ul>`:'';
    const text=value=>value?`<p>${esc(value)}</p>`:'';
    const format=value=>typeof value==='number'&&Number.isFinite(value)?String(value):value??'—';
    const coverage=rows=>list((rows||[]).filter(row=>row&&row.observed!=null).map(row=>
      `${row.label||tx('覆盖','Coverage')}: ${format(row.observed)}${row.expected!=null?' / '+format(row.expected):''}${row.unit?' '+row.unit:''}`));
    const table=(head,rows)=>rows.length?`<table class="lc-report-table"><thead><tr>${head.map(v=>`<th scope="col">${esc(v)}</th>`).join('')}</tr></thead><tbody>${rows.map(([first,...values])=>`<tr><th scope="row">${esc(first)}</th>${values.map(v=>`<td>${esc(format(v))}</td>`).join('')}</tr>`).join('')}</tbody></table>`:'';
    const versions=side=>table([tx('组件','Component'),tx('实测版本','Recorded version')],(side.libraries||[]).map(({name,version,commit})=>{
      const {number,kind}=versionParts({version,commit});
      return [name,number?(kind==='source'?number+' · '+tx('源码','Source'):number):kind==='source'?tx('源码版本','Source build'):version||'—'];
    }));
    const sideCard=side=>{
      const rows=runtimeSettings(side.settings);
      const hw=globalThis.NumericBridgeHardware?.displayHardware?globalThis.NumericBridgeHardware.displayHardware(side.hardware):side.hardware;
      return `<div class="lc-report-side">${side.label?`<h3>${esc(side.label)}</h3>`:''}${hw?`<p title="${esc(side.hardware)}">${esc(hw)}</p>`:''}${versions(side)}${rows.length?`<details><summary>${tx('运行参数','Runtime settings')}</summary>${table([tx('参数','Setting'),tx('值','Value')],rows)}</details>`:''}</div>`;
    };
    const sourceFiles=rows=>[...new Set(rows.filter(path=>typeof path==='string'&&/^evidence\/(?:[\w.-]+\/)*[\w.-]+\.(?:md|json|csv)$/i.test(path)&&!path.split('/').some(p=>p==='..'||p==='.')))];
    const sourceLinks=files=>files.length?`<ul>${files.map((path,i)=>`<li><a class="link" href="./${esc(path)}">${path.endsWith('.md')?tx('完整报告','Full report'):tx('原始记录','Original record')}${files.length>1?' '+(i+1):''} ↗</a></li>`).join('')}</ul>`:'';
    const taskLabel=task=>({inference:tx('推理','Inference'),sft:'SFT',rl:'RL'}[task]||task);
    let title,meta,body,exportData;
    if(comparison){
      const {sides,comparisons,common,differences,notes}=comparison;
      const copy=describe('comparison',comparison);
      title=copy.title;meta=[comparison.model?.name,taskLabel(comparison.task),comparison.date];
      const sideNames=new Map(sides.map(side=>[side.id,side.label||side.hardware]));
      const results=comparisons.map(record=>{
        const sideColumns=(record.side_ids||[]).filter(id=>(record.metrics||[]).some(m=>Object.hasOwn(m.side_values||{},id)));
        return `<div class="lc-report-item"><h3>${esc(record.title)}</h3>${text((record.side_ids||[]).map(id=>sideNames.get(id)||id).join(' ↔ '))}${text(record.scope)}${coverage(record.coverage)}${table([tx('指标','Metric'),tx('结果','Result'),tx('单位','Unit'),...sideColumns.map(id=>sideNames.get(id)||id)],(record.metrics||[]).map(m=>[m.label||m.id,m.value,m.unit,...sideColumns.map(id=>m.side_values?.[id])]))}</div>`;
      }).join('');
      body=section(tx('对照与范围','Comparison scope'),text(copy.summary)+list([...(common||[]),...(differences||[])]))+
        section(tx('实测环境','Test environment'),`<div class="lc-report-sides">${sides.map(sideCard).join('')}</div>`)+
        section(tx('实测指标','Measured results'),results)+section(tx('补充说明','Notes'),list(notes))+
        section(tx('来源','Sources'),sourceLinks(sourceFiles((comparison.evidence||[]).map(e=>e.url))));
      exportData={kind:'comparison',case_id:c.row.id,record:comparison};
    }else{
      const {verification,solution}=binding,repairs=caseRepairs(c),details=verification.details;
      const refs=details.sources;
      const workloads=index.relations.links.filter(l=>l.relation==='uses_workload'&&l.from.kind==='verification'&&l.from.id===verification.id&&l.to.kind==='workload'&&c.entries.some(e=>e.kind==='workload'&&e.id===l.to.id))
        .map(l=>index.records.get(key('workload',l.to.id)));
      const workloadRefs=workloads.flatMap(w=>w.details.sources);
      const explicitRepairs=(sources,pointer)=>[...new Set(sources.filter(s=>s.kind==='repair'&&s.pointer===pointer).map(s=>repairs.get(s.id)).filter(Boolean))];
      const environments=explicitRepairs(workloadRefs,'/environment');
      const metricRepairs=explicitRepairs(refs,'/validation/metrics');
      const checkRepairs=explicitRepairs(refs,'/validation/checks');
      const copy=describe('candidate',solution);
      title=copy.title;
      meta=[...new Set(environments.map(r=>r.model?.name)),...new Set(environments.map(r=>taskLabel(r.task)))];
      let groups=[],unavailable=false;
      try{
        const definitions=(await loadSolutionResults())[c.row.id]||[];
        const outcomes=await Promise.allSettled(definitions.filter(g=>Object.hasOwn(g.results,verification.id)).map(g=>resolveResultGroup(g,bindings,repairs,tx)));
        unavailable=outcomes.some(x=>x.status==='rejected');
        groups=outcomes.flatMap(x=>x.status==='fulfilled'&&x.value?x.value.columns.filter(col=>col.verification.id===verification.id&&col.solution.id===solution.id).map(col=>({label:x.value.label,metrics:col.metrics})):[]);
      }catch{unavailable=true;}
      if(!groups.length)groups=metricRepairs.map(r=>({label:r.validation.scope,metrics:r.validation.metrics.filter(m=>Number.isFinite(m.before)&&Number.isFinite(m.after))})).filter(g=>g.metrics.length);
      const checks=checkRepairs.flatMap(r=>r.validation.checks||[]);
      const covered=explicitRepairs(refs,'/validation/coverage').map(r=>r.validation.coverage).filter(Boolean);
      const workloadCoverage=explicitRepairs(workloadRefs,'/validation/coverage').map(r=>r.validation.coverage).filter(Boolean);
      const reference=metricRepairs.map(r=>r.problem?.expected).filter(Boolean);
      const limits=details.limitations||[];
      const outcome={ 'scoped-checks-passed':tx('检查通过','Checks passed'),partial:tx('部分检查通过','Some checks passed'),
        'mixed-results':tx('指标有取舍','Mixed results'),'not-adopted':tx('未采用','Not adopted') }[details.outcome]||details.outcome;
      body=section(tx('复验范围','Verification scope'),text(outcome)+text(copy.summary)+list([...new Set([verification.scope,...workloads.map(w=>w.scope),...reference].filter(Boolean))])+coverage(covered)+
        (workloadCoverage.length?coverage(workloadCoverage.map(row=>({...row,label:tx('负载覆盖','Workload coverage')}))):''))+
        section(tx('实测环境','Test environment'),environments.length?`<div class="lc-report-sides">${environments.map(r=>sideCard(r.environment)).join('')}</div>`:'')+
        section(tx('实测指标','Measured results'),groups.map(({label,metrics})=>`<div class="lc-report-item">${text(label)}${table([tx('指标','Metric'),tx('基线','Baseline'),tx('本方案','This option'),tx('单位','Unit')],metrics.map(m=>[m.label,m.before,m.after,m.unit]))}</div>`).join('')+(unavailable?text(tx('部分实测指标暂不可读取','Some measured metrics are unavailable')):groups.length?'':text(tx('这次复验没有记录可展示的数值指标','No numerical metrics recorded for this verification'))))+
        section(tx('检查记录','Checks'),list(checks))+section(tx('未覆盖范围','Limits'),list(limits))+
        section(tx('来源','Sources'),sourceLinks(sourceFiles(refs.map(s=>s.file).concat(verification.evidence?.filter(s=>s.file.endsWith('.md')).map(s=>s.file)||[]))));
      exportData={kind:'verification',case_id:c.row.id,solution_id:solution.id,verification_id:verification.id,outcome:details.outcome,
        scope:verification.scope,workloads:workloads.map(w=>w.scope),environments:environments.map(r=>r.environment),results:groups,checks,coverage:covered,workload_coverage:workloadCoverage,limitations:limits};
    }
    if(!active())return;
    const heading=comparison?.recommendation_eligible===false?tx('评测报告 · 不作为推荐','Evaluation report · Not a recommendation'):
      comparison?tx('评测明细','Evaluation details'):tx('复验明细','Verification details');
    paint(`<header class="lc-report-head"><p class="eyebrow">${heading}</p><h1>${esc(title)}</h1><p>${meta.filter(Boolean).map(esc).join(' · ')}</p><div class="lc-report-actions"><button class="btn sm" type="button" data-report-copy>${tx('复制链接','Copy link')}</button><button class="btn sm" type="button" data-report-export>${tx('导出 JSON','Export JSON')}</button></div></header>${body}`);
    root.querySelector('[data-report-copy]').onclick=e=>copyLink?.(global.location.href,e.currentTarget);
    root.querySelector('[data-report-export]').onclick=()=>{
      const url=URL.createObjectURL(new Blob([JSON.stringify(exportData,null,2)+'\n'],{type:'application/json'}));
      const link=document.createElement('a');link.href=url;link.download='numericbridge-report.json';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
  }

  global.NumericBridgeCases={buildIndex,loadIndex,filterCases,configurationDifferences,configurationMatches,assessCoverage,recommendConfiguration,modelIdentity,seriesRecommendations,configurationIssues,issueResolution,issueSolutions,loadCoverage,mount,mountReport,mountAcknowledgments};
  if(typeof module!=='undefined'&&module.exports)module.exports=global.NumericBridgeCases;
})(typeof window!=='undefined'?window:globalThis);
