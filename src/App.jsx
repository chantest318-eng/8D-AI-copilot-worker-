import React, { startTransition, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { authApi, billingApi, buildSectionPreview, createIssueRecord, problemApi, reportApi, setActiveActor, validateIssueRecord } from './api/aiClient';
import { useRef } from 'react';
import { COMMON_TEXT, DASHBOARD_CONTENT, EDITOR_CONTENT, GUIDED_CONTENT, HELP_CONTENT, NEW_ISSUE_CONTENT, PRICING_CONTENT, PRICING_FEATURES, RECORDS_CONTENT, STATUS_CONTENT, SUBSCRIPTION_CONTENT } from './content/pages';
import StructuredReportView, { ReportSummaryCard } from './reporting/StructuredReportView.jsx';
import { buildStructuredReport, serializeStructuredSection } from './reporting/structuredReport.js';
import { exportReportFile } from './reporting/reportExport.js';

const S = [
  ['D1', '团队组建', 'Team Setup'],
  ['D2', '问题描述', 'Problem Description'],
  ['D3', '临时围堵', 'Interim Containment'],
  ['D4', '根因分析', 'Root Cause'],
  ['D5', '永久纠正措施', 'Permanent Corrective Action'],
  ['D6', '效果验证', 'Validation'],
  ['D7', '防止再发', 'Prevent Recurrence'],
  ['D8', '团队结案', 'Team Closure'],
];

const P = {
  free: { name: 'free', fl: 3, gl: 1, exp: ['pdf'] },
  pro: { name: 'pro', fl: 10, gl: 3, exp: ['pdf', 'md', 'docx', 'ppt'] },
  enterprise: { name: 'enterprise', fl: Infinity, gl: Infinity, exp: ['pdf', 'md', 'docx', 'ppt'] },
};

const TM = [
  ['mfg', '制造业通用模板', 'Manufacturing General'],
  ['auto', '汽车零部件模板', 'Automotive Supplier'],
  ['elec', '电子装配模板', 'Electronics Assembly'],
  ['cust', '客诉处理模板', 'Customer Complaint'],
];

const RK = [
  ['normal', '一般', 'Normal'],
  ['major', '重大', 'Major'],
  ['safety', '安全', 'Safety'],
  ['line_stop', '停线', 'Line Stop'],
  ['customer_escalation', '客户升级', 'Customer Escalation'],
];

const E = {
  naturalInput: '',
  title: '',
  productName: '',
  partNo: '',
  customer: '',
  foundDate: '',
  foundLocation: '',
  issueDesc: '',
  standardDesc: '',
  actualDesc: '',
  lotScope: '',
  riskLevel: 'normal',
  containmentDesc: '',
  clueDesc: '',
  actionDesc: '',
  templateGroup: 'mfg',
};

const dbg = () => typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname);
const getUsagePeriod = () => new Date().toISOString().slice(0, 7);
const pick = (arr, value, locale) => {
  const hit = arr.find((item) => item[0] === value);
  return hit ? (locale === 'zh' ? hit[1] : hit[2]) : (value || '--');
};
const sectionTitle = (code, locale) => pick(S, code, locale);
const cloneDraft = (value = {}) => ({ ...E, ...(value || {}) });
const createUsageState = () => ({
  free: { full: 0, guided: 0 },
  pro: { period: getUsagePeriod(), full: 0, guided: 0 },
  enterprise: { period: getUsagePeriod(), full: 0, guided: 0 },
});
const normalizeUsageState = (value, period = getUsagePeriod()) => {
  const safe = value && typeof value === 'object' ? value : {};
  const legacyFull = Number(safe.full || 0);
  const legacyGuided = Number(safe.guided || 0);
  const free = safe.free && typeof safe.free === 'object'
    ? { full: Number(safe.free.full || 0), guided: Number(safe.free.guided || 0) }
    : { full: legacyFull, guided: legacyGuided };
  const normalizePaid = (bucket) => {
    const current = bucket && typeof bucket === 'object' ? bucket : {};
    return current.period === period
      ? { period, full: Number(current.full || 0), guided: Number(current.guided || 0) }
      : { period, full: 0, guided: 0 };
  };
  return {
    free,
    pro: normalizePaid(safe.pro),
    enterprise: normalizePaid(safe.enterprise),
  };
};
const normalizeEmailKey = (value) => String(value || '').trim().toLowerCase();
const planLabel = (plan, locale) => ({
  free: locale === 'zh' ? '普通版' : 'Free',
  pro: locale === 'zh' ? '专业版' : 'Pro',
  enterprise: locale === 'zh' ? '企业版' : 'Enterprise',
}[plan] || (locale === 'zh' ? '普通版' : 'Free'));
const planResetLabel = (plan, locale) => {
  if (plan === 'enterprise') return locale === 'zh' ? '企业版支持团队级能力与咨询服务' : 'Enterprise supports team-scale capability and consultation';
  if (plan === 'pro') return locale === 'zh' ? '专业版配额按月刷新' : 'Pro quota resets monthly';
  return locale === 'zh' ? '普通版适合首次体验与基础验证' : 'Free is best for first-time evaluation';
};
const useStore = (key, fallback) => {
  const [value, setValue] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }, [key, value]);
  return [value, setValue];
};
const fmt = (value, locale) => new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const miss = (fields, labels) => [['title', labels.title], ['foundDate', labels.date], ['foundLocation', labels.location], ['issueDesc', labels.issue]].filter(([key]) => !String(fields[key] || '').trim()).map(([, label]) => label);
const mergeGuidedAnswers = (guide, rewrites) => {
  const keys = new Set([...Object.keys(guide || {}), ...Object.keys(rewrites || {})]);
  const result = {};
  keys.forEach((key) => {
    const rewritten = String(rewrites?.[key] || '').trim();
    const manual = String(guide?.[key] || '').trim();
    if (rewritten || manual) result[key] = rewritten || manual;
  });
  return result;
};
const hasSignal = (value, patterns = []) => {
  const text = String(value || '').trim();
  if (!text) return false;
  if (!patterns.length) return text.length > 0;
  return patterns.some((pattern) => pattern.test(text));
};
const buildGuideReview = ({ stepKey, answer, basic, locale }) => {
  const zh = locale === 'zh';
  const text = String(answer || '').trim();
  const checks = [];
  const add = (ok, titleZh, titleEn, detailZh, detailEn, sev = 'warning') => {
    checks.push({ ok, sev: ok ? 'success' : sev, t: zh ? titleZh : titleEn, d: zh ? detailZh : detailEn });
  };
  switch (stepKey) {
    case 's0':
      add(text.length >= 18, '团队职责已初步明确', 'Roles are partially defined', '建议写清牵头人、参与部门和协同方式。', 'Clarify the owner, participating functions, and collaboration rhythm.', 'blocker');
      add(hasSignal(text, [/(质量|工艺|生产|设备|供应链|客户|quality|process|production|equipment|supply|customer)/i]), '已覆盖关键职能', 'Key functions are covered', '建议至少覆盖质量、工艺、生产、设备及客户接口。', 'Cover quality, process, production, equipment, and customer interface.', 'warning');
      add(hasSignal(text, [/(完成|日期|时点|每周|每日|before|deadline|weekly|daily|date)/i]), '已包含时间或节奏', 'Timing or cadence is defined', '建议补充完成时点和例会节奏。', 'Add milestone timing and review cadence.', 'info');
      break;
    case 's1':
      add(Boolean((basic.issueDesc || text).trim()), '问题现象已描述', 'Symptom is described', '补充问题现象，避免只写标题。', 'Add the symptom instead of only a short title.', 'blocker');
      add(Boolean((basic.standardDesc || text).trim()), '标准要求已覆盖', 'Standard is covered', '建议写清标准要求或合格判定条件。', 'State the standard or pass criteria.', 'warning');
      add(Boolean((basic.actualDesc || text).trim()), '实际结果已覆盖', 'Actual result is covered', '建议写清测量结果、偏差或不良表现。', 'State the actual result, deviation, or defect expression.', 'warning');
      add(Boolean((basic.foundLocation || basic.lotScope || text).trim()), '地点或范围已覆盖', 'Location or scope is covered', '建议补充发现地点和影响批次。', 'Add the found location and affected lot scope.', 'info');
      break;
    case 's2':
      add(hasSignal(text || basic.containmentDesc, [/(隔离|筛选|暂停|停发|围堵|isolate|screen|stop|contain)/i]), '临时围堵动作已覆盖', 'Containment action is covered', '建议写清隔离、停发、筛选等动作。', 'Describe isolate, stop-ship, or screening actions.', 'blocker');
      add(hasSignal(text || basic.lotScope, [/(库存|在制|客户|批次|stock|wip|customer|lot)/i]), '围堵范围已覆盖', 'Containment coverage is covered', '建议明确库存、在制、待发货和客户现场范围。', 'Clarify stock, WIP, outbound, and customer-site coverage.', 'warning');
      add(hasSignal(text, [/(完成|责任|负责人|时间|owner|due|date|completed)/i]), '责任人与时间已体现', 'Owner and timing are visible', '建议补充执行人和完成时间。', 'Add the owner and completion timing.', 'info');
      break;
    case 's3':
      add(hasSignal(text || basic.clueDesc, [/(原因|参数|工装|夹具|root|parameter|fixture|tool)/i]), '已涉及发生原因', 'Occurrence cause is present', '建议补充导致问题发生的工艺或设备原因。', 'Add the process or equipment cause of occurrence.', 'blocker');
      add(hasSignal(text, [/(流出|漏检|检验|控制|escape|inspection|control)/i]), '已涉及流出原因', 'Escape cause is present', '建议说明为什么现有控制没有拦截。', 'Explain why current controls failed to stop escape.', 'warning');
      add(hasSignal(text, [/(数据|验证|试验|5why|5 why|evidence|data|test)/i]), '已体现分析证据', 'Supporting evidence is present', '建议加入5 Why、试验或数据证据。', 'Add 5 Why, trials, or data-based evidence.', 'info');
      break;
    case 's4':
      add(hasSignal(text || basic.actionDesc, [/(措施|调整|增加|更新|action|update|lock|add)/i]), '永久措施已提出', 'Permanent action is proposed', '建议至少给出一条针对发生原因的永久措施。', 'Propose at least one action for the occurrence cause.', 'blocker');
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
  return { checks, suggestions: checks.filter((item) => !item.ok).map((item) => item.d) };
};

const normalizeGuideBriefData = (value, locale = 'zh') => {
  const zh = locale === 'zh';
  return {
    summary: String(value?.summary || (zh ? '当前步骤将根据问题类型自动生成主要工作及原则。' : 'The main work and principles will be generated for this step.')).trim(),
    workItems: Array.isArray(value?.workItems) ? value.workItems : (Array.isArray(value?.work_items) ? value.work_items : []),
    principles: Array.isArray(value?.principles) ? value.principles : [],
    deliverables: Array.isArray(value?.deliverables) ? value.deliverables : [],
  };
};

const normalizeGuideAnalysisData = (value, locale = 'zh') => {
  const fallback = { goodPoints: [], improvePoints: [], missingItems: [], measures: [] };
  if (!value || typeof value !== 'object') return fallback;
  return {
    conclusion: String(value.conclusion || value['审核结论']?.说明 || '').trim(),
    canProceed: value.canProceed ?? value['审核结论']?.['是否可进入D2'] ?? '',
    goodPoints: (Array.isArray(value.goodPoints) ? value.goodPoints : (Array.isArray(value.good_points) ? value.good_points : [])).map((item) => String(item || '').trim()).filter(Boolean),
    improvePoints: (Array.isArray(value.improvePoints) ? value.improvePoints : (Array.isArray(value.improve_points) ? value.improve_points : [])).map((item) => String(item || '').trim()).filter(Boolean),
    missingItems: (Array.isArray(value.missingItems) ? value.missingItems : (Array.isArray(value.missing_items) ? value.missing_items : [])).map((item) => String(item || '').trim()).filter(Boolean),
    measures: (Array.isArray(value.measures) ? value.measures : []).map((item) => String(item || '').trim()).filter(Boolean),
  };
};

const buildD1SectionOverrideFromAi = (data, locale = 'zh') => {
  const zh = locale === 'zh';
  if (!data || typeof data !== 'object') return null;
  const ownership = data['问题归属判断'] || {};
  const communication = data['沟通机制'] || {};
  const teamTable = Array.isArray(data['D1团队表']) ? data['D1团队表'] : [];
  const teamRows = teamTable.map((row) => zh ? {
    角色: String(row['角色'] || '待补充/待确认').trim(),
    部门岗位: String(row['部门岗位'] || '待补充/待确认').trim(),
    姓名: String(row['姓名'] || '待补充/待确认').trim(),
    联系方式: String(row['联系方式'] || '待补充/待确认').trim(),
    必要性: String(row['必要性'] || '待补充/待确认').trim(),
    职责: String(row['职责'] || '待补充/待确认').trim(),
    RACI: String(row['RACI'] || '待补充/待确认').trim(),
    备注: String(row['备注'] || '').trim(),
  } : {
    Role: String(row['角色'] || 'Pending').trim(),
    DepartmentRole: String(row['部门岗位'] || 'Pending').trim(),
    Name: String(row['姓名'] || 'Pending').trim(),
    Contact: String(row['联系方式'] || 'Pending').trim(),
    Necessity: String(row['必要性'] || 'Pending').trim(),
    Responsibility: String(row['职责'] || 'Pending').trim(),
    RACI: String(row['RACI'] || 'Pending').trim(),
    Notes: String(row['备注'] || '').trim(),
  });

  return {
    code: 'D1',
    title: zh ? '团队建立' : 'Team Establishment',
    summary: String(data['团队建立说明'] || '').trim() || (zh ? '待补充/待确认' : 'Pending'),
    blocks: [
      {
        type: 'table',
        title: zh ? '问题归属判断' : 'Ownership Judgement',
        columns: zh ? ['项目', '内容'] : ['Item', 'Content'],
        rows: zh ? [
          { 项目: '类型', 内容: String(ownership['类型'] || '待补充/待确认').trim() },
          { 项目: '牵头部门', 内容: String(ownership['牵头部门'] || '待补充/待确认').trim() },
          { 项目: '参与部门', 内容: Array.isArray(ownership['参与部门']) ? ownership['参与部门'].join('、') : String(ownership['参与部门'] || '待补充/待确认').trim() },
          { 项目: '依据', 内容: String(ownership['依据'] || '待补充/待确认').trim() },
        ] : [
          { Item: 'Type', Content: String(ownership['类型'] || 'Pending').trim() },
          { Item: 'Lead Function', Content: String(ownership['牵头部门'] || 'Pending').trim() },
          { Item: 'Participating Functions', Content: Array.isArray(ownership['参与部门']) ? ownership['参与部门'].join(', ') : String(ownership['参与部门'] || 'Pending').trim() },
          { Item: 'Basis', Content: String(ownership['依据'] || 'Pending').trim() },
        ],
      },
      { type: 'text', title: zh ? '团队建立说明' : 'Team Setup Note', content: String(data['团队建立说明'] || '').trim() || (zh ? '待补充/待确认' : 'Pending') },
      { type: 'table', title: zh ? 'D1团队表' : 'D1 Team Table', columns: Object.keys(teamRows[0] || (zh ? { 角色: '', 部门岗位: '', 姓名: '', 联系方式: '', 必要性: '', 职责: '', RACI: '', 备注: '' } : { Role: '', DepartmentRole: '', Name: '', Contact: '', Necessity: '', Responsibility: '', RACI: '', Notes: '' })), rows: teamRows.length ? teamRows : [zh ? { 角色: '待补充/待确认', 部门岗位: '待补充/待确认', 姓名: '待补充/待确认', 联系方式: '待补充/待确认', 必要性: '待补充/待确认', 职责: '待补充/待确认', RACI: '待补充/待确认', 备注: '' } : { Role: 'Pending', DepartmentRole: 'Pending', Name: 'Pending', Contact: 'Pending', Necessity: 'Pending', Responsibility: 'Pending', RACI: 'Pending', Notes: '' }] },
      {
        type: 'table',
        title: zh ? '沟通机制' : 'Communication Mechanism',
        columns: zh ? ['项目', '内容'] : ['Item', 'Content'],
        rows: zh ? [
          { 项目: 'Leader', 内容: String(communication['Leader'] || '待补充/待确认').trim() },
          { 项目: 'Champion', 内容: String(communication['Champion'] || '待补充/待确认').trim() },
          { 项目: '启动会', 内容: String(communication['启动会'] || '待补充/待确认').trim() },
          { 项目: '频率', 内容: String(communication['频率'] || '待补充/待确认').trim() },
          { 项目: '升级机制', 内容: String(communication['升级机制'] || '待补充/待确认').trim() },
        ] : [
          { Item: 'Leader', Content: String(communication['Leader'] || 'Pending').trim() },
          { Item: 'Champion', Content: String(communication['Champion'] || 'Pending').trim() },
          { Item: 'Kickoff', Content: String(communication['启动会'] || 'Pending').trim() },
          { Item: 'Cadence', Content: String(communication['频率'] || 'Pending').trim() },
          { Item: 'Escalation', Content: String(communication['升级机制'] || 'Pending').trim() },
        ],
      },
      { type: 'text', title: zh ? '信息完整性说明' : 'Information Completeness', content: String(data['信息完整性说明'] || '').trim() || (zh ? '待补充/待确认' : 'Pending') },
    ],
  };
};

const Field = ({ label, wide, children }) => <label className={`field ${wide ? 'span-two' : ''}`}><span>{label}</span>{children}</label>;
const Modal = ({ open, title, onClose, className = '', children }) => open ? <div className='modal-backdrop' onClick={onClose}><div className={`modal-card ${className}`.trim()} onClick={(event) => event.stopPropagation()}><div className='section-header'><h3>{title}</h3><button className='icon-button' onClick={onClose}>x</button></div>{children}</div></div> : null;

export default function App() {
  const debug = dbg();
  const [lang, setLang] = useStore('8d-v4-lang', 'zh');
  const [theme, setTheme] = useStore('8d-v4-theme', 'light');
  const [currency, setCurrency] = useStore('8d-v4-currency', 'CNY');
  const [session, setSession] = useStore('8d-v4-session', debug ? { email: 'local@debug', plan: 'enterprise', role: 'admin' } : null);
  const [email, setEmail] = useStore('8d-v4-email', '');
  const [usageLedger, setUsageLedger] = useStore('8d-v4-usage', {});
  const [accountPlans, setAccountPlans] = useStore('8d-v4-account-plans', {});
  const [items, setItems] = useStore('8d-v4-items', []);
  const [draft0, setDraft0] = useStore('8d-v4-draft', E);
  const [view, setView] = useState('dashboard');
  const [curId, setCurId] = useState(null);
  const [step, setStep] = useState('s0');
  const [guide, setGuide] = useState({});
  const [guideRewrite, setGuideRewrite] = useState({});
  const [guidePrompts, setGuidePrompts] = useState({});
  const [guideSectionDrafts, setGuideSectionDrafts] = useState({});
  const [guideSectionOverrides, setGuideSectionOverrides] = useState({});
  const [guideInputs, setGuideInputs] = useState({});
  const [guideBriefs, setGuideBriefs] = useState({});
  const [guideReviews, setGuideReviews] = useState({});
  const [guideBriefLoading, setGuideBriefLoading] = useState({});
  const [guideAutoSaveState, setGuideAutoSaveState] = useState('idle');
  const [guideBusy, setGuideBusy] = useState(false);
  const [guideGenerateBusy, setGuideGenerateBusy] = useState(false);
  const [pending, setPending] = useState(null);
  const [gapFields, setGapFields] = useState([]);
  const [runBusyMode, setRunBusyMode] = useState('');
  const [loginOpen, setLoginOpen] = useState(false);
  const [code, setCode] = useState('');
  const [authBusy, setAuthBusy] = useState('');
  const [loginNotice, setLoginNotice] = useState('');
  const [intent, setIntent] = useState(null);
  const [toast, setToast] = useState('');
  const [upgradeWhy, setUpgradeWhy] = useState('');
  const [checkout, setCheckout] = useState('pro');
  const [cycle, setCycle] = useState('monthly');
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState('pdf');
  const [exportBusy, setExportBusy] = useState(false);
  const [keepTags, setKeepTags] = useState(true);
  const [editorSection, setEditorSection] = useState('D1');
  const [search, setSearch] = useState('');
  const [aiOverlay, setAiOverlay] = useState(null);
  const guideAutoSaveKeyRef = useRef('');
  const aiAbortRef = useRef(null);
  const t = COMMON_TEXT[lang];
  const dashboardText = DASHBOARD_CONTENT[lang];
  const newIssueText = NEW_ISSUE_CONTENT[lang];
  const guidedText = GUIDED_CONTENT[lang];
  const pricingText = PRICING_CONTENT[lang];
  const recordsText = RECORDS_CONTENT[lang];
  const helpText = HELP_CONTENT[lang];
  const subscriptionText = SUBSCRIPTION_CONTENT[lang];
  const editorText = EDITOR_CONTENT[lang];
  const statusText = STATUS_CONTENT[lang];
  const deferredSearch = useDeferredValue(search);
  const usagePeriod = getUsagePeriod();
  const sessionEmail = normalizeEmailKey(session?.email || email || (debug ? 'local@debug' : ''));
  const sessionPlan = session?.plan === 'enterprise'
    ? 'enterprise'
    : (accountPlans[sessionEmail] || session?.plan || (debug ? 'enterprise' : 'free'));
  const logged = debug || Boolean(session?.email);
  const currentPlanLabel = planLabel(sessionPlan, lang);
  const usageState = useMemo(() => normalizeUsageState(usageLedger[sessionEmail], usagePeriod), [sessionEmail, usageLedger, usagePeriod]);
  const draft = cloneDraft(draft0);
  const list = useMemo(() => {
    const source = Array.isArray(items) ? items.filter(Boolean) : [];
    if (debug) return source;
    if (!sessionEmail) return [];
    return source.filter((item) => normalizeEmailKey(item?.ownerEmail) === sessionEmail);
  }, [debug, items, sessionEmail]);
  const cur = useMemo(() => list.find((item) => item.id === curId) || null, [list, curId]);
  const recent = useMemo(() => [...list].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5), [list]);
  const guideFlow = guidedText.steps || [];
  const currentGuide = guideFlow.find((item) => item.key === step) || guideFlow[0] || null;
  const currentGuidePrompt = guidePrompts[step] || null;
  const currentGuideBrief = guideBriefs[step] || null;
  const currentGuideSection = currentGuide?.section || 'D1';
  const currentGuideIndex = guideFlow.findIndex((item) => item.key === step);
  const resolvedGuide = useMemo(() => mergeGuidedAnswers(guide, guideRewrite), [guide, guideRewrite]);
  const currentGuideReview = guideReviews[step] || null;
  const previewIssue = useMemo(() => {
    const nextIssue = createIssueRecord({
      basic: { ...draft },
      locale: lang,
      mode: 'guided',
      issueId: cur?.id,
      createdAt: cur?.createdAt,
      guidedAnswers: { ...resolvedGuide, [step]: String(guide[step] || resolvedGuide[step] || '').trim() },
      title: draft.title || draft.issueDesc?.slice(0, 40) || t.untitled,
    });
    if (step === 's0' && !String(resolvedGuide.s0 || guide.s0 || '').trim() && !guideSectionDrafts.D1 && !guideSectionOverrides.D1) {
      nextIssue.sections = { ...(nextIssue.sections || {}), D1: '' };
      nextIssue.preview = buildSectionPreview(nextIssue.sections);
    }
    return nextIssue;
  }, [cur?.createdAt, cur?.id, draft, guide, guideSectionDrafts.D1, guideSectionOverrides.D1, lang, resolvedGuide, step, t.untitled]);
  const guidedPreviewIssue = useMemo(() => mergeGuideSectionDrafts(previewIssue), [previewIssue, guideSectionDrafts, guideSectionOverrides]);
  const hasGuideSectionOverride = Boolean(guideSectionOverrides[currentGuideSection]);
  const hasGuideSectionDraft = Boolean(String(guideSectionDrafts[currentGuideSection] || '').trim());
  const hasGuideAnswer = Boolean(String(resolvedGuide[step] || guide[step] || '').trim());
  const shouldHoldEmptyGuidePreview = step === 's0' && !hasGuideSectionOverride && !hasGuideSectionDraft && !hasGuideAnswer;
  const previewText = shouldHoldEmptyGuidePreview ? '' : (guideSectionDrafts[currentGuideSection] ?? serializeStructuredSection(buildStructuredReport(guidedPreviewIssue, lang, { keepTags }).sections.find((section) => section.code === currentGuideSection)) ?? previewIssue.sections?.[currentGuideSection] ?? cur?.sections?.[currentGuideSection] ?? '');
  const currentGuideInput = guideInputs[step] || '';
  const guideStrengths = currentGuideReview?.goodPoints || [];
  const guideNeedsWork = currentGuideReview?.improvePoints || [];
  const guideMissing = currentGuideReview?.missingItems || [];
  const guideMeasures = currentGuideReview?.measures || [];
  const guideConclusion = currentGuideReview?.conclusion || '';
  const currentStepUi = guidedText.stepConfigs?.[step] || null;
  const fixedGuidance = currentStepUi?.guidance || null;
  const inputPanelTitle = currentStepUi?.inputTitle || (step === 's0' ? (guidedText.d1InputTitle || guidedText.inputTitle) : guidedText.inputTitle);
  const inputPanelHelper = currentStepUi?.inputHelper || (step === 's0' ? (guidedText.d1InputHelper || guidedText.inputHelper) : guidedText.inputHelper);
  const inputPanelPlaceholder = currentStepUi?.inputPlaceholder || (step === 's0' ? (guidedText.d1InputPlaceholder || guidedText.inputPlaceholder) : guidedText.inputPlaceholder);
  const displayGuideBrief = useMemo(() => normalizeGuideBriefData(currentGuideBrief || {
    summary: currentGuidePrompt?.task || currentGuide?.description || guidedText.stepHelper,
    workItems: currentGuide?.questions || [],
    principles: currentGuidePrompt?.instructions ? [currentGuidePrompt.instructions] : [],
    deliverables: currentGuide?.draftHint ? [currentGuide.draftHint] : [],
  }, lang), [currentGuide, currentGuideBrief, currentGuidePrompt, guidedText.stepHelper, lang]);
  const guideAutoSaveLabel = ({
    idle: guidedText.autoSaveIdle,
    pending: guidedText.autoSavePending,
    saving: guidedText.autoSaveSaving,
    saved: guidedText.autoSaveSaved,
    error: guidedText.autoSaveError,
  }[guideAutoSaveState] || guidedText.autoSaveIdle);
  const hasGuidedDraft = Boolean(cur && (cur.status === 'guided' || Object.keys(cur.guided || {}).length));
  const rows = useMemo(() => {
    const keyword = deferredSearch.trim().toLowerCase();
    const all = [...list].sort((a, b) => b.updatedAt - a.updatedAt);
    return keyword ? all.filter((item) => [item.title, item.basic.productName, item.basic.customer].join(' ').toLowerCase().includes(keyword)) : all;
  }, [deferredSearch, list]);
  const checks = useMemo(() => (cur ? validateIssueRecord(cur, lang) : []), [cur, lang]);
  const fullGenerationLocked = Boolean(cur && (cur.status === 'full' || cur.status === 'guided'));
  const fullGenerationLockReason = cur?.status === 'guided'
    ? (lang === 'zh' ? '该问题已进入引导式解决流程，不再支持一键AI生成完整报告。请在引导页完成并更新报告。' : 'This issue is already in guided workflow. Full AI generation is no longer available.')
    : (lang === 'zh' ? '该问题已完成首次AI完整报告生成，再次点击将直接进入编辑器。' : 'This issue already has a full AI report. Opening editor directly.');
  const fullRunBusyLabel = lang === 'zh' ? 'AI 正在生成完整8D报告，请稍候...' : 'AI is generating the full 8D report...';
  const fullRunButtonLabel = fullGenerationLocked
    ? (lang === 'zh' ? '打开8D编辑器' : 'Open 8D Editor')
    : (runBusyMode === 'full' ? (lang === 'zh' ? 'AI生成中...' : 'Generating...') : t.genFull);
  const guidedEntryButtonLabel = runBusyMode === 'guided' ? (lang === 'zh' ? '正在进入引导流程...' : 'Opening guided flow...') : t.guided;
  const optimizationItems = useMemo(() => {
    if (!cur) return [];
    const report = buildStructuredReport(cur, lang, { keepTags });
    const items = [
      ...checks.map((item) => item.d),
      ...report.missingInformation.map((item) => lang === 'zh' ? `补充关键信息：${item}` : `Add critical information: ${item}`),
    ];
    return [...new Set(items.filter(Boolean))];
  }, [checks, cur, keepTags, lang]);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => {
    setCurrency((value) => {
      if (value === 'CNY' || value === 'USD') return value;
      return lang === 'zh' ? 'CNY' : 'USD';
    });
  }, [lang, setCurrency]);
  useEffect(() => {
    setActiveActor(logged ? {
      email: session?.email || '',
      plan: sessionPlan,
      role: session?.role || (sessionPlan === 'enterprise' ? 'admin' : (sessionPlan === 'pro' ? 'pro' : 'trial')),
    } : null);
  }, [logged, session?.email, session?.role, sessionPlan]);
  useEffect(() => {
    if (!debug) return;
    if (!session?.email) {
      setSession({ email: 'local@debug', plan: 'enterprise', role: 'admin' });
    }
  }, [debug, session, setSession]);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(''), 2200);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (view === 'editor') {
      setEditorSection('D1');
    }
  }, [view, cur?.id]);
  useEffect(() => {
    if (view !== 'guided') return undefined;
    let dead = false;
    (async () => {
      setGuideBusy(true);
      try {
        const response = await problemApi.getGuidedSteps({ problemId: cur?.id, locale: lang });
        if (!dead) setGuidePrompts(Object.fromEntries((response.data || []).map((item) => [item.stepCode, item.prompt])));
      } catch (error) {
        if (!dead) fail('AI load failed', error);
      } finally {
        if (!dead) setGuideBusy(false);
      }
    })();
    return () => { dead = true; };
  }, [view, cur?.id, lang]);
  useEffect(() => {
    if (view !== 'guided' || !currentGuide || fixedGuidance || guideBriefs[step] || guideBriefLoading[step]) return undefined;
    let dead = false;
    (async () => {
      setGuideBriefLoading((value) => ({ ...value, [step]: true }));
      try {
        const response = await problemApi.getGuidedStepBrief({ problemId: cur?.id, stepCode: step, basic: draft, locale: lang });
        if (!dead) {
          setGuideBriefs((value) => ({ ...value, [step]: normalizeGuideBriefData(response?.data, lang) }));
        }
      } catch (error) {
        if (!dead) fail('AI brief failed', error);
      } finally {
        if (!dead) {
          setGuideBriefLoading((value) => ({ ...value, [step]: false }));
        }
      }
    })();
    return () => { dead = true; };
  }, [cur?.id, currentGuide, draft, fixedGuidance, guideBriefLoading, guideBriefs, lang, step, view]);
  useEffect(() => {
    setGuideAutoSaveState('idle');
  }, [step, cur?.id, view]);

  const nav = (value) => startTransition(() => setView(value));
  const note = (value) => setToast(value);
  const fail = (fallback, error) => {
    const message = error?.message || fallback;
    note(lang === 'zh' ? `${fallback}: ${message}` : message);
  };
  const isAbortError = (error) => error?.name === 'AbortError' || /abort/i.test(String(error?.message || ''));
  const closeAiOverlay = () => {
    aiAbortRef.current?.abort();
  };
  const runWithAiOverlay = async (overlay, task) => {
    const controller = new AbortController();
    aiAbortRef.current = controller;
    setAiOverlay({
      title: overlay.title,
      message: overlay.message,
      note: overlay.note || (lang === 'zh' ? '请不要关闭此提示；若关闭，将中断当前 AI 操作。' : 'Please do not close this prompt. Closing it will interrupt the AI action.'),
      cancelLabel: overlay.cancelLabel || (lang === 'zh' ? '关闭并中断' : 'Close and cancel'),
    });
    try {
      return await task(controller.signal);
    } catch (error) {
      if (isAbortError(error)) {
        note(lang === 'zh' ? '已中断当前 AI 操作。' : 'The AI action was cancelled.');
        return null;
      }
      throw error;
    } finally {
      if (aiAbortRef.current === controller) {
        aiAbortRef.current = null;
      }
      setAiOverlay(null);
    }
  };
  const stat = (status) => ({ draft: lang === 'zh' ? '草稿' : 'Draft', template: t.full, full: t.full, guided: lang === 'zh' ? '引导稿' : 'Guided Draft' }[status] || t.full);
  const setDraft = (patch) => setDraft0((value) => ({ ...cloneDraft(value), ...patch }));
  const gate = (nextIntent) => {
    if (debug || logged) return true;
    setIntent(nextIntent || null);
    setLoginNotice('');
    setLoginOpen(true);
    return false;
  };
  const left = (kind) => {
    const limit = kind === 'guided' ? P[sessionPlan].gl : P[sessionPlan].fl;
    if (limit === Infinity) return lang === 'zh' ? '不限' : 'Unlimited';
    const bucket = usageState[sessionPlan] || usageState.free;
    return `${Math.max(limit - (bucket[kind] || 0), 0)}`;
  };
  const quota = (kind) => {
    if (debug) return true;
    const limit = kind === 'guided' ? P[sessionPlan].gl : P[sessionPlan].fl;
    if (limit === Infinity) return true;
    const bucket = usageState[sessionPlan] || usageState.free;
    if ((bucket[kind] || 0) >= limit) {
      setUpgradeWhy(t.limit);
      nav('pricing');
      note(t.limit);
      return false;
    }
    return true;
  };
  const useQuota = (kind) => {
    if (debug) return;
    const key = sessionEmail || normalizeEmailKey(email);
    if (!key) return;
    setUsageLedger((value) => {
      const ledger = value && typeof value === 'object' ? { ...value } : {};
      const next = normalizeUsageState(ledger[key], getUsagePeriod());
      const bucket = next[sessionPlan] || next.free;
      bucket[kind] = (bucket[kind] || 0) + 1;
      next[sessionPlan] = bucket;
      ledger[key] = next;
      return ledger;
    });
  };
  function mergeGuideSectionDrafts(item) {
    if (!item) return item;
    const draftEntries = Object.entries(guideSectionDrafts).filter(([, value]) => String(value || '').trim());
    const sections = { ...(item.sections || {}) };
    draftEntries.forEach(([code0, value]) => {
      sections[code0] = value;
    });
    const overrideEntries = Object.entries(guideSectionOverrides).filter(([, value]) => value);
    return {
      ...item,
      sections,
      sectionOverrides: overrideEntries.length ? { ...(item.sectionOverrides || {}), ...Object.fromEntries(overrideEntries) } : (item.sectionOverrides || {}),
      preview: buildSectionPreview(sections),
    };
  };
  const saveItem = (item) => {
    const ownerEmail = sessionEmail || normalizeEmailKey(email) || (debug ? 'local@debug' : '');
    const nextItem = { ...item, ownerEmail };
    setItems((value) => {
      const list0 = Array.isArray(value) ? value : [];
      return list0.some((entry) => entry.id === nextItem.id) ? list0.map((entry) => (entry.id === nextItem.id ? nextItem : entry)) : [nextItem, ...list0];
    });
    setCurId(nextItem.id);
  };
  const open = (item) => {
    setCurId(item.id);
    setDraft0(cloneDraft(item.basic || {}));
    setGuide(item.guided || {});
    setGuideRewrite({});
    setGuideSectionDrafts(item.sections || {});
    setGuideSectionOverrides(item.sectionOverrides || {});
    setGuideInputs({});
    setGuideBriefs({});
    setGuideReviews({});
    setGuideBriefLoading({});
    setGapFields([]);
    setRunBusyMode('');
    setStep('s0');
    nav('editor');
  };
  const openFreshIssue = () => {
    if (!gate({ kind: 'new' })) return;
    setCurId(null);
    setDraft0(cloneDraft());
    setGuide({});
    setGuideRewrite({});
    setGuidePrompts({});
    setGuideSectionDrafts({});
    setGuideSectionOverrides({});
    setGuideInputs({});
    setGuideBriefs({});
    setGuideReviews({});
    setGuideBriefLoading({});
    setPending(null);
    setGapFields([]);
    setRunBusyMode('');
    setStep('s0');
    nav('new-issue');
  };
  const enterGuided = (item = cur) => {
    if (item) {
      setCurId(item.id);
      setDraft0(cloneDraft(item.basic || {}));
      setGuide(item.guided || {});
      setGuideSectionDrafts(item.sections || {});
      setGuideSectionOverrides(item.sectionOverrides || {});
    }
    setGuideRewrite({});
    setGuideInputs({});
    setGuideBriefs({});
    setGuideReviews({});
    setGuideBriefLoading({});
    setGapFields([]);
    setRunBusyMode('');
    setStep('s0');
    nav('guided');
  };
  const remove = (id) => {
    setItems((value) => (Array.isArray(value) ? value.filter((item) => item.id !== id) : []));
    if (curId === id) setCurId(null);
    note(t.deleted);
  };
  const saveDraft = () => {
    const old = list.find((item) => item.id === curId);
    const item = createIssueRecord({
      basic: { ...draft },
      locale: lang,
      mode: old?.status || 'draft',
      issueId: old?.id || curId,
      createdAt: old?.createdAt,
      guidedAnswers: Object.keys(resolvedGuide).length ? resolvedGuide : (old?.guided || {}),
      sections: old?.sections,
      title: draft.title || draft.issueDesc?.slice(0, 40) || t.untitled,
    });
    saveItem(item);
    note(t.saved);
  };
  const openEditorForCurrentIssue = (message) => {
    if (cur) {
      setCurId(cur.id);
      nav('editor');
      if (message) note(message);
      return true;
    }
    return false;
  };
  const identify = async () => {
    try {
      const response = await runWithAiOverlay({
        title: lang === 'zh' ? 'AI 正在生成基础信息' : 'AI is identifying the basic information',
        message: lang === 'zh' ? '请不要关闭此提示。当前页面已锁定，关闭后会中断本次基础信息识别。' : 'Please keep this prompt open. The page is locked while the basic information is being identified. Closing it will interrupt the request.',
      }, (signal) => problemApi.identifyBasics({ text: draft.naturalInput, locale: lang, signal }));
      if (!response) return;
      setDraft(response.data || {});
      note(t.identified);
    } catch (error) {
      fail('AI failed', error);
    }
  };
  const startGuidedIssue = () => {
    const old = list.find((item) => item.id === curId) || cur;
    const item = createIssueRecord({
      basic: { ...draft },
      locale: lang,
      mode: 'guided',
      issueId: old?.id || curId,
      createdAt: old?.createdAt,
      guidedAnswers: resolvedGuide,
      sections: old?.sections,
      title: draft.title || draft.issueDesc?.slice(0, 40) || t.untitled,
    });
    item.updatedAt = Date.now();
    item.sectionOverrides = { ...(old?.sectionOverrides || {}) };
    saveItem(item);
    setGuide(item.guided || {});
    setGuideRewrite({});
    setGuideSectionDrafts(item.sections || {});
    setGuideSectionOverrides(item.sectionOverrides || {});
    setGuideInputs({});
    setGuideBriefs({});
    setGuideReviews({});
    setGuideBriefLoading({});
    setGapFields([]);
    setStep('s0');
    nav('guided');
    note(t.guidedDone);
  };
  const run = async (mode, skipLogin) => {
    const kind = mode === 'guided' ? 'guided' : mode;
    if (!skipLogin && !gate({ kind: 'run', mode })) return;
    if (mode === 'full' && fullGenerationLocked) {
      openEditorForCurrentIssue(fullGenerationLockReason);
      return;
    }
    if (!quota(kind)) return;
    if (mode === 'guided') {
      setRunBusyMode('guided');
      try {
        useQuota('guided');
        startGuidedIssue();
      } finally {
        setRunBusyMode('');
      }
      return;
    }
    setRunBusyMode('full');
    try {
      const response = await runWithAiOverlay({
        title: lang === 'zh' ? 'AI 正在生成完整报告' : 'AI is generating the full report',
        message: lang === 'zh' ? '请不要关闭此提示。当前页面已锁定，关闭后会中断本次完整报告生成。' : 'Please keep this prompt open. The page is locked while the full report is being generated. Closing it will interrupt the request.',
      }, (signal) => problemApi.generateFullReport({ problemId: cur?.id, basic: draft, locale: lang, issueId: cur?.id, createdAt: cur?.createdAt, guidedAnswers: resolvedGuide, signal }));
      if (!response) return;
      const item = response.data;
      if (cur?.createdAt) item.createdAt = cur.createdAt;
      item.updatedAt = Date.now();
      saveItem(item);
      useQuota(kind);
      setGapFields([]);
      nav('editor');
      note(t.fullDone);
    } catch (error) {
      fail('AI failed', error);
    } finally {
      setRunBusyMode('');
    }
  };
  const req = async (mode) => {
    if (mode === 'full' && fullGenerationLocked) {
      openEditorForCurrentIssue(fullGenerationLockReason);
      return;
    }
    try {
      const response = await runWithAiOverlay({
        title: lang === 'zh' ? 'AI 正在检查基础信息' : 'AI is checking the required information',
        message: lang === 'zh' ? '请不要关闭此提示。当前页面已锁定，关闭后会中断本次基础信息检查。' : 'Please keep this prompt open. The page is locked while the required information is checked. Closing it will interrupt the request.',
      }, (signal) => problemApi.checkInfo({ problemId: cur?.id, basic: draft, locale: lang, labels: t, signal }));
      if (!response) return;
      if (response.data?.missingFields?.length) {
        setPending(mode);
        setGapFields(response.data.missingFields);
        nav('info-gap');
        return;
      }
      setGapFields([]);
      run(mode);
    } catch (error) {
      const fallbackMissing = miss(draft, t);
      if (fallbackMissing.length) {
        setPending(mode);
        setGapFields(fallbackMissing);
        nav('info-gap');
        return;
      }
      fail('AI check failed', error);
    }
  };
  const cont = async () => {
    if (!pending) return;
    const mode = pending;
    setPending(null);
    setGapFields([]);
    await run(mode);
  };
  const persistGuideStep = async ({ showToast = true, answerOverride = null, overrideSection = null, sectionTextOverride = null, markAutoSaved = false } = {}) => {
    if (!currentGuide) return;
    const answer = String(answerOverride ?? previewText ?? resolvedGuide[currentGuide.key] ?? guide[currentGuide.key] ?? '').trim();
    try {
      await problemApi.saveGuidedStep({ problemId: cur?.id, stepCode: currentGuide.key, answer, locale: lang });
      const baseItem = cur || createIssueRecord({
        basic: { ...draft },
        locale: lang,
        mode: 'guided',
        issueId: curId,
        createdAt: Date.now(),
        guidedAnswers: { ...resolvedGuide, [currentGuide.key]: answer },
        title: draft.title || draft.issueDesc?.slice(0, 40) || t.untitled,
      });
      const nextOverrides = {
        ...(baseItem.sectionOverrides || {}),
        ...guideSectionOverrides,
        ...(overrideSection ? { [currentGuideSection]: overrideSection } : {}),
      };
      const nextItem = mergeGuideSectionDrafts({
        ...baseItem,
        basic: { ...draft },
        guided: { ...(baseItem.guided || {}), [currentGuide.key]: answer },
        sectionOverrides: nextOverrides,
        status: 'guided',
        updatedAt: Date.now(),
      });
      if (sectionTextOverride !== null) {
        nextItem.sections = { ...(nextItem.sections || {}), [currentGuideSection]: sectionTextOverride };
        nextItem.preview = buildSectionPreview(nextItem.sections);
      }
      saveItem(nextItem);
      await reportApi.updateSection({ reportId: nextItem.id, sectionCode: currentGuideSection, content: answer });
      if (markAutoSaved) {
        guideAutoSaveKeyRef.current = `${currentGuide.key}:${answer}`;
        setGuideAutoSaveState('saved');
      }
      if (showToast) note(t.currentStep);
      return nextItem;
    } catch (error) {
      if (markAutoSaved) setGuideAutoSaveState('error');
      fail('AI save failed', error);
      return null;
    }
  };
  const saveGuideStep = async () => {
    await persistGuideStep({ showToast: true });
  };
  const updateGuideSectionOverride = (nextSection) => {
    if (!nextSection || !currentGuide) return;
    const serialized = serializeStructuredSection(nextSection);
    setGuideSectionOverrides((value) => ({ ...value, [currentGuideSection]: nextSection }));
    setGuideSectionDrafts((value) => ({ ...value, [currentGuideSection]: serialized }));
    setGuide((value) => ({ ...value, [step]: serialized }));
    setGuideRewrite((value) => {
      if (!value[step]) return value;
      const nextValue = { ...value };
      delete nextValue[step];
      return nextValue;
    });
    setGuideAutoSaveState('saving');
    void persistGuideStep({ showToast: false, answerOverride: serialized, overrideSection: nextSection, markAutoSaved: true });
  };
  const assemble = async (skipLogin) => {
    if (!skipLogin && !gate({ kind: 'assemble' })) return;
    const persisted = await persistGuideStep({ showToast: false });
    if (!persisted) return;
    nav('editor');
    note(t.assembled);
  };
  const generateGuideSection = async () => {
    if (!currentGuide) return;
    setGuideGenerateBusy(true);
    try {
      const response = await runWithAiOverlay({
        title: lang === 'zh' ? `AI 正在生成 ${sectionTitle(currentGuideSection, lang)} 报告` : `AI is generating ${sectionTitle(currentGuideSection, lang)}`,
        message: lang === 'zh' ? '请不要关闭此提示。当前页面已锁定，关闭后会中断本步骤报告生成与评审。' : 'Please keep this prompt open. The page is locked while the current section is generated and reviewed. Closing it will interrupt the request.',
      }, async (signal) => {
        const generatedResponse = await problemApi.generateGuidedSection({
          problemId: cur?.id,
          stepCode: currentGuide.key,
          input: currentGuideInput,
          currentSection: previewText,
          basic: draft,
          locale: lang,
          signal,
        });
        const generated = String(generatedResponse?.data?.content || '').trim();
        if (!generated) return generatedResponse;
        const reviewResponse = await problemApi.reviewGuidedSection({ problemId: cur?.id, stepCode: currentGuide.key, reportContent: generated, locale: lang, signal });
        return { ...generatedResponse, reviewData: reviewResponse?.data };
      });
      if (!response) return;
      const generated = String(response?.data?.content || '').trim();
      if (!generated) {
        note(guidedText.generateFallback);
        return;
      }
      const d1Override = currentGuide.key === 's0' ? buildD1SectionOverrideFromAi(response?.data?.sectionOverride ? null : response?.data, lang) : null;
      const nextOverrideSection = response?.data?.sectionOverride || d1Override;
      const aiReview = normalizeGuideAnalysisData(response?.reviewData || response?.data?.analysis, lang);
      const fallbackReview = buildGuideReview({ stepKey: currentGuide.key, answer: generated, basic: draft, locale: lang });
      const nextReview = (aiReview.goodPoints.length || aiReview.improvePoints.length || aiReview.missingItems.length || aiReview.measures.length || aiReview.conclusion)
        ? {
            ...aiReview,
            goodPoints: aiReview.goodPoints.length ? aiReview.goodPoints : fallbackReview.checks.filter((item) => item.sev === 'success').map((item) => item.t),
            improvePoints: aiReview.improvePoints.length ? aiReview.improvePoints : fallbackReview.checks.filter((item) => item.sev === 'warning' || item.sev === 'info').map((item) => `${item.t}：${item.d}`),
            missingItems: aiReview.missingItems.length ? aiReview.missingItems : fallbackReview.checks.filter((item) => item.sev === 'blocker').map((item) => `${item.t}：${item.d}`),
            measures: aiReview.measures.length ? aiReview.measures : fallbackReview.suggestions,
          }
        : {
            goodPoints: fallbackReview.checks.filter((item) => item.sev === 'success').map((item) => item.t),
            improvePoints: fallbackReview.checks.filter((item) => item.sev === 'warning' || item.sev === 'info').map((item) => `${item.t}：${item.d}`),
            missingItems: fallbackReview.checks.filter((item) => item.sev === 'blocker').map((item) => `${item.t}：${item.d}`),
            measures: fallbackReview.suggestions,
          };
      setGuide((value) => ({ ...value, [currentGuide.key]: generated }));
      setGuideRewrite((value) => {
        if (!value[currentGuide.key]) return value;
        const nextValue = { ...value };
        delete nextValue[currentGuide.key];
        return nextValue;
      });
      setGuideReviews((value) => ({ ...value, [currentGuide.key]: nextReview }));
      setGuideSectionDrafts((value) => ({ ...value, [currentGuideSection]: generated }));
      setGuideSectionOverrides((value) => {
        if (nextOverrideSection) {
          return { ...value, [currentGuideSection]: nextOverrideSection };
        }
        const nextValue = { ...value };
        delete nextValue[currentGuideSection];
        return nextValue;
      });
      setGuideAutoSaveState('saving');
      await persistGuideStep({ showToast: false, answerOverride: generated, sectionTextOverride: generated, overrideSection: nextOverrideSection, markAutoSaved: true });
      note(guidedText.generateDone);
    } catch (error) {
      fail('AI generate failed', error);
    } finally {
      setGuideGenerateBusy(false);
    }
  };
  const jumpGuide = async (direction) => {
    if (!guideFlow.length) return;
    if (currentGuide && !await persistGuideStep({ showToast: false })) return;
    const nextIndex = Math.min(Math.max(currentGuideIndex + direction, 0), guideFlow.length - 1);
    setStep(guideFlow[nextIndex]?.key || step);
  };
  const selectGuideStep = async (stepCode) => {
    if (stepCode === step) return;
    if (currentGuide && !await persistGuideStep({ showToast: false })) return;
    setStep(stepCode);
  };
  const setSec = (code0, value) => {
    if (!cur) return;
    const item = { ...cur, updatedAt: Date.now(), sections: { ...cur.sections, [code0]: value } };
    item.preview = buildSectionPreview(item.sections);
    saveItem(item);
    void reportApi.updateSection({ reportId: item.id, sectionCode: code0, content: value });
  };
  const contactConsultation = (skipLogin) => {
    if (!skipLogin && !gate({ kind: 'contact' })) return;
    nav('help');
    note(lang === 'zh' ? '请在帮助中心查看联系与咨询信息。' : 'See the Help Center for contact and consultation details.');
  };
  const sub = (nextPlan, skipLogin) => {
    if (nextPlan === 'free') {
      if (!skipLogin && !gate({ kind: 'sub', plan: nextPlan })) return;
      nav('new-issue');
      return;
    }
    if (nextPlan === 'enterprise') {
      contactConsultation(skipLogin);
      return;
    }
    if (!skipLogin && !gate({ kind: 'sub', plan: nextPlan })) return;
    setCheckout(nextPlan);
    setCycle(lang === 'zh' ? 'yearly' : 'monthly');
    nav('subscription');
  };
  const send = async () => {
    if (!String(email || '').includes('@')) {
      const message = lang === 'zh' ? '请输入有效邮箱地址。' : 'Please enter a valid email address.';
      setLoginNotice(message);
      note(message);
      return;
    }
    setAuthBusy('send');
    try {
      const response = await authApi.sendEmailCode({ email, locale: lang });
      const message = response.message || (lang === 'zh' ? '已发送，若长时间没有收到验证码，请检查垃圾邮件。' : 'Verification code sent. If it does not arrive soon, please check your spam folder.');
      setLoginNotice(message);
      note(message);
    } catch (error) {
      fail('Email send failed', error);
    } finally {
      setAuthBusy('');
    }
  };
  const login = async () => {
    setAuthBusy('verify');
    try {
      const response = await authApi.verifyEmailCode({ email, code, locale: lang });
      if (!response.ok) {
        const message = response.message || (lang === 'zh' ? '验证码无效或已过期，请重新获取。' : 'The verification code is invalid or expired. Please request a new one.');
        setLoginNotice(message);
        note(message);
        return;
      }
      const account = response.account || { email, plan: 'free', role: 'trial' };
      const emailKey = normalizeEmailKey(account.email || email);
      setSession(account);
      if (emailKey && account.plan && account.plan !== 'enterprise') {
        setAccountPlans((value) => ({ ...(value || {}), [emailKey]: account.plan }));
      }
      setLoginNotice('');
      setCode('');
      setLoginOpen(false);
      note(t.loggedIn);
      const nextIntent = intent;
      setIntent(null);
      if (!nextIntent) return;
      if (nextIntent.kind === 'run') run(nextIntent.mode, true);
      if (nextIntent.kind === 'sub') sub(nextIntent.plan, true);
      if (nextIntent.kind === 'contact') contactConsultation(true);
      if (nextIntent.kind === 'assemble') assemble(true);
      if (nextIntent.kind === 'new') openFreshIssue();
    } catch (error) {
      fail('Login failed', error);
    } finally {
      setAuthBusy('');
    }
  };
  const doSub = async () => {
    try {
      await billingApi.createCheckoutSession({ plan: checkout, cycle, email });
      const targetEmail = normalizeEmailKey(session?.email || email);
      if (targetEmail) {
        setAccountPlans((value) => ({ ...(value || {}), [targetEmail]: checkout }));
      }
      if (session) {
        setSession((value) => value ? { ...value, plan: checkout, role: checkout === 'pro' ? 'pro' : value.role } : value);
      }
      nav('success');
      note(t.subDone);
    } catch (error) {
      fail('Checkout failed', error);
    }
  };
  const out = async () => {
    if (!cur) return;
    const format = P[sessionPlan].exp.includes(exportFormat) ? exportFormat : P[sessionPlan].exp[0];
    setExportBusy(true);
    try {
      await exportReportFile({ issue: cur, format, locale: lang, keepTags });
      setExportOpen(false);
      note(t.exported);
    } catch (error) {
      fail('Export failed', error);
    } finally {
      setExportBusy(false);
    }
  };
  const qp = (value) => ({ yes: t.yes, no: t.no, limited: t.limited, trial: t.trial, pdf: 'PDF', all: t.all, coming: lang === 'zh' ? '敬请期待' : 'Coming Soon' }[value] || value);
  const missing = gapFields.length ? gapFields : miss(draft, t);
  const planItems = pricingText.planItems;
  const planCards = pricingText.cards;
  const selectedCurrency = currency === 'USD' ? 'USD' : 'CNY';
  const displayCycle = cycle === 'quarterly' ? 'quarterly' : cycle === 'yearly' ? 'yearly' : 'monthly';
  const getPlanPriceLabel = (plan) => {
    if (plan === 'free') return planCards.free.price[selectedCurrency];
    if (plan === 'pro') return planCards.pro.cyclePrices[selectedCurrency][displayCycle];
    return planCards.enterprise.price[selectedCurrency];
  };
  const getPlanButtonLabel = (plan) => {
    if (plan === 'free') return planCards.free.button;
    if (plan === 'pro') {
      if (sessionPlan === 'enterprise') return planCards.pro.buttonEnterprise;
      if (sessionPlan === 'pro') return planCards.pro.buttonCurrent;
      return planCards.pro.buttonDefault;
    }
    return planCards.enterprise.button;
  };
  const currentPlanStatusText = sessionPlan === 'pro' && session?.proExpireAt
    ? `${currentPlanLabel} · ${lang === 'zh' ? '有效期至' : 'Valid until'} ${String(session.proExpireAt).slice(0, 10)}`
    : currentPlanLabel;
  const currentPlanStatusDescription = logged
    ? (sessionPlan === 'enterprise'
      ? (lang === 'zh' ? '企业版已开通，可直接联系咨询企业模板、私有化部署与培训服务。' : 'Enterprise is active. You can directly discuss template customization, private deployment, and training.')
      : sessionPlan === 'pro'
        ? (lang === 'zh' ? '专业版已开通，可继续使用更高额度与更多导出格式。' : 'Pro is active with higher limits and more export formats.')
        : (lang === 'zh' ? '当前为普通版，可继续试用或升级专业版。' : 'You are on Free. Continue the trial or upgrade to Pro.'))
    : pricingText.versionStatusEmpty;
  const basicInfoCards = [
    { label: t.title, value: draft.title || t.untitled },
    { label: t.product, value: draft.productName || '--' },
    { label: t.part, value: draft.partNo || '--' },
    { label: t.customer, value: draft.customer || '--' },
    { label: t.location, value: draft.foundLocation || '--' },
    { label: t.risk, value: pick(RK, draft.riskLevel, lang) },
  ];
  const guidedView = view === 'guided' ? (
    <section className='workspace-grid guided-layout'>
      <div className='card guided-side-card guided-panel-scroll'>
        <div className='section-header'>
          <div>
            <div className='eyebrow'>{guidedText.pageEyebrow}</div>
            <h2>{guidedText.basicInfoTitle}</h2>
          </div>
          <button className='button ghost' onClick={() => nav('new-issue')}>{t.back}</button>
        </div>
        <div className='guided-basic-grid top-gap'>
          {basicInfoCards.map((item) => (
            <div className='mini-stat-card' key={item.label}>
              <span>{item.label}</span>
              <strong>{item.value}</strong>
            </div>
          ))}
        </div>
        <div className='section-header top-gap'>
          <div>
            <div className='eyebrow'>{guidedText.pageEyebrow}</div>
            <h3>{guidedText.stepsTitle}</h3>
          </div>
        </div>
        <div className='step-list top-gap'>
          {guideFlow.map((item, index) => (
            <button key={item.key} className={`step-item ${item.key === step ? 'active' : ''}`} onClick={() => { void selectGuideStep(item.key); }}>
              <span>{index + 1}</span>
              <div>
                <strong>{item.section}</strong>
                <p>{item.title}</p>
              </div>
            </button>
          ))}
        </div>
      </div>
      <div className='card main-work-card guided-panel-scroll'>
        <div className='section-header'>
          <div>
            <div className='eyebrow'>{currentGuide?.section || step}</div>
            <h1>{currentGuide?.title || t.guided}</h1>
            <p>{currentGuide?.description || guidedText.stepHelper}</p>
          </div>
        </div>
        {guideBusy ? <div className='helper-inline top-gap'>{guidedText.loading}</div> : null}
        <div className='guided-block top-gap'>
          <div className='section-header'>
            <div>
              <div className='eyebrow'>{guidedText.promptTitle}</div>
              <h3>{guidedText.promptTitle}</h3>
            </div>
          </div>
          {!fixedGuidance && guideBriefLoading[step] ? <div className='helper-inline top-gap'>{guidedText.briefLoading}</div> : null}
          <div className='helper-inline top-gap'>
            {fixedGuidance?.intro || displayGuideBrief.summary}
          </div>
          <div className='helper-strip top-gap guided-brief-grid'>
            <div>
              <strong>{fixedGuidance?.sections?.[0]?.title || (lang === 'zh' ? '主要工作' : 'Main Work')}</strong>
              <div className='plain-list top-gap'>
                {((fixedGuidance?.sections?.[0]?.items) || (displayGuideBrief.workItems || [])).map((item) => <div key={item}>{item}</div>)}
              </div>
            </div>
            <div>
              <strong>{fixedGuidance?.sections?.[1]?.title || guidedText.hintsTitle}</strong>
              <div className='plain-list top-gap'>
                {((fixedGuidance?.sections?.[1]?.items) || (displayGuideBrief.principles || [])).map((item) => <div key={item}>{item}</div>)}
              </div>
            </div>
            <div>
              <strong>{fixedGuidance?.sections?.[2]?.title || (lang === 'zh' ? '输出要求' : 'Deliverables')}</strong>
              <div className='plain-list top-gap'>
                {((fixedGuidance?.sections?.[2]?.items) || (displayGuideBrief.deliverables || [])).map((item) => <div key={item}>{item}</div>)}
              </div>
            </div>
          </div>
        </div>
        <div className='guided-block top-gap'>
          <div className='section-header'>
            <div>
              <div className='eyebrow'>{guidedText.generateTitle}</div>
              <h3>{inputPanelTitle}</h3>
              <p className='muted'>{inputPanelHelper}</p>
            </div>
            <button className='button secondary' onClick={generateGuideSection} disabled={guideGenerateBusy}>
              {guideGenerateBusy ? guidedText.generateBusy : guidedText.generateAction}
            </button>
          </div>
          {guideGenerateBusy ? <div className='helper-inline top-gap'>{lang === 'zh' ? 'AI 正在结合基础信息与当前输入生成本步骤报告，并同步进行评审分析。' : 'AI is generating the current step report and running the review analysis.'}</div> : null}
          <textarea className='top-gap guided-supplement-area' placeholder={inputPanelPlaceholder} value={currentGuideInput} onChange={(event) => setGuideInputs((value) => ({ ...value, [step]: event.target.value }))} />
        </div>
        <div className='guided-block top-gap'>
          <div className='section-header'>
            <div>
              <div className='eyebrow'>{guidedText.answerTitle}</div>
              <h3>{currentGuideSection} {sectionTitle(currentGuideSection, lang)}</h3>
              <p className='muted'>{guidedText.previewHint}</p>
            </div>
            <div className={`guided-inline-status ${guideAutoSaveState}`}>{guideAutoSaveLabel}</div>
          </div>
          <div className='guided-preview-shell top-gap'>
            {shouldHoldEmptyGuidePreview ? (
              <div className='guided-preview-empty'>
                {lang === 'zh' ? '首次打开 D1 时不自动生成预览。请填写信息输入框后点击“AI生成报告”。' : 'D1 preview is empty on first open. Fill the input box and click Generate with AI.'}
              </div>
            ) : (
              <>
                <div className='guided-preview-tip'>{guidedText.previewEditableHint}</div>
                <StructuredReportView
                  issue={guidedPreviewIssue}
                  locale={lang}
                  keepTags={keepTags}
                  sectionCode={currentGuideSection}
                  editable
                  onSectionChange={updateGuideSectionOverride}
                />
              </>
            )}
          </div>
        </div>
        <div className='guided-block top-gap'>
          <div className='section-header'>
            <div>
              <div className='eyebrow'>{guidedText.logicTitle}</div>
              <h3>{guidedText.logicTitle}</h3>
              <p className='muted'>{currentGuideReview ? (guideMissing.length ? guidedText.logicSubtitle : guidedText.logicPass) : guidedText.reviewEmpty}</p>
            </div>
          </div>
          {guideConclusion ? <div className='helper-inline top-gap'>{guideConclusion}</div> : null}
          <div className='guided-review-grid top-gap guided-review-grid-four'>
            <div className='guided-review-column good'>
              <div className='guided-review-head'>{guidedText.strengthsTitle}</div>
              {guideStrengths.length ? guideStrengths.map((item) => (
                <div className='guided-review-item good' key={`${step}-good-${item}`}>
                  <strong>{item}</strong>
                </div>
              )) : <div className='guided-review-empty'>{lang === 'zh' ? '继续补充信息后，这里会显示已完成的亮点。' : 'Completed strengths will appear here after more details are added.'}</div>}
            </div>
            <div className='guided-review-column warn'>
              <div className='guided-review-head'>{guidedText.improveTitle}</div>
              {guideNeedsWork.length ? guideNeedsWork.map((item) => (
                <div className='guided-review-item warn' key={`${step}-warn-${item}`}>
                  <p>{item}</p>
                </div>
              )) : <div className='guided-review-empty'>{lang === 'zh' ? '当前没有需要重点优化的黄色项。' : 'No medium-priority improvement items right now.'}</div>}
            </div>
            <div className='guided-review-column miss'>
              <div className='guided-review-head'>{guidedText.missingTitle}</div>
              {guideMissing.length ? guideMissing.map((item) => (
                <div className='guided-review-item miss' key={`${step}-miss-${item}`}>
                  <p>{item}</p>
                </div>
              )) : <div className='guided-review-empty'>{lang === 'zh' ? '当前没有红色缺失项。' : 'No critical missing items right now.'}</div>}
            </div>
            <div className='guided-review-column info'>
              <div className='guided-review-head'>{guidedText.measureTitle}</div>
              {guideMeasures.length ? guideMeasures.map((item) => (
                <div className='guided-review-item info' key={`${step}-measure-${item}`}>
                  <p>{item}</p>
                </div>
              )) : <div className='guided-review-empty'>{lang === 'zh' ? '当前暂无新增措施建议。' : 'No additional suggested actions right now.'}</div>}
            </div>
          </div>
        </div>
        <p className='muted top-gap'>{guidedText.reportSourceHint}</p>
        <div className='hero-actions wrap-actions'>
          <button className='button ghost' onClick={saveGuideStep}>{guidedText.saveCurrent}</button>
          <button className='button ghost' onClick={() => { void jumpGuide(-1); }} disabled={currentGuideIndex <= 0}>{guidedText.prevStep}</button>
          <button className='button ghost' onClick={() => { void jumpGuide(1); }} disabled={currentGuideIndex >= guideFlow.length - 1}>{guidedText.nextStep}</button>
          <button className='button primary' onClick={() => assemble()}>{guidedText.assemble}</button>
        </div>
      </div>
    </section>
  ) : null;

