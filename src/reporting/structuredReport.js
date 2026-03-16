const SECTION_LABELS = {
  zh: {
    D1: '团队建立',
    D2: '问题描述',
    D3: '临时遏制措施',
    D4: '根本原因分析与验证',
    D5: '选择并验证永久纠正措施',
    D6: '实施并验证永久纠正措施',
    D7: '预防再发生',
    D8: '团队认可与结案',
  },
  en: {
    D1: 'Team Establishment',
    D2: 'Problem Description',
    D3: 'Interim Containment',
    D4: 'Root Cause Analysis and Verification',
    D5: 'Permanent Corrective Actions',
    D6: 'Implementation and Validation',
    D7: 'Prevent Recurrence',
    D8: 'Recognition and Closure',
  },
};

const SECTION_CODES = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8'];
const NUMBER_ONLY_RE = /^\s*(?:\d+|[A-Z]{1,3}-?\d+)[.)、]?\s*$/i;
const LABEL_ONLY_RE = /^(?:根本原因分析|永久纠正措施|临时遏制措施|实施与验证|验证矩阵|原因分类|发生原因|逃逸原因|系统原因|Root Cause Analysis|Permanent Corrective Actions?|Interim Containment|Implementation and Validation|Verification Matrix|Occurrence Cause|Escape Cause|System Cause)\s*[:：]?\s*$/i;

const TEAM_PRESETS = {
  complaint: {
    zh: ['客户质量工程师', '产品工程师', '制造工艺工程师', '售后技术支持', 'SQE'],
    en: ['Customer Quality Engineer', 'Product Engineer', 'Process Engineer', 'After-sales Support', 'SQE'],
  },
  design: {
    zh: ['质量工程师', '产品设计工程师', '试验/NVH工程师', '制造工程师', 'SQE'],
    en: ['Quality Engineer', 'Design Engineer', 'Test / NVH Engineer', 'Manufacturing Engineer', 'SQE'],
  },
  process: {
    zh: ['过程质量工程师', '生产主管/班长', '工艺工程师', '设备工程师', '操作员代表'],
    en: ['Process Quality Engineer', 'Production Supervisor', 'Process Engineer', 'Equipment Engineer', 'Operator Representative'],
  },
};

const isZh = (locale = 'zh') => locale !== 'en';
const clean = (value) => String(value || '').replace(/\r/g, '').trim();

const stripTags = (value, keepTags = true) => {
  const text = clean(value);
  if (keepTags) return text;
  return text.replace(/[【\[][^【\]]*[】\]]/g, '').replace(/\s+/g, ' ').trim();
};

const fallback = (value, locale, zhText, enText) => clean(value) || (isZh(locale) ? zhText : enText);
const pending = (locale, zhText, enText) => (isZh(locale) ? `【待补充】${zhText}` : `[Pending] ${enText}`);
const block = (type, title, payload = {}) => ({ type, title, ...payload });

