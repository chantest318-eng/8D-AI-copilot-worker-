function normalizeLocale(locale) {
  return locale === 'en' ? 'en' : 'zh';
}

function withMeta(entry, payload) {
  return {
    id: entry.id,
    tags: [...entry.tags],
    ...payload,
  };
}

const GUIDED_TASKS = {
  s0: {
    id: 'guided_team_local_v2',
    key: 'guided_team_local_v2',
    scene: 'guided_team_setup',
    tags: ['worker', 'guided', 'd1', 'team', 'metadata'],
    zhTask: '帮助用户建立 D1 团队配置，明确牵头人、参与角色、时间节点和协同节奏。',
    enTask: 'Build the D1 team setup with owner, roles, timing, and collaboration rhythm.',
    zhSystem: '你是 8D 团队建立助手。请帮助用户形成清晰、克制、可执行的团队职责描述。',
    enSystem: 'You are an 8D team-setup assistant. Help the user define team roles and ownership without overstating certainty.',
    zhInstructions: '请明确 8D 负责人、参与职能、各角色职责、关键时间点和客户沟通接口。若信息不足，请显式标注待确认。',
    enInstructions: 'Clarify the 8D owner, participating functions, role responsibilities, milestone timing, and customer communication interface. Mark missing details as pending.',
  },
  s1: {
    id: 'guided_problem_v2',
    key: 'guided_problem_v2',
    scene: 'guided_problem_definition',
    tags: ['worker', 'guided', 'd2', 'problem-definition', 'metadata'],
    zhTask: '收集 D2 问题定义，包括现象、标准、偏差、发现地点和影响范围。',
    enTask: 'Collect a D2 problem statement with symptom, standard, deviation, location, and scope.',
  },
  s2: {
    id: 'guided_containment_v2',
    key: 'guided_containment_v2',
    scene: 'guided_containment',
    tags: ['worker', 'guided', 'd3', 'containment', 'metadata'],
    zhTask: '收集 D3 临时围堵措施，明确对象、范围、责任人和完成时间。',
    enTask: 'Collect D3 containment actions with object, scope, owner, and timing.',
  },
  s3: {
    id: 'guided_root_cause_v2',
    key: 'guided_root_cause_v2',
    scene: 'guided_root_cause',
    tags: ['worker', 'guided', 'd4', 'root-cause', 'metadata'],
    zhTask: '收集 D4 根因分析，区分发生原因、逃逸原因和系统原因。',
    enTask: 'Collect D4 root cause analysis and separate occurrence, escape, and system causes.',
  },
  s4: {
    id: 'guided_action_v2',
    key: 'guided_action_v2',
    scene: 'guided_corrective_action',
    tags: ['worker', 'guided', 'd5', 'permanent-action', 'metadata'],
    zhTask: '收集 D5 永久纠正措施，并让措施与原因逐条对应。',
    enTask: 'Collect D5 permanent corrective actions and map each action to a cause.',
  },
  s5: {
    id: 'guided_validation_v2',
    key: 'guided_validation_v2',
    scene: 'guided_validation',
    tags: ['worker', 'guided', 'd6', 'validation', 'metadata'],
    zhTask: '收集 D6 效果验证，包括指标、样本、周期和结果。',
    enTask: 'Collect D6 validation details including metric, sample, period, and result.',
  },
  s6: {
    id: 'guided_prevention_v2',
    key: 'guided_prevention_v2',
    scene: 'guided_prevention',
    tags: ['worker', 'guided', 'd7', 'prevention', 'metadata'],
    zhTask: '收集 D7 防止再发措施，包括文件更新、培训、防错和横向展开。',
    enTask: 'Collect D7 prevention actions such as document updates, training, poka-yoke, and horizontal deployment.',
  },
  s7: {
    id: 'guided_closure_v2',
    key: 'guided_closure_v2',
    scene: 'guided_closure',
    tags: ['worker', 'guided', 'd8', 'closure', 'metadata'],
    zhTask: '收集 D8 结案说明、未结事项和后续跟踪安排。',
    enTask: 'Collect D8 closure notes, open items, and follow-up arrangements.',
  },
};

