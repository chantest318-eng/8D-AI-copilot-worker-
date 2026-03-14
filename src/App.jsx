import React, { startTransition, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { authApi, billingApi, buildSectionPreview, createIssueRecord, DEFAULT_LOGIN_CODE, problemApi, reportApi, validateIssueRecord } from './api/aiClient';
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
  free: { name: 'free', priceZh: '免费', priceEn: 'Free', fl: 3, gl: 1, exp: ['pdf'] },
  pro: { name: 'pro', priceZh: '¥99/月', priceEn: '$99/mo', fl: 10, gl: 3, exp: ['pdf', 'md', 'docx', 'ppt'] },
  enterprise: { name: 'enterprise', priceZh: '即将推出', priceEn: 'Coming Soon', fl: Infinity, gl: Infinity, exp: ['pdf', 'md', 'docx', 'ppt'] },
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
    goodPoints: (Array.isArray(value.goodPoints) ? value.goodPoints : (Array.isArray(value.good_points) ? value.good_points : [])).map((item) => String(item || '').trim()).filter(Boolean),
    improvePoints: (Array.isArray(value.improvePoints) ? value.improvePoints : (Array.isArray(value.improve_points) ? value.improve_points : [])).map((item) => String(item || '').trim()).filter(Boolean),
    missingItems: (Array.isArray(value.missingItems) ? value.missingItems : (Array.isArray(value.missing_items) ? value.missing_items : [])).map((item) => String(item || '').trim()).filter(Boolean),
    measures: (Array.isArray(value.measures) ? value.measures : []).map((item) => String(item || '').trim()).filter(Boolean),
  };
};

const Field = ({ label, wide, children }) => <label className={`field ${wide ? 'span-two' : ''}`}><span>{label}</span>{children}</label>;
const Modal = ({ open, title, onClose, className = '', children }) => open ? <div className='modal-backdrop' onClick={onClose}><div className={`modal-card ${className}`.trim()} onClick={(event) => event.stopPropagation()}><div className='section-header'><h3>{title}</h3><button className='icon-button' onClick={onClose}>x</button></div>{children}</div></div> : null;

