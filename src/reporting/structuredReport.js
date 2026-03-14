const LABELS = {
  zh: { D1: '团队建立', D2: '问题描述', D3: '临时遏制措施', D4: '根本原因分析与验证', D5: '选择并验证永久纠正措施', D6: '实施并验证永久纠正措施', D7: '预防再发生', D8: '团队认可与结案' },
  en: { D1: 'Team Establishment', D2: 'Problem Description', D3: 'Interim Containment', D4: 'Root Cause and Verification', D5: 'Permanent Corrective Action Selection', D6: 'Implementation and Validation', D7: 'Prevent Recurrence', D8: 'Recognition and Closure' },
};

const TEAM_PRESETS = {
  complaint: [['客户质量工程师', '产品工程师', '制造工艺工程师', '售后技术支持', 'SQE'], ['Customer Quality Engineer', 'Product Engineer', 'Process Engineer', 'After-sales Support', 'SQE']],
  design: [['质量工程师', '产品设计工程师', '试验/NVH工程师', '制造工程师', 'SQE'], ['Quality Engineer', 'Design Engineer', 'Test / NVH Engineer', 'Manufacturing Engineer', 'SQE']],
  process: [['过程质量工程师', '生产主管/班长', '工艺工程师', '设备工程师', '操作员代表'], ['Process Quality Engineer', 'Production Supervisor', 'Process Engineer', 'Equipment Engineer', 'Operator Representative']],
};

const SECTIONS = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8'];

const zh = (locale = 'zh') => locale !== 'en';
const clean = (value) => String(value || '').replace(/\r/g, '').trim();
const stripTags = (value, keepTags = true) => keepTags ? clean(value) : clean(value).replace(/【[^】]+】/g, '').replace(/\s+/g, ' ').trim();
const lines = (value, keepTags = true) => stripTags(value, keepTags).split(/\n+|(?<=[。；;.!?])\s+/).map((item) => item.trim()).filter(Boolean);
const fallback = (value, locale, zhText, enText) => clean(value) || (zh(locale) ? zhText : enText);
const pending = (locale, zhText, enText) => zh(locale) ? `【待补充】${zhText}` : `[Pending] ${enText}`;
const block = (type, title, payload = {}) => ({ type, title, ...payload });

function detectType(issue) {
  const seed = [issue?.title, issue?.basic?.problemType, issue?.basic?.customer, issue?.basic?.issueDesc].join(' ').toLowerCase();
  if (/客户|投诉|市场|售后|customer|complaint|field/.test(seed)) return 'complaint';
  if (/设计|结构|nvh|研发|design|structure/.test(seed)) return 'design';
  return 'process';
}

function riskControlled(issue, locale) {
  return /clean point|break point|断点|100%|隔离|拦截/i.test(clean(issue?.sections?.D3))
    ? (zh(locale) ? '阶段受控，仍需持续验证' : 'Conditionally controlled')
    : (zh(locale) ? '【待验证】尚不能判定已完全受控' : '[Pending verification] not fully controlled');
}

