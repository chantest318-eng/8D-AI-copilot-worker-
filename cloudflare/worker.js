import { buildGuidedStepPrompt, buildGuidedSteps, buildPromptById, getGuidedGeneratePromptId, getGuidedReviewPromptId } from '../shared/promptRegistry.js';

const DEFAULT_LOGIN_CODE = '246810';
const DEFAULT_CF_MODEL = '@cf/meta/llama-3.1-8b-instruct';
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash-lite';
const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const AI_LOG_TTL_SECONDS = 60 * 60 * 24 * 90;

const AI_FEATURES = {
  identifyBasics: { envKey: 'IDENTIFY_BASICS', promptId: 'identify_basics_v1' },
  infoCheck: { envKey: 'INFO_CHECK', promptId: 'info_check_v1' },
  generateFullReport: { envKey: 'GENERATE_FULL_REPORT', promptId: 'report_full_v4' },
  guidedStepBrief: { envKey: 'GUIDED_STEP_BRIEF', promptId: 'guided_step_brief_v1' },
  generateGuidedSection: { envKey: 'GENERATE_GUIDED_SECTION', promptId: 'dynamic_by_step' },
  reviewGuidedSection: { envKey: 'REVIEW_GUIDED_SECTION', promptId: 'dynamic_by_step' },
  rewriteGuidedStep: { envKey: 'REWRITE_GUIDED_STEP', promptId: 'guided_rewrite_v3' },
  validateReport: { envKey: 'VALIDATE_REPORT', promptId: 'report_validate_v3' },
};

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