return <div className='app-shell'><div className='background-grid' /><header className='topbar'><button className='brand' onClick={() => nav('dashboard')}><div className='brand-mark'>8D</div><div><strong>{lang === 'zh' ? '8D问题解决AI助手' : '8D AI Copilot'}</strong><small>{lang === 'zh' ? '制造业问题解决工具' : 'Manufacturing issue-solving tool'}</small></div></button><nav className='topnav'><button className={`nav-button ${view === 'dashboard' ? 'nav-active' : ''}`} onClick={() => nav('dashboard')}>{t.home}</button><button className={`nav-button ${view === 'new-issue' ? 'nav-active' : ''}`} onClick={openFreshIssue}>{t.new}</button><button className={`nav-button ${view === 'records' ? 'nav-active' : ''}`} onClick={() => nav('records')}>{t.records}</button><button className={`nav-button ${view === 'pricing' ? 'nav-active' : ''}`} onClick={() => nav('pricing')}>{t.pricing}</button><button className={`nav-button ${view === 'help' ? 'nav-active' : ''}`} onClick={() => nav('help')}>{t.help}</button></nav><div className='header-actions'><button className='mini-panel' onClick={() => setLang((value) => value === 'zh' ? 'en' : 'zh')}>{t.language} <strong>{lang === 'zh' ? 'ZH' : 'EN'}</strong></button><button className='mini-panel' onClick={() => setTheme((value) => value === 'light' ? 'dark' : 'light')}>{theme === 'light' ? t.light : t.dark}</button><div className='plan-badge current-plan'>{t.plan}: {currentPlanLabel}</div>{session?.email ? <div className='mini-panel'>{session.email}</div> : null}{debug ? <div className='plan-badge debug-badge'>{t.debug}</div> : logged ? <button className='button ghost' onClick={() => { setSession(null); setCode(''); setLoginNotice(''); }}>{t.logout}</button> : <button className='button primary' onClick={() => { setLoginNotice(''); setLoginOpen(true); }}>{t.login}</button>}</div></header><main className='page-shell'>
{view === 'dashboard' && <div className='pricing-stack'><section className='card hero-card accent-card'><div className='hero-copy'><div className='eyebrow'>{dashboardText.eyebrow}</div><h1>{dashboardText.title}</h1><p>{dashboardText.description}</p><div className='hero-actions wrap-actions'><button className='button primary' onClick={openFreshIssue}>{t.genFull}</button><button className='button secondary' onClick={openFreshIssue}>{t.guided}</button></div>{debug ? <p className='helper-inline debug-text'>{dashboardText.debugHint}</p> : null}</div><div className='hero-metrics'><div className='stat-card'><div className='eyebrow'>{t.plan}</div><strong>{currentPlanLabel}</strong></div><div className='stat-card'><div className='eyebrow'>{t.recent}</div><strong>{recent.length}</strong></div><div className='stat-card'><div className='eyebrow'>{t.quota}</div><strong>{`${t.full}: ${left('full')} / ${t.flow}: ${left('guided')}`}</strong></div></div></section><section className='dashboard-grid'><div className='card recent-card'><div className='section-header'><div><div className='eyebrow'>{dashboardText.recordsEyebrow}</div><h2>{t.recent}</h2></div><button className='link-button' onClick={() => nav('records')}>{t.allRecords}</button></div><div className='issue-list top-gap'>{recent.length ? recent.map((item) => <button className='issue-row' key={item.id} onClick={() => open(item)}><div><strong>{item.title}</strong><p>{item.basic.productName || item.basic.customer || '--'}</p></div><div className='issue-meta'><div className='status-pill'>{stat(item.status)}</div><small>{fmt(item.updatedAt, lang)}</small></div></button>) : <div className='empty-state'>{logged ? t.emptyRecords : (lang === 'zh' ? '请先使用邮箱登录后查看个人问题记录。' : 'Sign in with email to view your issue records.')}</div>}</div></div><div className='card'><div className='section-header'><div><div className='eyebrow'>{dashboardText.quotaEyebrow}</div><h2>{t.quota}</h2></div></div><div className='stack-list top-gap'><div className='helper-inline'><strong>{t.full}</strong><br />{left('full')}</div><div className='helper-inline'><strong>{t.flow}</strong><br />{left('guided')}</div><div className='helper-inline'><strong>{t.pricing}</strong><br />{planResetLabel(sessionPlan, lang)}</div></div></div></section></div>}
  {view === 'new-issue' && <section className='workspace-grid single-column'><div className='page-heading'><div className='eyebrow'>{newIssueText.pageEyebrow}</div><h1>{t.newTitle}</h1></div><div className='card form-card'><div className='section-header'><div><h2>{t.natural}</h2><p className='muted'>{newIssueText.helper}</p></div><button className='button secondary' onClick={identify}>{t.identify}</button></div><textarea value={draft.naturalInput} onChange={(event) => setDraft({ naturalInput: event.target.value })} /></div><div className='card form-card'><div className='grid-two compact-gap'><Field label={t.title}><input value={draft.title} onChange={(event) => setDraft({ title: event.target.value })} /></Field><Field label={t.product}><input value={draft.productName} onChange={(event) => setDraft({ productName: event.target.value })} /></Field><Field label={t.part}><input value={draft.partNo} onChange={(event) => setDraft({ partNo: event.target.value })} /></Field><Field label={t.customer}><input value={draft.customer} onChange={(event) => setDraft({ customer: event.target.value })} /></Field><Field label={t.date}><input type='date' value={draft.foundDate} onChange={(event) => setDraft({ foundDate: event.target.value })} /></Field><Field label={t.location}><input value={draft.foundLocation} onChange={(event) => setDraft({ foundLocation: event.target.value })} /></Field><Field wide label={t.issue}><textarea value={draft.issueDesc} onChange={(event) => setDraft({ issueDesc: event.target.value })} /></Field><Field label={t.standard}><textarea value={draft.standardDesc} onChange={(event) => setDraft({ standardDesc: event.target.value })} /></Field><Field label={t.actual}><textarea value={draft.actualDesc} onChange={(event) => setDraft({ actualDesc: event.target.value })} /></Field><Field label={t.scope}><input value={draft.lotScope} onChange={(event) => setDraft({ lotScope: event.target.value })} /></Field><Field label={t.risk}><select value={draft.riskLevel} onChange={(event) => setDraft({ riskLevel: event.target.value })}>{RK.map((item) => <option key={item[0]} value={item[0]}>{pick(RK, item[0], lang)}</option>)}</select></Field><Field label={t.templateGroup}><select value={draft.templateGroup} onChange={(event) => setDraft({ templateGroup: event.target.value })}>{TM.map((item) => <option key={item[0]} value={item[0]}>{pick(TM, item[0], lang)}</option>)}</select></Field><Field label={t.contain}><textarea value={draft.containmentDesc} onChange={(event) => setDraft({ containmentDesc: event.target.value })} /></Field><Field label={t.cause}><textarea value={draft.clueDesc} onChange={(event) => setDraft({ clueDesc: event.target.value })} /></Field><Field wide label={t.action}><textarea value={draft.actionDesc} onChange={(event) => setDraft({ actionDesc: event.target.value })} /></Field></div><div className='helper-strip'><div><strong>{t.summary}</strong><p className='muted'>{draft.title || t.untitled}</p></div><div><strong>{t.risk}</strong><p className='muted'>{pick(RK, draft.riskLevel, lang)}</p></div><div><strong>{t.templateGroup}</strong><p className='muted'>{pick(TM, draft.templateGroup, lang)}</p></div></div><div className='hero-actions wrap-actions'><button className='button ghost' onClick={saveDraft} disabled={Boolean(runBusyMode)}>{t.save}</button><button className='button primary' onClick={() => req('full')} disabled={Boolean(runBusyMode)}>{fullRunButtonLabel}</button><button className='button secondary' onClick={() => req('guided')} disabled={Boolean(runBusyMode)}>{guidedEntryButtonLabel}</button></div>{runBusyMode === 'full' ? <div className='helper-inline top-gap'>{fullRunBusyLabel}</div> : null}{runBusyMode === 'guided' ? <div className='helper-inline top-gap'>{lang === 'zh' ? '正在创建引导式问题记录，请稍候...' : 'Preparing the guided issue flow...'}</div> : null}{fullGenerationLocked ? <div className='helper-inline top-gap'>{fullGenerationLockReason}</div> : null}</div></section>}
  {view === 'info-gap' && <section className='card warning-card'><div className='page-heading'><div className='eyebrow'>{statusText.gapEyebrow}</div><h1>{t.gap}</h1></div><div className='helper-inline top-gap'>{lang === 'zh' ? '请先补充以下基础信息后再继续。' : 'Please complete the following basic information before continuing.'}</div><div className='plain-list top-gap'>{missing.map((item) => <div className='validation-item warning' key={item}><strong>{item}</strong></div>)}</div><div className='hero-actions wrap-actions'><button className='button ghost' onClick={() => nav('new-issue')} disabled={Boolean(runBusyMode)}>{t.back}</button><button className='button primary' onClick={cont} disabled={Boolean(runBusyMode)}>{runBusyMode === 'full' ? (lang === 'zh' ? 'AI生成中...' : 'Generating...') : t.continue}</button></div></section>}
  {guidedView}
  {view === 'editor' && (cur ? <section className='workspace-grid editor-layout'><div className='card'><div className='page-heading'><div className='eyebrow'>{stat(cur.status)}</div><h1>{t.editor}</h1></div><div className='stack-list top-gap'><div className='helper-inline'><strong>{cur.title}</strong><br />{cur.basic.productName || '--'}</div><div className='helper-inline'><strong>{t.updated}</strong><br />{fmt(cur.updatedAt, lang)}</div><div className='helper-inline'><strong>{t.risk}</strong><br />{pick(RK, cur.basic.riskLevel, lang)}</div></div><div className='hero-actions wrap-actions top-gap'><button className='button ghost' onClick={() => nav('new-issue')}>{t.back}</button>{hasGuidedDraft ? <button className='button secondary' onClick={() => enterGuided(cur)}>{guidedText.openGuided}</button> : null}<button className='button primary' onClick={() => setExportOpen(true)}>{t.export}</button></div><div className='section-header top-gap'><div><div className='eyebrow'>{editorText.previewEyebrow}</div><h3>{lang === 'zh' ? '报告摘要' : 'Report Summary'}</h3></div></div><ReportSummaryCard issue={cur} locale={lang} keepTags={keepTags} /></div><div className='card'><div className='section-header'><div><div className='eyebrow'>{editorText.sectionEyebrow}</div><h2>{cur.title}</h2></div></div><div className='editor-section-tabs top-gap'>{S.map(([code0]) => <button key={code0} className={`segmented ${editorSection === code0 ? 'active' : ''}`} onClick={() => setEditorSection(code0)}>{code0}</button>)}</div><div className='editor-workspace top-gap'>{S.map(([code0]) => <div className={`editor-section-panel ${editorSection === code0 ? 'active' : ''}`} key={code0}><div className='section-card enhanced-section-card'><div className='section-header'><strong>{code0} {sectionTitle(code0, lang)}</strong></div><StructuredReportView issue={cur} locale={lang} keepTags={keepTags} sectionCode={code0} /></div></div>)}</div></div><div className='card'><div className='section-header'><div><div className='eyebrow'>{t.validation}</div><h2>{t.validation}</h2></div></div><div className='validation-list top-gap'>{checks.length ? checks.map((item) => <div className={`validation-item ${item.sev}`} key={item.id}><strong>{item.t}</strong><p>{item.d}</p></div>) : <div className='helper-inline'>{editorText.validationOk}</div>}</div><div className='section-header top-gap'><div><div className='eyebrow'>{lang === 'zh' ? '优化建议' : 'Optimization'}</div><h3>{lang === 'zh' ? '优化清单' : 'Optimization Checklist'}</h3></div></div><div className='plain-list top-gap'>{optimizationItems.length ? optimizationItems.map((item) => <div className='helper-inline' key={item}>{item}</div>) : <div className='helper-inline'>{lang === 'zh' ? '当前未发现新增优化项。' : 'No additional optimization items at the moment.'}</div>}</div></div></section> : <section className='card empty-state'>{t.emptyOpen}</section>)}
{view === 'pricing' && <div className='pricing-stack pricing-page'><section className='pricing-header'><div className='page-heading pricing-heading'><div className='eyebrow'>{pricingText.pageEyebrow}</div><h1>{pricingText.heroTitle}</h1><p>{upgradeWhy || pricingText.introFallback}</p></div><div className='hero-actions wrap-actions pricing-actions-center'><label className='mini-panel'>{pricingText.currencyLabel}<select className='inline-select' value={selectedCurrency} onChange={(event) => setCurrency(event.target.value)}><option value='CNY'>CNY</option><option value='USD'>USD</option></select></label><button className='button ghost' onClick={() => nav('help')}>{pricingText.helpCtaLabel}</button><button className='button secondary' onClick={() => contactConsultation()}>{pricingText.contactCtaLabel}</button></div><p className='muted pricing-note'>{pricingText.pricingHint}</p></section><section className='card pricing-status-card'><div className='section-header'><div><div className='eyebrow'>{pricingText.versionStatusLabel}</div><h2>{t.plan}</h2></div></div><div className='helper-strip top-gap'><div><strong>{currentPlanStatusText}</strong><p className='muted'>{currentPlanStatusDescription}</p></div><div><strong>{pricingText.currencyLabel}</strong><p className='muted'>{selectedCurrency}</p></div><div><strong>{pricingText.cycleLabel}</strong><p className='muted'>{pricingText.cards.pro.cycleLabels[displayCycle]}</p></div></div></section><section className='pricing-grid pricing-hero-grid'>{['free', 'pro', 'enterprise'].map((key0) => <div className={`card plan-card pricing-tier ${sessionPlan === key0 ? 'featured' : ''} ${key0 === 'enterprise' ? 'enterprise-tier' : ''}`} key={key0}>{key0 === 'pro' ? <div className='pricing-recommend'>{planCards.pro.recommend}</div> : null}<div className='eyebrow'>{planCards[key0].eyebrow}</div><h2>{planCards[key0].title}</h2>{key0 === 'pro' ? <div className='billing-switcher top-gap'>{['monthly', 'quarterly', 'yearly'].map((option) => <button key={option} className={`segmented ${displayCycle === option ? 'active' : ''}`} onClick={() => setCycle(option)}>{planCards.pro.cycleLabels[option]}{option === 'yearly' ? <span className='billing-badge'>{planCards.pro.yearlyBadge}</span> : null}</button>)}</div> : null}<div className='price'>{getPlanPriceLabel(key0)}</div><button className={`button ${key0 === 'pro' ? 'primary pricing-cta' : key0 === 'enterprise' ? 'secondary pricing-cta' : 'ghost pricing-cta'}`} onClick={() => sub(key0)} disabled={key0 === 'pro' && sessionPlan === 'enterprise'}>{getPlanButtonLabel(key0)}</button><ul className='plain-list pricing-list'>{planItems[key0].map((item) => <li key={item}>{item}</li>)}</ul></div>)}</section><section className='card compare-card'><div className='section-header'><div><div className='eyebrow'>{pricingText.comparisonEyebrow}</div><h2>{pricingText.comparisonTitle}</h2></div><button className='button ghost' onClick={() => nav('help')}>{pricingText.learnPlansLabel}</button></div><div className='compare-table top-gap'><div className='compare-plan-row'><div className='compare-plan-spacer' /><div className='compare-plan-head free'>{planLabel('free', lang)}</div><div className='compare-plan-head pro'>{planLabel('pro', lang)}</div><div className='compare-plan-head enterprise'>{planLabel('enterprise', lang)}</div></div><div className='compare-row compare-head'><div>{t.feature}</div><div>{planLabel('free', lang)}</div><div>{planLabel('pro', lang)}</div><div>{planLabel('enterprise', lang)}</div></div>{PRICING_FEATURES.map((row) => <div className='compare-row' key={row[1]}><div>{lang === 'zh' ? row[0] : row[1]}</div><div><b>{qp(row[2].free)}</b></div><div><b>{qp(row[2].pro)}</b></div><div><b>{qp(row[2].enterprise)}</b></div></div>)}</div></section></div>}
{view === 'subscription' && <section className='workspace-grid subscription-grid'><div className='card subscription-card'><div className='page-heading'><div className='eyebrow'>{subscriptionText.pageEyebrow}</div><h1>{t.subscribe}</h1></div><div className='stack-list top-gap'><div className='helper-inline'><strong>{t.plan}</strong><br />{planLabel(checkout, lang)}</div><div className='helper-inline'><strong>{subscriptionText.billingCycleLabel}</strong><br />{pricingText.cards.pro.cycleLabels[displayCycle]}</div><div className='helper-inline'><strong>{pricingText.currencyLabel}</strong><br />{selectedCurrency}</div><div className='helper-inline'><strong>{lang === 'zh' ? '显示价格' : 'Displayed Price'}</strong><br />{getPlanPriceLabel(checkout)}</div><div className='helper-inline'><strong>{t.email}</strong><br />{email || '--'}</div></div></div><div className='card'><Field label={subscriptionText.billingCycleLabel}><select value={cycle} onChange={(event) => setCycle(event.target.value)}><option value='monthly'>{subscriptionText.monthly}</option><option value='quarterly'>{subscriptionText.quarterly}</option><option value='yearly'>{subscriptionText.yearly}</option></select></Field><Field label={t.email}><input value={email} onChange={(event) => setEmail(event.target.value)} /></Field><div className='hero-actions wrap-actions top-gap'><button className='button ghost' onClick={() => nav('pricing')}>{t.cancel}</button><button className='button primary' onClick={doSub}>{t.confirmSub}</button></div></div></section>}
{view === 'success' && <section className='card success-card accent-card'><div className='page-heading'><div className='eyebrow'>{statusText.successEyebrow}</div><h1>{t.success}</h1></div><div className='success-points'><div><strong>{currentPlanLabel}</strong><p>{getPlanPriceLabel(sessionPlan)}</p></div><div><strong>{t.export}</strong><p>{P[sessionPlan].exp.join(', ').toUpperCase()}</p></div></div><div className='hero-actions wrap-actions'><button className='button primary' onClick={() => nav('dashboard')}>{t.goHome}</button><button className='button ghost' onClick={openFreshIssue}>{t.new}</button></div></section>}
  {view === 'records' && <section className='card records-card'><div className='page-heading'><div className='eyebrow'>{recordsText.pageEyebrow}</div><h1>{t.recordManage}</h1></div><div className='records-toolbar top-gap'><input placeholder={recordsText.searchPlaceholder} value={search} onChange={(event) => setSearch(event.target.value)} /></div><div className='records-list top-gap'>{rows.length ? rows.map((item) => <div className='record-row' key={item.id}><div><strong>{item.title}</strong><p>{item.basic.productName || '--'} / {item.basic.customer || '--'}</p><small>{fmt(item.updatedAt, lang)}</small></div><div className='inline-actions'><div className='status-pill'>{stat(item.status)}</div><button className='button ghost' onClick={() => open(item)}>{t.open}</button><button className='button primary' onClick={() => remove(item.id)}>{t.delete}</button></div></div>) : <div className='empty-state'>{t.emptyRecords}</div>}</div></section>}
  {view === 'help' && <section className='pricing-stack help-page'><div className='page-heading'><div className='eyebrow'>{helpText.pageEyebrow}</div><h1>{helpText.heroTitle}</h1><p>{helpText.heroSubtitle}</p></div><div className='hero-actions wrap-actions'><button className='button primary' onClick={() => nav('pricing')}>{helpText.pricingCta}</button><button className='button ghost' onClick={() => contactConsultation()}>{helpText.contactCta}</button></div><div className='help-grid top-gap'><div><h3>{helpText.overviewTitle}</h3><p>{helpText.overviewDescription}</p></div><div><h3>{helpText.useCasesTitle}</h3><ul className='plain-list'>{helpText.useCases.map((item) => <li key={item}>{item}</li>)}</ul></div><div><h3>{helpText.howTitle}</h3><ol className='ordered-list'>{helpText.howSteps.map((item) => <li key={item}>{item}</li>)}</ol></div><div><h3>{helpText.plansTitle}</h3><ul className='plain-list'>{helpText.plans.map((item) => <li key={item}>{item}</li>)}</ul></div><div><h3>{helpText.outputsTitle}</h3><ul className='plain-list'>{helpText.outputs.map((item) => <li key={item}>{item}</li>)}</ul></div><div><h3>{helpText.usageTitle}</h3><ul className='plain-list'>{helpText.usageNotes.map((item) => <li key={item}>{item}</li>)}</ul></div><div><h3>{helpText.contactTitle}</h3><p>{helpText.contactWebsiteLabel}: {typeof window !== 'undefined' ? window.location.origin : helpText.contactWebsiteText}</p><p>{helpText.contactEmailLabel}: {helpText.contactEmailText}</p><p>{helpText.contactWechatLabel}: {helpText.contactWechatText}</p><p>{helpText.contactBusinessTitle}: {helpText.contactBusinessText}</p></div><div><h3>{helpText.faqTitle}</h3><div className='plain-list'>{helpText.faq.map((item) => <div className='faq-card' key={item.q}><strong>{item.q}</strong><p>{item.a}</p></div>)}</div></div></div></section>}