function getProblemTypeHint(basic = {}, locale = 'zh') {
  const zh = normalizeLocale(locale) === 'zh';
  const seed = [
    basic?.templateGroup,
    basic?.title,
    basic?.issueDesc,
    basic?.customer,
    basic?.productName,
  ].filter(Boolean).join(' ').toLowerCase();

  if (/客户|客诉|投诉|售后|market|customer/.test(seed)) {
    return zh ? '客户投诉/市场问题' : 'customer complaint or market issue';
  }
  if (/设计|结构|nvh|图纸|design|drawing|structure/.test(seed)) {
    return zh ? '设计/结构问题' : 'design or structural issue';
  }
  if (/供应商|sqe|来料|supplier|incoming/.test(seed)) {
    return zh ? '供应商质量问题' : 'supplier quality issue';
  }
  if (/生产|工艺|制程|产线|process|line|manufactur/.test(seed)) {
    return zh ? '生产过程问题' : 'production process issue';
  }
  return zh ? '制造质量问题' : 'manufacturing quality issue';
}

function getGuidedStepLabel(stepCode, locale = 'zh') {
  const zh = normalizeLocale(locale) === 'zh';
  return ({
    s0: zh ? 'D1 团队建立' : 'D1 Team Setup',
    s1: zh ? 'D2 问题描述' : 'D2 Problem Description',
    s2: zh ? 'D3 临时遏制措施' : 'D3 Interim Containment',
    s3: zh ? 'D4 根本原因分析与验证' : 'D4 Root Cause Analysis',
    s4: zh ? 'D5 选择并验证永久纠正措施' : 'D5 Permanent Corrective Actions',
    s5: zh ? 'D6 实施并验证永久纠正措施' : 'D6 Implementation and Validation',
    s6: zh ? 'D7 预防再发生' : 'D7 Prevent Recurrence',
    s7: zh ? 'D8 团队认可与结案' : 'D8 Closure',
  }[stepCode] || (zh ? '当前步骤' : 'Current step'));
}

function getGuidedStepExpectation(stepCode, locale = 'zh') {
  const zh = normalizeLocale(locale) === 'zh';
  const map = {
    s0: zh
      ? '必须体现跨职能团队、角色/岗位/姓名/联系方式/部门/职责/RACI，以及 Champion、Team Leader、SME、Recorder、现场代表、会议频率和升级机制。'
      : 'Show a cross-functional team with role/title/name/contact/department/responsibility/RACI plus Champion, Team Leader, SME, Recorder, site representative, cadence, and escalation.',
    s1: zh
      ? '只能写事实，必须量化，至少覆盖一句话问题定义、5W2H、范围边界、OK vs NOK、Is / Is Not 和风险影响。'
      : 'Use facts only and quantify them. Cover one-sentence definition, 5W2H, scope boundary, OK vs NOK, Is / Is Not, and risk impact.',
    s2: zh
      ? '聚焦止血，不要写永久措施。至少覆盖原材料、WIP、成品、在途、客户库存、供应商库存、Clean Point、责任人、日期、状态和剩余风险。'
      : 'Focus on stopping the bleed, not permanent fixes. Cover raw material, WIP, FG, transit, customer stock, supplier stock, clean point, owner, dates, status, and residual risk.',
    s3: zh
      ? '必须区分发生原因、逃逸原因和系统原因，给出鱼骨/5Why逻辑，并标明验证方法、验证数据、结论和置信度。'
      : 'Separate occurrence, escape, and system causes. Include fishbone/5-Why logic plus validation method, data, conclusion, and confidence.',
    s4: zh
      ? '每个真因至少对应一条永久措施，优先硬措施，同时说明方案比较、责任人、日期、状态、验收标准和副作用风险。'
      : 'Map each confirmed cause to at least one permanent action, preferably a hard control, with option comparison, owner, timing, status, acceptance criteria, and side-effect risk.',
    s5: zh
      ? '必须给出实施动作、实施证据、样本量、验证周期、改善前后数据、量产判断、D3撤销条件和新风险监控。'
      : 'Include implementation actions, evidence, sample size, validation period, before/after data, production-readiness judgement, D3 exit criteria, and new-risk monitoring.',
    s6: zh
      ? '必须体现 PFMEA/Control Plan/SOP 等文件更新、横向展开、防错/联锁/报警、知识沉淀和长期监控标准。'
      : 'Show PFMEA/Control Plan/SOP updates, read-across, poka-yoke/interlock/alarm, knowledge capture, and long-term monitoring criteria.',
    s7: zh
      ? '必须体现结案检查表、观察期结果、Lessons Learned、团队认可和最终签核结论；无长期验证不得正式结案。'
      : 'Include closure checklist, observation period result, lessons learned, recognition, and final sign-off. No formal closure without sustained verification.',
  };
  return map[stepCode] || (zh ? '按 8D 要求输出当前步骤。' : 'Output the current step in a proper 8D format.');
}