function hasSignal(value, patterns = []) {
  const text = String(value || '').trim();
  if (!text) return false;
  if (!patterns.length) return text.length > 0;
  return patterns.some((pattern) => pattern.test(text));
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

function buildSections(basic, locale, mode, guidedAnswers = {}) {
  const normalized = normalizeLocale(locale);
  const zh = normalized === 'zh';
  const resolvedMode = mode === 'guided' ? 'full' : mode;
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
}) {
  const normalized = normalizeLocale(locale);
  const normalizedBasic = enrichBasicInfo(basic, normalized);
  const resolvedSections = sections || buildSections(normalizedBasic, normalized, mode, guidedAnswers);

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

function sanitizeBasicInfoPayload(value) {
  const safe = value && typeof value === 'object' ? value : {};
  const riskBlock = safe['风险等级'] && typeof safe['风险等级'] === 'object' ? safe['风险等级'] : {};
  const riskValue = cleanValue(safe.riskLevel || safe['风险等级'] || riskBlock['等级']);
  return {
    title: cleanValue(safe.title || safe['问题标题']),
    productName: cleanValue(safe.productName || safe['产品名称']),
    partNo: cleanValue(safe.partNo || safe['料号/零件号']),
    customer: cleanValue(safe.customer || safe['客户/线体/项目']),
    foundDate: cleanValue(safe.foundDate || safe['发现日期']),
    foundLocation: cleanValue(safe.foundLocation || safe['发现地点']),
    issueDesc: cleanValue(safe.issueDesc || safe['问题描述']),
    standardDesc: cleanValue(safe.standardDesc || safe['标准要求']),
    actualDesc: cleanValue(safe.actualDesc || safe['实际结果']),
    lotScope: cleanValue(safe.lotScope || safe['影响范围/批次']),
    containmentDesc: cleanValue(safe.containmentDesc || safe['临时遏制线索']),
    clueDesc: cleanValue(safe.clueDesc || safe['根因线索']),
    actionDesc: cleanValue(safe.actionDesc || safe['建议动作']),
    riskLevel: /customer/i.test(riskValue) || /客户升级|客诉|客户/.test(riskValue)
      ? 'customer_escalation'
      : /line[_\s-]?stop/i.test(riskValue) || /停线|停产/.test(riskValue)
        ? 'line_stop'
        : /safety/i.test(riskValue) || /安全/.test(riskValue)
          ? 'safety'
          : /major/i.test(riskValue) || /重大|严重/.test(riskValue)
            ? 'major'
            : /normal/i.test(riskValue) || /一般/.test(riskValue)
              ? 'normal'
              : '',
    templateGroup: cleanValue(safe.templateGroup || safe['模板分组']),
    missingInformation: Array.isArray(safe['缺失信息清单']) ? safe['缺失信息清单'].map(cleanValue).filter(Boolean) : [],
    riskJudgement: cleanValue(safe.riskJudgement || safe['风险等级判断依据'] || riskBlock['判断依据']),
  };
}

function normalizeInfoCheckPayload(value, fallbackMissing = [], locale = 'zh') {
  const safe = value && typeof value === 'object' ? value : {};
  const missingFields = Array.isArray(safe.missingFields)
    ? safe.missingFields.map((item) => cleanValue(item)).filter(Boolean)
    : fallbackMissing;
  const notes = Array.isArray(safe.notes)
    ? safe.notes.map((item) => cleanValue(item)).filter(Boolean)
    : [];
  const canGenerate = typeof safe.canGenerate === 'boolean' ? safe.canGenerate : missingFields.length === 0;
  return {
    missingFields,
    canGenerate,
    notes,
    locale: normalizeLocale(locale),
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

function buildLocalGuidedAnalysis({ stepCode, content, basic, locale = 'zh' }) {
  const zh = normalizeLocale(locale) === 'zh';
  const text = String(content || '').trim();
  const checks = [];
  const add = (ok, titleZh, titleEn, detailZh, detailEn, sev = 'warning') => {
    checks.push({
      ok,
      sev: ok ? 'success' : sev,
      t: zh ? titleZh : titleEn,
      d: zh ? detailZh : detailEn,
    });
  };

  switch (stepCode) {
    case 's0':
      add(text.length >= 18, '团队职责已初步明确', 'Roles are partially defined', '建议写清牵头人、参与部门和协同方式。', 'Clarify the owner, participating functions, and collaboration rhythm.', 'blocker');
      add(hasSignal(text, [/(质量|工艺|生产|设备|供应链|客户|quality|process|production|equipment|supply|customer)/i]), '已覆盖关键职能', 'Key functions are covered', '建议至少覆盖质量、工艺、生产、设备及客户接口。', 'Cover quality, process, production, equipment, and customer interface.', 'warning');
      add(hasSignal(text, [/(完成|日期|时点|每周|每日|before|deadline|weekly|daily|date)/i]), '已包含时间或节奏', 'Timing or cadence is defined', '建议补充完成时点和例会节奏。', 'Add milestone timing and review cadence.', 'info');
      break;
    case 's1':
      add(Boolean(String(basic?.issueDesc || text).trim()), '问题现象已描述', 'Symptom is described', '补充问题现象，避免只写标题。', 'Add the symptom instead of only a short title.', 'blocker');
      add(Boolean(String(basic?.standardDesc || text).trim()), '标准要求已覆盖', 'Standard is covered', '建议写清标准要求或合格判定条件。', 'State the standard or pass criteria.', 'warning');
      add(Boolean(String(basic?.actualDesc || text).trim()), '实际结果已覆盖', 'Actual result is covered', '建议写清测量结果、偏差或不良表现。', 'State the actual result, deviation, or defect expression.', 'warning');
      add(Boolean(String(basic?.foundLocation || basic?.lotScope || text).trim()), '地点或范围已覆盖', 'Location or scope is covered', '建议补充发现地点和影响批次。', 'Add the found location and affected lot scope.', 'info');
      break;
    case 's2':
      add(hasSignal(text || basic?.containmentDesc, [/(隔离|筛选|暂停|停发|围堵|isolate|screen|stop|contain)/i]), '临时围堵动作已覆盖', 'Containment action is covered', '建议写清隔离、停发、筛选等动作。', 'Describe isolate, stop-ship, or screening actions.', 'blocker');
      add(hasSignal(text || basic?.lotScope, [/(库存|在制|客户|批次|stock|wip|customer|lot)/i]), '围堵范围已覆盖', 'Containment coverage is covered', '建议明确库存、在制、待发货和客户现场范围。', 'Clarify stock, WIP, outbound, and customer-site coverage.', 'warning');
      add(hasSignal(text, [/(完成|责任|负责人|时间|owner|due|date|completed)/i]), '责任人与时间已体现', 'Owner and timing are visible', '建议补充执行人和完成时间。', 'Add the owner and completion timing.', 'info');
      break;
    case 's3':
      add(hasSignal(text || basic?.clueDesc, [/(原因|参数|工装|夹具|root|parameter|fixture|tool)/i]), '已涉及发生原因', 'Occurrence cause is present', '建议补充导致问题发生的工艺或设备原因。', 'Add the process or equipment cause of occurrence.', 'blocker');
      add(hasSignal(text, [/(流出|漏检|检验|控制|escape|inspection|control)/i]), '已涉及流出原因', 'Escape cause is present', '建议说明为什么现有控制没有拦截。', 'Explain why current controls failed to stop escape.', 'warning');
      add(hasSignal(text, [/(数据|验证|试验|5why|5 why|evidence|data|test)/i]), '已体现分析证据', 'Supporting evidence is present', '建议加入 5 Why、试验或数据证据。', 'Add 5 Why, trials, or data-based evidence.', 'info');
      break;
    case 's4':
      add(hasSignal(text || basic?.actionDesc, [/(措施|调整|增加|更新|action|update|lock|add)/i]), '永久措施已提出', 'Permanent action is proposed', '建议至少给出一条针对发生原因的永久措施。', 'Propose at least one action for the occurrence cause.', 'blocker');
      add(hasSignal(text, [/(原因|对应|流出|发生|root|occurrence|escape|cause)/i]), '措施与原因关系较清晰', 'Cause-action mapping is visible', '建议明确每条措施对应哪个根因。', 'Show which cause each action addresses.', 'warning');
      add(hasSignal(text, [/(责任|负责人|日期|完成|owner|due|date|closure)/i]), '责任人与关闭条件已体现', 'Owner and closure criteria are visible', '建议补充责任人、完成时点和关闭标准。', 'Add owner, due date, and closure criteria.', 'info');
      break;
    case 's5':
      add(hasSignal(text, [/(批次|样本|趋势|合格|稳定|lot|sample|trend|pass|stable|mm|%|ppm)/i]), '验证数据已体现', 'Validation data is present', '建议补充样本量、批次和趋势结果。', 'Add sample size, lot count, and trend result.', 'blocker');
      add(hasSignal(text, [/(客户|投诉|反馈|customer|complaint|feedback)/i]), '客户结果已覆盖', 'Customer outcome is covered', '建议写明客户反馈或客诉变化。', 'State customer feedback or complaint status.', 'warning');
      add(hasSignal(text, [/(连续|三批|周期|三周|consecutive|period|weeks)/i]), '验证周期已体现', 'Validation period is visible', '建议补充验证周期或连续批次要求。', 'Add the validation period or consecutive-lot requirement.', 'info');
      break;
    case 's6':
      add(hasSignal(text, [/(SOP|PFMEA|控制计划|检验标准|control plan|inspection|document)/i]), '文件更新已体现', 'Document update is present', '建议明确 SOP、PFMEA、控制计划或检验标准更新。', 'Specify SOP, PFMEA, control-plan, or inspection-standard updates.', 'blocker');
      add(hasSignal(text, [/(培训|审核|防错|training|audit|poka)/i]), '培训或审核安排已体现', 'Training or audit is present', '建议增加培训、审核或防错动作。', 'Add training, audit, or poka-yoke actions.', 'warning');
      add(hasSignal(text, [/(横向|同类|类似|产线|similar|line|product)/i]), '横向展开已体现', 'Horizontal deployment is present', '建议说明是否同步扩展到类似产品或产线。', 'Explain whether similar products or lines are covered.', 'info');
      break;
    case 's7':
      add(hasSignal(text, [/(结案|关闭|close|closure)/i]), '结案状态已体现', 'Closure status is present', '建议写明当前是否满足结案条件。', 'State whether closure conditions are met.', 'blocker');
      add(hasSignal(text, [/(未结|待办|风险|open|pending|follow-up)/i]), '未结事项已体现', 'Open items are present', '建议列出仍需跟踪的未结事项。', 'List remaining open follow-up items.', 'warning');
      add(hasSignal(text, [/(每周|每月|责任人|weekly|monthly|owner|cadence)/i]), '跟踪机制已体现', 'Tracking cadence is present', '建议补充跟踪频率和责任人。', 'Add follow-up cadence and owner.', 'info');
      break;
    default:
      add(text.length > 0, '当前步骤已有内容', 'Current step has content', '建议先补充当前步骤内容。', 'Add content for the current step first.', 'blocker');
  }

  return {
    good_points: checks.filter((item) => item.sev === 'success').map((item) => cleanValue(item.t)).filter(Boolean),
    improve_points: checks.filter((item) => item.sev === 'warning' || item.sev === 'info').map((item) => cleanValue(`${item.t}：${item.d}`)).filter(Boolean),
    missing_items: checks.filter((item) => item.sev === 'blocker').map((item) => cleanValue(`${item.t}：${item.d}`)).filter(Boolean),
    measures: checks.filter((item) => !item.ok).map((item) => cleanValue(item.d)).filter(Boolean),
  };
}

function buildLocalGuidedBrief({ stepCode, basic, locale = 'zh' }) {
  const zh = normalizeLocale(locale) === 'zh';
  const prompt = buildGuidedStepPrompt(stepCode, locale);
  const seed = [basic?.templateGroup, basic?.title, basic?.issueDesc, basic?.customer].filter(Boolean).join(' ').toLowerCase();
  const issueType = /客户|客诉|投诉|售后|market|customer/.test(seed)
    ? (zh ? '客户投诉/市场问题' : 'customer complaint or market issue')
    : /设计|结构|图纸|design|drawing|structure/.test(seed)
      ? (zh ? '设计/结构问题' : 'design or structural issue')
      : /供应商|来料|sqe|supplier|incoming/.test(seed)
        ? (zh ? '供应商质量问题' : 'supplier quality issue')
        : /生产|工艺|制程|产线|process|line|manufactur/.test(seed)
          ? (zh ? '生产过程问题' : 'production process issue')
          : (zh ? '制造质量问题' : 'manufacturing quality issue');

  const workMap = {
    s0: zh ? ['明确关键角色和跨职能成员。', '定义会议机制、升级路径和客户接口。', '确认职责、RACI 和关键时间点。'] : ['Clarify key roles and cross-functional members.', 'Define cadence, escalation, and customer interface.', 'Confirm responsibilities, RACI, and milestones.'],
    s1: zh ? ['把问题定义成事实化的一句话。', '补齐 5W2H、范围边界、标准值和实测值。', '明确 OK/NOK、Is/Is Not 和风险影响。'] : ['Turn the issue into a factual one-sentence definition.', 'Complete 5W2H, boundary, target, and actual.', 'Clarify OK/NOK, Is/Is Not, and risk impact.'],
    s2: zh ? ['覆盖库存、WIP、在途、客户和供应商库存。', '写清临时措施、责任人、日期和状态。', '定义 Clean Point/Break Point 和剩余风险。'] : ['Cover stock, WIP, transit, customer, and supplier stock.', 'State interim actions, owners, dates, and status.', 'Define clean point/break point and residual risk.'],
    s3: zh ? ['区分发生原因、逃逸原因和系统原因。', '形成鱼骨/5Why 推理链。', '用验证方法和数据确认真因。'] : ['Separate occurrence, escape, and system causes.', 'Build a fishbone/5-Why reasoning chain.', 'Confirm the true cause with methods and data.'],
    s4: zh ? ['让每个真因至少对应一条永久措施。', '优先硬措施并比较备选方案。', '明确验收标准、副作用和责任分工。'] : ['Map each true cause to at least one permanent action.', 'Prefer hard controls and compare options.', 'Clarify acceptance criteria, side effects, and ownership.'],
    s5: zh ? ['落实实施动作和实施证据。', '比较改善前后数据、样本量和周期。', '判断量产条件、D3 撤销条件和新风险。'] : ['Execute implementation actions and evidence.', 'Compare before/after data, sample size, and period.', 'Judge production readiness, D3 exit criteria, and new risk.'],
    s6: zh ? ['更新 PFMEA、Control Plan、SOP 等系统文件。', '落实横向展开和防错/联锁/报警。', '明确长期监控标准和知识沉淀。'] : ['Update PFMEA, Control Plan, SOP, and similar system files.', 'Deploy read-across and poka-yoke/interlock/alarm.', 'Clarify long-term monitoring and knowledge capture.'],
    s7: zh ? ['按结案检查表确认闭环条件。', '总结观察期结果、未结项和经验教训。', '给出团队认可方式和最终签核结论。'] : ['Confirm closure with a checklist.', 'Summarize observation-period result, open items, and lessons learned.', 'Provide recognition and final sign-off.'],
  };

  return {
    summary: zh
      ? `${prompt.task || '当前步骤'}当前按${issueType}推进，目标是形成可直接写入 8D 报告的本步骤内容。`
      : `${prompt.task || 'Current step'} is being handled as a ${issueType} and should result in report-ready step content.`,
    work_items: [cleanValue(prompt.task), ...(workMap[stepCode] || [])].filter(Boolean).slice(0, 4),
    principles: zh
      ? ['以事实、责任、验证为主线。', '不把假设写成结论。', '信息缺失时明确标注【待验证】或【待补充】。']
      : ['Keep the step factual, accountable, and verifiable.', 'Do not turn assumptions into conclusions.', 'Mark missing details as pending or to be validated.'],
    deliverables: zh
      ? ['输出本步骤结构化报告正文。', '识别优点、需优化项和缺失项。', '形成下一步补充措施建议。']
      : ['Output structured section content.', 'Identify strengths, improvements, and gaps.', 'Produce next-step action suggestions.'],
  };
}

function buildLocalGuidedSectionResult({ stepCode, input, basic, currentSection = '', locale = 'zh' }) {
  const mergedInput = [currentSection, input].filter(Boolean).join('\n');
  const content = buildLocalGuidedRewrite({ stepCode, answer: mergedInput, basic, locale });
  return {
    content,
    analysis: buildLocalGuidedAnalysis({ stepCode, content, basic, locale }),
  };
}

function buildLocalD1SectionOverride({ lead, champion, input, locale = 'zh', issueType }) {
  const zh = normalizeLocale(locale) === 'zh';
  const teamRows = zh ? [
    { 角色: 'Champion / Sponsor', 部门岗位: '管理代表', 姓名: champion || '待补充/待确认', 联系方式: '待补充/待确认', 必要性: '提供资源与升级决策', 职责: '资源协调与决策支持', RACI: 'A', 备注: '' },
    { 角色: 'Team Leader', 部门岗位: '质量工程师', 姓名: lead || '待补充/待确认', 联系方式: '待补充/待确认', 必要性: '统筹推进8D', 职责: '组织团队、推进闭环', RACI: 'R', 备注: '' },
    { 角色: 'SME', 部门岗位: '工艺/生产/设备代表', 姓名: '待补充/待确认', 联系方式: '待补充/待确认', 必要性: '提供现场与技术支持', 职责: cleanValue(input) || '待补充/待确认', RACI: 'C', 备注: '' },
    { 角色: 'Recorder', 部门岗位: '质量专员', 姓名: '待补充/待确认', 联系方式: '待补充/待确认', 必要性: '负责纪要和行动跟踪', 职责: '会议纪要、问题跟踪、资料归档', RACI: 'R', 备注: '' },
    { 角色: '现场代表', 部门岗位: '一线代表', 姓名: '待补充/待确认', 联系方式: '待补充/待确认', 必要性: '提供一线真实信息', 职责: '提供一线事实和异常复现条件', RACI: 'C', 备注: '' },
  ] : [
    { Role: 'Champion / Sponsor', DepartmentRole: 'Management Representative', Name: champion || 'Pending', Contact: 'Pending', Necessity: 'Resource and escalation support', Responsibility: 'Resources and decisions', RACI: 'A', Notes: '' },
    { Role: 'Team Leader', DepartmentRole: 'Quality Engineer', Name: lead || 'Pending', Contact: 'Pending', Necessity: 'Drive the 8D', Responsibility: 'Lead the cross-functional closure', RACI: 'R', Notes: '' },
    { Role: 'SME', DepartmentRole: 'Process / Production / Equipment', Name: 'Pending', Contact: 'Pending', Necessity: 'Provide field and technical input', Responsibility: cleanValue(input) || 'Pending', RACI: 'C', Notes: '' },
    { Role: 'Recorder', DepartmentRole: 'Quality Coordinator', Name: 'Pending', Contact: 'Pending', Necessity: 'Minutes and tracking', Responsibility: 'Minutes, action tracking, archives', RACI: 'R', Notes: '' },
    { Role: 'Site Representative', DepartmentRole: 'Frontline Representative', Name: 'Pending', Contact: 'Pending', Necessity: 'Provide frontline facts', Responsibility: 'Field facts and abnormal reproduction support', RACI: 'C', Notes: '' },
  ];

  return {
    code: 'D1',
    title: zh ? '团队建立' : 'Team Establishment',
    summary: cleanValue(input) || (zh ? '待补充/待确认' : 'Pending'),
    blocks: [
      {
        type: 'table',
        title: zh ? '问题归属判断' : 'Ownership Judgement',
        columns: zh ? ['项目', '内容'] : ['Item', 'Content'],
        rows: zh ? [
          { 项目: '类型', 内容: issueType || '待补充/待确认' },
          { 项目: '牵头部门', 内容: '质量' },
          { 项目: '参与部门', 内容: '质量、工艺、生产、设备、供应链' },
          { 项目: '依据', 内容: cleanValue(input) || '待补充/待确认' },
        ] : [
          { Item: 'Type', Content: issueType || 'Pending' },
          { Item: 'Lead Function', Content: 'Quality' },
          { Item: 'Participating Functions', Content: 'Quality, Process, Production, Equipment, Supply Chain' },
          { Item: 'Basis', Content: cleanValue(input) || 'Pending' },
        ],
      },
      { type: 'text', title: zh ? '团队建立说明' : 'Team Setup Note', content: cleanValue(input) || (zh ? '待补充/待确认' : 'Pending') },
      { type: 'table', title: zh ? 'D1团队表' : 'D1 Team Table', columns: Object.keys(teamRows[0] || {}), rows: teamRows },
      {
        type: 'table',
        title: zh ? '沟通机制' : 'Communication Mechanism',
        columns: zh ? ['项目', '内容'] : ['Item', 'Content'],
        rows: zh ? [
          { 项目: 'Leader', 内容: lead || '待补充/待确认' },
          { 项目: 'Champion', 内容: champion || '待补充/待确认' },
          { 项目: '启动会', 内容: '待补充/待确认' },
          { 项目: '频率', 内容: '待补充/待确认' },
          { 项目: '升级机制', 内容: '待补充/待确认' },
        ] : [
          { Item: 'Leader', Content: lead || 'Pending' },
          { Item: 'Champion', Content: champion || 'Pending' },
          { Item: 'Kickoff', Content: 'Pending' },
          { Item: 'Cadence', Content: 'Pending' },
          { Item: 'Escalation', Content: 'Pending' },
        ],
      },
      { type: 'text', title: zh ? '信息完整性说明' : 'Information Completeness', content: zh ? '当前成员姓名、联系方式和沟通机制细节仍需补充确认。' : 'Member names, contacts, and communication details are still pending.' },
    ],
  };
}

function buildLocalD1SectionResult({ input, basic, locale = 'zh' }) {
  const zh = normalizeLocale(locale) === 'zh';
  const lead = cleanValue(basic?.owner || basic?.teamLeader || (zh ? '待补充/待确认' : 'Pending'));
  const champion = cleanValue(basic?.champion || (zh ? '待补充/待确认' : 'Pending'));
  const issueType = /客户|投诉|售后|market|customer/i.test([basic?.customer, basic?.issueDesc, basic?.title].join(' '))
    ? (zh ? '客户投诉/市场问题' : 'Customer complaint / market issue')
    : (zh ? '制造质量问题' : 'Manufacturing quality issue');
  return {
    content: [
      `问题归属判断：类型=${issueType}；牵头部门=${zh ? '质量' : 'Quality'}；参与部门=${zh ? '质量、工艺、生产、设备、供应链' : 'Quality, Process, Production, Equipment, Supply Chain'}；依据=${cleanValue(input) || cleanValue(basic?.issueDesc) || (zh ? '待补充/待确认' : 'Pending')}`,
      `${zh ? '团队建立说明' : 'Team setup note'}：${cleanValue(input) || (zh ? '待补充/待确认' : 'Pending')}`,
      `${zh ? '信息完整性说明' : 'Information completeness'}：${zh ? '当前成员姓名、联系方式和部分职责仍需补充确认。' : 'Member names, contacts, and some responsibilities still need confirmation.'}`,
    ].join('\n'),
    sectionOverride: buildLocalD1SectionOverride({ lead, champion, input, locale, issueType }),
  };
}

function buildLocalGuidedReviewResult({ stepCode, reportContent, locale = 'zh' }) {
  const zh = normalizeLocale(locale) === 'zh';
  if (stepCode === 's0') {
    const text = cleanValue(reportContent);
    const missing = [];
    if (!/Champion|Sponsor/.test(text)) missing.push(zh ? '缺少 Champion / Sponsor 信息' : 'Missing Champion / Sponsor');
    if (!/RACI/i.test(text)) missing.push(zh ? '缺少 RACI 定义' : 'Missing RACI');
    if (!/升级|Escalation|频率|启动会/.test(text)) missing.push(zh ? '沟通机制不完整' : 'Communication mechanism is incomplete');
    return {
      conclusion: missing.length ? (zh ? '暂不建议进入 D2，需先补齐 D1 关键信息。' : 'Do not move to D2 yet.') : (zh ? 'D1 结构基本完整，可进入 D2。' : 'D1 is structurally complete and can move to D2.'),
      canProceed: missing.length ? (zh ? '否' : 'No') : (zh ? '是' : 'Yes'),
      good_points: missing.length ? [] : [zh ? '已体现跨职能团队、关键角色和沟通机制。' : 'Cross-functional team, key roles, and communication are visible.'],
      improve_points: missing,
      missing_items: missing,
      measures: missing.length ? missing.map((item) => zh ? `${item}，建议补充对应成员、职责或沟通安排。` : 'Add the missing D1 member, responsibility, or communication item.') : [],
    };
  }
  return buildLocalGuidedAnalysis({ stepCode, content: reportContent, basic: {}, locale });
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

function hasGeminiConfig(env) {
  return Boolean(String(env?.GEMINI_API_KEY || '').trim());
}

function hasConfiguredProvider(provider, env) {
  if (provider === 'cloudflare') {
    return hasAiBinding(env);
  }
  if (provider === 'gemini') {
    return hasGeminiConfig(env);
  }
  return false;
}

function normalizeProviderName(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (['cloudflare', 'cf', 'worker-ai', 'workers-ai', 'cloudflare-ai'].includes(normalized)) {
    return 'cloudflare';
  }
  if (['gemini', 'google', 'google-ai'].includes(normalized)) {
    return 'gemini';
  }
  return '';
}

function normalizeProviderMode(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized || normalized === 'auto' || normalized === 'fallback') return 'auto';
  if (['cloudflare', 'cf', 'workers-ai', 'worker-ai', 'cloudflare-ai'].includes(normalized)) return 'cloudflare';
  if (['gemini', 'google', 'google-ai'].includes(normalized)) return 'gemini';
  return 'auto';
}

function getFeatureEnvKey(featureKey) {
  return AI_FEATURES[featureKey]?.envKey || String(featureKey || '').trim().toUpperCase();
}

function getFeatureProviderMode(featureKey, env) {
  const featureEnvKey = getFeatureEnvKey(featureKey);
  const specific = normalizeProviderMode(env[`AI_PROVIDER_MODE_${featureEnvKey}`]);
  if (specific !== 'auto') return specific;
  return normalizeProviderMode(env.AI_PROVIDER_MODE);
}

function resolveProviderOrder(requestedProviders, requestedModel, env, featureKey = '') {
  const forcedMode = getFeatureProviderMode(featureKey, env);
  if (forcedMode === 'cloudflare') {
    return ['cloudflare'];
  }
  if (forcedMode === 'gemini') {
    return ['gemini'];
  }

  if (Array.isArray(requestedProviders) && requestedProviders.length) {
    return requestedProviders
      .map(normalizeProviderName)
      .filter(Boolean);
  }

  const cleaned = String(requestedModel || '').trim();
  if (cleaned.startsWith('@cf/')) {
    return ['cloudflare'];
  }
  if (cleaned.startsWith('gemini:') || cleaned.startsWith('models/gemini')) {
    return ['gemini'];
  }

  const envOrder = String(env.AI_PROVIDER_ORDER || 'gemini,cloudflare')
    .split(',')
    .map(normalizeProviderName)
    .filter(Boolean);

  return envOrder.length ? envOrder : ['cloudflare', 'gemini'];
}

function hasAnyAiProvider(env, requestedProviders, requestedModel, featureKey = '') {
  return resolveProviderOrder(requestedProviders, requestedModel, env, featureKey).some((provider) => hasConfiguredProvider(provider, env));
}

function resolveCloudflareModel(requestedModel, env, featureKey = '') {
  const featureEnvKey = getFeatureEnvKey(featureKey);
  const override = String(env[`CF_AI_MODEL_${featureEnvKey}`] || '').trim();
  if (override) {
    return override;
  }
  const cleaned = String(requestedModel || '').trim();
  if (cleaned.startsWith('@cf/')) {
    return cleaned;
  }
  return String(env.CF_AI_MODEL || DEFAULT_CF_MODEL);
}

function resolveGeminiModel(requestedModel, env, featureKey = '') {
  const featureEnvKey = getFeatureEnvKey(featureKey);
  const override = String(env[`GEMINI_MODEL_${featureEnvKey}`] || '').trim();
  if (override) {
    return override.replace(/^models\//, '');
  }
  const cleaned = String(requestedModel || '').trim();
  if (cleaned.startsWith('gemini:')) {
    return cleaned.slice('gemini:'.length).trim() || String(env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL);
  }
  if (cleaned.startsWith('models/')) {
    return cleaned.replace(/^models\//, '').trim() || String(env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL);
  }
  if (cleaned && !cleaned.startsWith('@cf/')) {
    return cleaned;
  }
  return String(env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL);
}

function getGeminiEndpoint(env, requestedModel, featureKey = '') {
  const baseUrl = String(env.GEMINI_BASE_URL || DEFAULT_GEMINI_BASE_URL).replace(/\/+$/, '');
  const model = resolveGeminiModel(requestedModel, env, featureKey).replace(/^models\//, '');
  return `${baseUrl}/${model}:generateContent`;
}

function resolveFeatureRuntime(featureKey, promptId, requestedModel, requestedProviders, env) {
  const providers = resolveProviderOrder(requestedProviders, requestedModel, env, featureKey);
  const configuredProviders = providers.filter((provider) => hasConfiguredProvider(provider, env));
  return {
    featureKey,
    promptId,
    providerMode: getFeatureProviderMode(featureKey, env),
    providerOrder: providers,
    configuredProviders,
    cloudflareModel: resolveCloudflareModel(requestedModel, env, featureKey),
    geminiModel: resolveGeminiModel(requestedModel, env, featureKey),
  };
}

async function writeAiUsageLog(env, event) {
  const payload = {
    type: 'ai_usage',
    ...event,
  };
  console.log(JSON.stringify(payload));

  if (env?.AI_USAGE_LOGS && typeof env.AI_USAGE_LOGS.put === 'function') {
    const email = String(event?.accountEmail || 'anonymous').trim().toLowerCase() || 'anonymous';
    const key = `usage:${email}:${String(Date.now()).padStart(13, '0')}:${Math.random().toString(16).slice(2, 8)}`;
    await env.AI_USAGE_LOGS.put(key, JSON.stringify(payload), { expirationTtl: AI_LOG_TTL_SECONDS });
  }
}

async function runCloudflareAiJson({ env, requestedModel, systemPrompt, userPrompt, featureKey }) {
  if (!hasAiBinding(env)) {
    throw new Error('Cloudflare AI binding is not available.');
  }

  const model = resolveCloudflareModel(requestedModel, env, featureKey);
  const aiResult = await env.AI.run(model, {
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.2,
  });
  const rawText = normalizeAiText(aiResult);
  const parsed = parseAiJsonResponse(rawText);

  if (!parsed.ok) {
    throw new Error(`Cloudflare AI returned non-JSON content: ${rawText.slice(0, 240)}`);
  }

  return {
    data: parsed.data,
    meta: {
      provider: 'cloudflare',
      model,
    },
  };
}

async function runGeminiAiJson({ env, requestedModel, systemPrompt, userPrompt, featureKey }) {
  if (!hasGeminiConfig(env)) {
    throw new Error('Gemini API key is not configured.');
  }

  const model = resolveGeminiModel(requestedModel, env, featureKey);
  const response = await fetch(getGeminiEndpoint(env, requestedModel, featureKey), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': String(env.GEMINI_API_KEY),
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: userPrompt }],
        },
      ],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Gemini request failed (${response.status}): ${detail.slice(0, 240)}`);
  }

  const result = await response.json();
  const rawText = normalizeAiText(result?.candidates?.[0]?.content?.parts?.map((item) => item?.text || '').join('\n') || result);
  const parsed = parseAiJsonResponse(rawText);

  if (!parsed.ok) {
    throw new Error(`Gemini returned non-JSON content: ${rawText.slice(0, 240)}`);
  }

  return {
    data: parsed.data,
    meta: {
      provider: 'gemini',
      model,
    },
  };
}

async function runAiJson({ env, requestedModel, requestedProviders, systemPrompt, userPrompt, featureKey = '', promptId = '', actor = null, context = {} }) {
  const runtime = resolveFeatureRuntime(featureKey, promptId, requestedModel, requestedProviders, env);
  const providers = runtime.providerOrder;
  const errors = [];
  const startedAt = Date.now();

  for (const provider of providers) {
    try {
      if (provider === 'cloudflare') {
        const result = await runCloudflareAiJson({ env, requestedModel, systemPrompt, userPrompt, featureKey });
        await writeAiUsageLog(env, {
          ts: new Date().toISOString(),
          durationMs: Date.now() - startedAt,
          status: 'success',
          accountEmail: cleanValue(actor?.email) || '',
          accountPlan: cleanValue(actor?.plan) || '',
          accountRole: cleanValue(actor?.role) || '',
          featureKey,
          promptId,
          provider: result.meta.provider,
          model: result.meta.model,
          context,
        });
        return {
          data: result.data,
          meta: {
            ...runtime,
            provider: result.meta.provider,
            model: result.meta.model,
          },
        };
      }
      if (provider === 'gemini') {
        const result = await runGeminiAiJson({ env, requestedModel, systemPrompt, userPrompt, featureKey });
        await writeAiUsageLog(env, {
          ts: new Date().toISOString(),
          durationMs: Date.now() - startedAt,
          status: 'success',
          accountEmail: cleanValue(actor?.email) || '',
          accountPlan: cleanValue(actor?.plan) || '',
          accountRole: cleanValue(actor?.role) || '',
          featureKey,
          promptId,
          provider: result.meta.provider,
          model: result.meta.model,
          context,
        });
        return {
          data: result.data,
          meta: {
            ...runtime,
            provider: result.meta.provider,
            model: result.meta.model,
          },
        };
      }
    } catch (error) {
      errors.push(`${provider}: ${error.message}`);
      await writeAiUsageLog(env, {
        ts: new Date().toISOString(),
        durationMs: Date.now() - startedAt,
        status: 'error',
        accountEmail: cleanValue(actor?.email) || '',
        accountPlan: cleanValue(actor?.plan) || '',
        accountRole: cleanValue(actor?.role) || '',
        featureKey,
        promptId,
        provider,
        model: provider === 'cloudflare' ? resolveCloudflareModel(requestedModel, env, featureKey) : resolveGeminiModel(requestedModel, env, featureKey),
        error: error.message,
        context,
      });
    }
  }

  throw new Error(errors.join(' | ') || 'No AI provider is available.');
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

function splitCsv(value) {
  return String(value || '')
    .split(',')
    .map((item) => String(item || '').trim().toLowerCase())
    .filter(Boolean);
}

function dbgLike(url) {
  const hostname = String(url?.hostname || '').trim().toLowerCase();
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

function getLoginCode(env) {
  return String(env.DEBUG_LOGIN_CODE || DEFAULT_LOGIN_CODE);
}

function getAuthCodeSecret(env) {
  return String(env.AUTH_CODE_SECRET || env.DEBUG_LOGIN_CODE || DEFAULT_LOGIN_CODE || '8d-ai-copilot-auth').trim();
}

function getAuthEmailFrom(env) {
  return String(env.AUTH_EMAIL_FROM || '').trim();
}

function resolveAccountPlan(email, env) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail) return 'free';
  if (splitCsv(env.ADMIN_EMAILS).includes(normalizedEmail)) return 'enterprise';
  if (splitCsv(env.PRO_EMAILS).includes(normalizedEmail)) return 'pro';
  return 'free';
}

function getPlanLimits(plan) {
  if (plan === 'enterprise') {
    return { full: null, guided: null, period: 'unlimited' };
  }
  if (plan === 'pro') {
    return { full: 10, guided: 3, period: 'monthly' };
  }
  return { full: 3, guided: 1, period: 'lifetime' };
}

function buildAccountProfile(email, env) {
  const plan = resolveAccountPlan(email, env);
  return {
    email: String(email || '').trim(),
    plan,
    role: plan === 'enterprise' ? 'admin' : (plan === 'pro' ? 'pro' : 'trial'),
    limits: getPlanLimits(plan),
  };
}

function formatEmailSentMessage(locale) {
  return normalizeLocale(locale) === 'zh'
    ? '已发送，若长时间没有收到验证码，请检查垃圾邮件。'
    : 'Verification code sent. If it does not arrive soon, please check your spam folder.';
}

function formatInvalidEmailMessage(locale) {
  return normalizeLocale(locale) === 'zh'
    ? '请输入有效邮箱地址。'
    : 'Please enter a valid email address.';
}

function formatEmailProviderMissingMessage(locale) {
  return normalizeLocale(locale) === 'zh'
    ? '验证码邮件服务未配置，请联系管理员配置发送邮箱。'
    : 'Email delivery is not configured yet. Please ask the administrator to configure the mail sender.';
}

function formatInvalidCodeMessage(locale) {
  return normalizeLocale(locale) === 'zh'
    ? '验证码无效或已过期，请重新获取。'
    : 'The verification code is invalid or expired. Please request a new one.';
}

async function createEmailCode(email, env, slotOffset = 0) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const secret = getAuthCodeSecret(env);
  const slot = Math.floor(Date.now() / (10 * 60 * 1000)) + slotOffset;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(`${normalizedEmail}:${slot}`));
  const hash = Array.from(new Uint8Array(signature)).map((value) => value.toString(16).padStart(2, '0')).join('');
  const numeric = Number.parseInt(hash.slice(0, 12), 16) % 1000000;
  return numeric.toString().padStart(6, '0');
}

async function verifyEmailCodeValue(email, code, env) {
  const normalizedCode = String(code || '').trim();
  if (!normalizedCode) return false;
  const validCodes = await Promise.all([
    createEmailCode(email, env, 0),
    createEmailCode(email, env, -1),
  ]);
  return validCodes.includes(normalizedCode);
}

async function sendVerificationEmail(env, email, code, locale) {
  const resendApiKey = String(env.RESEND_API_KEY || '').trim();
  const sender = getAuthEmailFrom(env);
  if (!resendApiKey || !sender) {
    return {
      ok: false,
      reason: 'not_configured',
    };
  }

  const zh = normalizeLocale(locale) === 'zh';
  const subject = zh ? '8D AI Copilot 登录验证码' : 'Your 8D AI Copilot verification code';
  const html = zh
    ? `<div style="font-family:Arial,'Microsoft YaHei',sans-serif;line-height:1.7;color:#1f2937"><h2>登录验证码</h2><p>你的验证码为：</p><p style="font-size:28px;font-weight:700;letter-spacing:4px">${code}</p><p>验证码 10 分钟内有效。若不是你本人操作，请忽略此邮件。</p></div>`
    : `<div style="font-family:Arial,sans-serif;line-height:1.7;color:#1f2937"><h2>Verification code</h2><p>Your login code is:</p><p style="font-size:28px;font-weight:700;letter-spacing:4px">${code}</p><p>The code is valid for 10 minutes. If this was not you, please ignore this email.</p></div>`;

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      from: sender,
      to: [email],
      subject,
      html,
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    return {
      ok: false,
      reason: 'provider_failed',
      detail,
    };
  }

  return { ok: true };
}

async function handleIdentifyBasics(body, env) {
  const locale = normalizeLocale(body?.locale);
  const fallback = enrichBasicInfo({ naturalInput: body?.naturalInput || '' }, locale);
  let data = fallback;
  let aiMeta = null;

  if (hasAnyAiProvider(env, body?.providers, body?.model, 'identifyBasics')) {
    try {
      const aiPrompts = buildPromptById('identify_basics_v1', { naturalInput: body?.naturalInput || '', locale });
      const aiResult = await runAiJson({
        env,
        requestedModel: body?.model,
        requestedProviders: body?.providers,
        systemPrompt: aiPrompts.systemPrompt,
        userPrompt: aiPrompts.userPrompt,
        featureKey: 'identifyBasics',
        promptId: 'identify_basics_v1',
        actor: body?.actor,
        context: { route: 'identifyBasics' },
      });
      const aiData = aiResult.data;
      aiMeta = aiResult.meta;
      data = enrichBasicInfo({
        naturalInput: body?.naturalInput || '',
        ...sanitizeBasicInfoPayload(aiData),
      }, locale);
    } catch {}
  }

  return jsonResponse({
    ok: true,
    data,
    meta: aiMeta ? { ai: aiMeta } : undefined,
  });
}

async function handleInfoCheck(problemId, body, env) {
  const locale = normalizeLocale(body?.locale);
  const normalizedBasic = enrichBasicInfo(body?.basic || {}, locale);
  const labels = body?.labels || INFO_LABELS[locale];
  const fallbackMissingFields = getMissingFields(normalizedBasic, labels, locale);
  let result = {
    missingFields: fallbackMissingFields,
    canGenerate: fallbackMissingFields.length === 0,
    notes: [],
  };
  let aiMeta = null;

  if (hasAnyAiProvider(env, body?.providers, body?.model, 'infoCheck')) {
    try {
      const aiPrompts = buildPromptById('info_check_v1', { basic: normalizedBasic, locale });
      const aiResult = await runAiJson({
        env,
        requestedModel: body?.model,
        requestedProviders: body?.providers,
        systemPrompt: aiPrompts.systemPrompt,
        userPrompt: aiPrompts.userPrompt,
        featureKey: 'infoCheck',
        promptId: 'info_check_v1',
        actor: body?.actor,
        context: { route: 'infoCheck', problemId: defaultProblemId(problemId) },
      });
      const aiData = aiResult.data;
      aiMeta = aiResult.meta;
      result = normalizeInfoCheckPayload(aiData, fallbackMissingFields, locale);
      if (!result.missingFields.length && fallbackMissingFields.length) {
        result.missingFields = fallbackMissingFields;
      }
      result.canGenerate = result.missingFields.length === 0;
    } catch {}
  }

  return jsonResponse({
    ok: true,
    problemId: defaultProblemId(problemId),
    data: result,
    meta: aiMeta ? { ai: aiMeta } : undefined,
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
  });

  let item = fallbackItem;
  let aiMeta = null;
  if (hasAnyAiProvider(env, body?.providers, body?.model, 'generateFullReport')) {
    try {
      const aiPrompts = buildPromptById('report_full_v4', { basic: normalizedBasic, guidedAnswers, locale, mode });
      const aiResult = await runAiJson({
        env,
        requestedModel: body?.model,
        requestedProviders: body?.providers,
        systemPrompt: aiPrompts.systemPrompt,
        userPrompt: aiPrompts.userPrompt,
        featureKey: 'generateFullReport',
        promptId: 'report_full_v4',
        actor: body?.actor,
        context: { route: 'generateFullReport', mode, problemId: defaultProblemId(body?.problemId), issueId: body?.issueId || '' },
      });
      const aiData = aiResult.data;
      aiMeta = aiResult.meta;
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
      });
    } catch {}
  }

  return jsonResponse({
    ok: true,
    problemId: defaultProblemId(body?.problemId),
    data: item,
    meta: aiMeta ? { ai: aiMeta } : undefined,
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

async function handleGuidedStepBrief(env, problemId, stepCode, body) {
  const locale = normalizeLocale(body?.locale);
  const normalizedBasic = enrichBasicInfo(body?.basic || {}, locale);
  let data = buildLocalGuidedBrief({ stepCode, basic: normalizedBasic, locale });
  let aiMeta = null;

  if (hasAnyAiProvider(env, body?.providers, body?.model, 'guidedStepBrief')) {
    try {
      const aiPrompts = buildPromptById('guided_step_brief_v1', { stepCode, basic: normalizedBasic, locale });
      const aiResult = await runAiJson({
        env,
        requestedModel: body?.model,
        requestedProviders: body?.providers,
        systemPrompt: aiPrompts.systemPrompt,
        userPrompt: aiPrompts.userPrompt,
        featureKey: 'guidedStepBrief',
        promptId: 'guided_step_brief_v1',
        actor: body?.actor,
        context: { route: 'guidedStepBrief', problemId: defaultProblemId(problemId), stepCode },
      });
      const aiData = aiResult.data;
      aiMeta = aiResult.meta;
      data = {
        summary: cleanValue(aiData?.summary) || data.summary,
        work_items: Array.isArray(aiData?.work_items) ? aiData.work_items.map(cleanValue).filter(Boolean) : data.work_items,
        principles: Array.isArray(aiData?.principles) ? aiData.principles.map(cleanValue).filter(Boolean) : data.principles,
        deliverables: Array.isArray(aiData?.deliverables) ? aiData.deliverables.map(cleanValue).filter(Boolean) : data.deliverables,
      };
    } catch {}
  }

  return jsonResponse({
    ok: true,
    problemId: defaultProblemId(problemId),
    stepCode,
    data,
    meta: aiMeta ? { ai: aiMeta } : undefined,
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

async function handleGenerateGuidedStep(env, problemId, stepCode, body) {
  const locale = normalizeLocale(body?.locale);
  const normalizedBasic = enrichBasicInfo(body?.basic || {}, locale);
  let result = stepCode === 's0'
    ? buildLocalD1SectionResult({
        input: body?.input || '',
        basic: normalizedBasic,
        locale,
      })
    : buildLocalGuidedSectionResult({
        stepCode,
        input: body?.input || '',
        basic: normalizedBasic,
        currentSection: body?.currentSection || '',
        locale,
      });
  let aiMeta = null;

  if (hasAnyAiProvider(env, body?.providers, body?.model, 'generateGuidedSection')) {
    try {
      const promptId = getGuidedGeneratePromptId(stepCode);
      const aiPrompts = buildPromptById(getGuidedGeneratePromptId(stepCode), {
        stepCode,
        input: body?.input || '',
        currentSection: body?.currentSection || '',
        basic: normalizedBasic,
        locale,
      });
      const aiResult = await runAiJson({
        env,
        requestedModel: body?.model,
        requestedProviders: body?.providers,
        systemPrompt: aiPrompts.systemPrompt,
        userPrompt: aiPrompts.userPrompt,
        featureKey: 'generateGuidedSection',
        promptId,
        actor: body?.actor,
        context: { route: 'generateGuidedSection', problemId: defaultProblemId(problemId), stepCode },
      });
      const aiData = aiResult.data;
      aiMeta = aiResult.meta;
      result = stepCode === 's0'
        ? {
            content: [
              `问题归属判断：类型=${cleanValue(aiData?.['问题归属判断']?.['类型']) || '待补充/待确认'}；牵头部门=${cleanValue(aiData?.['问题归属判断']?.['牵头部门']) || '待补充/待确认'}；参与部门=${Array.isArray(aiData?.['问题归属判断']?.['参与部门']) ? aiData['问题归属判断']['参与部门'].map(cleanValue).filter(Boolean).join('、') : cleanValue(aiData?.['问题归属判断']?.['参与部门']) || '待补充/待确认'}；依据=${cleanValue(aiData?.['问题归属判断']?.['依据']) || '待补充/待确认'}`,
              `团队建立说明：${cleanValue(aiData?.['团队建立说明']) || '待补充/待确认'}`,
              `信息完整性说明：${cleanValue(aiData?.['信息完整性说明']) || '待补充/待确认'}`,
            ].join('\n'),
            sectionOverride: {
              code: 'D1',
              title: locale === 'zh' ? '团队建立' : 'Team Establishment',
              summary: cleanValue(aiData?.['团队建立说明']) || result.sectionOverride?.summary || '待补充/待确认',
              blocks: [
                {
                  type: 'table',
                  title: locale === 'zh' ? '问题归属判断' : 'Ownership Judgement',
                  columns: locale === 'zh' ? ['项目', '内容'] : ['Item', 'Content'],
                  rows: locale === 'zh' ? [
                    { 项目: '类型', 内容: cleanValue(aiData?.['问题归属判断']?.['类型']) || '待补充/待确认' },
                    { 项目: '牵头部门', 内容: cleanValue(aiData?.['问题归属判断']?.['牵头部门']) || '待补充/待确认' },
                    { 项目: '参与部门', 内容: Array.isArray(aiData?.['问题归属判断']?.['参与部门']) ? aiData['问题归属判断']['参与部门'].map(cleanValue).filter(Boolean).join('、') : cleanValue(aiData?.['问题归属判断']?.['参与部门']) || '待补充/待确认' },
                    { 项目: '依据', 内容: cleanValue(aiData?.['问题归属判断']?.['依据']) || '待补充/待确认' },
                  ] : result.sectionOverride?.blocks?.[0]?.rows || [],
                },
                { type: 'text', title: locale === 'zh' ? '团队建立说明' : 'Team Setup Note', content: cleanValue(aiData?.['团队建立说明']) || '待补充/待确认' },
                {
                  type: 'table',
                  title: locale === 'zh' ? 'D1团队表' : 'D1 Team Table',
                  columns: Object.keys((Array.isArray(aiData?.['D1团队表']) && aiData['D1团队表'][0]) ? aiData['D1团队表'][0] : (result.sectionOverride?.blocks?.[2]?.rows?.[0] || {})),
                  rows: Array.isArray(aiData?.['D1团队表']) && aiData['D1团队表'].length ? aiData['D1团队表'].map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, cleanValue(value)]))) : (result.sectionOverride?.blocks?.[2]?.rows || []),
                },
                {
                  type: 'table',
                  title: locale === 'zh' ? '沟通机制' : 'Communication Mechanism',
                  columns: locale === 'zh' ? ['项目', '内容'] : ['Item', 'Content'],
                  rows: locale === 'zh' ? [
                    { 项目: 'Leader', 内容: cleanValue(aiData?.['沟通机制']?.['Leader']) || '待补充/待确认' },
                    { 项目: 'Champion', 内容: cleanValue(aiData?.['沟通机制']?.['Champion']) || '待补充/待确认' },
                    { 项目: '启动会', 内容: cleanValue(aiData?.['沟通机制']?.['启动会']) || '待补充/待确认' },
                    { 项目: '频率', 内容: cleanValue(aiData?.['沟通机制']?.['频率']) || '待补充/待确认' },
                    { 项目: '升级机制', 内容: cleanValue(aiData?.['沟通机制']?.['升级机制']) || '待补充/待确认' },
                  ] : result.sectionOverride?.blocks?.[3]?.rows || [],
                },
                { type: 'text', title: locale === 'zh' ? '信息完整性说明' : 'Information Completeness', content: cleanValue(aiData?.['信息完整性说明']) || '待补充/待确认' },
              ],
            },
          }
        : {
            content: cleanValue(aiData?.content) || result.content,
            analysis: result.analysis,
          };
    } catch {}
  }

  return jsonResponse({
    ok: true,
    problemId: defaultProblemId(problemId),
    stepCode,
    data: result,
    meta: aiMeta ? { ai: aiMeta } : undefined,
  });
}

async function handleReviewGuidedStep(env, problemId, stepCode, body) {
  const locale = normalizeLocale(body?.locale);
  let data = buildLocalGuidedReviewResult({ stepCode, reportContent: body?.reportContent || '', locale });

  if (hasAnyAiProvider(env, body?.providers, body?.model)) {
    try {
      const aiPrompts = stepCode === 's0'
        ? buildPromptById('guided_d1_review_v1', { reportContent: body?.reportContent || '', locale })
        : null;
      if (aiPrompts) {
        const aiData = await runAiJson({
          env,
          requestedModel: body?.model,
          requestedProviders: body?.providers,
          systemPrompt: aiPrompts.systemPrompt,
          userPrompt: aiPrompts.userPrompt,
        });
        data = {
          conclusion: cleanValue(aiData?.['审核结论']?.['说明']) || data.conclusion,
          canProceed: cleanValue(aiData?.['审核结论']?.['是否可进入D2']) || data.canProceed,
          good_points: data.good_points || [],
          improve_points: Array.isArray(aiData?.['主要问题']) ? aiData['主要问题'].map(cleanValue).filter(Boolean) : data.improve_points,
          missing_items: Array.isArray(aiData?.['建议补充信息清单']) ? aiData['建议补充信息清单'].map(cleanValue).filter(Boolean) : data.missing_items,
          measures: Array.isArray(aiData?.['建议措施表']) ? aiData['建议措施表'].map((row) => cleanValue(`${row?.['问题点'] || ''}：${row?.['建议'] || ''}｜${row?.['优先级'] || ''}｜${row?.['责任角色'] || ''}`)).filter(Boolean) : data.measures,
        };
      }
    } catch {}
  }

  return jsonResponse({
    ok: true,
    problemId: defaultProblemId(problemId),
    stepCode,
    data,
  });
}

async function handleReviewGuidedStepV2(env, problemId, stepCode, body) {
  const locale = normalizeLocale(body?.locale);
  let data = buildLocalGuidedReviewResult({ stepCode, reportContent: body?.reportContent || '', locale });
  let aiMeta = null;

  if (hasAnyAiProvider(env, body?.providers, body?.model, 'reviewGuidedSection')) {
    try {
      const reviewPromptId = getGuidedReviewPromptId(stepCode);
      const aiPrompts = reviewPromptId
        ? buildPromptById(reviewPromptId, { stepCode, reportContent: body?.reportContent || '', locale })
        : null;
      if (aiPrompts) {
        const aiResult = await runAiJson({
          env,
          requestedModel: body?.model,
          requestedProviders: body?.providers,
          systemPrompt: aiPrompts.systemPrompt,
          userPrompt: aiPrompts.userPrompt,
          featureKey: 'reviewGuidedSection',
          promptId: reviewPromptId,
          actor: body?.actor,
          context: { route: 'reviewGuidedSection', problemId: defaultProblemId(problemId), stepCode },
        });
        const aiData = aiResult.data;
        aiMeta = aiResult.meta;
        data = {
          conclusion: cleanValue(aiData?.['审核结论']?.['说明'] || aiData?.reviewConclusion?.note || aiData?.['瀹℃牳缁撹']?.['璇存槑']) || data.conclusion,
          canProceed: cleanValue(aiData?.['审核结论']?.['是否可进入下一步'] || aiData?.['审核结论']?.['是否可进入D2'] || aiData?.reviewConclusion?.canProceed || aiData?.['瀹℃牳缁撹']?.['鏄惁鍙繘鍏2']) || data.canProceed,
          good_points: Array.isArray(aiData?.['做得好的点'])
            ? aiData['做得好的点'].map(cleanValue).filter(Boolean)
            : (Array.isArray(aiData?.goodPoints) ? aiData.goodPoints.map(cleanValue).filter(Boolean) : (data.good_points || [])),
          improve_points: Array.isArray(aiData?.['主要问题'])
            ? aiData['主要问题'].map(cleanValue).filter(Boolean)
            : (Array.isArray(aiData?.mainIssues) ? aiData.mainIssues.map(cleanValue).filter(Boolean) : data.improve_points),
          missing_items: Array.isArray(aiData?.['建议补充信息清单'])
            ? aiData['建议补充信息清单'].map(cleanValue).filter(Boolean)
            : (Array.isArray(aiData?.missingInfo) ? aiData.missingInfo.map(cleanValue).filter(Boolean) : data.missing_items),
          measures: Array.isArray(aiData?.['建议措施表'])
            ? aiData['建议措施表'].map((row) => cleanValue(`${row?.['问题点'] || ''}：${row?.['建议'] || ''}｜${row?.['优先级'] || ''}｜${row?.['责任角色'] || ''}`)).filter(Boolean)
            : (Array.isArray(aiData?.actions) ? aiData.actions.map((row) => cleanValue(`${row?.issue || ''}: ${row?.suggestion || ''} | ${row?.priority || ''} | ${row?.ownerRole || ''}`)).filter(Boolean) : data.measures),
        };
      }
    } catch {}
  }

  return jsonResponse({
    ok: true,
    problemId: defaultProblemId(problemId),
    stepCode,
    data,
    meta: aiMeta ? { ai: aiMeta } : undefined,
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
  let aiMeta = null;

  if (hasAnyAiProvider(env, body?.providers, body?.model, 'rewriteGuidedStep')) {
    try {
      const aiPrompts = buildPromptById('guided_rewrite_v3', { stepCode, answer: body?.answer || '', basic: normalizedBasic, locale });
      const aiResult = await runAiJson({
        env,
        requestedModel: body?.model,
        requestedProviders: body?.providers,
        systemPrompt: aiPrompts.systemPrompt,
        userPrompt: aiPrompts.userPrompt,
        featureKey: 'rewriteGuidedStep',
        promptId: 'guided_rewrite_v3',
        actor: body?.actor,
        context: { route: 'rewriteGuidedStep', problemId: defaultProblemId(problemId), stepCode },
      });
      const aiData = aiResult.data;
      aiMeta = aiResult.meta;
      answer = cleanValue(aiData?.answer) || answer;
    } catch {}
  }

  return jsonResponse({
    ok: true,
    problemId: defaultProblemId(problemId),
    stepCode,
    data: { answer },
    meta: aiMeta ? { ai: aiMeta } : undefined,
  });
}

async function handleValidateReport(env, reportId, body) {
  const locale = normalizeLocale(body?.locale);
  let findings = validateIssueRecord(body?.issue, locale);
  let aiMeta = null;

  if (hasAnyAiProvider(env, body?.providers, body?.model, 'validateReport')) {
    try {
      const aiPrompts = buildPromptById('report_validate_v3', { issue: body?.issue, locale });
      const aiResult = await runAiJson({
        env,
        requestedModel: body?.model,
        requestedProviders: body?.providers,
        systemPrompt: aiPrompts.systemPrompt,
        userPrompt: aiPrompts.userPrompt,
        featureKey: 'validateReport',
        promptId: 'report_validate_v3',
        actor: body?.actor,
        context: { route: 'validateReport', reportId },
      });
      const aiData = aiResult.data;
      aiMeta = aiResult.meta;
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
    meta: aiMeta ? { ai: aiMeta } : undefined,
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

function buildAiRuntimeSnapshot(env) {
  return Object.fromEntries(Object.entries(AI_FEATURES).map(([featureKey, config]) => [
    featureKey,
    resolveFeatureRuntime(featureKey, config.promptId, '', [], env),
  ]));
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
      providers: {
        cloudflare: hasAiBinding(env),
        gemini: hasGeminiConfig(env),
      },
      providerOrder: resolveProviderOrder([], '', env),
      featureConfig: buildAiRuntimeSnapshot(env),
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
    const locale = normalizeLocale(body?.locale);
    if (!email.includes('@')) {
      return jsonResponse({
        ok: false,
        email,
        message: formatInvalidEmailMessage(locale),
      }, 400);
    }
    const code = await createEmailCode(email, env);
    const sent = await sendVerificationEmail(env, email, code, locale);
    if (!sent.ok && !dbgLike(url)) {
      return jsonResponse({
        ok: false,
        email,
        message: sent.reason === 'not_configured' ? formatEmailProviderMissingMessage(locale) : (normalizeLocale(locale) === 'zh' ? '验证码发送失败，请稍后重试。' : 'Failed to send verification code. Please try again later.'),
      }, 500);
    }
    return jsonResponse({
      ok: true,
      email,
      debugCode: dbgLike(url) ? code : '',
      message: formatEmailSentMessage(locale),
    });
  }

  if (request.method === 'POST' && url.pathname === '/api/auth/email-code/verify') {
    const email = String(body?.email || '');
    const code = String(body?.code || '');
    const locale = normalizeLocale(body?.locale);
    const ok = email.includes('@') && await verifyEmailCodeValue(email, code, env);
    const account = ok ? buildAccountProfile(email, env) : null;
    return jsonResponse({
      ok,
      email,
      account,
      message: ok ? '' : formatInvalidCodeMessage(locale),
    });
  }

  if (request.method === 'POST' && url.pathname === '/api/problems') {
    return handleIdentifyBasics(body, env);
  }

  const infoCheckMatch = url.pathname.match(/^\/api\/problems\/([^/]+)\/info-check$/);
  if (request.method === 'POST' && infoCheckMatch) {
    return handleInfoCheck(infoCheckMatch[1], body, env);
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

  const guidedBriefMatch = url.pathname.match(/^\/api\/problems\/([^/]+)\/guided-steps\/([^/]+)\/brief$/);
  if (request.method === 'POST' && guidedBriefMatch) {
    return handleGuidedStepBrief(env, guidedBriefMatch[1], guidedBriefMatch[2], body);
  }

  const generateGuidedMatch = url.pathname.match(/^\/api\/problems\/([^/]+)\/guided-steps\/([^/]+)\/generate$/);
  if (request.method === 'POST' && generateGuidedMatch) {
    return handleGenerateGuidedStep(env, generateGuidedMatch[1], generateGuidedMatch[2], body);
  }

  const reviewGuidedMatch = url.pathname.match(/^\/api\/problems\/([^/]+)\/guided-steps\/([^/]+)\/review$/);
  if (request.method === 'POST' && reviewGuidedMatch) {
    return handleReviewGuidedStepV2(env, reviewGuidedMatch[1], reviewGuidedMatch[2], body);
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