</main><Modal open={loginOpen} title={t.login} onClose={() => { setLoginOpen(false); setLoginNotice(''); }}><div className='stack-list'><p className='muted'>{lang === 'zh' ? '仅支持邮箱验证码登录。首次登录默认获得 3 次一键AI完整报告和 1 次引导式问题解决试用额度。' : 'Email verification login is required. First-time users receive 3 full AI reports and 1 guided workflow trial.'}</p><Field label={t.email}><input value={email} onChange={(event) => setEmail(event.target.value)} /></Field><Field label={t.code}><input value={code} onChange={(event) => setCode(event.target.value)} /></Field>{loginNotice ? <p className='helper-inline'>{loginNotice}</p> : null}<div className='hero-actions wrap-actions'><button className='button ghost' onClick={send} disabled={Boolean(authBusy)}>{authBusy === 'send' ? (lang === 'zh' ? '发送中...' : 'Sending...') : t.sendCode}</button><button className='button primary' onClick={login} disabled={Boolean(authBusy)}>{authBusy === 'verify' ? (lang === 'zh' ? '登录中...' : 'Signing in...') : t.verify}</button></div></div></Modal><Modal open={exportOpen} title={t.exportSettings} onClose={() => setExportOpen(false)} className='wide-modal'><div className='export-modal-grid'><div className='export-config-stack'><p className='muted'>{t.exportHint}</p><Field label={t.format}><select value={exportFormat} onChange={(event) => setExportFormat(event.target.value)}>{P[sessionPlan].exp.map((format) => <option key={format} value={format}>{format.toUpperCase()}</option>)}</select></Field><label className='mini-panel export-toggle'><input type='checkbox' checked={keepTags} onChange={(event) => setKeepTags(event.target.checked)} /> {t.keepTags}</label><div className='export-meta-grid'><div className='mini-stat-card'><span>{t.sectionCount}</span><strong>{S.length}</strong></div><div className='mini-stat-card'><span>{t.includeTagsLabel}</span><strong>{keepTags ? t.yes : t.no}</strong></div></div><div className='helper-inline top-gap'>{lang === 'zh' ? 'PDF/Word/PPT 将按结构化 8D 报告模板生成。' : 'PDF/Word/PPT will be generated from the structured 8D report layout.'}</div><div className='hero-actions wrap-actions'><button className='button ghost' onClick={() => setExportOpen(false)} disabled={exportBusy}>{t.cancel}</button><button className='button primary' onClick={out} disabled={exportBusy}>{exportBusy ? (lang === 'zh' ? '导出中...' : 'Exporting...') : t.confirmExport}</button></div></div><div className='export-preview-card'><div className='section-header'><div><div className='eyebrow'>{t.exportPreview}</div><h3>{t.reportPreview}</h3></div></div><div className='export-preview-shell top-gap'><div className='export-preview-hero'><strong>{cur?.title || t.untitled}</strong><p>{cur?.basic?.productName || '--'} / {cur?.basic?.customer || '--'}</p><div className='chip-row wrap-actions top-gap'>{(keepTags ? cur?.tags || [] : []).map((tag) => <span className='tag-chip' key={tag}>{tag}</span>)}</div></div><ReportSummaryCard issue={cur} locale={lang} keepTags={keepTags} /><StructuredReportView issue={cur} locale={lang} keepTags={keepTags} /></div></div></div></Modal><Modal open={Boolean(aiOverlay)} title={aiOverlay?.title || ''} onClose={closeAiOverlay}><div className='stack-list'><p className='muted ai-overlay-message'>{aiOverlay?.message}</p><div className='warning-box'>{aiOverlay?.note}</div><div className='hero-actions wrap-actions'><button className='button ghost' onClick={closeAiOverlay}>{aiOverlay?.cancelLabel || (lang === 'zh' ? '关闭并中断' : 'Close and cancel')}</button></div></div></Modal>{toast ? <div className='toast'>{toast}</div> : null}</div>;
}