export default function App() {
  const debug = dbg();
  const [lang, setLang] = useStore('8d-v4-lang', 'zh');
  const [theme, setTheme] = useStore('8d-v4-theme', 'light');
  const [plan, setPlan] = useStore('8d-v4-plan', 'free');
  const [logged, setLogged] = useStore('8d-v4-logged', debug);
  const [email, setEmail] = useStore('8d-v4-email', '');
  const [usage, setUsage] = useStore('8d-v4-usage', createUsageState());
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
  const [loginOpen, setLoginOpen] = useState(false);
  const [code, setCode] = useState('');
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
  const guideAutoSaveKeyRef = useRef('');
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
  const usageState = useMemo(() => normalizeUsageState(usage, usagePeriod), [usage, usagePeriod]);
  const draft = cloneDraft(draft0);
  const list = useMemo(() => (Array.isArray(items) ? items.filter(Boolean) : []), [items]);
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
  const previewIssue = useMemo(() => createIssueRecord({
    basic: { ...draft },
    locale: lang,
    mode: 'guided',
    issueId: cur?.id,
    createdAt: cur?.createdAt,
    guidedAnswers: { ...resolvedGuide, [step]: String(guide[step] || resolvedGuide[step] || '').trim() },
    title: draft.title || draft.issueDesc?.slice(0, 40) || t.untitled,
  }), [cur?.createdAt, cur?.id, draft, guide, lang, resolvedGuide, step, t.untitled]);
  const guidedPreviewIssue = useMemo(() => mergeGuideSectionDrafts(previewIssue), [previewIssue, guideSectionDrafts, guideSectionOverrides]);
  const previewText = guideSectionDrafts[currentGuideSection] ?? serializeStructuredSection(buildStructuredReport(guidedPreviewIssue, lang, { keepTags }).sections.find((section) => section.code === currentGuideSection)) ?? previewIssue.sections?.[currentGuideSection] ?? cur?.sections?.[currentGuideSection] ?? '';
  const currentGuideInput = guideInputs[step] || '';
  const guideStrengths = currentGuideReview?.goodPoints || [];
  const guideNeedsWork = currentGuideReview?.improvePoints || [];
  const guideMissing = currentGuideReview?.missingItems || [];
  const guideMeasures = currentGuideReview?.measures || [];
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
  useEffect(() => { if (debug && !logged) setLogged(true); }, [debug, logged, setLogged]);
  useEffect(() => {
    const normalized = normalizeUsageState(usage, usagePeriod);
    if (JSON.stringify(normalized) !== JSON.stringify(usage)) {
      setUsage(normalized);
    }
  }, [usage, usagePeriod, setUsage]);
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
    if (view !== 'guided' || !currentGuide || guideBriefs[step] || guideBriefLoading[step]) return undefined;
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
  }, [cur?.id, currentGuide, draft, guideBriefLoading, guideBriefs, lang, step, view]);
  useEffect(() => {
    setGuideAutoSaveState('idle');
  }, [step, cur?.id, view]);

  const nav = (value) => startTransition(() => setView(value));
  const note = (value) => setToast(value);
  const fail = (fallback, error) => {
    const message = error?.message || fallback;
    note(lang === 'zh' ? `${fallback}: ${message}` : message);
  };
  const stat = (status) => ({ draft: lang === 'zh' ? '草稿' : 'Draft', template: t.full, full: t.full, guided: lang === 'zh' ? '引导稿' : 'Guided Draft' }[status] || t.full);
  const setDraft = (patch) => setDraft0((value) => ({ ...cloneDraft(value), ...patch }));
  const gate = (nextIntent) => {
    if (debug || logged) return true;
    setIntent(nextIntent || null);
    setLoginOpen(true);
    return false;
  };
  const left = (kind) => {
    const limit = kind === 'guided' ? P[plan].gl : P[plan].fl;
    if (limit === Infinity) return 'Unlimited';
    const bucket = usageState[plan] || usageState.free;
    return `${Math.max(limit - (bucket[kind] || 0), 0)}`;
  };
  const quota = (kind) => {
    if (debug) return true;
    const limit = kind === 'guided' ? P[plan].gl : P[plan].fl;
    if (limit === Infinity) return true;
    const bucket = usageState[plan] || usageState.free;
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
    setUsage((value) => {
      const next = normalizeUsageState(value, getUsagePeriod());
      const bucket = next[plan] || next.free;
      bucket[kind] = (bucket[kind] || 0) + 1;
      next[plan] = bucket;
      return next;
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
    setItems((value) => {
      const list0 = Array.isArray(value) ? value : [];
      return list0.some((entry) => entry.id === item.id) ? list0.map((entry) => (entry.id === item.id ? item : entry)) : [item, ...list0];
    });
    setCurId(item.id);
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
    setStep('s0');
    nav('editor');
  };
  const openFreshIssue = () => {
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
  const identify = async () => {
    try {
      const response = await problemApi.identifyBasics({ text: draft.naturalInput, locale: lang });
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
    setStep('s0');
    nav('guided');
    note(t.guidedDone);
  };
  const run = async (mode, skipLogin) => {
    const kind = mode === 'guided' ? 'guided' : mode;
    if (!skipLogin && !gate({ kind: 'run', mode })) return;
    if (!quota(kind)) return;
    if (mode === 'guided') {
      useQuota('guided');
      startGuidedIssue();
      return;
    }
    try {
      const response = await problemApi.generateFullReport({ problemId: cur?.id, basic: draft, locale: lang, issueId: cur?.id, createdAt: cur?.createdAt, guidedAnswers: resolvedGuide });
      const item = response.data;
      if (cur?.createdAt) item.createdAt = cur.createdAt;
      item.updatedAt = Date.now();
      saveItem(item);
      useQuota(kind);
      nav('editor');
      note(t.fullDone);
    } catch (error) {
      fail('AI failed', error);
    }
  };
  const req = async (mode) => {
    try {
      const response = await problemApi.checkInfo({ problemId: cur?.id, basic: draft, locale: lang, labels: t });
      if (response.data?.missingFields?.length) {
        setPending(mode);
        nav('info-gap');
        return;
      }
      run(mode);
    } catch (error) {
      if (miss(draft, t).length) {
        setPending(mode);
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
      const response = await problemApi.generateGuidedSection({
        problemId: cur?.id,
        stepCode: currentGuide.key,
        input: currentGuideInput,
        currentSection: previewText,
        basic: draft,
        locale: lang,
      });
      const generated = String(response?.data?.content || '').trim();
      if (!generated) {
        note(guidedText.generateFallback);
        return;
      }
      const aiReview = normalizeGuideAnalysisData(response?.data?.analysis, lang);
      const fallbackReview = buildGuideReview({ stepKey: currentGuide.key, answer: generated, basic: draft, locale: lang });
      const nextReview = (aiReview.goodPoints.length || aiReview.improvePoints.length || aiReview.missingItems.length || aiReview.measures.length)
        ? aiReview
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
        const nextValue = { ...value };
        delete nextValue[currentGuideSection];
        return nextValue;
      });
      setGuideAutoSaveState('saving');
      await persistGuideStep({ showToast: false, answerOverride: generated, sectionTextOverride: generated, markAutoSaved: true });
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
  const sub = (nextPlan, skipLogin) => {
    if (nextPlan === 'free') {
      setPlan('free');
      nav('dashboard');
      return;
    }
    if (!skipLogin && !gate({ kind: 'sub', plan: nextPlan })) return;
    setCheckout(nextPlan);
    setCycle('monthly');
    nav('subscription');
  };
  const send = async () => {
    if (!String(email || '').includes('@')) {
      note('email?');
      return;
    }
    try {
      const response = await authApi.sendEmailCode({ email });
      note(response.message || DEFAULT_LOGIN_CODE);
    } catch (error) {
      fail('Email send failed', error);
    }
  };
  const login = async () => {
    try {
      const response = await authApi.verifyEmailCode({ email, code });
      if (!response.ok) {
        note('code?');
        return;
      }
      setLogged(true);
      setLoginOpen(false);
      note(t.loggedIn);
      const nextIntent = intent;
      setIntent(null);
      if (!nextIntent) return;
      if (nextIntent.kind === 'run') run(nextIntent.mode, true);
      if (nextIntent.kind === 'sub') sub(nextIntent.plan, true);
      if (nextIntent.kind === 'assemble') assemble(true);
    } catch (error) {
      fail('Login failed', error);
    }
  };
  const doSub = async () => {
    try {
      await billingApi.createCheckoutSession({ plan: checkout, cycle, email });
      setPlan(checkout);
      nav('success');
      note(t.subDone);
    } catch (error) {
      fail('Checkout failed', error);
    }
  };
  const out = async () => {
    if (!cur) return;
    const format = P[plan].exp.includes(exportFormat) ? exportFormat : P[plan].exp[0];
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
  const missing = miss(draft, t);
  const planItems = pricingText.planItems;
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
          {guideBriefLoading[step] ? <div className='helper-inline top-gap'>{guidedText.briefLoading}</div> : null}
          <div className='helper-inline top-gap'>
            {displayGuideBrief.summary}
          </div>
          <div className='helper-strip top-gap guided-brief-grid'>
            <div>
              <strong>{lang === 'zh' ? '主要工作' : 'Main Work'}</strong>
              <div className='plain-list top-gap'>
                {(displayGuideBrief.workItems || []).map((item) => <div key={item}>{item}</div>)}
              </div>
            </div>
            <div>
              <strong>{guidedText.hintsTitle}</strong>
              <div className='plain-list top-gap'>
                {(displayGuideBrief.principles || []).map((item) => <div key={item}>{item}</div>)}
              </div>
            </div>
            <div>
              <strong>{lang === 'zh' ? '输出要求' : 'Deliverables'}</strong>
              <div className='plain-list top-gap'>
                {(displayGuideBrief.deliverables || []).map((item) => <div key={item}>{item}</div>)}
              </div>
            </div>
          </div>
        </div>
        <div className='guided-block top-gap'>
          <div className='section-header'>
            <div>
              <div className='eyebrow'>{guidedText.generateTitle}</div>
              <h3>{guidedText.inputTitle}</h3>
              <p className='muted'>{guidedText.inputHelper}</p>
            </div>
            <button className='button secondary' onClick={generateGuideSection} disabled={guideGenerateBusy}>
              {guideGenerateBusy ? guidedText.generateBusy : guidedText.generateAction}
            </button>
          </div>
          <textarea className='top-gap guided-supplement-area' placeholder={guidedText.inputPlaceholder} value={currentGuideInput} onChange={(event) => setGuideInputs((value) => ({ ...value, [step]: event.target.value }))} />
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
            <div className='guided-preview-tip'>{guidedText.previewEditableHint}</div>
            <StructuredReportView
              issue={guidedPreviewIssue}
              locale={lang}
              keepTags={keepTags}
              sectionCode={currentGuideSection}
              editable
              onSectionChange={updateGuideSectionOverride}
            />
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

  return <div className='app-shell'><div className='background-grid' /><header className='topbar'><button className='brand' onClick={() => nav('dashboard')}><div className='brand-mark'>8D</div><div><strong>{lang === 'zh' ? '8D问题解决AI助手' : '8D AI Copilot'}</strong><small>{lang === 'zh' ? '制造业问题解决工具' : 'Manufacturing issue-solving tool'}</small></div></button><nav className='topnav'><button className={`nav-button ${view === 'dashboard' ? 'nav-active' : ''}`} onClick={() => nav('dashboard')}>{t.home}</button><button className={`nav-button ${view === 'new-issue' ? 'nav-active' : ''}`} onClick={openFreshIssue}>{t.new}</button><button className={`nav-button ${view === 'records' ? 'nav-active' : ''}`} onClick={() => nav('records')}>{t.records}</button><button className={`nav-button ${view === 'pricing' ? 'nav-active' : ''}`} onClick={() => nav('pricing')}>{t.pricing}</button><button className={`nav-button ${view === 'help' ? 'nav-active' : ''}`} onClick={() => nav('help')}>{t.help}</button></nav><div className='header-actions'><button className='mini-panel' onClick={() => setLang((value) => value === 'zh' ? 'en' : 'zh')}>{t.language} <strong>{lang === 'zh' ? 'ZH' : 'EN'}</strong></button><button className='mini-panel' onClick={() => setTheme((value) => value === 'light' ? 'dark' : 'light')}>{theme === 'light' ? t.light : t.dark}</button><div className='plan-badge current-plan'>{t.plan}: {t[plan]}</div>{debug ? <div className='plan-badge debug-badge'>{t.debug}</div> : logged ? <button className='button ghost' onClick={() => setLogged(false)}>{t.logout}</button> : <button className='button primary' onClick={() => setLoginOpen(true)}>{t.login}</button>}</div></header><main className='page-shell'>
  {view === 'dashboard' && <div className='pricing-stack'><section className='card hero-card accent-card'><div className='hero-copy'><div className='eyebrow'>{dashboardText.eyebrow}</div><h1>{dashboardText.title}</h1><p>{dashboardText.description}</p><div className='hero-actions wrap-actions'><button className='button primary' onClick={openFreshIssue}>{t.genFull}</button><button className='button secondary' onClick={openFreshIssue}>{t.guided}</button></div>{debug ? <p className='helper-inline debug-text'>{dashboardText.debugHint}</p> : null}</div><div className='hero-metrics'><div className='stat-card'><div className='eyebrow'>{t.plan}</div><strong>{t[plan]}</strong></div><div className='stat-card'><div className='eyebrow'>{t.recent}</div><strong>{recent.length}</strong></div><div className='stat-card'><div className='eyebrow'>{t.quota}</div><strong>{`${t.full}: ${left('full')} / ${t.flow}: ${left('guided')}`}</strong></div></div></section><section className='dashboard-grid'><div className='card recent-card'><div className='section-header'><div><div className='eyebrow'>{dashboardText.recordsEyebrow}</div><h2>{t.recent}</h2></div><button className='link-button' onClick={() => nav('records')}>{t.allRecords}</button></div><div className='issue-list top-gap'>{recent.length ? recent.map((item) => <button className='issue-row' key={item.id} onClick={() => open(item)}><div><strong>{item.title}</strong><p>{item.basic.productName || item.basic.customer || '--'}</p></div><div className='issue-meta'><div className='status-pill'>{stat(item.status)}</div><small>{fmt(item.updatedAt, lang)}</small></div></button>) : <div className='empty-state'>{t.emptyRecords}</div>}</div></div><div className='card'><div className='section-header'><div><div className='eyebrow'>{dashboardText.quotaEyebrow}</div><h2>{t.quota}</h2></div></div><div className='stack-list top-gap'><div className='helper-inline'><strong>{t.full}</strong><br />{left('full')}</div><div className='helper-inline'><strong>{t.flow}</strong><br />{left('guided')}</div><div className='helper-inline'><strong>{t.pricing}</strong><br />{plan === 'pro' ? (lang === 'zh' ? '专业版按月刷新' : 'Resets monthly for Pro') : (lang === 'zh' ? '基础版试用' : 'Basic trial quota')}</div></div></div></section></div>}
  {view === 'new-issue' && <section className='workspace-grid single-column'><div className='page-heading'><div className='eyebrow'>{newIssueText.pageEyebrow}</div><h1>{t.newTitle}</h1></div><div className='card form-card'><div className='section-header'><div><h2>{t.natural}</h2><p className='muted'>{newIssueText.helper}</p></div><button className='button secondary' onClick={identify}>{t.identify}</button></div><textarea value={draft.naturalInput} onChange={(event) => setDraft({ naturalInput: event.target.value })} /></div><div className='card form-card'><div className='grid-two compact-gap'><Field label={t.title}><input value={draft.title} onChange={(event) => setDraft({ title: event.target.value })} /></Field><Field label={t.product}><input value={draft.productName} onChange={(event) => setDraft({ productName: event.target.value })} /></Field><Field label={t.part}><input value={draft.partNo} onChange={(event) => setDraft({ partNo: event.target.value })} /></Field><Field label={t.customer}><input value={draft.customer} onChange={(event) => setDraft({ customer: event.target.value })} /></Field><Field label={t.date}><input type='date' value={draft.foundDate} onChange={(event) => setDraft({ foundDate: event.target.value })} /></Field><Field label={t.location}><input value={draft.foundLocation} onChange={(event) => setDraft({ foundLocation: event.target.value })} /></Field><Field wide label={t.issue}><textarea value={draft.issueDesc} onChange={(event) => setDraft({ issueDesc: event.target.value })} /></Field><Field label={t.standard}><textarea value={draft.standardDesc} onChange={(event) => setDraft({ standardDesc: event.target.value })} /></Field><Field label={t.actual}><textarea value={draft.actualDesc} onChange={(event) => setDraft({ actualDesc: event.target.value })} /></Field><Field label={t.scope}><input value={draft.lotScope} onChange={(event) => setDraft({ lotScope: event.target.value })} /></Field><Field label={t.risk}><select value={draft.riskLevel} onChange={(event) => setDraft({ riskLevel: event.target.value })}>{RK.map((item) => <option key={item[0]} value={item[0]}>{pick(RK, item[0], lang)}</option>)}</select></Field><Field label={t.templateGroup}><select value={draft.templateGroup} onChange={(event) => setDraft({ templateGroup: event.target.value })}>{TM.map((item) => <option key={item[0]} value={item[0]}>{pick(TM, item[0], lang)}</option>)}</select></Field><Field label={t.contain}><textarea value={draft.containmentDesc} onChange={(event) => setDraft({ containmentDesc: event.target.value })} /></Field><Field label={t.cause}><textarea value={draft.clueDesc} onChange={(event) => setDraft({ clueDesc: event.target.value })} /></Field><Field wide label={t.action}><textarea value={draft.actionDesc} onChange={(event) => setDraft({ actionDesc: event.target.value })} /></Field></div><div className='helper-strip'><div><strong>{t.summary}</strong><p className='muted'>{draft.title || t.untitled}</p></div><div><strong>{t.risk}</strong><p className='muted'>{pick(RK, draft.riskLevel, lang)}</p></div><div><strong>{t.templateGroup}</strong><p className='muted'>{pick(TM, draft.templateGroup, lang)}</p></div></div><div className='hero-actions wrap-actions'><button className='button ghost' onClick={saveDraft}>{t.save}</button><button className='button primary' onClick={() => req('full')}>{t.genFull}</button><button className='button secondary' onClick={() => req('guided')}>{t.guided}</button></div></div></section>}
  {view === 'info-gap' && <section className='card warning-card'><div className='page-heading'><div className='eyebrow'>{statusText.gapEyebrow}</div><h1>{t.gap}</h1></div><div className='plain-list top-gap'>{missing.map((item) => <div className='validation-item warning' key={item}><strong>{item}</strong></div>)}</div><div className='hero-actions wrap-actions'><button className='button ghost' onClick={() => nav('new-issue')}>{t.back}</button><button className='button primary' onClick={cont}>{t.continue}</button></div></section>}
  {guidedView}
  {view === 'editor' && (cur ? <section className='workspace-grid editor-layout'><div className='card'><div className='page-heading'><div className='eyebrow'>{stat(cur.status)}</div><h1>{t.editor}</h1></div><div className='stack-list top-gap'><div className='helper-inline'><strong>{cur.title}</strong><br />{cur.basic.productName || '--'}</div><div className='helper-inline'><strong>{t.updated}</strong><br />{fmt(cur.updatedAt, lang)}</div><div className='helper-inline'><strong>{t.risk}</strong><br />{pick(RK, cur.basic.riskLevel, lang)}</div></div><div className='hero-actions wrap-actions top-gap'><button className='button ghost' onClick={() => nav('new-issue')}>{t.back}</button>{hasGuidedDraft ? <button className='button secondary' onClick={() => enterGuided(cur)}>{guidedText.openGuided}</button> : null}<button className='button primary' onClick={() => setExportOpen(true)}>{t.export}</button></div><div className='section-header top-gap'><div><div className='eyebrow'>{editorText.previewEyebrow}</div><h3>{lang === 'zh' ? '报告摘要' : 'Report Summary'}</h3></div></div><ReportSummaryCard issue={cur} locale={lang} keepTags={keepTags} /></div><div className='card'><div className='section-header'><div><div className='eyebrow'>{editorText.sectionEyebrow}</div><h2>{cur.title}</h2></div></div><div className='editor-section-tabs top-gap'>{S.map(([code0]) => <button key={code0} className={`segmented ${editorSection === code0 ? 'active' : ''}`} onClick={() => setEditorSection(code0)}>{code0}</button>)}</div><div className='editor-workspace top-gap'>{S.map(([code0]) => <div className={`editor-section-panel ${editorSection === code0 ? 'active' : ''}`} key={code0}><div className='section-card enhanced-section-card'><div className='section-header'><strong>{code0} {sectionTitle(code0, lang)}</strong></div><StructuredReportView issue={cur} locale={lang} keepTags={keepTags} sectionCode={code0} /></div></div>)}</div></div><div className='card'><div className='section-header'><div><div className='eyebrow'>{t.validation}</div><h2>{t.validation}</h2></div></div><div className='validation-list top-gap'>{checks.length ? checks.map((item) => <div className={`validation-item ${item.sev}`} key={item.id}><strong>{item.t}</strong><p>{item.d}</p></div>) : <div className='helper-inline'>{editorText.validationOk}</div>}</div><div className='section-header top-gap'><div><div className='eyebrow'>{lang === 'zh' ? '优化建议' : 'Optimization'}</div><h3>{lang === 'zh' ? '优化清单' : 'Optimization Checklist'}</h3></div></div><div className='plain-list top-gap'>{optimizationItems.length ? optimizationItems.map((item) => <div className='helper-inline' key={item}>{item}</div>) : <div className='helper-inline'>{lang === 'zh' ? '当前未发现新增优化项。' : 'No additional optimization items at the moment.'}</div>}</div></div></section> : <section className='card empty-state'>{t.emptyOpen}</section>)}
  {view === 'pricing' && <div className='pricing-stack pricing-page'><section className='pricing-header'><div className='page-heading pricing-heading'><div className='eyebrow'>{pricingText.pageEyebrow}</div><h1>{t.pricingTitle}</h1><p>{upgradeWhy || pricingText.introFallback}</p></div></section><section className='pricing-grid pricing-hero-grid'>{['free', 'pro', 'enterprise'].map((key0) => <div className={`card plan-card pricing-tier ${plan === key0 ? 'featured' : ''}`} key={key0}>{key0 === 'pro' ? <div className='pricing-recommend'>{lang === 'zh' ? '推荐' : 'Recommended'}</div> : null}<div className='eyebrow'>{key0 === 'enterprise' ? (lang === 'zh' ? '团队版（预留）' : 'Team (Reserved)') : t[key0]}</div><h2>{key0 === 'enterprise' ? (lang === 'zh' ? '即将推出' : 'Coming Soon') : t[key0]}</h2><div className='price'>{lang === 'zh' ? P[key0].priceZh : P[key0].priceEn}</div><button className={`button ${key0 === 'pro' ? 'primary pricing-cta' : 'ghost pricing-cta'}`} onClick={() => sub(key0)}>{key0 === 'free' ? (lang === 'zh' ? '开始使用' : 'Get Started') : key0 === 'pro' ? t.upgrade : (lang === 'zh' ? '预约' : 'Reserve')}</button><ul className='plain-list pricing-list'>{planItems[key0].map((item) => <li key={item}>{item}</li>)}</ul></div>)}</section><section className='card compare-card'><div className='section-header'><div><div className='eyebrow'>{pricingText.comparisonEyebrow}</div><h2>{t.compare}</h2></div></div><div className='compare-table top-gap'><div className='compare-plan-row'><div className='compare-plan-spacer' /><div className='compare-plan-head free'>{t.free}</div><div className='compare-plan-head pro'>{t.pro}</div><div className='compare-plan-head enterprise'>{lang === 'zh' ? '团队版（预留）' : 'Team (Reserved)'}</div></div><div className='compare-row compare-head'><div>{t.feature}</div><div>{t.free}</div><div>{t.pro}</div><div>{lang === 'zh' ? '团队版（预留）' : 'Team (Reserved)'}</div></div>{PRICING_FEATURES.map((row) => <div className='compare-row' key={row[1]}><div>{lang === 'zh' ? row[0] : row[1]}</div><div><b>{qp(row[2].free)}</b></div><div><b>{qp(row[2].pro)}</b></div><div><b>{qp(row[2].enterprise)}</b></div></div>)}</div></section></div>}
  {view === 'subscription' && <section className='workspace-grid subscription-grid'><div className='card subscription-card'><div className='page-heading'><div className='eyebrow'>{subscriptionText.pageEyebrow}</div><h1>{t.subscribe}</h1></div><div className='stack-list top-gap'><div className='helper-inline'><strong>{t.plan}</strong><br />{t[checkout]}</div><div className='helper-inline'><strong>{t.email}</strong><br />{email || '--'}</div></div></div><div className='card'><Field label={subscriptionText.billingCycleLabel}><select value={cycle} onChange={(event) => setCycle(event.target.value)}><option value='monthly'>{subscriptionText.monthly}</option><option value='yearly'>{subscriptionText.yearly}</option></select></Field><Field label={t.email}><input value={email} onChange={(event) => setEmail(event.target.value)} /></Field><div className='hero-actions wrap-actions top-gap'><button className='button ghost' onClick={() => nav('pricing')}>{t.cancel}</button><button className='button primary' onClick={doSub}>{t.confirmSub}</button></div></div></section>}
  {view === 'success' && <section className='card success-card accent-card'><div className='page-heading'><div className='eyebrow'>{statusText.successEyebrow}</div><h1>{t.success}</h1></div><div className='success-points'><div><strong>{t[plan]}</strong><p>{lang === 'zh' ? P[plan].priceZh : P[plan].priceEn}</p></div><div><strong>{t.export}</strong><p>{P[plan].exp.join(', ').toUpperCase()}</p></div></div><div className='hero-actions wrap-actions'><button className='button primary' onClick={() => nav('dashboard')}>{t.goHome}</button><button className='button ghost' onClick={openFreshIssue}>{t.new}</button></div></section>}
  {view === 'records' && <section className='card records-card'><div className='page-heading'><div className='eyebrow'>{recordsText.pageEyebrow}</div><h1>{t.recordManage}</h1></div><div className='records-toolbar top-gap'><input placeholder={recordsText.searchPlaceholder} value={search} onChange={(event) => setSearch(event.target.value)} /></div><div className='records-list top-gap'>{rows.length ? rows.map((item) => <div className='record-row' key={item.id}><div><strong>{item.title}</strong><p>{item.basic.productName || '--'} / {item.basic.customer || '--'}</p><small>{fmt(item.updatedAt, lang)}</small></div><div className='inline-actions'><div className='status-pill'>{stat(item.status)}</div><button className='button ghost' onClick={() => open(item)}>{t.open}</button><button className='button primary' onClick={() => remove(item.id)}>{t.delete}</button></div></div>) : <div className='empty-state'>{t.emptyRecords}</div>}</div></section>}
  {view === 'help' && <section className='pricing-stack'><div className='page-heading'><div className='eyebrow'>{helpText.pageEyebrow}</div><h1>{t.helpTitle}</h1></div><div className='help-grid'><div><h3>{t.about}</h3><p>{helpText.aboutDescription}</p></div><div><h3>{t.usage}</h3><p>{helpText.usageDescription}</p></div><div><h3>{t.contact}</h3><p>{t.profile}: {helpText.profileUrl}</p><p>{t.email}: {helpText.emailPlaceholder}</p><p>{t.wechat}: {helpText.wechatPlaceholder}</p></div><div><h3>{t.debug}</h3><p>{helpText.debugDescription}</p></div></div></section>}
</main><Modal open={loginOpen} title={t.login} onClose={() => setLoginOpen(false)}><div className='stack-list'><p className='muted'>{t.loginHint}</p><Field label={t.email}><input value={email} onChange={(event) => setEmail(event.target.value)} /></Field><Field label={t.code}><input value={code} onChange={(event) => setCode(event.target.value)} /></Field><p className='helper-inline'>MVP code: {DEFAULT_LOGIN_CODE}</p><div className='hero-actions wrap-actions'><button className='button ghost' onClick={send}>{t.sendCode}</button><button className='button primary' onClick={login}>{t.verify}</button></div></div></Modal><Modal open={exportOpen} title={t.exportSettings} onClose={() => setExportOpen(false)} className='wide-modal'><div className='export-modal-grid'><div className='export-config-stack'><p className='muted'>{t.exportHint}</p><Field label={t.format}><select value={exportFormat} onChange={(event) => setExportFormat(event.target.value)}>{P[plan].exp.map((format) => <option key={format} value={format}>{format.toUpperCase()}</option>)}</select></Field><label className='mini-panel export-toggle'><input type='checkbox' checked={keepTags} onChange={(event) => setKeepTags(event.target.checked)} /> {t.keepTags}</label><div className='export-meta-grid'><div className='mini-stat-card'><span>{t.sectionCount}</span><strong>{S.length}</strong></div><div className='mini-stat-card'><span>{t.includeTagsLabel}</span><strong>{keepTags ? t.yes : t.no}</strong></div></div><div className='helper-inline top-gap'>{lang === 'zh' ? 'PDF/Word/PPT 将按结构化 8D 报告模板生成。' : 'PDF/Word/PPT will be generated from the structured 8D report layout.'}</div><div className='hero-actions wrap-actions'><button className='button ghost' onClick={() => setExportOpen(false)} disabled={exportBusy}>{t.cancel}</button><button className='button primary' onClick={out} disabled={exportBusy}>{exportBusy ? (lang === 'zh' ? '导出中...' : 'Exporting...') : t.confirmExport}</button></div></div><div className='export-preview-card'><div className='section-header'><div><div className='eyebrow'>{t.exportPreview}</div><h3>{t.reportPreview}</h3></div></div><div className='export-preview-shell top-gap'><div className='export-preview-hero'><strong>{cur?.title || t.untitled}</strong><p>{cur?.basic?.productName || '--'} / {cur?.basic?.customer || '--'}</p><div className='chip-row wrap-actions top-gap'>{(keepTags ? cur?.tags || [] : []).map((tag) => <span className='tag-chip' key={tag}>{tag}</span>)}</div></div><ReportSummaryCard issue={cur} locale={lang} keepTags={keepTags} /><StructuredReportView issue={cur} locale={lang} keepTags={keepTags} /></div></div></div></Modal>{toast ? <div className='toast'>{toast}</div> : null}</div>;
}