function closable(issue, locale) {
  const combined = SECTIONS.map((code) => clean(issue?.sections?.[code])).join(' ');
  return /【待|待验证|待补充|\[Pending/i.test(combined)
    ? (zh(locale) ? '否，当前仅为阶段性初版' : 'No, still a staged draft')
    : (zh(locale) ? '需结合观察期和长期数据确认' : 'Requires observation-period evidence');
}

function teamRows(issue, locale) {
  const type = detectType(issue);
  const preset = TEAM_PRESETS[type];
  const leader = clean(issue?.basic?.teamLeader || issue?.basic?.owner) || (zh(locale) ? '【待补充】' : '[Pending]');
  const champion = clean(issue?.basic?.champion) || (zh(locale) ? '【待补充】' : '[Pending]');
  if (zh(locale)) {
    return [
      { 角色: 'Champion / Sponsor', 岗位: '管理代表', 姓名: champion, 联系方式: '【待补充】', 部门: '质量/项目', 职责: '资源协调与升级决策', RACI: 'A' },
      { 角色: 'Team Leader', 岗位: preset[0][0], 姓名: leader, 联系方式: '【待补充】', 部门: '质量', 职责: '统筹8D推进', RACI: 'R' },
      { 角色: 'SME', 岗位: preset[0][1], 姓名: '【待补充】', 联系方式: '【待补充】', 部门: '专业部门', 职责: '技术分析与措施评审', RACI: 'C' },
      { 角色: 'SME', 岗位: preset[0][2], 姓名: '【待补充】', 联系方式: '【待补充】', 部门: '专业部门', 职责: '现场/试验/验证支持', RACI: 'C' },
      { 角色: 'SME', 岗位: preset[0][3], 姓名: '【待补充】', 联系方式: '【待补充】', 部门: '专业部门', 职责: '现场执行/横向展开支持', RACI: 'C' },
      { 角色: 'Recorder', 岗位: preset[0][4], 姓名: '【待补充】', 联系方式: '【待补充】', 部门: '质量/供应链', 职责: '纪要、行动跟踪与资料归档', RACI: 'R' },
    ];
  }
  return [
    { Role: 'Champion / Sponsor', Position: 'Management Representative', Name: champion, Contact: '[Pending]', Department: 'Quality / Project', Responsibility: 'Resources and escalation decisions', RACI: 'A' },
    { Role: 'Team Leader', Position: preset[1][0], Name: leader, Contact: '[Pending]', Department: 'Quality', Responsibility: 'Lead 8D execution', RACI: 'R' },
    { Role: 'SME', Position: preset[1][1], Name: '[Pending]', Contact: '[Pending]', Department: 'Functional Team', Responsibility: 'Technical analysis and action review', RACI: 'C' },
    { Role: 'SME', Position: preset[1][2], Name: '[Pending]', Contact: '[Pending]', Department: 'Functional Team', Responsibility: 'Field / test / validation support', RACI: 'C' },
    { Role: 'SME', Position: preset[1][3], Name: '[Pending]', Contact: '[Pending]', Department: 'Functional Team', Responsibility: 'Execution and read-across support', RACI: 'C' },
    { Role: 'Recorder', Position: preset[1][4], Name: '[Pending]', Contact: '[Pending]', Department: 'Quality / Supply Chain', Responsibility: 'Minutes, actions, and records', RACI: 'R' },
  ];
}

function actionRows(value, locale, owner, permanent = false) {
  const seed = lines(value).slice(0, 6);
  const rows = seed.length ? seed : [pending(locale, permanent ? '永久措施待补充' : '临时措施待补充', permanent ? 'permanent action' : 'containment action')];
  return rows.map((item, index) => zh(locale)
    ? { 编号: `${index + 1}`, 措施描述: item, 责任人: owner, 计划完成日期: '【待补充】', 实际完成日期: '【待补充】', 状态: '待执行', 有效性验证: permanent ? '【待验证】需补充验收标准和验证结果' : '【待验证】需说明是否100%拦截' }
    : { No: `${index + 1}`, Action: item, Owner: owner, Planned: '[Pending]', Actual: '[Pending]', Status: 'Pending', Verification: permanent ? '[Pending] add criteria and results' : '[Pending] confirm 100% interception' });
}

function verificationRows(issue, locale) {
  const clue = clean(issue?.basic?.clueDesc);
  const seed = lines(issue?.sections?.D4);
  const values = [seed[0] || clue || pending(locale, '发生原因待验证', 'occurrence cause'), seed[1] || pending(locale, '逃逸原因待验证', 'escape cause'), seed[2] || pending(locale, '系统原因待验证', 'system cause')];
  return values.map((item, index) => zh(locale)
    ? { 原因编号: `RC-${index + 1}`, 根因描述: item, 验证方法: index === 0 ? '试验/参数复盘' : index === 1 ? '检验记录核查' : 'PFMEA/SOP评审', '验证数据/事实': '【待补充】', 验证结论: '【待验证】', 置信度: '中' }
    : { 'Cause ID': `RC-${index + 1}`, 'Root Cause': item, 'Verification Method': index === 0 ? 'trial / parameter review' : index === 1 ? 'inspection-record review' : 'PFMEA / SOP review', 'Data / Facts': '[Pending]', Conclusion: '[Pending verification]', Confidence: 'Medium' });
}

function meta(issue, locale) {
  return [
    [zh(locale) ? '问题标题' : 'Issue Title', issue?.title || fallback(issue?.basic?.title, locale, '未命名问题', 'Untitled issue')],
    [zh(locale) ? '严重度/风险等级' : 'Severity / Risk', fallback(issue?.basic?.riskLevel, locale, '待确认', 'Pending')],
    [zh(locale) ? '当前状态' : 'Current Status', fallback(issue?.status, locale, '草稿', 'Draft')],
    [zh(locale) ? '客户风险是否受控' : 'Customer Risk Controlled', riskControlled(issue, locale)],
    [zh(locale) ? '是否可结案' : 'Closable', closable(issue, locale)],
    [zh(locale) ? '关键结论' : 'Key Conclusion', lines(issue?.sections?.D4)[0] || lines(issue?.sections?.D5)[0] || pending(locale, '关键结论待补充', 'key conclusion')],
  ];
}

function sections(issue, locale, keepTags) {
  const basic = issue?.basic || {};
  const owner = clean(basic.teamLeader || basic.owner) || (zh(locale) ? '【待补充】' : '[Pending]');
  const d4Rows = verificationRows(issue, locale);
  const d5Rows = actionRows(clean(issue?.sections?.D5 || basic.actionDesc), locale, owner, true);
  return [
    { code: 'D1', title: LABELS[locale]?.D1 || LABELS.zh.D1, summary: lines(issue?.sections?.D1, keepTags)[0] || (zh(locale) ? '建立跨职能团队并明确职责。' : 'Establish a cross-functional team.'), blocks: [
      block('table', zh(locale) ? '团队清单' : 'Team List', { columns: Object.keys(teamRows(issue, locale)[0] || {}), rows: teamRows(issue, locale) }),
      block('table', zh(locale) ? '管理角色与沟通机制' : 'Governance and Communication', { columns: zh(locale) ? ['项目', '内容'] : ['Item', 'Details'], rows: zh(locale) ? [{ 项目: '会议频率', 内容: '每日围堵会 + 每周8D评审会' }, { 项目: '纪要责任人', 内容: 'Recorder / 质量专员' }, { 项目: '升级机制', 内容: 'Leader -> Champion -> 管理层 / 客户接口' }] : [{ Item: 'Meeting Cadence', Details: 'Daily containment + weekly 8D review' }, { Item: 'Minutes Owner', Details: 'Recorder / Quality coordinator' }, { Item: 'Escalation', Details: 'Leader -> Champion -> Leadership / Customer interface' }] }),
      block('text', zh(locale) ? '团队逻辑' : 'Team Logic', { content: stripTags(issue?.sections?.D1, keepTags) || (zh(locale) ? '团队覆盖质量、工艺、生产、设计/试验或供应链接口，满足止血、验证和系统固化需求。' : 'The team covers quality, process, production, design/test, and supply-chain interfaces for containment, verification, and prevention.') }),
    ] },
    { code: 'D2', title: LABELS[locale]?.D2 || LABELS.zh.D2, summary: stripTags(basic.issueDesc, keepTags) || pending(locale, '问题定义待补充', 'problem definition'), blocks: [
      block('text', zh(locale) ? '一句话问题定义' : 'One-line Problem Definition', { content: stripTags(basic.issueDesc, keepTags) || pending(locale, '请补充事实化、量化描述', 'add factual and quantified description') }),
      block('table', '5W2H', { columns: zh(locale) ? ['字段', '内容'] : ['Field', 'Content'], rows: zh(locale) ? [{ 字段: 'Who', 内容: fallback(basic.customer, locale, '【待补充】客户/项目', '[Pending] customer/project') }, { 字段: 'What', 内容: fallback(basic.issueDesc, locale, '【待补充】问题现象', '[Pending] symptom') }, { 字段: 'Where', 内容: fallback(basic.foundLocation, locale, '【待补充】发现地点', '[Pending] location') }, { 字段: 'When', 内容: fallback(basic.foundDate, locale, '【待补充】发现时间', '[Pending] found date') }, { 字段: 'Which', 内容: fallback(`${basic.productName || ''} ${basic.partNo || ''}`.trim(), locale, '【待补充】产品/零件', '[Pending] product/part') }, { 字段: 'Why', 内容: '本步骤仅描述事实，不提前写原因或措施' }, { 字段: 'How', 内容: fallback(basic.actualDesc, locale, '【待补充】实际异常', '[Pending] abnormal result') }, { 字段: 'How many', 内容: fallback(basic.lotScope || basic.quantity, locale, '【待补充】范围/数量', '[Pending] scope/quantity') }] : [{ Field: 'Who', Content: fallback(basic.customer, locale, '【待补充】客户/项目', '[Pending] customer/project') }, { Field: 'What', Content: fallback(basic.issueDesc, locale, '【待补充】问题现象', '[Pending] symptom') }, { Field: 'Where', Content: fallback(basic.foundLocation, locale, '【待补充】发现地点', '[Pending] location') }, { Field: 'When', Content: fallback(basic.foundDate, locale, '【待补充】发现时间', '[Pending] found date') }, { Field: 'Which', Content: fallback(`${basic.productName || ''} ${basic.partNo || ''}`.trim(), locale, '【待补充】产品/零件', '[Pending] product/part') }, { Field: 'Why', Content: 'Facts only, no cause or action here' }, { Field: 'How', Content: fallback(basic.actualDesc, locale, '【待补充】实际异常', '[Pending] abnormal result') }, { Field: 'How many', Content: fallback(basic.lotScope || basic.quantity, locale, '【待补充】范围/数量', '[Pending] scope/quantity') }] }),
      block('table', zh(locale) ? '问题边界 / OK vs NOK / Is-Is Not' : 'Boundary / OK vs NOK / Is-Is Not', { columns: zh(locale) ? ['项目', '内容'] : ['Item', 'Content'], rows: zh(locale) ? [{ 项目: '批次/时间段', 内容: fallback(basic.lotScope || basic.batch, locale, '【待补充】', '[Pending]') }, { 项目: 'OK vs NOK', 内容: `OK: ${fallback(basic.standardDesc, locale, '【待补充】标准要求', '[Pending] standard')} | NOK: ${fallback(basic.actualDesc, locale, '【待补充】实际异常', '[Pending] actual')}` }, { 项目: 'Is / Is Not', 内容: '当前尚未证实扩展至其他产品/批次，需在D3-D7继续验证。' }] : [{ Item: 'Lot / Time Window', Content: fallback(basic.lotScope || basic.batch, locale, '【待补充】', '[Pending]') }, { Item: 'OK vs NOK', Content: `OK: ${fallback(basic.standardDesc, locale, '【待补充】标准要求', '[Pending] standard')} | NOK: ${fallback(basic.actualDesc, locale, '【待补充】实际异常', '[Pending] actual')}` }, { Item: 'Is / Is Not', Content: 'Propagation to other products/lots is not yet confirmed and must be checked in D3-D7.' }] }),
      block('text', zh(locale) ? '风险影响说明' : 'Risk Impact', { content: stripTags(issue?.sections?.D2, keepTags) || (zh(locale) ? '请结合客户影响、安全/法规、功能失效和产线影响量化说明。' : 'Quantify impact across customer, safety/regulation, function, and line disruption.') }),
    ] },
    { code: 'D3', title: LABELS[locale]?.D3 || LABELS.zh.D3, summary: lines(issue?.sections?.D3, keepTags)[0] || (zh(locale) ? 'D3目标是快速止血并阻断继续流出。' : 'D3 must stop further escape quickly.'), blocks: [
      block('table', zh(locale) ? '全链路排查与隔离矩阵' : 'Full-chain Screening Matrix', { columns: zh(locale) ? ['对象', '排查范围', '隔离/处置动作', '状态'] : ['Object', 'Scope', 'Disposition Action', 'Status'], rows: zh(locale) ? [{ 对象: '原材料', 排查范围: fallback(basic.lotScope, locale, '【待补充】', '[Pending]'), '隔离/处置动作': '核查来料批次并冻结风险库存', 状态: '待确认' }, { 对象: 'WIP', 排查范围: fallback(basic.lotScope, locale, '【待补充】', '[Pending]'), '隔离/处置动作': '现场隔离并执行100%筛查', 状态: '进行中' }, { 对象: '成品库存', 排查范围: fallback(basic.lotScope, locale, '【待补充】', '[Pending]'), '隔离/处置动作': '封存库存并复核放行条件', 状态: '进行中' }, { 对象: '在途/客户/供应商库存', 排查范围: fallback(basic.customer, locale, '【待补充】', '[Pending]'), '隔离/处置动作': '追踪、拦截、客户侧筛查及SQE联动', 状态: '待确认' }] : [{ Object: 'Raw Material', Scope: fallback(basic.lotScope, locale, '【待补充】', '[Pending]'), 'Disposition Action': 'Review incoming lots and freeze suspect stock', Status: 'Pending' }, { Object: 'WIP', Scope: fallback(basic.lotScope, locale, '【待补充】', '[Pending]'), 'Disposition Action': 'Segregate on site and perform 100% screening', Status: 'In progress' }, { Object: 'Finished Goods', Scope: fallback(basic.lotScope, locale, '【待补充】', '[Pending]'), 'Disposition Action': 'Hold stock and reconfirm release criteria', Status: 'In progress' }, { Object: 'In Transit / Customer / Supplier Stock', Scope: fallback(basic.customer, locale, '【待补充】', '[Pending]'), 'Disposition Action': 'Trace, block, customer screening, and SQE coordination', Status: 'Pending' }] }),
      block('table', zh(locale) ? '临时措施清单' : 'Containment Action List', { columns: Object.keys(actionRows(clean(issue?.sections?.D3 || basic.containmentDesc), locale, owner)[0] || {}), rows: actionRows(clean(issue?.sections?.D3 || basic.containmentDesc), locale, owner) }),
      block('text', 'Clean Point / Break Point', { content: /clean point|break point|断点/i.test(clean(issue?.sections?.D3)) ? stripTags(issue?.sections?.D3, keepTags) : pending(locale, '请明确断点；没有断点不得判定客户风险受控', 'define the clean point before saying risk is controlled') }),
      block('text', zh(locale) ? '当前客户风险与剩余风险' : 'Current Customer Risk and Residual Risk', { content: riskControlled(issue, locale) }),
    ] },
    { code: 'D4', title: LABELS[locale]?.D4 || LABELS.zh.D4, summary: lines(issue?.sections?.D4, keepTags)[0] || (zh(locale) ? '需区分发生原因、逃逸原因和系统原因。' : 'Separate occurrence, escape, and systemic causes.'), blocks: [
      block('table', zh(locale) ? '原因分类' : 'Cause Classification', { columns: zh(locale) ? ['类别', '内容'] : ['Category', 'Content'], rows: zh(locale) ? [{ 类别: '发生原因', 内容: d4Rows[0]?.根因描述 || '【待补充】' }, { 类别: '逃逸原因', 内容: d4Rows[1]?.根因描述 || '【待补充】' }, { 类别: '系统原因', 内容: d4Rows[2]?.根因描述 || '【待补充】' }] : [{ Category: 'Occurrence Cause', Content: d4Rows[0]?.['Root Cause'] || '[Pending]' }, { Category: 'Escape Cause', Content: d4Rows[1]?.['Root Cause'] || '[Pending]' }, { Category: 'Systemic Cause', Content: d4Rows[2]?.['Root Cause'] || '[Pending]' }] }),
      block('list', zh(locale) ? '鱼骨图 / 5Why 逻辑' : 'Fishbone / 5Why Logic', { items: lines(issue?.sections?.D4, keepTags).length ? lines(issue?.sections?.D4, keepTags) : (zh(locale) ? ['人：确认作业执行与交接是否偏差。', '机：确认设备、工装、治具和联锁状态。', '料法测：确认材料批次、参数控制和检验能力。'] : ['Man: verify execution and handoff deviation.', 'Machine: verify equipment, tooling, fixture, and interlock condition.', 'Material / Method / Measurement: verify lot condition, parameter control, and inspection capability.']) }),
      block('table', zh(locale) ? '根因验证矩阵' : 'Root Cause Verification Matrix', { columns: Object.keys(d4Rows[0] || {}), rows: d4Rows }),
      block('text', zh(locale) ? '真因确认结论' : 'Root-cause Conclusion', { content: stripTags(issue?.sections?.D4, keepTags) || (zh(locale) ? '缺少试验、数据或现场证据的结论必须保持【待验证】。' : 'Any conclusion without test, data, or field evidence must remain pending.') }),
    ] },
    { code: 'D5', title: LABELS[locale]?.D5 || LABELS.zh.D5, summary: lines(issue?.sections?.D5, keepTags)[0] || (zh(locale) ? '每个真因至少对应一条永久措施。' : 'Each root cause needs at least one permanent action.'), blocks: [
      block('table', zh(locale) ? '原因-措施映射表' : 'Cause-to-Action Mapping', { columns: zh(locale) ? ['对应原因', '永久措施', '责任人', '状态'] : ['Related Cause', 'Permanent Action', 'Owner', 'Status'], rows: d5Rows.map((row, index) => zh(locale) ? { 对应原因: d4Rows[index]?.根因描述 || d4Rows[0]?.根因描述 || '【待补充】', 永久措施: row.措施描述, 责任人: row.责任人, 状态: row.状态 } : { 'Related Cause': d4Rows[index]?.['Root Cause'] || d4Rows[0]?.['Root Cause'] || '[Pending]', 'Permanent Action': row.Action, Owner: row.Owner, Status: row.Status }) }),
      block('table', zh(locale) ? '备选方案比较表' : 'Alternative Solution Comparison', { columns: zh(locale) ? ['方案', '优点', '风险/副作用', '推荐结论'] : ['Option', 'Pros', 'Risk / Side Effect', 'Recommendation'], rows: zh(locale) ? [{ 方案: '防错/联锁/参数锁定', 优点: '硬措施，稳定性高', '风险/副作用': '可能涉及改造周期和成本', 推荐结论: '优先推荐' }, { 方案: '检具/检验标准强化', 优点: '可快速提升检出能力', '风险/副作用': '偏逃逸控制，不能替代根因消除', 推荐结论: '配套使用' }, { 方案: '培训/提醒', 优点: '导入快', '风险/副作用': '不能作为主要永久措施', 推荐结论: '仅作辅助' }] : [{ Option: 'Poka-yoke / interlock / parameter lock', Pros: 'Hard control and high stability', 'Risk / Side Effect': 'May require investment and time', Recommendation: 'Preferred' }, { Option: 'Gauge / inspection reinforcement', Pros: 'Quickly improves detection', 'Risk / Side Effect': 'Cannot replace cause elimination', Recommendation: 'Use in combination' }, { Option: 'Training / reminder', Pros: 'Fast to deploy', 'Risk / Side Effect': 'Cannot be the main permanent action', Recommendation: 'Auxiliary only' }] }),
      block('table', zh(locale) ? '永久措施清单' : 'Permanent Action List', { columns: Object.keys(d5Rows[0] || {}), rows: d5Rows }),
      block('text', zh(locale) ? '验证方式与验收标准' : 'Validation and Acceptance Criteria', { content: stripTags(issue?.sections?.D5, keepTags) || (zh(locale) ? '请补充试产/小批量验证、样本量、周期、验收标准和副作用监控逻辑。' : 'Add pilot validation, sample size, period, acceptance criteria, and side-effect monitoring.') }),
    ] },
    { code: 'D6', title: LABELS[locale]?.D6 || LABELS.zh.D6, summary: lines(issue?.sections?.D6, keepTags)[0] || (zh(locale) ? '必须体现实施证据和改善前后对比数据。' : 'Show implementation evidence and before-versus-after data.'), blocks: [
      block('table', zh(locale) ? '实施动作表' : 'Implementation Action Table', { columns: zh(locale) ? ['编号', '实施动作', '责任人', '计划完成日期', '实际完成日期', '状态', '实施证据'] : ['No', 'Implementation Action', 'Owner', 'Planned', 'Actual', 'Status', 'Evidence'], rows: d5Rows.map((row) => zh(locale) ? { 编号: row.编号, 实施动作: row.措施描述, 责任人: row.责任人, 计划完成日期: row.计划完成日期, 实际完成日期: row.实际完成日期, 状态: row.状态, 实施证据: '【待补充】变更记录 / 照片 / 培训签到 / 工装点检' } : { No: row.No, 'Implementation Action': row.Action, Owner: row.Owner, Planned: row.Planned, Actual: row.Actual, Status: row.Status, Evidence: '[Pending] change record / photos / training log / tooling check' }) }),
      block('table', zh(locale) ? '验证结果表' : 'Validation Result Table', { columns: zh(locale) ? ['验证对象', '样本量', '验证周期', '改善前数据', '改善后数据', '结论'] : ['Validation Object', 'Sample Size', 'Validation Period', 'Before', 'After', 'Conclusion'], rows: zh(locale) ? [{ 验证对象: fallback(basic.productName || issue?.title, locale, '【待补充】', '[Pending]'), 样本量: fallback(basic.sampleSize, locale, '【待补充】', '[Pending]'), 验证周期: fallback(basic.validationWindow, locale, '【待补充】', '[Pending]'), 改善前数据: fallback(basic.actualDesc, locale, '【待补充】', '[Pending]'), 改善后数据: fallback(issue?.sections?.D6, locale, '【待验证】改善后数据待补充', '[Pending verification] post-action data'), 结论: /【待|待验证|\[Pending/i.test(clean(issue?.sections?.D6)) ? '阶段性确认，不可结案' : '需结合观察期继续确认' }] : [{ 'Validation Object': fallback(basic.productName || issue?.title, locale, '【待补充】', '[Pending]'), 'Sample Size': fallback(basic.sampleSize, locale, '【待补充】', '[Pending]'), 'Validation Period': fallback(basic.validationWindow, locale, '【待补充】', '[Pending]'), Before: fallback(basic.actualDesc, locale, '【待补充】', '[Pending]'), After: fallback(issue?.sections?.D6, locale, '【待验证】改善后数据待补充', '[Pending verification] post-action data'), Conclusion: /【待|待验证|\[Pending/i.test(clean(issue?.sections?.D6)) ? 'Stage confirmation only, not closable' : 'Continue observation before closure' }] }),
      block('table', zh(locale) ? '量产确认 / D3撤销 / 新风险' : 'Mass Production / D3 Withdrawal / New Risk', { columns: zh(locale) ? ['检查项', '说明'] : ['Check Item', 'Details'], rows: zh(locale) ? [{ 检查项: '量产/市场确认条件', 说明: fallback(issue?.sections?.D6, locale, '【待验证】需补充连续批次、趋势和客户反馈', '[Pending verification] add trends and customer feedback') }, { 检查项: 'D3措施是否可撤销', 说明: '仅在验证数据稳定、客户风险关闭且Clean Point明确后方可撤销。' }, { 检查项: '副作用或新风险', 说明: '需同步评估节拍、成本、误判、返工和新增失效模式。' }] : [{ 'Check Item': 'Mass Production / Field Readiness', Details: fallback(issue?.sections?.D6, locale, '【待验证】需补充连续批次、趋势和客户反馈', '[Pending verification] add trends and customer feedback') }, { 'Check Item': 'Can D3 be withdrawn?', Details: 'Withdraw D3 only after stable validation, closed customer risk, and a defined clean point.' }, { 'Check Item': 'Side Effect / New Risk', Details: 'Review takt, cost, false rejection, rework, and new failure modes.' }] }),
    ] },
    { code: 'D7', title: LABELS[locale]?.D7 || LABELS.zh.D7, summary: lines(issue?.sections?.D7, keepTags)[0] || (zh(locale) ? '必须体现系统文件更新、防错和横向展开。' : 'Show system updates, poka-yoke, and read-across.'), blocks: [
      block('table', zh(locale) ? '文件更新清单' : 'Document Update List', { columns: zh(locale) ? ['文件名称', '更新内容', '版本/修订状态', '责任人', '状态'] : ['Document', 'Update', 'Revision', 'Owner', 'Status'], rows: zh(locale) ? [{ 文件名称: 'PFMEA', 更新内容: '补充失效模式、原因、后果与控制', '版本/修订状态': '【待补充】', 责任人: owner, 状态: '待更新' }, { 文件名称: 'Control Plan', 更新内容: '增加关键控制点、抽检频次与反应计划', '版本/修订状态': '【待补充】', 责任人: owner, 状态: '待更新' }, { 文件名称: 'SOP / WI', 更新内容: '更新作业、点检、放行和异常响应要求', '版本/修订状态': '【待补充】', 责任人: owner, 状态: '待更新' }] : [{ Document: 'PFMEA', Update: 'Update failure mode, cause, effect, and controls', Revision: '[Pending]', Owner: owner, Status: 'Pending' }, { Document: 'Control Plan', Update: 'Add key controls, sampling frequency, and reaction plan', Revision: '[Pending]', Owner: owner, Status: 'Pending' }, { Document: 'SOP / WI', Update: 'Revise operation, check, release, and abnormal response', Revision: '[Pending]', Owner: owner, Status: 'Pending' }] }),
      block('table', zh(locale) ? '横向展开表' : 'Read-across Table', { columns: zh(locale) ? ['对象', '原因', '行动', '状态'] : ['Object', 'Reason', 'Action', 'Status'], rows: zh(locale) ? [{ 对象: '相似产品 / 零件', 原因: '存在相同结构、工艺或控制逻辑', 行动: '按同一清单开展筛查和文件更新', 状态: '待展开' }, { 对象: '相似产线 / 工厂 / 供应商', 原因: '存在同类失效模式传播风险', 行动: '执行read-across并回收结果', 状态: '待展开' }] : [{ Object: 'Similar products / parts', Reason: 'Same structure, process, or control logic', Action: 'Apply the same screening and document-update package', Status: 'Pending' }, { Object: 'Similar lines / plants / suppliers', Reason: 'Same failure mode may propagate', Action: 'Run read-across and collect closure feedback', Status: 'Pending' }] }),
      block('text', zh(locale) ? '防错/联锁/报警与知识沉淀' : 'Poka-yoke / Interlock / Alert and Knowledge Retention', { content: stripTags(issue?.sections?.D7, keepTags) || (zh(locale) ? '建议同步固化防错、联锁、报警、质量警报、经验教训分享和长期监控标准。' : 'Add poka-yoke, interlock, alerts, quality alerts, lessons learned, and long-term monitoring criteria.') }),
    ] },
    { code: 'D8', title: LABELS[locale]?.D8 || LABELS.zh.D8, summary: lines(issue?.sections?.D8, keepTags)[0] || (zh(locale) ? '无观察期结果和长期数据，不得正式结案。' : 'No formal closure without observation results and sustained evidence.'), blocks: [
      block('table', zh(locale) ? '结案检查表' : 'Closure Checklist', { columns: zh(locale) ? ['检查项', '状态', '证据', '责任人'] : ['Check Item', 'Status', 'Evidence', 'Owner'], rows: zh(locale) ? [{ 检查项: 'D3客户风险关闭', 状态: riskControlled(issue, locale), 证据: 'Clean Point / 筛查记录 / 客户确认', 责任人: owner }, { 检查项: 'D4-D6验证闭环', 状态: closable(issue, locale), 证据: '验证记录 / 量产数据 / 趋势图', 责任人: owner }, { 检查项: 'D7系统固化完成', 状态: '待确认', 证据: 'PFMEA / Control Plan / SOP 更新记录', 责任人: owner }] : [{ 'Check Item': 'D3 customer risk closed', Status: riskControlled(issue, locale), Evidence: 'Clean point / screening record / customer confirmation', Owner: owner }, { 'Check Item': 'D4-D6 verification closed', Status: closable(issue, locale), Evidence: 'Validation record / production data / trend chart', Owner: owner }, { 'Check Item': 'D7 system prevention completed', Status: 'Pending', Evidence: 'PFMEA / Control Plan / SOP revision record', Owner: owner }] }),
      block('text', zh(locale) ? '观察期 / 冷却期结果' : 'Observation / Cooling Period Result', { content: stripTags(issue?.sections?.D8, keepTags) || pending(locale, '请补充观察期、复发情况、客户反馈及签核结论', 'add observation period, recurrence, customer feedback, and sign-off') }),
      block('list', 'Lessons Learned', { items: zh(locale) ? ['技术层面：将问题判定标准前移到关键控制点。', '流程层面：把遏制、验证、撤销条件写入反应计划。', '管理层面：建立跨部门周节点评审和升级机制。'] : ['Technical: move judgement criteria upstream to key control points.', 'Process: write containment, validation, and withdrawal rules into the reaction plan.', 'Management: enforce weekly cross-functional reviews and escalation rhythm.'] }),
      block('table', zh(locale) ? '团队认可与最终签核' : 'Recognition and Final Sign-off', { columns: zh(locale) ? ['项目', '内容'] : ['Item', 'Details'], rows: zh(locale) ? [{ 项目: '团队认可/表彰建议', 内容: '建议按跨部门贡献对团队进行认可，并沉淀标准案例。' }, { 项目: '最终签核结论', 内容: closable(issue, locale) }] : [{ Item: 'Recognition', Details: 'Recognize cross-functional contribution and convert the case into a standard reference.' }, { Item: 'Final Sign-off', Details: closable(issue, locale) }] }),
    ] },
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
      !clean(basic.customer) && (zh(locale) ? '客户名称 / 项目 / 车型' : 'Customer / project / vehicle'),
      !clean(basic.productName) && (zh(locale) ? '产品名称' : 'Product name'),
      !clean(basic.partNo) && (zh(locale) ? '零件号 / 图号' : 'Part number / drawing'),
      !clean(basic.foundDate) && (zh(locale) ? '发现时间' : 'Found date'),
      !clean(basic.foundLocation) && (zh(locale) ? '发现地点' : 'Found location'),
      !clean(basic.standardDesc) && (zh(locale) ? '标准要求' : 'Standard requirement'),
      !clean(basic.actualDesc) && (zh(locale) ? '实际异常' : 'Actual abnormal result'),
      !clean(basic.containmentDesc) && (zh(locale) ? '已知临时措施' : 'Known interim containment'),
      !clean(basic.clueDesc) && (zh(locale) ? '已知异常线索 / 怀疑原因' : 'Known abnormal clue / suspected cause'),
      !clean(issue?.sections?.D6) && (zh(locale) ? '改善后验证数据' : 'Post-action validation evidence'),
    ].filter(Boolean),
  };
}

export function serializeStructuredSection(section) {
  if (!section) return '';
  const out = [];
  const summary = clean(section.summary);
  if (summary) out.push(summary);
  (section.blocks || []).forEach((block0) => {
    if (block0.type === 'table') {
      (block0.rows || []).forEach((row) => {
        const line = (block0.columns || [])
          .map((col) => `${col}: ${clean(row?.[col])}`)
          .filter((item) => item && !item.endsWith(': '))
          .join(' | ');
        if (line) out.push(`${block0.title}: ${line}`);
      });
      return;
    }
    if (block0.type === 'list') {
      (block0.items || []).map((item) => clean(item)).filter(Boolean).forEach((item) => out.push(item));
      return;
    }
    const content = clean(block0.content);
    if (content) out.push(content);
  });
  return out.join('\n').trim();
}

function esc(value) {
  return String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function styles() {
  return `body{font-family:"Microsoft YaHei","PingFang SC","Segoe UI",sans-serif;margin:0;padding:28px;color:#1f2328;background:#fff}.report-shell{display:grid;gap:18px}.report-header{border:1px solid #d8dce3;border-top:4px solid #be6a2c;border-radius:18px;padding:20px 22px;background:linear-gradient(180deg,#fffdfa 0%,#f8f4ee 100%)}.report-header h1{margin:0 0 16px;font-size:28px;line-height:1.2}.meta-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.meta-item{border:1px solid #d8dce3;border-radius:12px;padding:10px 12px;background:#fff}.meta-item span{display:block;color:#667085;font-size:12px;letter-spacing:.06em;text-transform:uppercase;margin-bottom:4px}.section-card{border:1px solid #d8dce3;border-radius:18px;padding:18px 20px;background:#fff;page-break-inside:avoid}.section-card h2{margin:0;font-size:22px}.section-summary{margin:10px 0 0;color:#475467;line-height:1.7}.report-block{margin-top:14px;border:1px solid #e2e8f0;border-radius:14px;padding:14px 16px;background:#fcfcfd;page-break-inside:avoid}.report-block-head{padding-bottom:8px;border-bottom:1px solid #eaecf0;margin-bottom:10px}.report-block-head h4{margin:0;font-size:15px;color:#101828}.report-paragraph{margin:0;color:#344054;line-height:1.75;white-space:pre-wrap}.report-list{margin:0;padding-left:18px;color:#344054;line-height:1.7}.report-list li+li{margin-top:6px}.report-table-shell{overflow-x:auto}.report-table{width:100%;border-collapse:collapse;font-size:13px;table-layout:fixed}.report-table th,.report-table td{border:1px solid #d8dce3;padding:9px 10px;text-align:left;vertical-align:top;word-break:break-word}.report-table th{background:#ede5d8;color:#1f2328;font-weight:700}.report-table tbody tr:nth-child(even) td{background:#fafafa}@page{size:A4;margin:14mm 10mm}`;
}

function renderBlock(block0) {
  if (block0.type === 'table') {
    return `<section class="report-block"><div class="report-block-head"><h4>${esc(block0.title)}</h4></div><div class="report-table-shell"><table class="report-table"><thead><tr>${(block0.columns || []).map((col) => `<th>${esc(col)}</th>`).join('')}</tr></thead><tbody>${(block0.rows || []).map((row) => `<tr>${(block0.columns || []).map((col) => `<td>${esc(row[col] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
  }
  if (block0.type === 'list') return `<section class="report-block"><div class="report-block-head"><h4>${esc(block0.title)}</h4></div><ul class="report-list">${(block0.items || []).map((item) => `<li>${esc(item)}</li>`).join('')}</ul></section>`;
  return `<section class="report-block"><div class="report-block-head"><h4>${esc(block0.title)}</h4></div><p class="report-paragraph">${esc(block0.content || '')}</p></section>`;
}

export function buildReportHtml(issue, locale = 'zh', options = {}) {
  const { documentMode = true } = options;
  const report = buildStructuredReport(issue, locale, options);
  const body = `<div class="report-shell"><header class="report-header"><h1>${esc(report.title)}</h1><div class="meta-grid">${report.meta.map(([label, value]) => `<div class="meta-item"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('')}</div></header>${report.sections.map((section) => `<section class="section-card"><h2>${section.code} ${esc(section.title)}</h2><p class="section-summary">${esc(section.summary || '')}</p>${section.blocks.map(renderBlock).join('')}</section>`).join('')}${report.missingInformation.length ? `<section class="section-card"><h2>${zh(locale) ? '缺失信息清单' : 'Missing Information'}</h2><section class="report-block"><ul class="report-list">${report.missingInformation.map((item) => `<li>${esc(item)}</li>`).join('')}</ul></section></section>` : ''}</div>`;
  return documentMode ? `<!DOCTYPE html><html lang="${locale}"><head><meta charset="utf-8" /><title>${esc(report.title)}</title><style>${styles()}</style></head><body>${body}</body></html>` : `<style>${styles()}</style>${body}`;
}

export function buildExportText(issue, locale = 'zh', options = {}) {
  const report = buildStructuredReport(issue, locale, options);
  const out = [report.title, ''];
  report.meta.forEach(([label, value]) => out.push(`${label}: ${value}`));
  out.push('');
  report.sections.forEach((section) => {
    out.push(`${section.code} ${section.title}`, section.summary || '', '');
    section.blocks.forEach((block0) => {
      out.push(block0.title);
      if (block0.type === 'table') {
        out.push((block0.columns || []).join(' | '));
        (block0.rows || []).forEach((row) => out.push((block0.columns || []).map((col) => row[col] ?? '').join(' | ')));
      } else if (block0.type === 'list') {
        (block0.items || []).forEach((item) => out.push(`- ${item}`));
      } else {
        out.push(block0.content || '');
      }
      out.push('');
    });
  });
  if (report.missingInformation.length) {
    out.push(zh(locale) ? '缺失信息清单' : 'Missing Information');
    report.missingInformation.forEach((item) => out.push(`- ${item}`));
  }
  return out.join('\n').trim();
}

export const REPORT_SECTION_CODES = LABELS;
