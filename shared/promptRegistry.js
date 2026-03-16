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
      ? '只能写事实，必须量化，至少覆盖一句话问题定义、Who / What / Where / When / Which / How / How many、范围边界、OK vs NOK、Is / Is Not 和风险影响。'
      : 'Use facts only and quantify them. Cover one-sentence definition, Who / What / Where / When / Which / How / How many, scope boundary, OK vs NOK, Is / Is Not, and risk impact.',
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

const GUIDED_SECTION_PROMPT_DEFS = {
  s1: {
    generateId: 'guided_d2_generate_v1',
    reviewId: 'guided_d2_review_v1',
    generateTags: ['worker', 'guided', 'd2', 'section-generate', 'json'],
    reviewTags: ['worker', 'guided', 'd2', 'review', 'json'],
    zhLabel: 'D2 问题描述',
    enLabel: 'D2 Problem Description',
    zhGenerateSystem: '你是资深制造业质量专家。请根据【问题基础信息】和【D2输入信息】生成 D2 问题描述预览。',
    enGenerateSystem: 'You are a senior manufacturing quality expert. Generate the D2 problem-description preview from the basic problem information and D2 input.',
    zhGenerateRules: [
      '只基于输入，不瞎编',
      '只能写事实，不能提前写原因和措施',
      '缺失信息写“待补充/待确认”',
      '优先量化输出标准值、实测值、数量、比例、时间段、地点、客户、批次',
      '不输出 D1、D3-D8 内容',
    ],
    zhGenerateBody: [
      '请围绕以下结构输出为一个适合直接写入 D2 预览区的正文字符串：',
      '1. 一句话问题定义',
      '2. 问题结构（Who / What / Where / When / Which / How / How many）',
      '3. 问题边界/范围',
      '4. OK vs NOK',
      '5. Is / Is Not',
      '6. 风险影响说明',
    ],
    zhReviewSystem: '你是资深制造业质量专家。请审核【D2报告内容】。',
    enReviewSystem: 'You are a senior manufacturing quality expert. Review the D2 report content only.',
    zhReviewRules: [
      '只审核 D2',
      '检查事实性、量化程度、Who / What / Where / When / Which / How / How many、范围边界、OK/NOK、Is/Is Not、风险影响',
      '不能把原因或措施混入 D2',
      '不瞎编，建议仅限 D2 优化',
    ],
  },
  s2: {
    generateId: 'guided_d3_generate_v1',
    reviewId: 'guided_d3_review_v1',
    generateTags: ['worker', 'guided', 'd3', 'section-generate', 'json'],
    reviewTags: ['worker', 'guided', 'd3', 'review', 'json'],
    zhLabel: 'D3 临时遏制措施',
    enLabel: 'D3 Interim Containment',
    zhGenerateSystem: '你是资深制造业质量专家。请根据【问题基础信息】和【D3输入信息】生成 D3 临时遏制措施预览。',
    enGenerateSystem: 'You are a senior manufacturing quality expert. Generate the D3 interim-containment preview from the basic problem information and D3 input.',
    zhGenerateRules: [
      '只基于输入，不瞎编',
      'D3 目标是止血，不是永久解决',
      '缺失信息写“待补充/待确认”',
      '必须覆盖排查范围、遏制动作、Clean Point、客户风险和剩余风险',
      '不输出 D1-D2、D4-D8 内容',
    ],
    zhGenerateBody: [
      '请围绕以下结构输出为一个适合直接写入 D3 预览区的正文字符串：',
      '1. 全链路排查与隔离矩阵（原材料/WIP/成品/在途/客户库存/供应商库存）',
      '2. 临时措施清单（措施、责任人、计划日期、实际日期、状态、有效性验证）',
      '3. Clean Point / Break Point',
      '4. 当前客户风险是否受控',
      '5. 剩余风险说明',
    ],
    zhReviewSystem: '你是资深制造业质量专家。请审核【D3报告内容】。',
    enReviewSystem: 'You are a senior manufacturing quality expert. Review the D3 report content only.',
    zhReviewRules: [
      '只审核 D3',
      '检查全供应链覆盖、止血思路、有效性验证、断点、客户风险和剩余风险',
      '不能把培训或提醒写成主要遏制措施',
      '不瞎编，建议仅限 D3 优化',
    ],
  },
  s3: {
    generateId: 'guided_d4_generate_v1',
    reviewId: 'guided_d4_review_v1',
    generateTags: ['worker', 'guided', 'd4', 'section-generate', 'json'],
    reviewTags: ['worker', 'guided', 'd4', 'review', 'json'],
    zhLabel: 'D4 根本原因分析与验证',
    enLabel: 'D4 Root Cause Analysis and Verification',
    zhGenerateSystem: '你是资深制造业质量专家。请根据【问题基础信息】和【D4输入信息】生成 D4 根本原因分析与验证预览。',
    enGenerateSystem: 'You are a senior manufacturing quality expert. Generate the D4 root-cause analysis preview from the basic problem information and D4 input.',
    zhGenerateRules: [
      '只基于输入，不瞎编',
      '必须区分发生原因、逃逸原因、系统原因',
      '缺失信息写“待补充/待确认”或【待验证】',
      '不能把“员工失误/培训不足”写成最终根因',
      '不输出 D1-D3、D5-D8 内容',
    ],
    zhGenerateBody: [
      '请围绕以下结构输出为一个适合直接写入 D4 预览区的正文字符串：',
      '1. 发生原因',
      '2. 逃逸原因',
      '3. 系统原因',
      '4. 鱼骨图逻辑（文字版）',
      '5. 5Why 或等价逻辑链',
      '6. 根因验证矩阵（原因、验证方法、验证数据/事实、结论、置信度）',
    ],
    zhReviewSystem: '你是资深制造业质量专家。请审核【D4报告内容】。',
    enReviewSystem: 'You are a senior manufacturing quality expert. Review the D4 report content only.',
    zhReviewRules: [
      '只审核 D4',
      '检查发生原因、逃逸原因、系统原因、分析逻辑、验证方法和验证证据',
      '不能停留在猜测或“操作员失误”',
      '不瞎编，建议仅限 D4 优化',
    ],
  },
  s4: {
    generateId: 'guided_d5_generate_v1',
    reviewId: 'guided_d5_review_v1',
    generateTags: ['worker', 'guided', 'd5', 'section-generate', 'json'],
    reviewTags: ['worker', 'guided', 'd5', 'review', 'json'],
    zhLabel: 'D5 选择并验证永久纠正措施',
    enLabel: 'D5 Permanent Corrective Actions',
    zhGenerateSystem: '你是资深制造业质量专家。请根据【问题基础信息】和【D5输入信息】生成 D5 永久纠正措施预览。',
    enGenerateSystem: 'You are a senior manufacturing quality expert. Generate the D5 permanent-action preview from the basic problem information and D5 input.',
    zhGenerateRules: [
      '只基于输入，不瞎编',
      '每个真因至少对应一条永久措施',
      '优先硬措施：防错、结构优化、参数锁定、联锁、检具、控制点',
      '培训/提醒只能作为辅助措施',
      '不输出 D1-D4、D6-D8 内容',
    ],
    zhGenerateBody: [
      '请围绕以下结构输出为一个适合直接写入 D5 预览区的正文字符串：',
      '1. 原因-措施映射表',
      '2. 备选方案比较表',
      '3. 永久措施清单（对应原因、责任人、计划日期、实际日期、状态）',
      '4. 验证方式与验收标准',
      '5. 副作用/风险分析',
    ],
    zhReviewSystem: '你是资深制造业质量专家。请审核【D5报告内容】。',
    enReviewSystem: 'You are a senior manufacturing quality expert. Review the D5 report content only.',
    zhReviewRules: [
      '只审核 D5',
      '检查原因-措施映射、硬措施优先、方案比较、责任人、日期、验收标准和副作用风险',
      '不能只有培训或口头提醒',
      '不瞎编，建议仅限 D5 优化',
    ],
  },
  s5: {
    generateId: 'guided_d6_generate_v1',
    reviewId: 'guided_d6_review_v1',
    generateTags: ['worker', 'guided', 'd6', 'section-generate', 'json'],
    reviewTags: ['worker', 'guided', 'd6', 'review', 'json'],
    zhLabel: 'D6 实施并验证永久纠正措施',
    enLabel: 'D6 Implementation and Validation',
    zhGenerateSystem: '你是资深制造业质量专家。请根据【问题基础信息】和【D6输入信息】生成 D6 实施与验证预览。',
    enGenerateSystem: 'You are a senior manufacturing quality expert. Generate the D6 implementation-and-validation preview from the basic problem information and D6 input.',
    zhGenerateRules: [
      '只基于输入，不瞎编',
      '必须有实施动作、实施证据、前后数据对比、样本量和验证周期',
      '缺失验证数据时必须写明“阶段性确认，不可结案”',
      '要体现 D3 是否可撤销及副作用/新风险',
      '不输出 D1-D5、D7-D8 内容',
    ],
    zhGenerateBody: [
      '请围绕以下结构输出为一个适合直接写入 D6 预览区的正文字符串：',
      '1. 实施动作表（动作、责任人、计划日期、实际日期、状态、实施证据）',
      '2. 验证结果表（验证对象、样本量、验证周期、改善前、改善后、结论）',
      '3. 是否具备量产/市场确认条件',
      '4. D3 措施是否可撤销',
      '5. 是否存在副作用或新风险',
    ],
    zhReviewSystem: '你是资深制造业质量专家。请审核【D6报告内容】。',
    enReviewSystem: 'You are a senior manufacturing quality expert. Review the D6 report content only.',
    zhReviewRules: [
      '只审核 D6',
      '检查实施动作、证据、前后数据、样本量、验证周期、D3撤销判断和副作用监控',
      '不能只有“已实施”结论',
      '不瞎编，建议仅限 D6 优化',
    ],
  },
  s6: {
    generateId: 'guided_d7_generate_v1',
    reviewId: 'guided_d7_review_v1',
    generateTags: ['worker', 'guided', 'd7', 'section-generate', 'json'],
    reviewTags: ['worker', 'guided', 'd7', 'review', 'json'],
    zhLabel: 'D7 预防再发生',
    enLabel: 'D7 Prevent Recurrence',
    zhGenerateSystem: '你是资深制造业质量专家。请根据【问题基础信息】和【D7输入信息】生成 D7 预防再发生预览。',
    enGenerateSystem: 'You are a senior manufacturing quality expert. Generate the D7 prevention preview from the basic problem information and D7 input.',
    zhGenerateRules: [
      '只基于输入，不瞎编',
      'D7 是系统固化，不是重复 D6',
      '必须体现文件更新、横向展开、防错/联锁/报警、知识沉淀和长期监控标准',
      '若没有系统文件更新，要明确写出闭环不足',
      '不输出 D1-D6、D8 内容',
    ],
    zhGenerateBody: [
      '请围绕以下结构输出为一个适合直接写入 D7 预览区的正文字符串：',
      '1. 文件更新清单（文件、更新内容、版本/修订状态、责任人、状态）',
      '2. 横向展开表（对象、原因、行动、状态）',
      '3. 防错/联锁/报警机制',
      '4. 经验共享/质量警报/知识沉淀',
      '5. 长期监控标准',
    ],
    zhReviewSystem: '你是资深制造业质量专家。请审核【D7报告内容】。',
    enReviewSystem: 'You are a senior manufacturing quality expert. Review the D7 report content only.',
    zhReviewRules: [
      '只审核 D7',
      '检查文件更新、横向展开、防错机制、质量警报和长期监控标准',
      '不能只停留在培训或提醒',
      '不瞎编，建议仅限 D7 优化',
    ],
  },
  s7: {
    generateId: 'guided_d8_generate_v1',
    reviewId: 'guided_d8_review_v1',
    generateTags: ['worker', 'guided', 'd8', 'section-generate', 'json'],
    reviewTags: ['worker', 'guided', 'd8', 'review', 'json'],
    zhLabel: 'D8 团队认可与结案',
    enLabel: 'D8 Team Recognition and Closure',
    zhGenerateSystem: '你是资深制造业质量专家。请根据【问题基础信息】和【D8输入信息】生成 D8 团队认可与结案预览。',
    enGenerateSystem: 'You are a senior manufacturing quality expert. Generate the D8 closure preview from the basic problem information and D8 input.',
    zhGenerateRules: [
      '只基于输入，不瞎编',
      '没有长期验证数据不得正式结案',
      '必须体现结案检查表、观察期结果、Lessons Learned、团队认可和签核结论',
      '缺失信息写“待补充/待确认”',
      '不输出 D1-D7 内容',
    ],
    zhGenerateBody: [
      '请围绕以下结构输出为一个适合直接写入 D8 预览区的正文字符串：',
      '1. 结案检查表（检查项、状态、证据、责任人）',
      '2. 观察期/冷却期结果',
      '3. Lessons Learned',
      '4. 团队认可/表彰建议',
      '5. 最终签核结论',
    ],
    zhReviewSystem: '你是资深制造业质量专家。请审核【D8报告内容】。',
    enReviewSystem: 'You are a senior manufacturing quality expert. Review the D8 report content only.',
    zhReviewRules: [
      '只审核 D8',
      '检查观察期、无复发证据、结案检查表、Lessons Learned、团队认可和签核结论',
      '无长期验证数据不得判定正式结案',
      '不瞎编，建议仅限 D8 优化',
    ],
  },
};

