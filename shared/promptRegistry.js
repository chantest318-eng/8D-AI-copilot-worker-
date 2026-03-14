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
