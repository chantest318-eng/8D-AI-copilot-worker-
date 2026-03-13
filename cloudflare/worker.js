const DEFAULT_LOGIN_CODE = '246810';
const DEFAULT_CF_MODEL = '@cf/meta/llama-3.1-8b-instruct';

const TEMPLATE_OPTIONS = [
  ['mfg', '制造业通用模板', 'Manufacturing General'],
  ['auto', '汽车零部件模板', 'Automotive Supplier'],
  ['elec', '电子装配模板', 'Electronics Assembly'],
  ['cust', '客诉处理模板', 'Customer Complaint'],
];

const RISK_OPTIONS = [
  ['normal', '一般', 'Normal'],
  ['major', '重大', 'Major'],
  ['safety', '安全', 'Safety'],
  ['line_stop', '停线', 'Line Stop'],
  ['customer_escalation', '客户升级', 'Customer Escalation'],
];

const SECTION_CODES = [
  ['D1', 'Team Setup'],
  ['D2', 'Problem Description'],
  ['D3', 'Interim Containment'],
  ['D4', 'Root Cause'],
  ['D5', 'Permanent Corrective Action'],
  ['D6', 'Validation'],
  ['D7', 'Prevent Recurrence'],
  ['D8', 'Team Closure'],
];

const INFO_LABELS = {
  zh: {
    title: '标题',
    date: '发现日期',
    location: '发现地点',
    issue: '问题描述',
  },
  en: {
    title: 'Title',
    date: 'Found date',
    location: 'Found location',
    issue: 'Problem description',
  },
};

const GUIDED_STEP_PROMPTS = {
  s0: {
    key: 'guided_team_local_v1',
    scene: 'guided_team_setup',
    task: '帮助用户建立 D1 团队配置，明确牵头人、参与角色、时间节点和协同节奏。',
  },
  s1: {
    key: 'guided_problem_v1',
    scene: 'guided_problem_definition',
    task: '收集 D2 问题定义，包括现象、标准、偏差、发现地点和影响范围。',
  },
  s2: {
    key: 'guided_containment_v1',
    scene: 'guided_containment',
    task: '收集 D3 临时围堵措施，明确对象、范围、责任人和完成时间。',
  },
  s3: {
    key: 'guided_root_cause_v1',
    scene: 'guided_root_cause',
    task: '收集 D4 根因分析，区分发生原因与流出原因。',
  },
  s4: {
    key: 'guided_action_v1',
    scene: 'guided_corrective_action',
    task: '收集 D5 永久纠正措施，并让措施与原因逐条对应。',
  },
  s5: {
    key: 'guided_validation_v1',
    scene: 'guided_validation',
    task: '收集 D6 效果验证，包括指标、样本、周期和结果。',
  },
  s6: {
    key: 'guided_prevention_v1',
    scene: 'guided_prevention',
    task: '收集 D7 防止再发措施，包括文件更新、培训、防错和横向展开。',
  },
  s7: {
    key: 'guided_closure_v1',
    scene: 'guided_closure',
    task: '收集 D8 结案说明、未结事项和后续跟踪安排。',
  },
};

function normalizeLocale(locale) {
  return locale === 'en' ? 'en' : 'zh';
}

function pick(options, value, locale) {
  const hit = options.find((item) => item[0] === value);
  if (!hit) {
    return value || '--';
  }
  return normalizeLocale(locale) === 'zh' ? hit[1] : hit[2];
}