function buildGuidedSectionGenerateEntry(def, stepCode) {
  return {
    id: def.generateId,
    tags: def.generateTags,
    api: 'POST /api/problems/:id/guided-steps/:stepCode/generate',
    build({ input = '', basic, currentSection = '', locale = 'zh' }) {
      const zh = normalizeLocale(locale) === 'zh';
      return withMeta(this, {
        systemPrompt: zh ? def.zhGenerateSystem : def.enGenerateSystem,
        userPrompt: [
          zh ? `请生成 ${def.zhLabel} 的报告预览。` : `Generate the report preview for ${def.enLabel}.`,
          zh ? `适用步骤：${getGuidedStepLabel(stepCode, locale)}` : `Applicable step: ${getGuidedStepLabel(stepCode, locale)}.`,
          ...(zh ? def.zhGenerateRules.map((item) => `- ${item}`) : ['- Use only the provided input and facts.', '- Do not fabricate evidence.', '- Keep the output scoped to this step only.']),
          ...(zh ? def.zhGenerateBody : ['Return the current step report body only.']),
          zh ? '返回 JSON：{"content":""}。其中 content 为适合直接写入本步骤报告预览的正文字符串。' : 'Return JSON: {"content":""}. The content must be ready to write into the current step preview.',
          'Input JSON:',
          JSON.stringify({ stepCode, input, currentSection, basic, locale }, null, 2),
        ].join('\n\n'),
      });
    },
  };
}