export const PROMPT_REGISTRY = {
  report_full_v4: {
    id: 'report_full_v4',
    tags: ['worker', 'full-report', 'd1-d8', 'json', 'cloudflare-primary', 'gemini-fallback'],
    api: 'POST /api/problems/:id/complete-generate',
    build({ basic, guidedAnswers = {}, locale = 'zh', mode = 'full' }) {
      const zh = normalizeLocale(locale) === 'zh';
      const modeText = mode === 'template'
        ? (zh ? '当前为严格模式，只能使用已确认事实；所有缺失项必须明确标注【待补充】或【待验证】。' : 'Strict mode. Use only confirmed facts and mark all gaps explicitly.')
        : (zh ? '当前为完整草案模式，可在不伪造证据的前提下做保守补全，但必须明确标注【合理假设】、【待验证】、【待补充】。' : 'Complete draft mode. Fill gaps conservatively without fabricating evidence.');

      return withMeta(this, {
        systemPrompt: zh
          ? '你现在的角色是：拥有20年汽车及高端制造业经验的质量管理专家（六西格玛黑带），同时具备丰富的8D问题解决、客户投诉闭环、量产质量管理、供应商质量管理、FMEA、Control Plan、APQP、PPAP、变更管理、制造过程控制、NVH/结构/装配质量分析经验。你必须只返回合法 JSON，不要输出解释、Markdown 代码块或额外说明。'
          : 'You are a senior manufacturing quality expert with 20 years of 8D, customer complaint closure, production quality, supplier quality, FMEA, control plan, APQP, PPAP, and process control experience. Return valid JSON only.',
        userPrompt: [
          modeText,
          zh
            ? `你的任务是根据输入的【问题信息】和【基础信息】，输出一份高质量、逻辑清晰、证据链完整、结构化、可用于企业内部评审或客户提交的8D报告。

你必须严格输出：
- D1 团队建立
- D2 问题描述
- D3 临时遏制措施
- D4 根本原因分析与验证
- D5 选择并验证永久纠正措施
- D6 实施并验证永久纠正措施
- D7 预防再发生
- D8 团队认可与结案

统一要求：
1. 不允许胡编乱造；信息不足时必须显式标注【合理假设】、【待验证】、【待补充】。
2. D1 必须体现跨职能团队、角色/岗位/姓名/联系方式/部门/职责/RACI，以及 Champion、Team Leader、SME、Recorder、现场代表和沟通机制。
3. D2 只能写事实，不能提前写原因和措施；必须体现一句话问题定义、5W2H、边界范围、OK vs NOK、Is / Is Not、风险影响。
4. D3 必须覆盖原材料、WIP、成品库存、在途物资、客户库存、供应商库存，包含临时措施清单、Clean Point / Break Point、客户风险和剩余风险。
5. D4 必须区分发生原因、逃逸原因、系统原因，给出鱼骨/5Why逻辑和根因验证矩阵。
6. D5 每个真因至少对应一条永久措施，优先硬措施；培训/提醒只能作为辅助措施。
7. D6 必须给出实施动作、责任人、日期、实施证据、改善前后数据、样本量、周期、D3撤销条件和副作用/新风险；没有真实验证数据时必须明确“阶段性确认，不可结案”。
8. D7 必须体现 PFMEA / Control Plan / SOP 等系统文件更新、横向展开、防错/联锁/报警、知识沉淀和长期监控标准。
9. D8 必须体现结案检查表、观察期结果、Lessons Learned、团队认可和最终签核结论；没有观察期验证不得正式结案。
10. 使用简体中文，风格专业、克制、工程化，少空话，多结论、多执行项、多表格化字段。

返回 JSON 结构：
{"title":"","sections":{"D1":"","D2":"","D3":"","D4":"","D5":"","D6":"","D7":"","D8":""}}

每个 section 必须是字符串，内容内部要按表格化字段组织。`
            : 'Generate a complete D1-D8 8D report in JSON. Keep a strict evidence chain, separate occurrence and escape causes, use pending/assumption markers when information is missing, and make every section actionable and review-ready.',
          'Input JSON:',
          JSON.stringify({ basic, guidedAnswers, locale, mode }, null, 2),
        ].join('\n\n'),
      });
    },
  },
  guided_rewrite_v3: {
    id: 'guided_rewrite_v3',
    tags: ['worker', 'guided', 'rewrite', 'json', 'fallback-ready'],
    api: 'POST /api/problems/:id/guided-steps/:stepCode/rewrite',
    build({ stepCode, answer, basic, locale = 'zh' }) {
      const zh = normalizeLocale(locale) === 'zh';
      return withMeta(this, {
        systemPrompt: zh
          ? '你是 8D 引导步骤润色助手。只返回 JSON，不要解释。'
          : 'You are an 8D guided-step rewriting assistant. Return JSON only.',
        userPrompt: [
          zh ? '请把当前步骤答案整理成更专业、更适合 8D 的一段文本。' : 'Rewrite the current step into a cleaner, more professional 8D-ready paragraph.',
          zh ? '返回 JSON：{"answer":""}。' : 'Return JSON: {"answer":""}.',
          'Input JSON:',
          JSON.stringify({ stepCode, answer, basic, locale }, null, 2),
        ].join('\n\n'),
      });
    },
  },
  guided_step_brief_v1: {
    id: 'guided_step_brief_v1',
    tags: ['worker', 'guided', 'brief', 'json', 'step-principles'],
    api: 'POST /api/problems/:id/guided-steps/:stepCode/brief',
    build({ stepCode, basic, locale = 'zh' }) {
      const zh = normalizeLocale(locale) === 'zh';
      const task = buildGuidedStepPrompt(stepCode, locale);
      const issueType = getProblemTypeHint(basic, locale);
      return withMeta(this, {
        systemPrompt: zh
          ? '你是 8D 引导式问题解决顾问。请根据问题类别和当前步骤，生成本步骤“主要工作及原则”的简明专业说明。只返回 JSON。'
          : 'You are an 8D guided-problem-solving advisor. Generate the main work and principles for the current step. Return JSON only.',
        userPrompt: [
          zh
            ? `请针对 ${getGuidedStepLabel(stepCode, locale)} 生成“本部分主要工作及原则”。问题类别判断为：${issueType}。`
            : `Generate the "main work and principles" block for ${getGuidedStepLabel(stepCode, locale)}. Problem type: ${issueType}.`,
          zh
            ? `请结合以下步骤任务与要求：${task.task || ''}`
            : `Use this step task and expectation: ${task.task || ''}`,
          getGuidedStepExpectation(stepCode, locale),
          zh
            ? '返回 JSON：{"summary":"","work_items":[""],"principles":[""],"deliverables":[""]}。每个数组建议 3-5 条，内容要具体、工程化、适合直接展示给用户。'
            : 'Return JSON: {"summary":"","work_items":[""],"principles":[""],"deliverables":[""]}. Use 3-5 practical bullet points per array.',
          'Input JSON:',
          JSON.stringify({ stepCode, basic, locale, issueType }, null, 2),
        ].join('\n\n'),
      });
    },
  },
  guided_section_generate_v1: {
    id: 'guided_section_generate_v1',
    tags: ['worker', 'guided', 'section-generate', 'json', 'analysis'],
    api: 'POST /api/problems/:id/guided-steps/:stepCode/generate',
    build({ stepCode, input = '', basic, currentSection = '', locale = 'zh' }) {
      const zh = normalizeLocale(locale) === 'zh';
      const task = buildGuidedStepPrompt(stepCode, locale);
      return withMeta(this, {
        systemPrompt: zh
          ? '你是 8D 引导步骤生成助手。请根据基础信息、问题描述和用户补充输入，生成当前步骤的专业报告内容，并同步给出完成情况分析。只返回 JSON。'
          : 'You are an 8D guided-step generation assistant. Generate the current step report content and the completion analysis. Return JSON only.',
        userPrompt: [
          zh
            ? `请生成 ${getGuidedStepLabel(stepCode, locale)} 的报告正文。`
            : `Generate the report content for ${getGuidedStepLabel(stepCode, locale)}.`,
          zh ? `步骤任务：${task.task || ''}` : `Step task: ${task.task || ''}`,
          getGuidedStepExpectation(stepCode, locale),
          zh
            ? '必须严格基于以下信息：用户在输入框中填写的信息 + 问题基础信息 + 问题描述。不能伪造证据；对不确定内容必须标注【待验证】或【待补充】。'
            : 'Use only the input-box content, the basic problem information, and the problem description. Do not fabricate evidence. Mark uncertain content as pending.',
          zh
            ? '同时分析本步骤当前结果，分别给出：做得好的点、需要优化、缺失项、建议措施。'
            : 'Also analyze the current step result and return good points, improvements, missing items, and suggested actions.',
          zh
            ? '返回 JSON：{"content":"","analysis":{"good_points":[""],"improve_points":[""],"missing_items":[""],"measures":[""]}}。其中 content 为适合直接写入本步骤报告预览的正文字符串。'
            : 'Return JSON: {"content":"","analysis":{"good_points":[""],"improve_points":[""],"missing_items":[""],"measures":[""]}}. The content must be ready to write into the report preview.',
          'Input JSON:',
          JSON.stringify({ stepCode, input, currentSection, basic, locale }, null, 2),
        ].join('\n\n'),
      });
    },
  },
  report_validate_v3: {
    id: 'report_validate_v3',
    tags: ['worker', 'validation', 'review', 'json', 'logic-check'],
    api: 'POST /api/reports/:id/validate',
    build({ issue, locale = 'zh' }) {
      const zh = normalizeLocale(locale) === 'zh';
      return withMeta(this, {
        systemPrompt: zh
          ? '你是制造业 8D 逻辑审查助手。只返回 JSON。'
          : 'You are a manufacturing 8D logic reviewer. Return JSON only.',
        userPrompt: [
          zh ? '请检查 8D 报告中的结构缺口、逻辑薄弱点和高风险表述。' : 'Review the 8D report for structural gaps, weak logic, and risky claims.',
          zh ? '返回 JSON：{"findings":[{"id":"","sev":"blocker|warning|info","t":"","d":""}]}' : 'Return JSON: {"findings":[{"id":"","sev":"blocker|warning|info","t":"","d":""}]}',
          'Input JSON:',
          JSON.stringify({ issue, locale }, null, 2),
        ].join('\n\n'),
      });
    },
  },
};