function cleanValue(value) {
  return String(value || '')
    .replace(/^[\s"'`]+|[\s"'`]+$/g, '')
    .replace(/[\uFF0C\u3002\uFF1B\uFF1A,:;]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function firstHit(source, patterns) {
  for (const pattern of patterns) {
    const matched = source.match(pattern);
    const value = cleanValue((matched || [])[1] || (matched || [])[0] || '');
    if (value) {
      return value;
    }
  }
  return '';
}

function parseNaturalInput(text) {
  const source = String(text || '').trim();
  if (!source) {
    return {};
  }

  const lines = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const compact = lines.join(' ');
  const sentence = cleanValue(compact.replace(/^["'`]+|["'`]+$/g, ''));

  const partNo = firstHit(source, [
    /(?:零件号|料号|零件編號|零件编号|part\s*no\.?|part number|pn)\s*[:：]?\s*([A-Za-z0-9][A-Za-z0-9\s\-_/().]*)/i,
    /[(（]\s*(?:零件号|料号|part\s*no\.?)\s*[:：]?\s*([A-Za-z0-9][A-Za-z0-9\s\-_/().]*)\s*[)）]/i,
  ]);

  const productName = firstHit(source, [
    /(?:生产的|生产之|生产)([^，。；,;]+?)(?:[(（]\s*(?:零件号|料号|part\s*no\.?)|存在|出现|发生)/,
    /(?:产品|物料|零件|组件)\s*[:：]?\s*([^，。；,;]+)/,
  ]);

  let customer = firstHit(source, [
    /customer\s*[:：]\s*([^\n,，。；;]+)/i,
    /客户\s*[:：]\s*([^\n,，。；;]+)/,
    /([^\s，,。；;]+客户)(?:投诉|反馈|反映)?/,
  ]);
  if (!customer && /客户投诉|客户反馈|客户反映|客诉/.test(source)) {
    customer = '客户投诉';
  }

  const foundLocation = firstHit(source, [
    /location\s*[:：]?\s*([^\n,，。；;]+)/i,
    /发现地点\s*[:：]?\s*([^\n,，。；;]+)/,
    /(客户现场|客户端|产线现场|装配线|产线|现场)/,
  ]);

  const foundDate = firstHit(source, [
    /(\d{4}[/-]\d{1,2}[/-]\d{1,2})/,
    /(\d{4}年\d{1,2}月\d{1,2}日)/,
  ])
    .replace(/年|月/g, '-')
    .replace(/日/g, '')
    .replace(/\//g, '-');

  const issueClause = firstHit(source, [
    /(?:存在|出现|发生)([^，。；;]+?(?:缺陷|异常|不良|问题|偏差|失效|不足|松脱|破损|超差))/,
    /([^，。；;]+?(?:缺陷|异常|不良|问题|偏差|失效|不足|松脱|破损|超差))/,
  ]);

  const actualMetric = firstHit(source, [
    /(?:实际|实测|测得|检测到|检测结果为|结果为|仅为)\s*([^，。；;]+?(?:毫米|mm|cm|%|pcs|件|个))/i,
    /([<>\u2264\u2265]?\s*\d+(?:\.\d+)?\s*(?:毫米|mm|cm|%|pcs|件|个))/i,
  ]);

  const standardMetric = firstHit(source, [
    /(?:低于|小于|未达到|不满足|不符合)\s*([^，。；;]+?(?:标准|要求|规范))/,
    /(?:合格标准|标准要求|规范要求|要求为|应为|需达到)\s*([^，。；;]+)/,
  ]);

  const actualDesc = actualMetric
    ? /实际|实测|结果/.test(actualMetric)
      ? actualMetric
      : `实际结果为${actualMetric}`
    : '';

  const standardDesc = standardMetric
    ? /标准|要求|规范/.test(standardMetric)
      ? standardMetric
      : `应满足${standardMetric}`
    : '';

  const issueCore = issueClause ? issueClause.replace(/^存在/, '') : '';
  const title = cleanValue([productName, issueCore].filter(Boolean).join('')).slice(0, 40);
  const issueDesc = cleanValue(
    [productName ? `${productName}${issueClause || ''}` : issueClause || sentence, actualDesc, standardDesc]
      .filter(Boolean)
      .join('，')
  );

  const clueDesc = cleanValue(
    [issueClause, actualDesc, standardDesc, sentence.length > 160 ? sentence.slice(0, 160) : '']
      .filter(Boolean)
      .join('；')
  );

  const lotScope = firstHit(source, [
    /(?:批次|范围|涉及|影响)\s*[:：]?\s*([^\n。；;]+)/,
    /(库存|在制品|已出货|客户端库存|生产批次[^\n。；;]*)/,
  ]);

  const containmentDesc = firstHit(source, [
    /(?:已采取|已执行|临时措施|围堵措施|遏制措施)\s*[:：]?\s*([^\n。；;]+)/,
  ]);

  const riskLevel = /客户投诉|客户反馈|客户反映|客诉/.test(source)
    ? 'customer_escalation'
    : /安全|伤害|法规/.test(source)
      ? 'safety'
      : /停线|停产/.test(source)
        ? 'line_stop'
        : /重大|严重/.test(source)
          ? 'major'
          : '';

  return {
    title: title || cleanValue(lines[0]).slice(0, 40),
    productName,
    partNo,
    customer,
    foundDate,
    foundLocation,
    issueDesc: issueDesc || sentence,
    standardDesc,
    actualDesc,
    lotScope,
    containmentDesc,
    clueDesc,
    riskLevel,
  };
}

function enrichBasicInfo(basic, locale = 'zh') {
  const normalized = normalizeLocale(locale);
  const seedText = basic?.naturalInput || basic?.issueDesc || basic?.title || '';
  const extracted = parseNaturalInput(seedText);
  const merged = { ...(basic || {}) };

  Object.entries(extracted).forEach(([key, value]) => {
    if (!String(merged[key] || '').trim() && String(value || '').trim()) {
      merged[key] = value;
    }
  });

  if (!merged.title && merged.issueDesc) {
    merged.title = cleanValue(merged.issueDesc).slice(0, 40);
  }

  if (!merged.clueDesc && merged.issueDesc) {
    merged.clueDesc = cleanValue(merged.issueDesc).slice(0, 220);
  }

  if (!merged.foundLocation && /客户投诉|客户反馈|客户反映|客诉/.test(seedText)) {
    merged.foundLocation = normalized === 'zh' ? '客户现场' : 'Customer site';
  }

  if (!merged.riskLevel && /客户投诉|客户反馈|客户反映|客诉/.test(seedText)) {
    merged.riskLevel = 'customer_escalation';
  }

  if (!merged.templateGroup) {
    merged.templateGroup = 'mfg';
  }

  if (!merged.riskLevel) {
    merged.riskLevel = 'normal';
  }

  return merged;
}

function wrapTag(text, tag) {
  const value = cleanValue(text);
  if (!value) {
    return '';
  }
  return value.startsWith('【') ? value : tag + value;
}

function pendingText(zh, text) {
  return wrapTag(text || (zh ? '待确认' : 'Pending confirmation'), '【待确认】');
}

function assumeText(text, enabled) {
  return enabled ? wrapTag(text, '【AI假设】') : cleanValue(text);
}

function manualText(text, enabled) {
  return enabled ? wrapTag(text, '【待人工核实】') : cleanValue(text);
}

function resolvePromptMode(mode, promptContext = {}) {
  const promptKey = String(promptContext?.promptKey || '').toLowerCase();
  const scene = String(promptContext?.scene || '').toLowerCase();
  if (promptKey.includes('complete') || promptKey.includes('full') || scene.includes('full')) {
    return 'full';
  }
  if (promptKey.includes('strict') || promptKey.includes('template') || scene.includes('template')) {
    return 'template';
  }
  return mode === 'guided' ? 'full' : mode;
}

function deriveCausePack(seed, zh) {
  if (/铆接/.test(seed)) {
    return zh
      ? {
          occurrence: '推测铆接行程、压力或工装磨损异常，导致铆接量不足',
          escape: '推测关键尺寸未纳入首件、巡检或出货判定条件',
          actionOccurrence: '重新标定铆接参数、工装状态和点检频次，并锁定合格参数窗口',
          actionEscape: '将铆钉直径纳入首件、过程巡检和出货抽检控制点',
          validationMetric: '铆钉直径、不良率、客诉趋势',
          systemUpdate: 'PFMEA、控制计划、检验规范和设备点检表',
        }
      : {
          occurrence: 'Probable riveting stroke, pressure, or fixture wear deviation caused insufficient riveting.',
          escape: 'Probable miss because the key diameter was not embedded in first-piece, patrol, or shipment criteria.',
          actionOccurrence: 'Re-calibrate riveting parameters, fixture checks, and locked setup verification.',
          actionEscape: 'Add rivet diameter to first-piece, patrol inspection, and outgoing audit control points.',
          validationMetric: 'Rivet diameter, defect rate, and complaint trend',
          systemUpdate: 'PFMEA, control plan, inspection standard, and equipment check sheet',
        };
  }

  return zh
    ? {
        occurrence: '推测关键工艺参数、工装状态或作业执行存在偏差',
        escape: '推测当前检验标准、频次或防错机制未能拦截该类偏差',
        actionOccurrence: '重新确认关键参数、工装保养与作业执行要求',
        actionEscape: '强化关键特性抽检、异常响应和防错机制覆盖',
        validationMetric: '关键尺寸或性能指标、不良率、客诉趋势',
        systemUpdate: 'SOP、检验标准、PFMEA、控制计划和培训记录',
      }
    : {
        occurrence: 'Probable deviation exists in critical process parameters, tooling condition, or execution discipline.',
        escape: 'Probable gap exists in inspection standard, frequency, or error-proofing coverage.',
        actionOccurrence: 'Reconfirm critical parameters, tooling maintenance, and operation execution requirements.',
        actionEscape: 'Strengthen key-characteristic sampling, abnormal response, and error-proofing coverage.',
        validationMetric: 'Critical characteristic or performance metric, defect rate, and complaint trend',
        systemUpdate: 'SOP, inspection standard, PFMEA, control plan, and training record',
      };
}

function joinSections(parts, zh) {
  return parts.filter(Boolean).join(zh ? '。 ' : ' ');
}

function buildSections(basic, locale, mode, guidedAnswers = {}, promptContext = {}) {
  const normalized = normalizeLocale(locale);
  const zh = normalized === 'zh';
  const resolvedMode = resolvePromptMode(mode, promptContext);
  const fullReport = resolvedMode === 'full';
  const risk = pick(RISK_OPTIONS, basic.riskLevel, normalized);
  const template = pick(TEMPLATE_OPTIONS, basic.templateGroup, normalized);
  const seed = [basic.issueDesc, basic.clueDesc, basic.actualDesc, basic.standardDesc].filter(Boolean).join(' ');
  const pack = deriveCausePack(seed, zh);
  const fallback = (value, text) => cleanValue(value) || text;
  const pendingIssue = pendingText(zh, zh ? '问题现象待补充' : 'Problem symptom pending');
  const pendingStandard = pendingText(zh, zh ? '标准要求待补充' : 'Standard pending');
  const pendingActual = pendingText(zh, zh ? '实际结果待补充' : 'Actual result pending');
  const pendingLocation = pendingText(zh, zh ? '发现地点待确认' : 'Location pending');
  const pendingScope = pendingText(zh, zh ? '影响范围待确认' : 'Scope pending');
  const pendingOwner = pendingText(zh, zh ? '责任人与完成时点待确认' : 'Owner and timing pending');
  const assumedContainment = assumeText(
    zh ? '立即隔离可疑库存、在制品与待发货批次，暂停可疑批次流转' : 'Immediately isolate suspect stock, WIP, and outbound lots, and stop further movement.',
    fullReport
  );
  const assumedScope = assumeText(
    zh ? '库存、在制品、待发货与客户现场库存同步筛查' : 'Cover stock, WIP, outbound goods, and customer-site inventory in screening.',
    fullReport
  );
  const validationPlan = assumeText(
    zh
      ? `连续3批次量产复核，按 ${pack.validationMetric} 进行首件、巡检与末检确认`
      : `Run three consecutive production-lot reviews using ${pack.validationMetric} across first-piece, patrol, and final verification.`,
    fullReport
  );
  const closureState = manualText(
    zh ? '完整报告为AI草案，待责任人评审后关闭' : 'This full report is an AI draft pending owner review before closure.',
    fullReport
  );

  return {
    D1: guidedAnswers.s0 || joinSections([
      zh ? `团队配置：${fullReport ? assumeText('质量工程、工艺工程、生产主管、设备工程、供应链/采购、客户质量接口', true) : '质量、工艺、生产、设备、供应链'}` : `Team setup: ${fullReport ? assumeText('quality engineer, process engineer, production supervisor, equipment engineer, supply chain/purchasing, and customer quality contact', true) : 'quality, process, production, equipment, and supply chain'}`,
      zh ? `对象产品：${fallback(basic.productName, pendingText(true, '产品信息待确认'))}` : `Product: ${fallback(basic.productName, pendingText(false, 'Product pending'))}`,
      zh ? `模板分组：${template}` : `Template group: ${template}`,
      zh ? `风险等级：${risk}` : `Risk level: ${risk}`,
      zh ? `协同节奏：${pendingOwner}` : `Cadence: ${pendingOwner}`,
    ], zh),
    D2: guidedAnswers.s1 || joinSections([
      zh ? `问题现象：${fallback(basic.issueDesc, pendingIssue)}` : `Problem symptom: ${fallback(basic.issueDesc, pendingIssue)}`,
      zh ? `标准要求：${fallback(basic.standardDesc, pendingStandard)}` : `Standard: ${fallback(basic.standardDesc, pendingStandard)}`,
      zh ? `实际结果：${fallback(basic.actualDesc, pendingActual)}` : `Actual: ${fallback(basic.actualDesc, pendingActual)}`,
      zh ? `发现地点：${fallback(basic.foundLocation, pendingLocation)}` : `Location: ${fallback(basic.foundLocation, pendingLocation)}`,
      zh ? `影响范围：${fallback(basic.lotScope, fullReport ? assumedScope : pendingScope)}` : `Scope: ${fallback(basic.lotScope, fullReport ? assumedScope : pendingScope)}`,
      zh ? `客户/项目：${fallback(basic.customer, pendingText(true, '客户或项目待确认'))}` : `Customer or project: ${fallback(basic.customer, pendingText(false, 'Customer or project pending'))}`,
    ], zh),
    D3: guidedAnswers.s2 || joinSections([
      zh ? `临时围堵：${fallback(basic.containmentDesc, fullReport ? assumedContainment : pendingText(true, '临时围堵措施待补充'))}` : `Containment: ${fallback(basic.containmentDesc, fullReport ? assumedContainment : pendingText(false, 'Containment pending'))}`,
      zh ? `覆盖范围：${fallback(basic.lotScope, fullReport ? assumedScope : pendingScope)}` : `Coverage: ${fallback(basic.lotScope, fullReport ? assumedScope : pendingScope)}`,
      zh ? `流出控制：${fullReport ? assumeText('发货前100%筛选，并对可疑客户库存同步阻断', true) : pendingText(true, '流出控制待确认')}` : `Escape control: ${fullReport ? assumeText('Apply 100% screening before shipment and block suspect customer stock at the same time.', true) : pendingText(false, 'Escape control pending')}`,
      zh ? `责任与时点：${pendingOwner}` : `Owner and timing: ${pendingOwner}`,
    ], zh),
    D4: guidedAnswers.s3 || joinSections([
      zh ? `当前线索：${fallback(basic.clueDesc, pendingText(true, '根因线索待补充'))}` : `Current clue: ${fallback(basic.clueDesc, pendingText(false, 'Root-cause clue pending'))}`,
      zh ? `发生原因：${fullReport ? manualText(pack.occurrence, true) : pendingText(true, '发生原因待验证')}` : `Occurrence cause: ${fullReport ? manualText(pack.occurrence, true) : pendingText(false, 'Occurrence cause pending verification')}`,
      zh ? `流出原因：${fullReport ? manualText(pack.escape, true) : pendingText(true, '流出原因待验证')}` : `Escape cause: ${fullReport ? manualText(pack.escape, true) : pendingText(false, 'Escape cause pending verification')}`,
      zh ? `分析方法：${fullReport ? assumeText('建议按5 Why、过程流转和控制点异常三层进行验证', true) : pendingText(true, '分析方法待确认')}` : `Analysis method: ${fullReport ? assumeText('Validate through 5 Why, process flow, and control-point review.', true) : pendingText(false, 'Analysis method pending')}`,
    ], zh),
    D5: guidedAnswers.s4 || joinSections([
      zh ? `针对发生原因的措施：${fallback(basic.actionDesc, fullReport ? assumeText(pack.actionOccurrence, true) : pendingText(true, '永久措施待确认'))}` : `Action for occurrence cause: ${fallback(basic.actionDesc, fullReport ? assumeText(pack.actionOccurrence, true) : pendingText(false, 'Permanent action pending'))}`,
      zh ? `阻断流出的措施：${fullReport ? assumeText(pack.actionEscape, true) : pendingText(true, '流出阻断措施待确认')}` : `Action for escape cause: ${fullReport ? assumeText(pack.actionEscape, true) : pendingText(false, 'Escape-blocking action pending')}`,
      zh ? `对应关系：${fullReport ? assumeText('措施与发生原因/流出原因逐条对应，并定义关闭条件', true) : pendingText(true, '措施与根因对应关系待确认')}` : `Mapping: ${fullReport ? assumeText('Map each action to the occurrence and escape causes with explicit closure criteria.', true) : pendingText(false, 'Cause-action mapping pending')}`,
      zh ? `责任人：${pendingOwner}` : `Owner: ${pendingOwner}`,
    ], zh),
    D6: guidedAnswers.s5 || joinSections([
      zh ? `验证指标：${fullReport ? assumeText(pack.validationMetric, true) : pendingText(true, '验证指标待确认')}` : `Validation metric: ${fullReport ? assumeText(pack.validationMetric, true) : pendingText(false, 'Validation metric pending')}`,
      zh ? `验证方案：${fullReport ? validationPlan : pendingText(true, '验证方案待确认')}` : `Validation plan: ${fullReport ? validationPlan : pendingText(false, 'Validation plan pending')}`,
      zh ? `当前结论：${fullReport ? manualText('需以批次数据、趋势图和客户反馈作为最终验证依据', true) : pendingText(true, '验证结果待确认')}` : `Current conclusion: ${fullReport ? manualText('Final validation still requires batch data, trend charts, and customer feedback.', true) : pendingText(false, 'Validation result pending')}`,
    ], zh),
    D7: guidedAnswers.s6 || joinSections([
      zh ? `文件与系统更新：${fullReport ? assumeText(pack.systemUpdate, true) : pendingText(true, '系统更新待确认')}` : `System update: ${fullReport ? assumeText(pack.systemUpdate, true) : pendingText(false, 'System update pending')}`,
      zh ? `横向展开：${fullReport ? assumeText('对同类产品、相同工艺线体和相关供应商同步排查', true) : pendingText(true, '横向展开范围待确认')}` : `Horizontal deployment: ${fullReport ? assumeText('Check similar products, equivalent process lines, and related suppliers in parallel.', true) : pendingText(false, 'Horizontal deployment pending')}`,
      zh ? `培训与稽核：${fullReport ? assumeText('对作业人员进行重点培训，并在首个月内加密巡检与过程稽核', true) : pendingText(true, '培训与稽核安排待确认')}` : `Training and audit: ${fullReport ? assumeText('Re-train operators and tighten patrol/process audits in the first month after action release.', true) : pendingText(false, 'Training and audit plan pending')}`,
    ], zh),
    D8: guidedAnswers.s7 || joinSections([
      zh ? `当前状态：${fullReport ? closureState : pendingText(true, '关闭状态待确认')}` : `Current status: ${fullReport ? closureState : pendingText(false, 'Closure status pending')}`,
      zh ? `未结项：${pendingText(true, '需补齐根因验证、批次数据和客户回复')}` : `Open items: ${pendingText(false, 'Need root-cause validation, batch data, and customer feedback')}`,
      zh ? `跟踪机制：${fullReport ? assumeText('按周跟踪措施完成率、批次结果和客户状态，直至达成关闭条件', true) : pendingText(true, '跟踪机制待确认')}` : `Tracking: ${fullReport ? assumeText('Track action completion, batch results, and customer status weekly until closure criteria are met.', true) : pendingText(false, 'Tracking mechanism pending')}`,
    ], zh),
  };
}

function buildSectionPreview(sections) {
  return SECTION_CODES.map(([code]) => `${code}\n${sections[code] || ''}`).join('\n\n');
}

function createIssueRecord({
  basic,
  locale = 'zh',
  mode = 'template',
  issueId,
  createdAt,
  guidedAnswers = {},
  sections,
  title,
  promptContext,
}) {
  const normalized = normalizeLocale(locale);
  const normalizedBasic = enrichBasicInfo(basic, normalized);
  const resolvedSections = sections || buildSections(normalizedBasic, normalized, mode, guidedAnswers, promptContext);

  return {
    id: issueId || `issue_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: createdAt || Date.now(),
    updatedAt: Date.now(),
    title:
      title ||
      normalizedBasic.title ||
      normalizedBasic.issueDesc?.slice(0, 40) ||
      (normalized === 'zh' ? '未命名问题' : 'Untitled Issue'),
    status: mode,
    basic: { ...normalizedBasic },
    guided: { ...guidedAnswers },
    sections: resolvedSections,
    preview: buildSectionPreview(resolvedSections),
    tags: [
      pick(RISK_OPTIONS, normalizedBasic.riskLevel, normalized),
      normalizedBasic.customer,
      pick(TEMPLATE_OPTIONS, normalizedBasic.templateGroup, normalized),
    ].filter(Boolean),
  };
}

function validateIssueRecord(issue, locale = 'zh') {
  const normalized = normalizeLocale(locale);
  const zh = normalized === 'zh';
  const safeIssue = issue || { basic: {}, sections: {} };
  const findings = [];

  if ((safeIssue.basic.issueDesc || '').trim().length < 12) {
    findings.push({
      id: 'd2',
      sev: 'blocker',
      t: zh ? '问题描述过短' : 'Problem description is too short',
      d: zh ? '建议补充现象、标准和偏差。' : 'Add symptom, standard, and deviation.',
    });
  }

  if ((safeIssue.sections?.D4 || '').trim().length < 20) {
    findings.push({
      id: 'd4',
      sev: 'warning',
      t: zh ? '根因分析偏弱' : 'Root cause is too thin',
      d: zh ? '建议补充分层原因。' : 'Add layered causes and why current controls missed it.',
    });
  }

  if ((safeIssue.sections?.D6 || '').includes(zh ? '待补充' : 'Add')) {
    findings.push({
      id: 'd6',
      sev: 'info',
      t: zh ? '验证方式仍待补充' : 'Validation is still missing',
      d: zh ? '建议加入数据、趋势或客户反馈。' : 'Add metrics, trends, or customer feedback.',
    });
  }

  return findings;
}

function getMissingFields(basic, labels, locale = 'zh') {
  const enriched = enrichBasicInfo(basic, locale);
  const normalized = normalizeLocale(locale);
  const fallbackLabels = INFO_LABELS[normalized];
  const activeLabels = { ...fallbackLabels, ...(labels || {}) };

  return [
    ['title', activeLabels.title],
    ['foundDate', activeLabels.date],
    ['foundLocation', activeLabels.location],
    ['issueDesc', activeLabels.issue],
  ]
    .filter(([key]) => !String(enriched[key] || '').trim())
    .map(([, label]) => label);
}

function defaultProblemId(problemId) {
  return problemId || `problem_${Date.now()}`;
}

function buildLocalGuidedTeamPrompt(locale = 'zh') {
  const zh = normalizeLocale(locale) === 'zh';
  return {
    key: 'guided_team_local_v1',
    scene: 'guided_team_setup',
    task: zh ? '帮助用户建立 D1 团队配置，明确牵头人、参与角色、时间节点和协同节奏。' : 'Build the D1 team setup with owner, roles, timing, and collaboration rhythm.',
    systemPrompt: zh
      ? '你是 8D 团队建立助手。请帮助用户形成清晰、克制、可执行的团队职责描述。'
      : 'You are an 8D team-setup assistant. Help the user define team roles and ownership without overstating certainty.',
    instructions: zh
      ? '请明确 8D 负责人、参与职能、各角色职责、关键时间点和客户沟通接口。若信息不足，请显式标注待确认。'
      : 'Clarify the 8D owner, participating functions, each role responsibility, milestone timing, and customer communication interface. Use pending wording when details are missing.',
  };
}

function buildGuidedPrompt(stepCode, locale = 'zh') {
  const zh = normalizeLocale(locale) === 'zh';
  if (stepCode === 's0') {
    return buildLocalGuidedTeamPrompt(locale);
  }

  const base = GUIDED_STEP_PROMPTS[stepCode];
  if (!base) {
    return {
      key: `${stepCode}_local`,
      scene: stepCode,
      task: zh ? '补充当前步骤内容。' : 'Complete the current guided step.',
    };
  }

  if (zh) {
    return { ...base };
  }

  const englishTasks = {
    s1: 'Collect a D2 problem statement with symptom, standard, deviation, location, and scope.',
    s2: 'Collect D3 containment actions with object, scope, owner, and timing.',
    s3: 'Collect D4 root cause analysis and separate occurrence cause from escape cause.',
    s4: 'Collect D5 permanent corrective actions and map each action to a cause.',
    s5: 'Collect D6 validation details including metric, sample, period, and result.',
    s6: 'Collect D7 prevention actions such as document updates, training, poka-yoke, and horizontal deployment.',
    s7: 'Collect D8 closure notes, open items, and follow-up arrangement.',
  };

  return {
    ...base,
    task: englishTasks[stepCode] || base.task,
  };
}

function buildLocalGuidedRewrite({ stepCode, answer, basic, locale = 'zh' }) {
  const normalized = normalizeLocale(locale);
  const zh = normalized === 'zh';
  const input = cleanValue(answer);
  const resolvedBasic = enrichBasicInfo(basic, normalized);
  const risk = pick(RISK_OPTIONS, resolvedBasic.riskLevel, normalized);
  const seed = [resolvedBasic.issueDesc, resolvedBasic.clueDesc, resolvedBasic.actualDesc, resolvedBasic.standardDesc].filter(Boolean).join(' ');
  const pack = deriveCausePack(seed, zh);
  const issue = cleanValue(resolvedBasic.issueDesc) || pendingText(zh, zh ? '问题现象待补充' : 'Problem symptom pending');
  const standard = cleanValue(resolvedBasic.standardDesc) || pendingText(zh, zh ? '标准要求待补充' : 'Standard pending');
  const actual = cleanValue(resolvedBasic.actualDesc) || pendingText(zh, zh ? '实际结果待补充' : 'Actual result pending');
  const location = cleanValue(resolvedBasic.foundLocation) || pendingText(zh, zh ? '发现地点待确认' : 'Location pending');
  const scope = cleanValue(resolvedBasic.lotScope) || pendingText(zh, zh ? '影响范围待确认' : 'Scope pending');
  const customer = cleanValue(resolvedBasic.customer) || pendingText(zh, zh ? '客户或项目待确认' : 'Customer or project pending');
  const containment = cleanValue(resolvedBasic.containmentDesc) || assumeText(zh ? '立即隔离可疑库存、在制品与待发货批次，并同步阻断客户现场风险。' : 'Immediately isolate suspect stock, WIP, and outbound lots while blocking customer-site risk in parallel.', true);
  const title = cleanValue(resolvedBasic.title) || issue;

  switch (stepCode) {
    case 's0':
      return joinSections([
        zh ? `本次 8D 由质量负责人牵头，围绕“${title}”组建跨职能小组，风险等级按 ${risk} 管理。` : `This 8D is led by quality and organized around "${title}" with risk managed as ${risk}.`,
        zh ? `建议参与角色包括质量、工艺、生产、设备、供应链及客户接口；当前输入可整理为：${input || pendingText(true, '牵头人、分工与时间节点待补充')}` : `Recommended functions include quality, process, production, equipment, supply chain, and customer interface; current input can be consolidated as: ${input || pendingText(false, 'Owner, role split, and timing pending')}`,
        zh ? '建议按日跟踪围堵进展、按周评审根因和永久措施闭环。' : 'Track containment daily and review root-cause / permanent-action closure weekly.',
      ], zh);
    case 's1':
      return joinSections([
        zh ? `问题定义：${issue}` : `Problem definition: ${issue}`,
        zh ? `标准要求：${standard}` : `Standard: ${standard}`,
        zh ? `实际结果：${actual}` : `Actual result: ${actual}`,
        zh ? `发现地点：${location}；影响范围：${scope}；客户/项目：${customer}` : `Location: ${location}; scope: ${scope}; customer/project: ${customer}`,
        input ? (zh ? `补充说明：${input}` : `Additional clarification: ${input}`) : (zh ? '建议补充批次边界、数量与客户现场状态。' : 'Add batch boundaries, quantity, and customer-site status.'),
      ], zh);
    case 's2':
      return joinSections([
        zh ? `为阻断风险继续流出，建议立即执行以下围堵动作：${input || containment}` : `To stop further escape, execute the following containment actions immediately: ${input || containment}`,
        zh ? `围堵覆盖范围应至少包括：${scope}` : `Containment coverage should at least include: ${scope}`,
        zh ? '建议补充执行人、完成时间及客户现场反馈闭环。' : 'Add owner, completion timing, and customer-site feedback closure.',
      ], zh);
    case 's3':
      return joinSections([
        zh ? `发生原因建议从工艺参数、工装状态或作业执行偏差中验证：${manualText(pack.occurrence, true)}` : `Validate the occurrence cause from process parameters, tooling condition, or execution deviation: ${manualText(pack.occurrence, true)}`,
        zh ? `流出原因建议聚焦检验标准、频次或控制点缺口：${manualText(pack.escape, true)}` : `Focus the escape cause on inspection standard, frequency, or control-point gaps: ${manualText(pack.escape, true)}`,
        input ? (zh ? `当前输入补充：${input}` : `Current input addition: ${input}`) : (zh ? '建议补充 5 Why、试验或数据证据支撑根因判断。' : 'Add 5 Why, trials, or data evidence to support the root-cause judgement.'),
      ], zh);
    case 's4':
      return joinSections([
        zh ? `针对发生原因的永久措施建议：${input || assumeText(pack.actionOccurrence, true)}` : `Recommended permanent action for the occurrence cause: ${input || assumeText(pack.actionOccurrence, true)}`,
        zh ? `针对流出原因的补强措施建议：${assumeText(pack.actionEscape, true)}` : `Recommended action to block the escape path: ${assumeText(pack.actionEscape, true)}`,
        zh ? '请同步补充责任人、完成日期与关闭标准，确保措施与根因逐条对应。' : 'Add owner, due date, and closure criteria so each action maps to a specific cause.',
      ], zh);
    case 's5':
      return joinSections([
        zh ? `效果验证建议围绕 ${assumeText(pack.validationMetric, true)} 展开，至少覆盖连续批次、样本量和趋势判断。` : `Validation should be organized around ${assumeText(pack.validationMetric, true)} with consecutive lots, sample size, and trend judgement.`,
        input ? (zh ? `当前输入整理为：${input}` : `Current input can be refined as: ${input}`) : (zh ? '建议补充三批次验证结果、趋势图与客户反馈。' : 'Add three-lot validation results, trend charts, and customer feedback.'),
        zh ? '结论应使用可量化结果表达，不建议仅写“有效”或“已改善”。' : 'Express the conclusion with measurable evidence instead of only saying “effective” or “improved”.',
      ], zh);
    case 's6':
      return joinSections([
        zh ? `系统预防建议覆盖 ${assumeText(pack.systemUpdate, true)}。` : `System prevention should cover ${assumeText(pack.systemUpdate, true)}.`,
        input ? (zh ? `当前输入可整理为：${input}` : `The current input can be organized as: ${input}`) : (zh ? '建议补充培训、审核、防错及横向展开安排。' : 'Add training, audit, error-proofing, and horizontal deployment actions.'),
        zh ? '请明确哪些类似产品、产线或供应商需要同步展开。' : 'Clarify which similar products, lines, or suppliers require horizontal deployment.',
      ], zh);
    case 's7':
      return joinSections([
        zh ? '当前结案判断应结合围堵关闭状态、验证结果与客户反馈进行评审。' : 'Closure should be reviewed together with containment closure, validation results, and customer feedback.',
        input ? (zh ? `当前输入整理为：${input}` : `Current input can be refined as: ${input}`) : (zh ? '建议补充未结事项、责任人和跟踪频率。' : 'Add open items, owners, and follow-up cadence.'),
        zh ? '建议按周跟踪未结事项，直至满足全部关闭条件后正式结案。' : 'Track remaining open items weekly until all closure criteria are met.',
      ], zh);
    default:
      return input || '';
  }
}

function buildGuidedSteps(locale = 'zh') {
  return [
    { stepCode: 's0', prompt: buildLocalGuidedTeamPrompt(locale) },
    { stepCode: 's1', prompt: buildGuidedPrompt('s1', locale) },
    { stepCode: 's2', prompt: buildGuidedPrompt('s2', locale) },
    { stepCode: 's3', prompt: buildGuidedPrompt('s3', locale) },
    { stepCode: 's4', prompt: buildGuidedPrompt('s4', locale) },
    { stepCode: 's5', prompt: buildGuidedPrompt('s5', locale) },
    { stepCode: 's6', prompt: buildGuidedPrompt('s6', locale) },
    { stepCode: 's7', prompt: buildGuidedPrompt('s7', locale) },
  ];
}

function extractJsonBlock(text) {
  if (!text || typeof text !== 'string') {
    return null;
  }

  const fenced = text.match(/```json\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }

  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return text.slice(firstBrace, lastBrace + 1).trim();
  }

  return null;
}

function repairCommonJsonIssues(text) {
  if (!text) {
    return text;
  }

  return text
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/,\s*}/g, '}')
    .replace(/,\s*]/g, ']')
    .trim();
}

function parseAiJsonResponse(rawText) {
  const extracted = extractJsonBlock(rawText) || rawText;
  try {
    return { ok: true, data: JSON.parse(extracted), rawText };
  } catch {}

  try {
    return { ok: true, data: JSON.parse(repairCommonJsonIssues(extracted)), rawText };
  } catch (error) {
    return { ok: false, rawText, extracted, error };
  }
}

function normalizeAiText(result) {
  if (!result) {
    return '';
  }
  if (typeof result === 'string') {
    return result;
  }
  if (typeof result.response === 'string') {
    return result.response;
  }
  if (typeof result.text === 'string') {
    return result.text;
  }
  if (typeof result.output_text === 'string') {
    return result.output_text;
  }
  if (typeof result.content === 'string') {
    return result.content;
  }
  if (Array.isArray(result.choices) && result.choices[0]?.message?.content) {
    return result.choices[0].message.content;
  }
  return JSON.stringify(result);
}

function hasAiBinding(env) {
  return Boolean(env?.AI && typeof env.AI.run === 'function');
}

function resolveAiModel(requestedModel, env) {
  const cleaned = String(requestedModel || '').trim();
  if (cleaned.startsWith('@cf/')) {
    return cleaned;
  }
  return String(env.CF_AI_MODEL || DEFAULT_CF_MODEL);
}

async function runAiJson({ env, requestedModel, systemPrompt, userPrompt }) {
  if (!hasAiBinding(env)) {
    throw new Error('Cloudflare AI binding is not available.');
  }

  const aiResult = await env.AI.run(resolveAiModel(requestedModel, env), {
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.2,
  });
  const rawText = normalizeAiText(aiResult);
  const parsed = parseAiJsonResponse(rawText);

  if (!parsed.ok) {
    throw new Error(`AI returned non-JSON content: ${rawText.slice(0, 240)}`);
  }

  return parsed.data;
}

function buildReportAiPrompts({ basic, guidedAnswers = {}, locale = 'zh', mode = 'full' }) {
  const zh = normalizeLocale(locale) === 'zh';
  const modeText = mode === 'template'
    ? (zh ? '严格模式，只使用已确认事实，缺失处用【待确认】。' : 'Strict mode. Use only confirmed facts and mark gaps with [Pending confirmation].')
    : (zh ? '完整草案模式，可合理补全，但推断内容必须保守。' : 'Complete draft mode. You may fill gaps conservatively.');

  return {
    systemPrompt: zh
      ? '你是制造业 8D 报告助手。输出必须是可直接编辑的 JSON，不要输出解释文字。'
      : 'You are a manufacturing 8D report assistant. Output editable JSON only, with no commentary.',
    userPrompt: [
      modeText,
      zh ? '请直接输出 JSON，结构如下：{"title":"","sections":{"D1":"","D2":"","D3":"","D4":"","D5":"","D6":"","D7":"","D8":""}}。' : 'Return JSON in this shape: {"title":"","sections":{"D1":"","D2":"","D3":"","D4":"","D5":"","D6":"","D7":"","D8":""}}.',
      zh ? '每个 section 都必须是字符串，语言跟随 locale。' : 'Every section value must be a string in the requested locale.',
      zh ? 'D4 要区分发生原因和流出原因，D5-D7 要有可执行动作。' : 'D4 must separate occurrence and escape causes; D5-D7 must include actionable items.',
      'Input JSON:',
      JSON.stringify({ basic, guidedAnswers, locale, mode }, null, 2),
    ].join('\n\n'),
  };
}

function buildGuidedRewriteAiPrompts({ stepCode, answer, basic, locale = 'zh' }) {
  const zh = normalizeLocale(locale) === 'zh';
  return {
    systemPrompt: zh
      ? '你是 8D 引导步骤润色助手。只返回 JSON，不要解释。'
      : 'You are an 8D guided-step rewriting assistant. Return JSON only.',
    userPrompt: [
      zh ? '请把当前步骤答案整理成更专业、更适合 8D 的一段文本。' : 'Rewrite the current step into a cleaner, more professional 8D-ready paragraph.',
      zh ? '返回 JSON：{"answer":""}。' : 'Return JSON: {"answer":""}.',
      'Input JSON:',
      JSON.stringify({ stepCode, answer, basic, locale }, null, 2),
    ].join('\n\n'),
  };
}

function buildParagraphAiPrompts({ sectionCode, issue, locale = 'zh' }) {
  const zh = normalizeLocale(locale) === 'zh';
  return {
    systemPrompt: zh
      ? '你是 8D 段落改写助手。保持事实不变，只优化表达。返回 JSON。'
      : 'You are an 8D paragraph rewriter. Preserve facts and only improve phrasing. Return JSON.',
    userPrompt: [
      zh ? '请只重写当前 section 内容，语气更清晰专业，不要扩写过度。' : 'Rewrite only the selected section content with clearer professional wording and no unnecessary expansion.',
      zh ? '返回 JSON：{"content":""}。' : 'Return JSON: {"content":""}.',
      'Input JSON:',
      JSON.stringify({ sectionCode, currentContent: issue?.sections?.[sectionCode] || '', issue, locale }, null, 2),
    ].join('\n\n'),
  };
}

function buildValidationAiPrompts({ issue, locale = 'zh' }) {
  const zh = normalizeLocale(locale) === 'zh';
  return {
    systemPrompt: zh
      ? '你是制造业 8D 逻辑审查助手。只返回 JSON。'
      : 'You are a manufacturing 8D logic reviewer. Return JSON only.',
    userPrompt: [
      zh ? '请检查 8D 报告中的结构缺口、逻辑薄弱点和高风险表述。' : 'Review the 8D report for structural gaps, weak logic, and risky claims.',
      zh ? '返回 JSON：{"findings":[{"id":"","sev":"blocker|warning|info","t":"","d":""}]}' : 'Return JSON: {"findings":[{"id":"","sev":"blocker|warning|info","t":"","d":""}]}',
      'Input JSON:',
      JSON.stringify({ issue, locale }, null, 2),
    ].join('\n\n'),
  };
}

function normalizeSectionMap(value) {
  const fallback = Object.fromEntries(SECTION_CODES.map(([code]) => [code, '']));
  const safe = value && typeof value === 'object' ? value : {};

  return SECTION_CODES.reduce((acc, [code]) => {
    acc[code] = String(safe[code] || fallback[code] || '').trim();
    return acc;
  }, {});
}

function corsHeaders() {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type',
    'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS',
  };
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...corsHeaders(),
    },
  });
}

function textResponse(message, status = 500) {
  return new Response(message, {
    status,
    headers: corsHeaders(),
  });
}

function getLoginCode(env) {
  return String(env.DEBUG_LOGIN_CODE || DEFAULT_LOGIN_CODE);
}

async function handleIdentifyBasics(body) {
  const locale = normalizeLocale(body?.locale);
  return jsonResponse({
    ok: true,
    data: enrichBasicInfo({ naturalInput: body?.naturalInput || '' }, locale),
  });
}

async function handleInfoCheck(problemId, body) {
  const locale = normalizeLocale(body?.locale);
  const normalizedBasic = enrichBasicInfo(body?.basic || {}, locale);
  const labels = body?.labels || INFO_LABELS[locale];
  const missingFields = getMissingFields(normalizedBasic, labels, locale);

  return jsonResponse({
    ok: true,
    problemId: defaultProblemId(problemId),
    data: {
      missingFields,
      canGenerate: missingFields.length === 0,
    },
  });
}

async function buildReportResponse({ env, body, mode }) {
  const locale = normalizeLocale(body?.locale);
  const normalizedBasic = enrichBasicInfo(body?.basic || {}, locale);
  const guidedAnswers = body?.guidedAnswers || {};
  const fallbackItem = createIssueRecord({
    basic: normalizedBasic,
    locale,
    mode,
    issueId: body?.issueId,
    createdAt: body?.createdAt,
    guidedAnswers,
    promptContext: { promptKey: body?.promptKey, scene: body?.scene },
  });

  let item = fallbackItem;
  if (hasAiBinding(env)) {
    try {
      const aiPrompts = buildReportAiPrompts({ basic: normalizedBasic, guidedAnswers, locale, mode });
      const aiData = await runAiJson({
        env,
        requestedModel: body?.model,
        systemPrompt: aiPrompts.systemPrompt,
        userPrompt: aiPrompts.userPrompt,
      });
      const aiSections = normalizeSectionMap(aiData?.sections);
      const mergedSections = SECTION_CODES.reduce((acc, [code]) => {
        acc[code] = aiSections[code] || fallbackItem.sections[code] || '';
        return acc;
      }, {});
      item = createIssueRecord({
        basic: normalizedBasic,
        locale,
        mode,
        issueId: body?.issueId,
        createdAt: body?.createdAt,
        guidedAnswers,
        title: cleanValue(aiData?.title) || fallbackItem.title,
        sections: mergedSections,
        promptContext: { promptKey: body?.promptKey, scene: body?.scene },
      });
    } catch {}
  }

  return jsonResponse({
    ok: true,
    problemId: defaultProblemId(body?.problemId),
    data: item,
  });
}

async function handleGuidedSteps(problemId, locale = 'zh') {
  const normalizedLocale = normalizeLocale(locale);
  const steps = buildGuidedSteps(normalizedLocale);
  return jsonResponse({
    ok: true,
    problemId: defaultProblemId(problemId),
    promptBundle: Object.fromEntries(steps.map((item) => [item.stepCode, item.prompt])),
    data: steps,
  });
}

async function handleSaveGuidedStep(problemId, stepCode, body) {
  return jsonResponse({
    ok: true,
    problemId: defaultProblemId(problemId),
    stepCode,
    data: { answer: String(body?.answer || '') },
  });
}

async function handleRewriteGuidedStep(env, problemId, stepCode, body) {
  const locale = normalizeLocale(body?.locale);
  const normalizedBasic = enrichBasicInfo(body?.basic || {}, locale);
  let answer = buildLocalGuidedRewrite({
    stepCode,
    answer: body?.answer || '',
    basic: normalizedBasic,
    locale,
  });

  if (hasAiBinding(env)) {
    try {
      const aiPrompts = buildGuidedRewriteAiPrompts({ stepCode, answer: body?.answer || '', basic: normalizedBasic, locale });
      const aiData = await runAiJson({
        env,
        requestedModel: body?.model,
        systemPrompt: aiPrompts.systemPrompt,
        userPrompt: aiPrompts.userPrompt,
      });
      answer = cleanValue(aiData?.answer) || answer;
    } catch {}
  }

  return jsonResponse({
    ok: true,
    problemId: defaultProblemId(problemId),
    stepCode,
    data: { answer },
  });
}

async function handleValidateReport(env, reportId, body) {
  const locale = normalizeLocale(body?.locale);
  let findings = validateIssueRecord(body?.issue, locale);

  if (hasAiBinding(env)) {
    try {
      const aiPrompts = buildValidationAiPrompts({ issue: body?.issue, locale });
      const aiData = await runAiJson({
        env,
        requestedModel: body?.model,
        systemPrompt: aiPrompts.systemPrompt,
        userPrompt: aiPrompts.userPrompt,
      });
      const aiFindings = Array.isArray(aiData?.findings) ? aiData.findings : [];
      findings = aiFindings
        .map((item, index) => ({
          id: String(item?.id || item?.ruleCode || `ai_${index + 1}`),
          sev: ['blocker', 'warning', 'info'].includes(item?.sev) ? item.sev : (['blocker', 'warning', 'info'].includes(item?.severity) ? item.severity : 'warning'),
          t: String(item?.t || item?.title || '').trim(),
          d: String(item?.d || item?.detail || item?.suggestion || '').trim(),
        }))
        .filter((item) => item.t && item.d);
      if (!findings.length) {
        findings = validateIssueRecord(body?.issue, locale);
      }
    } catch {}
  }

  return jsonResponse({
    ok: true,
    reportId,
    data: findings,
  });
}

async function handleUpdateSection(reportId, sectionCode, body) {
  return jsonResponse({
    ok: true,
    reportId,
    sectionCode,
    data: {
      content: String(body?.content || ''),
    },
  });
}

async function handleRegenerateParagraph(env, reportId, paragraphId, body) {
  const locale = normalizeLocale(body?.locale);
  const sectionCode = body?.sectionCode;
  let content = String(body?.issue?.sections?.[sectionCode] || '');

  if (hasAiBinding(env) && sectionCode) {
    try {
      const aiPrompts = buildParagraphAiPrompts({ sectionCode, issue: body?.issue, locale });
      const aiData = await runAiJson({
        env,
        requestedModel: body?.model,
        systemPrompt: aiPrompts.systemPrompt,
        userPrompt: aiPrompts.userPrompt,
      });
      content = String(aiData?.content || aiData?.rewrittenParagraph || '').trim() || content;
    } catch {}
  }

  return jsonResponse({
    ok: true,
    reportId,
    paragraphId,
    data: { content },
  });
}

async function handleBillingPlan() {
  return jsonResponse({
    ok: true,
    data: { currentPlan: 'free' },
  });
}

async function handleCheckout(body) {
  return jsonResponse({
    ok: true,
    data: {
      plan: body?.plan || 'pro',
      cycle: body?.cycle || 'monthly',
      email: body?.email || '',
      redirectUrl: '/success',
    },
  });
}

async function routeApi(request, env, url) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }

  if (request.method === 'GET' && url.pathname === '/api/health') {
    return jsonResponse({
      ok: true,
      service: '8d-ai-copilot-worker',
      aiBound: hasAiBinding(env),
    });
  }

  let body = {};
  if (request.method !== 'GET') {
    try {
      body = await request.json();
    } catch {
      body = {};
    }
  }

  if (request.method === 'POST' && url.pathname === '/api/auth/email-code') {
    const email = String(body?.email || '');
    return jsonResponse({
      ok: email.includes('@'),
      email,
      debugCode: getLoginCode(env),
      message: getLoginCode(env),
    });
  }

  if (request.method === 'POST' && url.pathname === '/api/auth/email-code/verify') {
    const email = String(body?.email || '');
    const code = String(body?.code || '');
    return jsonResponse({
      ok: email.includes('@') && code === getLoginCode(env),
      email,
    });
  }

  if (request.method === 'POST' && url.pathname === '/api/problems') {
    return handleIdentifyBasics(body);
  }

  const infoCheckMatch = url.pathname.match(/^\/api\/problems\/([^/]+)\/info-check$/);
  if (request.method === 'POST' && infoCheckMatch) {
    return handleInfoCheck(infoCheckMatch[1], body);
  }

  const generateMatch = url.pathname.match(/^\/api\/problems\/([^/]+)\/generate$/);
  if (request.method === 'POST' && generateMatch) {
    return buildReportResponse({ env, body: { ...body, problemId: generateMatch[1] }, mode: 'template' });
  }

  const completeGenerateMatch = url.pathname.match(/^\/api\/problems\/([^/]+)\/complete-generate$/);
  if (request.method === 'POST' && completeGenerateMatch) {
    return buildReportResponse({ env, body: { ...body, problemId: completeGenerateMatch[1] }, mode: 'full' });
  }

  const guidedStepsMatch = url.pathname.match(/^\/api\/problems\/([^/]+)\/guided-steps$/);
  if (request.method === 'GET' && guidedStepsMatch) {
    return handleGuidedSteps(guidedStepsMatch[1], url.searchParams.get('locale') || 'zh');
  }

  const saveGuidedMatch = url.pathname.match(/^\/api\/problems\/([^/]+)\/guided-steps\/([^/]+)$/);
  if (request.method === 'POST' && saveGuidedMatch && saveGuidedMatch[2] !== 'assemble') {
    return handleSaveGuidedStep(saveGuidedMatch[1], saveGuidedMatch[2], body);
  }

  const rewriteGuidedMatch = url.pathname.match(/^\/api\/problems\/([^/]+)\/guided-steps\/([^/]+)\/rewrite$/);
  if (request.method === 'POST' && rewriteGuidedMatch) {
    return handleRewriteGuidedStep(env, rewriteGuidedMatch[1], rewriteGuidedMatch[2], body);
  }

  const assembleMatch = url.pathname.match(/^\/api\/problems\/([^/]+)\/guided-steps\/assemble$/);
  if (request.method === 'POST' && assembleMatch) {
    return buildReportResponse({ env, body: { ...body, problemId: assembleMatch[1] }, mode: 'guided' });
  }

  const updateSectionMatch = url.pathname.match(/^\/api\/reports\/([^/]+)\/sections\/([^/]+)$/);
  if (request.method === 'PATCH' && updateSectionMatch) {
    return handleUpdateSection(updateSectionMatch[1], updateSectionMatch[2], body);
  }

  const validateMatch = url.pathname.match(/^\/api\/reports\/([^/]+)\/validate$/);
  if (request.method === 'POST' && validateMatch) {
    return handleValidateReport(env, validateMatch[1], body);
  }

  const regenerateMatch = url.pathname.match(/^\/api\/reports\/([^/]+)\/paragraphs\/([^/]+)\/regenerate$/);
  if (request.method === 'POST' && regenerateMatch) {
    return handleRegenerateParagraph(env, regenerateMatch[1], regenerateMatch[2], body);
  }

  if (request.method === 'GET' && url.pathname === '/api/billing/plan') {
    return handleBillingPlan();
  }

  if (request.method === 'POST' && url.pathname === '/api/billing/create-checkout-session') {
    return handleCheckout(body);
  }

  return jsonResponse({ ok: false, error: 'Not Found' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    try {
      if (url.pathname.startsWith('/api/')) {
        return await routeApi(request, env, url);
      }

      if (!env.ASSETS || typeof env.ASSETS.fetch !== 'function') {
        return textResponse('Static asset binding "ASSETS" is missing.', 503);
      }

      return env.ASSETS.fetch(request);
    } catch (error) {
      return jsonResponse(
        {
          ok: false,
          error: error instanceof Error ? error.message : 'Unknown worker error',
        },
        500
      );
    }
  },
};