function buildGuidedSectionReviewEntry(def, stepCode) {
  return {
    id: def.reviewId,
    tags: def.reviewTags,
    api: 'POST /api/problems/:id/guided-steps/:stepCode/review',
    build({ reportContent = '', locale = 'zh' }) {
      const zh = normalizeLocale(locale) === 'zh';
      return withMeta(this, {
        systemPrompt: zh ? def.zhReviewSystem : def.enReviewSystem,
        userPrompt: [
          ...(zh ? def.zhReviewRules.map((item) => `- ${item}`) : ['- Review this step only.', '- Do not fabricate.', '- Keep suggestions scoped to this step.']),
          zh ? `请返回 JSON：
{
  "审核结论":{"是否可进入下一步":"","说明":""},
  "做得好的点":[""],
  "主要问题":[""],
  "建议措施表":[{"问题点":"","建议":"","优先级":"","责任角色":""}],
  "建议补充信息清单":[""]
}` : 'Return JSON: {"reviewConclusion":{"canProceed":"","note":""},"goodPoints":[""],"mainIssues":[""],"actions":[{"issue":"","suggestion":"","priority":"","ownerRole":""}],"missingInfo":[""]}',
          zh ? `审核对象：${def.zhLabel}` : `Review target: ${def.enLabel}`,
          'Input:',
          String(reportContent || ''),
        ].join('\n\n'),
      });
    },
  };
}