function sentenceLines(value, keepTags = true) {
  return stripTags(value, keepTags)
    .split(/\n+|(?<=[。；;.!?])\s+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function semanticLines(value, keepTags = true) {
  const raw = sentenceLines(value, keepTags);
  const merged = [];
  for (let index = 0; index < raw.length; index += 1) {
    const current = raw[index];
    const next = raw[index + 1];
    const afterNext = raw[index + 2];

    if (NUMBER_ONLY_RE.test(current)) {
      if (next) {
        merged.push(`${current} ${next}`.trim());
        index += 1;
      }
      continue;
    }

    if (LABEL_ONLY_RE.test(current)) {
      if (next && NUMBER_ONLY_RE.test(next) && afterNext) {
        merged.push(`${current} ${next} ${afterNext}`.trim());
        index += 2;
        continue;
      }
      if (next && !LABEL_ONLY_RE.test(next)) {
        merged.push(`${current} ${next}`.trim());
        index += 1;
        continue;
      }
    }

    merged.push(current);
  }

  return merged.filter((item) => item && !NUMBER_ONLY_RE.test(item));
}

function detectType(issue) {
  const seed = [issue?.title, issue?.basic?.problemType, issue?.basic?.customer, issue?.basic?.issueDesc].join(' ').toLowerCase();
  if (/客户|投诉|市场|售后|customer|complaint|field/.test(seed)) return 'complaint';
  if (/设计|结构|nvh|研发|design|structure/.test(seed)) return 'design';
  return 'process';
}

function riskControlled(issue, locale) {
  return /clean point|break point|断点|100%|隔离|拦截/i.test(clean(issue?.sections?.D3))
    ? (isZh(locale) ? '阶段受控，仍需持续验证' : 'Conditionally controlled')
    : (isZh(locale) ? '【待验证】尚不能判定已完全受控' : '[Pending verification] not fully controlled');
}

function closable(issue, locale) {
  const combined = SECTION_CODES.map((code) => clean(issue?.sections?.[code])).join(' ');
  return /【待|\[Pending/i.test(combined)
    ? (isZh(locale) ? '否，当前仍为阶段性草案' : 'No, still a staged draft')
    : (isZh(locale) ? '需结合观察期和长期数据确认' : 'Requires observation-period evidence');
}

function getTeamRows(issue, locale) {
  const preset = TEAM_PRESETS[detectType(issue)][isZh(locale) ? 'zh' : 'en'];
  const leader = clean(issue?.basic?.teamLeader || issue?.basic?.owner) || (isZh(locale) ? '【待补充】' : '[Pending]');
  const champion = clean(issue?.basic?.champion) || (isZh(locale) ? '【待补充】' : '[Pending]');

  if (isZh(locale)) {
    return [
      { 角色: 'Champion / Sponsor', 岗位: '管理代表', 姓名: champion, 联系方式: '【待补充】', 部门: '质量/项目', 职责: '资源协调与升级决策', RACI: 'A' },
      { 角色: 'Team Leader', 岗位: preset[0], 姓名: leader, 联系方式: '【待补充】', 部门: '质量', 职责: '推进8D执行与评审', RACI: 'R' },
      { 角色: 'SME', 岗位: preset[1], 姓名: '【待补充】', 联系方式: '【待补充】', 部门: '专业部门', 职责: '技术分析与方案评审', RACI: 'C' },
      { 角色: 'SME', 岗位: preset[2], 姓名: '【待补充】', 联系方式: '【待补充】', 部门: '专业部门', 职责: '现场/试验/验证支持', RACI: 'C' },
      { 角色: '现场代表', 岗位: preset[3], 姓名: '【待补充】', 联系方式: '【待补充】', 部门: '专业部门', 职责: '执行联动与信息回传', RACI: 'C' },
      { 角色: 'Recorder', 岗位: preset[4], 姓名: '【待补充】', 联系方式: '【待补充】', 部门: '质量/供应链', 职责: '纪要、行动跟踪与资料归档', RACI: 'R' },
    ];
  }

  return [
    { Role: 'Champion / Sponsor', Position: 'Management Representative', Name: champion, Contact: '[Pending]', Department: 'Quality / Project', Responsibility: 'Resources and escalation decisions', RACI: 'A' },
    { Role: 'Team Leader', Position: preset[0], Name: leader, Contact: '[Pending]', Department: 'Quality', Responsibility: 'Drive 8D execution', RACI: 'R' },
    { Role: 'SME', Position: preset[1], Name: '[Pending]', Contact: '[Pending]', Department: 'Functional Team', Responsibility: 'Technical analysis and review', RACI: 'C' },
    { Role: 'SME', Position: preset[2], Name: '[Pending]', Contact: '[Pending]', Department: 'Functional Team', Responsibility: 'Field / test / validation support', RACI: 'C' },
    { Role: 'Site Representative', Position: preset[3], Name: '[Pending]', Contact: '[Pending]', Department: 'Functional Team', Responsibility: 'Execution support and field input', RACI: 'C' },
    { Role: 'Recorder', Position: preset[4], Name: '[Pending]', Contact: '[Pending]', Department: 'Quality / Supply Chain', Responsibility: 'Minutes, actions, and records', RACI: 'R' },
  ];
}

function getActionRows(value, locale, owner, permanent = false) {
  const rows = semanticLines(value)
    .filter((item) => !LABEL_ONLY_RE.test(item))
    .slice(0, 8);
  const seed = rows.length ? rows : [pending(locale, permanent ? '永久措施待补充' : '临时措施待补充', permanent ? 'permanent action' : 'containment action')];
  return seed.map((item, index) => (isZh(locale)
    ? {
        编号: `${index + 1}`,
        措施描述: item,
        责任人: owner,
        计划完成日期: '【待补充】',
        实际完成日期: '【待补充】',
        状态: '待执行',
        有效性验证: permanent ? '【待验证】需补充验收标准和验证结果' : '【待验证】需说明是否100%拦截',
      }
    : {
        No: `${index + 1}`,
        Action: item,
        Owner: owner,
        Planned: '[Pending]',
        Actual: '[Pending]',
        Status: 'Pending',
        Verification: permanent ? '[Pending] add criteria and results' : '[Pending] confirm 100% interception',
      }));
}

function getVerificationRows(issue, locale) {
  const seed = semanticLines(issue?.sections?.D4);
  const pickByLabel = (patterns, fallbackValue) => seed.find((item) => patterns.some((pattern) => pattern.test(item))) || fallbackValue;
  const values = [
    pickByLabel([/发生原因/i, /occurrence cause/i, /root cause/i], seed[0] || pending(locale, '发生原因待验证', 'occurrence cause')),
    pickByLabel([/逃逸原因/i, /流出原因/i, /escape cause/i], seed[1] || pending(locale, '逃逸原因待验证', 'escape cause')),
    pickByLabel([/系统原因/i, /system cause/i], seed[2] || pending(locale, '系统原因待验证', 'system cause')),
  ];

  return values.map((item, index) => (isZh(locale)
    ? {
        原因编号: `RC-${index + 1}`,
        根因描述: item,
        验证方法: index === 0 ? '试验/参数复盘' : index === 1 ? '检验记录核查' : 'PFMEA/SOP评审',
        '验证数据/事实': '【待补充】',
        验证结论: '【待验证】',
        置信度: '中',
      }
    : {
        'Cause ID': `RC-${index + 1}`,
        'Root Cause': item,
        'Verification Method': index === 0 ? 'trial / parameter review' : index === 1 ? 'inspection-record review' : 'PFMEA / SOP review',
        'Data / Facts': '[Pending]',
        Conclusion: '[Pending verification]',
        Confidence: 'Medium',
      }));
}

function getFiveW2HRows(basic, locale) {
  if (isZh(locale)) {
    return [
      { 字段: 'Who', 内容: fallback(basic.customer, locale, '【待补充】客户/项目', '[Pending] customer/project') },
      { 字段: 'What', 内容: fallback(basic.issueDesc, locale, '【待补充】问题现象', '[Pending] symptom') },
      { 字段: 'Where', 内容: fallback(basic.foundLocation, locale, '【待补充】发现地点', '[Pending] location') },
      { 字段: 'When', 内容: fallback(basic.foundDate, locale, '【待补充】发现时间', '[Pending] found date') },
      { 字段: 'Which', 内容: fallback(`${basic.productName || ''} ${basic.partNo || ''}`.trim(), locale, '【待补充】产品/零件', '[Pending] product/part') },
      { 字段: 'How', 内容: fallback(basic.actualDesc, locale, '【待补充】实际异常', '[Pending] abnormal result') },
      { 字段: 'How many', 内容: fallback(basic.lotScope || basic.quantity, locale, '【待补充】范围/数量', '[Pending] scope/quantity') },
    ];
  }

  return [
    { Field: 'Who', Content: fallback(basic.customer, locale, '【待补充】客户/项目', '[Pending] customer/project') },
    { Field: 'What', Content: fallback(basic.issueDesc, locale, '【待补充】问题现象', '[Pending] symptom') },
    { Field: 'Where', Content: fallback(basic.foundLocation, locale, '【待补充】发现地点', '[Pending] location') },
    { Field: 'When', Content: fallback(basic.foundDate, locale, '【待补充】发现时间', '[Pending] found date') },
    { Field: 'Which', Content: fallback(`${basic.productName || ''} ${basic.partNo || ''}`.trim(), locale, '【待补充】产品/零件', '[Pending] product/part') },
    { Field: 'How', Content: fallback(basic.actualDesc, locale, '【待补充】实际异常', '[Pending] abnormal result') },
    { Field: 'How many', Content: fallback(basic.lotScope || basic.quantity, locale, '【待补充】范围/数量', '[Pending] scope/quantity') },
  ];
}

function meta(issue, locale) {
  return [
    [isZh(locale) ? '问题标题' : 'Issue Title', issue?.title || fallback(issue?.basic?.title, locale, '未命名问题', 'Untitled issue')],
    [isZh(locale) ? '严重度/风险等级' : 'Severity / Risk', fallback(issue?.basic?.riskLevel, locale, '待确认', 'Pending')],
    [isZh(locale) ? '当前状态' : 'Current Status', fallback(issue?.status, locale, '草稿', 'Draft')],
    [isZh(locale) ? '客户风险是否受控' : 'Customer Risk Controlled', riskControlled(issue, locale)],
    [isZh(locale) ? '是否可结案' : 'Closable', closable(issue, locale)],
    [isZh(locale) ? '关键结论' : 'Key Conclusion', semanticLines(issue?.sections?.D4)[0] || semanticLines(issue?.sections?.D5)[0] || pending(locale, '关键结论待补充', 'key conclusion')],
  ];
}

function sections(issue, locale, keepTags) {
  const basic = issue?.basic || {};
  const owner = clean(basic.teamLeader || basic.owner) || (isZh(locale) ? '【待补充】' : '[Pending]');
  const d4Rows = getVerificationRows(issue, locale);
  const d4Items = semanticLines(issue?.sections?.D4, keepTags);
  const d5Rows = getActionRows(clean(issue?.sections?.D5 || basic.actionDesc), locale, owner, true);
  const d6Rows = getActionRows(clean(issue?.sections?.D6 || issue?.sections?.D5 || basic.actionDesc), locale, owner, true);

  return [
    {
      code: 'D1',
      title: SECTION_LABELS[locale]?.D1 || SECTION_LABELS.zh.D1,
      summary: semanticLines(issue?.sections?.D1, keepTags)[0] || (isZh(locale) ? '建立跨职能团队并明确职责。' : 'Establish a cross-functional team and clarify responsibilities.'),
      blocks: [
        block('table', isZh(locale) ? '团队清单' : 'Team List', { columns: Object.keys(getTeamRows(issue, locale)[0] || {}), rows: getTeamRows(issue, locale) }),
        block('table', isZh(locale) ? '管理角色与沟通机制' : 'Governance and Communication', {
          columns: isZh(locale) ? ['项目', '内容'] : ['Item', 'Details'],
          rows: isZh(locale)
            ? [
                { 项目: '会议频率', 内容: '每日围堵会 + 每周8D评审会' },
                { 项目: '纪要责任人', 内容: 'Recorder / 质量专员' },
                { 项目: '升级机制', 内容: 'Leader -> Champion -> 管理层 / 客户接口' },
              ]
            : [
                { Item: 'Meeting Cadence', Details: 'Daily containment + weekly 8D review' },
                { Item: 'Minutes Owner', Details: 'Recorder / Quality coordinator' },
                { Item: 'Escalation', Details: 'Leader -> Champion -> Leadership / Customer interface' },
              ],
        }),
        block('text', isZh(locale) ? '团队建立说明' : 'Team Logic', {
          content: stripTags(issue?.sections?.D1, keepTags) || (isZh(locale) ? '团队需覆盖质量、工艺、生产、设备、设计/试验或供应链接口，以满足止血、验证和系统固化需求。' : 'The team should cover quality, process, production, equipment, design/test, and supply-chain interfaces.'),
        }),
      ],
    },
    {
      code: 'D2',
      title: SECTION_LABELS[locale]?.D2 || SECTION_LABELS.zh.D2,
      summary: stripTags(basic.issueDesc, keepTags) || pending(locale, '问题定义待补充', 'problem definition'),
      blocks: [
        block('text', isZh(locale) ? '一句话问题定义' : 'One-line Problem Definition', {
          content: stripTags(basic.issueDesc, keepTags) || pending(locale, '请补充事实化、量化描述', 'add factual and quantified description'),
        }),
        block('table', '5W2H', {
          columns: isZh(locale) ? ['字段', '内容'] : ['Field', 'Content'],
          rows: getFiveW2HRows(basic, locale),
        }),
        block('table', isZh(locale) ? '问题边界 / OK vs NOK / Is-Is Not' : 'Boundary / OK vs NOK / Is-Is Not', {
          columns: isZh(locale) ? ['项目', '内容'] : ['Item', 'Content'],
          rows: isZh(locale)
            ? [
                { 项目: '批次/时间段', 内容: fallback(basic.lotScope || basic.batch, locale, '【待补充】', '[Pending]') },
                { 项目: 'OK vs NOK', 内容: `OK: ${fallback(basic.standardDesc, locale, '【待补充】标准要求', '[Pending] standard')} | NOK: ${fallback(basic.actualDesc, locale, '【待补充】实际异常', '[Pending] actual')}` },
                { 项目: 'Is / Is Not', 内容: '当前尚未证实扩展到其他产品/批次，需在 D3-D7 继续验证。' },
              ]
            : [
                { Item: 'Lot / Time Window', Content: fallback(basic.lotScope || basic.batch, locale, '【待补充】', '[Pending]') },
                { Item: 'OK vs NOK', Content: `OK: ${fallback(basic.standardDesc, locale, '【待补充】标准要求', '[Pending] standard')} | NOK: ${fallback(basic.actualDesc, locale, '【待补充】实际异常', '[Pending] actual')}` },
                { Item: 'Is / Is Not', Content: 'Propagation to other products/lots is not yet confirmed and must be checked in D3-D7.' },
              ],
        }),
        block('text', isZh(locale) ? '风险影响说明' : 'Risk Impact', {
          content: stripTags(issue?.sections?.D2, keepTags) || (isZh(locale) ? '请结合客户影响、安全/法规、功能失效和产线影响进行量化说明。' : 'Quantify impact across customer, safety/regulation, function, and line disruption.'),
        }),
      ],
    },
    {
      code: 'D3',
      title: SECTION_LABELS[locale]?.D3 || SECTION_LABELS.zh.D3,
      summary: semanticLines(issue?.sections?.D3, keepTags)[0] || (isZh(locale) ? 'D3 目标是快速止血并阻断继续流出。' : 'D3 must stop further escape quickly.'),
      blocks: [
        block('table', isZh(locale) ? '全链路排查与隔离矩阵' : 'Full-chain Screening Matrix', {
          columns: isZh(locale) ? ['对象', '排查范围', '隔离/处置动作', '状态'] : ['Object', 'Scope', 'Disposition Action', 'Status'],
          rows: isZh(locale)
            ? [
                { 对象: '原材料', 排查范围: fallback(basic.lotScope, locale, '【待补充】', '[Pending]'), '隔离/处置动作': '核查来料批次并冻结风险库存', 状态: '待确认' },
                { 对象: 'WIP', 排查范围: fallback(basic.lotScope, locale, '【待补充】', '[Pending]'), '隔离/处置动作': '现场隔离并执行100%筛查', 状态: '进行中' },
                { 对象: '成品库存', 排查范围: fallback(basic.lotScope, locale, '【待补充】', '[Pending]'), '隔离/处置动作': '封存库存并复核放行条件', 状态: '进行中' },
                { 对象: '在途/客户库存/供应商库存', 排查范围: fallback(basic.customer, locale, '【待补充】', '[Pending]'), '隔离/处置动作': '追踪、拦截、客户端筛查及 SQE 联动', 状态: '待确认' },
              ]
            : [
                { Object: 'Raw Material', Scope: fallback(basic.lotScope, locale, '【待补充】', '[Pending]'), 'Disposition Action': 'Review incoming lots and freeze suspect stock', Status: 'Pending' },
                { Object: 'WIP', Scope: fallback(basic.lotScope, locale, '【待补充】', '[Pending]'), 'Disposition Action': 'Segregate on site and perform 100% screening', Status: 'In progress' },
                { Object: 'Finished Goods', Scope: fallback(basic.lotScope, locale, '【待补充】', '[Pending]'), 'Disposition Action': 'Hold stock and reconfirm release criteria', Status: 'In progress' },
                { Object: 'In Transit / Customer / Supplier Stock', Scope: fallback(basic.customer, locale, '【待补充】', '[Pending]'), 'Disposition Action': 'Trace, block, customer screening, and SQE coordination', Status: 'Pending' },
              ],
        }),
        block('table', isZh(locale) ? '临时措施清单' : 'Containment Action List', {
          columns: Object.keys(getActionRows(clean(issue?.sections?.D3 || basic.containmentDesc), locale, owner)[0] || {}),
          rows: getActionRows(clean(issue?.sections?.D3 || basic.containmentDesc), locale, owner),
        }),
        block('text', 'Clean Point / Break Point', {
          content: /clean point|break point|断点/i.test(clean(issue?.sections?.D3))
            ? stripTags(issue?.sections?.D3, keepTags)
            : pending(locale, '请说明断点；没有断点不得判定客户风险受控', 'define the clean point before saying risk is controlled'),
        }),
        block('text', isZh(locale) ? '当前客户风险与剩余风险' : 'Current Customer Risk and Residual Risk', {
          content: riskControlled(issue, locale),
        }),
      ],
    },
    {
      code: 'D4',
      title: SECTION_LABELS[locale]?.D4 || SECTION_LABELS.zh.D4,
      summary: d4Items[0] || (isZh(locale) ? '需区分发生原因、逃逸原因和系统原因。' : 'Separate occurrence, escape, and systemic causes.'),
      blocks: [
        block('table', isZh(locale) ? '原因分类' : 'Cause Classification', {
          columns: isZh(locale) ? ['类别', '内容'] : ['Category', 'Content'],
          rows: isZh(locale)
            ? [
                { 类别: '发生原因', 内容: d4Rows[0]?.根因描述 || '【待补充】' },
                { 类别: '逃逸原因', 内容: d4Rows[1]?.根因描述 || '【待补充】' },
                { 类别: '系统原因', 内容: d4Rows[2]?.根因描述 || '【待补充】' },
              ]
            : [
                { Category: 'Occurrence Cause', Content: d4Rows[0]?.['Root Cause'] || '[Pending]' },
                { Category: 'Escape Cause', Content: d4Rows[1]?.['Root Cause'] || '[Pending]' },
                { Category: 'Systemic Cause', Content: d4Rows[2]?.['Root Cause'] || '[Pending]' },
              ],
        }),
        block('list', isZh(locale) ? '鱼骨图 / 5Why 逻辑' : 'Fishbone / 5Why Logic', {
          items: d4Items.length
            ? d4Items
            : (isZh(locale)
              ? ['人：确认作业执行与交接是否偏差。', '机：确认设备、工装、夹具和联锁状态。', '料法测：确认材料批次、参数控制和检验能力。']
              : ['Man: verify execution and handoff deviation.', 'Machine: verify equipment, tooling, fixture, and interlock condition.', 'Material / Method / Measurement: verify lot condition, parameter control, and inspection capability.']),
        }),
        block('table', isZh(locale) ? '根因验证矩阵' : 'Root Cause Verification Matrix', {
          columns: Object.keys(d4Rows[0] || {}),
          rows: d4Rows,
        }),
        block('text', isZh(locale) ? '真因确认结论' : 'Root-cause Conclusion', {
          content: stripTags(issue?.sections?.D4, keepTags) || (isZh(locale) ? '缺少试验、数据或现场证据的结论必须保持【待验证】。' : 'Any conclusion without test, data, or field evidence must remain pending.'),
        }),
      ],
    },
    {
      code: 'D5',
      title: SECTION_LABELS[locale]?.D5 || SECTION_LABELS.zh.D5,
      summary: semanticLines(issue?.sections?.D5, keepTags)[0] || (isZh(locale) ? '每个真因至少需对应一条永久措施。' : 'Each confirmed cause must map to at least one permanent action.'),
      blocks: [
        block('table', isZh(locale) ? '原因-措施映射表' : 'Cause-action Mapping', {
          columns: isZh(locale) ? ['对应原因', '永久措施', '责任人', '状态'] : ['Mapped Cause', 'Permanent Action', 'Owner', 'Status'],
          rows: d5Rows.map((row, index) => (isZh(locale)
            ? { 对应原因: d4Rows[index % d4Rows.length]?.根因描述 || '【待补充】', 永久措施: row.措施描述, 责任人: row.责任人, 状态: row.状态 }
            : { 'Mapped Cause': d4Rows[index % d4Rows.length]?.['Root Cause'] || '[Pending]', 'Permanent Action': row.Action, Owner: row.Owner, Status: row.Status })),
        }),
        block('table', isZh(locale) ? '方案比较表' : 'Option Comparison', {
          columns: isZh(locale) ? ['方案', '优点', '风险/副作用', '推荐结论'] : ['Option', 'Strength', 'Risk / Side Effect', 'Recommendation'],
          rows: isZh(locale)
            ? [
                { 方案: '方案A', 优点: '硬措施优先，直接作用于真因', '风险/副作用': '【待补充】', 推荐结论: '推荐优先实施' },
                { 方案: '方案B', 优点: '实施成本较低', '风险/副作用': '稳定性待验证', 推荐结论: '仅作备选' },
              ]
            : [
                { Option: 'Option A', Strength: 'Hard control directly against the true cause', 'Risk / Side Effect': '[Pending]', Recommendation: 'Recommended first' },
                { Option: 'Option B', Strength: 'Lower implementation cost', 'Risk / Side Effect': 'Stability pending validation', Recommendation: 'Backup only' },
              ],
        }),
        block('table', isZh(locale) ? '永久措施清单' : 'Permanent Action List', {
          columns: Object.keys(d5Rows[0] || {}),
          rows: d5Rows,
        }),
        block('text', isZh(locale) ? '验证方式与验收标准' : 'Validation and Acceptance Criteria', {
          content: stripTags(issue?.sections?.D5, keepTags) || (isZh(locale) ? '请补充试产/量产验证方法、样本量、周期和验收标准。' : 'Add pilot / mass-production validation method, sample size, period, and acceptance criteria.'),
        }),
      ],
    },
    {
      code: 'D6',
      title: SECTION_LABELS[locale]?.D6 || SECTION_LABELS.zh.D6,
      summary: semanticLines(issue?.sections?.D6, keepTags)[0] || (isZh(locale) ? 'D6 需要用前后数据证明措施有效。' : 'D6 must prove effectiveness with before/after data.'),
      blocks: [
        block('table', isZh(locale) ? '实施动作表' : 'Implementation Action Table', {
          columns: isZh(locale) ? ['编号', '实施动作', '责任人', '计划完成日期', '实际完成日期', '状态', '实施证据'] : ['No', 'Implementation Action', 'Owner', 'Planned', 'Actual', 'Status', 'Evidence'],
          rows: d6Rows.map((row) => (isZh(locale)
            ? { 编号: row.编号, 实施动作: row.措施描述, 责任人: row.责任人, 计划完成日期: row.计划完成日期, 实际完成日期: row.实际完成日期, 状态: row.状态, 实施证据: '【待补充】变更记录 / 照片 / 培训签到 / 工装点检' }
            : { No: row.No, 'Implementation Action': row.Action, Owner: row.Owner, Planned: row.Planned, Actual: row.Actual, Status: row.Status, Evidence: '[Pending] change log / photos / training / tooling check' })),
        }),
        block('table', isZh(locale) ? '验证结果表' : 'Validation Result Table', {
          columns: isZh(locale) ? ['验证对象', '样本量', '验证周期', '改善前数据', '改善后数据', '结论'] : ['Validation Target', 'Sample Size', 'Validation Period', 'Before', 'After', 'Conclusion'],
          rows: isZh(locale)
            ? [{ 验证对象: '关键特性/缺陷率', 样本量: '【待补充】', 验证周期: '【待补充】', 改善前数据: '【待补充】', 改善后数据: '【待补充】', 结论: '【待验证】' }]
            : [{ 'Validation Target': 'Critical characteristic / defect rate', 'Sample Size': '[Pending]', 'Validation Period': '[Pending]', Before: '[Pending]', After: '[Pending]', Conclusion: '[Pending verification]' }],
        }),
        block('table', isZh(locale) ? '量产确认 / D3撤销 / 新风险' : 'Production / D3 Exit / New Risk', {
          columns: isZh(locale) ? ['项目', '说明'] : ['Item', 'Details'],
          rows: isZh(locale)
            ? [{ 项目: '量产确认', 说明: '【待补充】' }, { 项目: 'D3撤销判断', 说明: '【待补充】' }, { 项目: '副作用或新风险', 说明: '【待补充】' }]
            : [{ Item: 'Production readiness', Details: '[Pending]' }, { Item: 'D3 withdrawal judgement', Details: '[Pending]' }, { Item: 'Side effect or new risk', Details: '[Pending]' }],
        }),
      ],
    },
    {
      code: 'D7',
      title: SECTION_LABELS[locale]?.D7 || SECTION_LABELS.zh.D7,
      summary: semanticLines(issue?.sections?.D7, keepTags)[0] || (isZh(locale) ? 'D7 需要将经验固化到系统。' : 'D7 must institutionalize the learning.'),
      blocks: [
        block('table', isZh(locale) ? '文件更新清单' : 'Document Update List', {
          columns: isZh(locale) ? ['文件名称', '更新内容', '版本/修订状态', '责任人', '状态'] : ['Document', 'Update', 'Revision', 'Owner', 'Status'],
          rows: isZh(locale)
            ? [{ 文件名称: 'PFMEA / Control Plan / SOP', 更新内容: '【待补充】', '版本/修订状态': '【待补充】', 责任人: owner, 状态: '待执行' }]
            : [{ Document: 'PFMEA / Control Plan / SOP', Update: '[Pending]', Revision: '[Pending]', Owner: owner, Status: 'Pending' }],
        }),
        block('table', isZh(locale) ? '横向展开表' : 'Read-across Table', {
          columns: isZh(locale) ? ['对象', '原因', '行动', '状态'] : ['Target', 'Reason', 'Action', 'Status'],
          rows: isZh(locale)
            ? [{ 对象: '相似产品/产线/工厂/供应商', 原因: '同类风险可能共享', 行动: '【待补充】', 状态: '待确认' }]
            : [{ Target: 'Similar products / lines / plants / suppliers', Reason: 'Comparable risk may exist', Action: '[Pending]', Status: 'Pending' }],
        }),
        block('text', isZh(locale) ? '防错 / 联锁 / 报警机制' : 'Poka-yoke / Interlock / Alarm', {
          content: stripTags(issue?.sections?.D7, keepTags) || (isZh(locale) ? '请说明文件更新、防错机制、知识沉淀与长期监控标准。' : 'Describe document updates, error-proofing, knowledge capture, and long-term monitoring criteria.'),
        }),
      ],
    },
    {
      code: 'D8',
      title: SECTION_LABELS[locale]?.D8 || SECTION_LABELS.zh.D8,
      summary: semanticLines(issue?.sections?.D8, keepTags)[0] || (isZh(locale) ? 'D8 需基于观察期和长期验证确认是否结案。' : 'D8 must conclude closure based on observation and sustained verification.'),
      blocks: [
        block('table', isZh(locale) ? '结案检查表' : 'Closure Checklist', {
          columns: isZh(locale) ? ['检查项', '状态', '证据', '责任人'] : ['Checklist Item', 'Status', 'Evidence', 'Owner'],
          rows: isZh(locale)
            ? [
                { 检查项: '长期验证数据充分', 状态: '【待确认】', 证据: '【待补充】', 责任人: owner },
                { 检查项: '系统文件已更新', 状态: '【待确认】', 证据: '【待补充】', 责任人: owner },
                { 检查项: '客户/市场风险已稳定', 状态: '【待确认】', 证据: '【待补充】', 责任人: owner },
              ]
            : [
                { 'Checklist Item': 'Sustained validation evidence is sufficient', Status: '[Pending]', Evidence: '[Pending]', Owner: owner },
                { 'Checklist Item': 'System documents are updated', Status: '[Pending]', Evidence: '[Pending]', Owner: owner },
                { 'Checklist Item': 'Customer / field risk is stable', Status: '[Pending]', Evidence: '[Pending]', Owner: owner },
              ],
        }),
        block('text', isZh(locale) ? '观察期结果' : 'Observation Period Result', {
          content: stripTags(issue?.sections?.D8, keepTags) || (isZh(locale) ? '请补充观察期结果、Lessons Learned、团队认可和最终签核结论。' : 'Add observation result, lessons learned, recognition, and final sign-off conclusion.'),
        }),
        block('list', 'Lessons Learned', {
          items: semanticLines(issue?.sections?.D8, keepTags).slice(0, 4).length
            ? semanticLines(issue?.sections?.D8, keepTags).slice(0, 4)
            : (isZh(locale)
              ? ['技术层面：请补充。', '流程层面：请补充。', '管理层面：请补充。']
              : ['Technical: add learning.', 'Process: add learning.', 'Management: add learning.']),
        }),
      ],
    },
  ];
}

export function buildStructuredReport(issue, locale = 'zh', options = {}) {
  const keepTags = options.keepTags !== false;
  const basic = issue?.basic || {};
  return {
    title: issue?.title || fallback(basic.title, locale, '未命名问题', 'Untitled issue'),
    meta: meta(issue, locale),
    sections: sections(issue, locale, keepTags).map((section) => {
      const override = issue?.sectionOverrides?.[section.code];
      if (!override) return section;
      return {
        ...section,
        ...override,
        blocks: Array.isArray(override.blocks) ? override.blocks : section.blocks,
      };
    }),
    missingInformation: [
      !clean(basic.customer) && (isZh(locale) ? '客户名称 / 项目 / 车型' : 'Customer / project / vehicle'),
      !clean(basic.productName) && (isZh(locale) ? '产品名称' : 'Product name'),
      !clean(basic.partNo) && (isZh(locale) ? '零件号 / 图号' : 'Part number / drawing'),
      !clean(basic.foundDate) && (isZh(locale) ? '发现时间' : 'Found date'),
      !clean(basic.foundLocation) && (isZh(locale) ? '发现地点' : 'Found location'),
      !clean(basic.standardDesc) && (isZh(locale) ? '标准要求' : 'Standard requirement'),
      !clean(basic.actualDesc) && (isZh(locale) ? '实际异常' : 'Actual abnormal result'),
      !clean(basic.containmentDesc) && (isZh(locale) ? '已知临时措施' : 'Known interim containment'),
      !clean(basic.clueDesc) && (isZh(locale) ? '已知异常线索 / 怀疑原因' : 'Known clue / suspected cause'),
      !clean(issue?.sections?.D6) && (isZh(locale) ? '改善后验证数据' : 'Post-action validation evidence'),
    ].filter(Boolean),
  };
}

export function serializeStructuredSection(section) {
  if (!section) return '';
  const lines = [];
  if (section.summary) lines.push(section.summary);
  (section.blocks || []).forEach((entry) => {
    lines.push(`${entry.title}:`);
    if (entry.type === 'table') {
      const columns = entry.columns || [];
      (entry.rows || []).forEach((row) => {
        const parts = columns
          .map((column) => {
            const value = clean(row?.[column]);
            return value ? `${column}: ${value}` : '';
          })
          .filter(Boolean);
        if (parts.length) lines.push(parts.join(' | '));
      });
      return;
    }
    if (entry.type === 'list') {
      (entry.items || []).forEach((item) => {
        if (clean(item)) lines.push(`- ${item}`);
      });
      return;
    }
    if (clean(entry.content)) lines.push(entry.content);
  });
  return lines.filter(Boolean).join('\n');
}

function esc(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function styles(documentMode = false) {
  return `
    <style>
      body { margin: 0; background: ${documentMode ? '#ffffff' : '#fffdfa'}; color: #1d1a17; font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif; }
      .report-doc { max-width: 1120px; margin: 0 auto; padding: 24px; }
      .report-title { font-size: 30px; font-weight: 800; margin: 0 0 20px; }
      .meta-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 20px; }
      .meta-card { border: 1px solid rgba(112, 102, 90, 0.24); border-radius: 14px; padding: 12px 14px; background: #fff; }
      .meta-card span { display: block; color: #6c645c; font-size: 12px; margin-bottom: 6px; }
      .meta-card strong { display: block; line-height: 1.5; }
      .missing-card, .section-card, .block-card { border: 1px solid rgba(112, 102, 90, 0.2); border-radius: 18px; background: #fff; }
      .missing-card { padding: 14px 16px; margin-bottom: 18px; }
      .section-card { padding: 18px; margin-bottom: 16px; }
      .section-head { display: flex; align-items: baseline; gap: 12px; margin-bottom: 10px; }
      .section-code { display: inline-flex; align-items: center; justify-content: center; min-width: 46px; height: 28px; padding: 0 10px; border-radius: 999px; background: rgba(190, 106, 44, 0.12); color: #8d4d18; font-weight: 700; }
      .section-title { font-size: 24px; font-weight: 800; margin: 0; }
      .section-summary { color: #5a5149; line-height: 1.8; margin: 0 0 14px; }
      .block-card { padding: 14px 16px; margin-top: 14px; }
      .block-title { font-size: 16px; font-weight: 800; margin: 0 0 12px; }
      .block-text { margin: 0; line-height: 1.8; color: #2c2722; }
      .report-table { width: 100%; border-collapse: collapse; background: #fffdfa; }
      .report-table th, .report-table td { border: 1px solid rgba(112, 102, 90, 0.2); padding: 10px 12px; text-align: left; vertical-align: top; line-height: 1.65; }
      .report-table th { background: rgba(190, 106, 44, 0.12); }
      .report-list { margin: 0; padding-left: 20px; }
      .report-list li { line-height: 1.8; margin-bottom: 6px; }
      @media print { .report-doc { max-width: none; padding: 0; } .section-card { break-inside: avoid; } }
    </style>
  `;
}

function renderBlock(entry) {
  if (entry.type === 'table') {
    return `
      <div class="block-card">
        <h4 class="block-title">${esc(entry.title)}</h4>
        <table class="report-table">
          <thead><tr>${(entry.columns || []).map((column) => `<th>${esc(column)}</th>`).join('')}</tr></thead>
          <tbody>${(entry.rows || []).map((row) => `<tr>${(entry.columns || []).map((column) => `<td>${esc(row?.[column] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
      </div>
    `;
  }
  if (entry.type === 'list') {
    return `
      <div class="block-card">
        <h4 class="block-title">${esc(entry.title)}</h4>
        <ul class="report-list">${(entry.items || []).map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
      </div>
    `;
  }
  return `
    <div class="block-card">
      <h4 class="block-title">${esc(entry.title)}</h4>
      <p class="block-text">${esc(entry.content || '')}</p>
    </div>
  `;
}

export function buildReportHtml(issue, locale = 'zh', options = {}) {
  const report = buildStructuredReport(issue, locale, options);
  const documentMode = options.documentMode !== false;
  return `
    <!doctype html>
    <html lang="${isZh(locale) ? 'zh-CN' : 'en-US'}">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        ${styles(documentMode)}
      </head>
      <body>
        <div class="report-doc">
          <h1 class="report-title">${esc(report.title)}</h1>
          <section class="meta-grid">
            ${report.meta.map(([label, value]) => `<div class="meta-card"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('')}
          </section>
          ${report.missingInformation.length ? `<section class="missing-card"><strong>${esc(isZh(locale) ? '缺失信息清单' : 'Missing Information')}</strong><ul class="report-list">${report.missingInformation.map((item) => `<li>${esc(item)}</li>`).join('')}</ul></section>` : ''}
          ${report.sections.map((section) => `<section class="section-card"><div class="section-head"><span class="section-code">${esc(section.code)}</span><h2 class="section-title">${esc(section.title)}</h2></div><p class="section-summary">${esc(section.summary || '')}</p>${section.blocks.map((entry) => renderBlock(entry)).join('')}</section>`).join('')}
        </div>
      </body>
    </html>
  `;
}

export function buildExportText(issue, locale = 'zh', options = {}) {
  const report = buildStructuredReport(issue, locale, options);
  const parts = [report.title, ''];
  report.meta.forEach(([label, value]) => {
    parts.push(`${label}: ${value}`);
  });
  if (report.missingInformation.length) {
    parts.push('');
    parts.push(isZh(locale) ? '缺失信息清单' : 'Missing Information');
    report.missingInformation.forEach((item) => parts.push(`- ${item}`));
  }
  report.sections.forEach((section) => {
    parts.push('');
    parts.push(`${section.code} ${section.title}`);
    parts.push(section.summary || '');
    parts.push(serializeStructuredSection(section));
  });
  return parts.filter((item, index, array) => !(item === '' && array[index - 1] === '')).join('\n');
}

export const REPORT_SECTION_CODES = SECTION_LABELS;