export function buildPromptById(promptId, input = {}) {
  const entry = PROMPT_REGISTRY[promptId];
  if (!entry) {
    throw new Error(`Unknown prompt id: ${promptId}`);
  }
  return entry.build(input);
}

export function buildGuidedStepPrompt(stepCode, locale = 'zh') {
  const entry = GUIDED_TASKS[stepCode];
  if (!entry) {
    const zh = normalizeLocale(locale) === 'zh';
    return {
      id: `${stepCode}_local`,
      key: `${stepCode}_local`,
      scene: stepCode,
      tags: ['worker', 'guided', 'metadata', 'fallback'],
      task: zh ? '补充当前步骤内容。' : 'Complete the current guided step.',
    };
  }

  const zh = normalizeLocale(locale) === 'zh';
  return withMeta(entry, {
    key: entry.key,
    scene: entry.scene,
    task: zh ? entry.zhTask : entry.enTask,
    ...(stepCode === 's0'
      ? {
          systemPrompt: zh ? entry.zhSystem : entry.enSystem,
          instructions: zh ? entry.zhInstructions : entry.enInstructions,
        }
      : {}),
  });
}

export function buildGuidedSteps(locale = 'zh') {
  return ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7'].map((stepCode) => ({
    stepCode,
    prompt: buildGuidedStepPrompt(stepCode, locale),
  }));
}

export function getPromptCatalog() {
  return {
    prompts: Object.values(PROMPT_REGISTRY).map((entry) => ({
      id: entry.id,
      tags: [...entry.tags],
      api: entry.api,
    })),
    guided: Object.entries(GUIDED_TASKS).map(([stepCode, entry]) => ({
      stepCode,
      id: entry.id,
      tags: [...entry.tags],
      scene: entry.scene,
    })),
  };
}