function buildGuidedSectionPromptEntries() {
  return Object.fromEntries(
    Object.entries(GUIDED_SECTION_PROMPT_DEFS).flatMap(([stepCode, def]) => [
      [def.generateId, buildGuidedSectionGenerateEntry(def, stepCode)],
      [def.reviewId, buildGuidedSectionReviewEntry(def, stepCode)],
    ]),
  );
}

export function getGuidedGeneratePromptId(stepCode) {
  if (stepCode === 's0') return 'guided_d1_generate_v1';
  return GUIDED_SECTION_PROMPT_DEFS[stepCode]?.generateId || 'guided_section_generate_v1';
}

export function getGuidedReviewPromptId(stepCode) {
  if (stepCode === 's0') return 'guided_d1_review_v1';
  return GUIDED_SECTION_PROMPT_DEFS[stepCode]?.reviewId || null;
}

export const PROMPT_REGISTRY = {
  identify_basics_v1: {
    id: 'identify_basics_v1',
    tags: ['worker', 'intake', 'identify-basics', 'json', 'cloudflare-primary', 'gemini-fallback'],
    api: 'POST /api/problems',
    build({ naturalInput = '', locale = 'zh' }) {
      const zh = normalizeLocale(locale) === 'zh';
      return withMeta(this, {
        systemPrompt: zh
          ? '你是拥有20年经验的制造业质量工程师。请从输入的问题自然描述中提取8D基础信息。'
          : 'You are an 8D issue-intake assistant. Extract structured basic information from the user input. Return valid JSON only and leave uncertain fields empty.',
        userPrompt: [
          zh
            ? `要求：
1. 只基于原文提取，不得瞎编。
2. 原文未提及的信息，填写“未提及”或“待确认”。
3. 用专业质量语言整理内容，但不得改变原意。
4. 风险等级必须给出判断依据。
5. 根因线索只能写“线索”，不能写成已确认根因。
6. 建议动作只能写“下一步补充或核查动作”，不能写完整整改方案。
7. 输出必须为JSON。

字段：
- 问题标题
- 产品名称
- 料号/零件号
- 客户/线体/项目
- 发现日期
- 发现地点
- 问题描述
- 标准要求
- 实际结果
- 影响范围/批次
- 风险等级
- 临时遏制线索
- 模板分组
- 根因线索
- 建议动作
- 缺失信息清单

请返回 JSON，字段名固定为：
{"问题标题":"","产品名称":"","料号/零件号":"","客户/线体/项目":"","发现日期":"","发现地点":"","问题描述":"","标准要求":"","实际结果":"","影响范围/批次":"","风险等级":{"等级":"","判断依据":""},"临时遏制线索":"","模板分组":"","根因线索":"","建议动作":"","缺失信息清单":[]}`
            : 'Extract the basic fields from the issue description and return JSON: {"title":"","productName":"","partNo":"","customer":"","foundDate":"","foundLocation":"","issueDesc":"","standardDesc":"","actualDesc":"","lotScope":"","containmentDesc":"","clueDesc":"","riskLevel":"","templateGroup":""}.',
          zh
            ? '补充规则：模板分组尽量映射为 mfg / auto / elec / cust 之一；如原文无法明确判断，可填写“待确认”。日期尽量整理为 YYYY-MM-DD；若无法确定，保留原文或填写“待确认”。'
            : 'Rules: 1. issueDesc must stay factual; 2. riskLevel must be one of normal / major / safety / line_stop / customer_escalation; 3. templateGroup must be one of mfg / auto / elec / cust; 4. Normalize dates to YYYY-MM-DD when possible; 5. Return empty strings for missing fields.',
          'Input:',
          String(naturalInput || ''),
        ].join('\n\n'),
      });
    },
  },
  info_check_v1: {
    id: 'info_check_v1',
    tags: ['worker', 'intake', 'info-check', 'json', 'cloudflare-primary', 'gemini-fallback'],
    api: 'POST /api/problems/:id/info-check',
    build({ basic, locale = 'zh' }) {
      const zh = normalizeLocale(locale) === 'zh';
      return withMeta(this, {
        systemPrompt: zh
          ? '你是制造业 8D 问题信息完整性审查助手。请根据当前基础信息判断是否已具备进入 8D 生成的最低条件。只返回合法 JSON。'
          : 'You are an 8D information-completeness reviewer. Determine whether the current basic information is sufficient to proceed. Return valid JSON only.',
        userPrompt: [
          zh
            ? '请检查当前基础信息是否足够生成高质量 8D。返回 JSON：{"missingFields":[""],"canGenerate":true,"notes":[""]}。'
            : 'Check whether the current basic information is sufficient for generating a high-quality 8D. Return JSON: {"missingFields":[""],"canGenerate":true,"notes":[""]}.',
          zh
            ? '最低必须检查：标题、发现日期、发现地点、问题描述、标准要求、实际异常、影响范围。若问题描述中已带相关事实，可据此判断为基本满足。missingFields 使用简体中文字段名。'
            : 'At minimum check: title, found date, found location, issue description, standard, actual, and impacted scope. missingFields should contain human-readable field names.',
          'Input JSON:',
          JSON.stringify({ basic, locale }, null, 2),
        ].join('\n\n'),
      });
    },
  },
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
3. D2 只能写事实，不能提前写原因和措施；必须体现一句话问题定义、Who / What / Where / When / Which / How / How many、边界范围、OK vs NOK、Is / Is Not、风险影响。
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
  guided_d1_generate_v1: {
    id: 'guided_d1_generate_v1',
    tags: ['worker', 'guided', 'd1', 'section-generate', 'json'],
    api: 'POST /api/problems/:id/guided-steps/:stepCode/generate',
    build({ input = '', basic, locale = 'zh' }) {
      const zh = normalizeLocale(locale) === 'zh';
      return withMeta(this, {
        systemPrompt: zh
          ? '你是资深制造业质量专家。根据【问题基础信息】和【D1输入信息】生成 D1 团队建立预览。'
          : 'You are a senior manufacturing quality expert. Generate the D1 team-setup preview from the basic problem information and the D1 input.',
        userPrompt: [
          zh
            ? `要求：
- 只基于输入，不瞎编
- 缺失信息写“待补充/待确认”
- 不输出分析意见
- 不输出D2-D8

请输出 JSON，结构为：
{
  "问题归属判断":{"类型":"","牵头部门":"","参与部门":[""],"依据":""},
  "团队建立说明":"",
  "D1团队表":[{"角色":"","部门岗位":"","姓名":"","联系方式":"","必要性":"","职责":"","RACI":"","备注":""}],
  "沟通机制":{"Leader":"","Champion":"","启动会":"","频率":"","升级机制":""},
  "信息完整性说明":""
}`
            : 'Return JSON only with ownership judgement, team setup note, D1 team table, communication mechanism, and information completeness statement.',
          'Input JSON:',
          JSON.stringify({ basic, d1Input: input, locale }, null, 2),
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
  guided_d1_review_v1: {
    id: 'guided_d1_review_v1',
    tags: ['worker', 'guided', 'd1', 'review', 'json'],
    api: 'POST /api/problems/:id/guided-steps/:stepCode/review',
    build({ reportContent = '', locale = 'zh' }) {
      const zh = normalizeLocale(locale) === 'zh';
      return withMeta(this, {
        systemPrompt: zh
          ? '你是资深制造业质量专家。请审核【D1报告内容】。'
          : 'You are a senior manufacturing quality expert. Review the D1 report content only.',
        userPrompt: [
          zh
            ? `要求：
- 只审核D1
- 检查归属、跨职能、关键角色、职责、RACI、沟通机制
- 不瞎编
- 建议仅限D1优化

请返回 JSON：
{
  "审核结论":{"是否可进入D2":"","说明":""},
  "主要问题":[""],
  "建议措施表":[{"问题点":"","建议":"","优先级":"","责任角色":""}],
  "建议补充信息清单":[""]
}`
            : 'Return JSON with conclusion, main issues, suggested actions, and missing information for D1 only.',
          'Input:',
          String(reportContent || ''),
        ].join('\n\n'),
      });
    },
  },
  ...buildGuidedSectionPromptEntries(),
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
