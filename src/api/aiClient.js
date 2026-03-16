import { AI_MODELS, AI_RUNTIME, apiRoutes, buildApiUrl, getAiModel, getAiProviders, shouldUseRemoteApi } from '../config/aiRuntime.js';
import { buildGuidedStepPrompt as buildSharedGuidedStepPrompt, getPromptCatalog } from '../../shared/promptRegistry.js';

export const DEFAULT_LOGIN_CODE = AI_RUNTIME.debugLoginCode;
let ACTIVE_ACTOR = null;

const TEMPLATE_OPTIONS = [
  ['mfg', '\u5236\u9020\u4e1a\u901a\u7528\u6a21\u677f', 'Manufacturing General'],
  ['auto', '\u6c7d\u8f66\u96f6\u90e8\u4ef6\u6a21\u677f', 'Automotive Supplier'],
  ['elec', '\u7535\u5b50\u88c5\u914d\u6a21\u677f', 'Electronics Assembly'],
  ['cust', '\u5ba2\u8bc9\u5904\u7406\u6a21\u677f', 'Customer Complaint'],
];

const RISK_OPTIONS = [
  ['normal', '\u4e00\u822c', 'Normal'],
  ['major', '\u91cd\u5927', 'Major'],
  ['safety', '\u5b89\u5168', 'Safety'],
  ['line_stop', '\u505c\u7ebf', 'Line Stop'],
  ['customer_escalation', '\u5ba2\u6237\u5347\u7ea7', 'Customer Escalation'],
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

async function request(path, options = {}) {
  const response = await fetch(buildApiUrl(path), {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  if (!response.ok) {
    const fallback = await response.text().catch(() => 'Request failed');
    throw new Error(fallback || `Request failed with status ${response.status}`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return response.json();
  }
  return response.text();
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
    /(?:\u96f6\u4ef6\u53f7|\u6599\u53f7|\u96f6\u4ef6\u7de8\u865f|\u96f6\u4ef6\u7f16\u53f7|part\s*no\.?|part number|pn)\s*[:\uFF1A]?\s*([A-Za-z0-9][A-Za-z0-9\s\-_/().]*)/i,
    /[(\uFF08]\s*(?:\u96f6\u4ef6\u53f7|\u6599\u53f7|part\s*no\.?)\s*[:\uFF1A]?\s*([A-Za-z0-9][A-Za-z0-9\s\-_/().]*)\s*[)\uFF09]/i,
  ]);

  const productName = firstHit(source, [
    /(?:\u751f\u4ea7\u7684|\u751f\u4ea7\u4e4b|\u751f\u4ea7)([^\uFF0C\u3002\uFF1B,;]+?)(?:[(\uFF08]\s*(?:\u96f6\u4ef6\u53f7|\u6599\u53f7|part\s*no\.?)|\u5b58\u5728|\u51fa\u73b0|\u53d1\u751f)/,
    /(?:\u4ea7\u54c1|\u7269\u6599|\u96f6\u4ef6|\u7ec4\u4ef6)\s*[:\uFF1A]?\s*([^\uFF0C\u3002\uFF1B,;]+)/,
  ]);

  let customer = firstHit(source, [
    /customer\s*[:\uFF1A]\s*([^\n,\uFF0C\u3002\uFF1B;]+)/i,
    /\u5ba2\u6237\s*[:\uFF1A]\s*([^\n,\uFF0C\u3002\uFF1B;]+)/,
    /([^\s\uFF0C,\u3002\uFF1B;]+\u5ba2\u6237)(?:\u6295\u8bc9|\u53cd\u9988|\u53cd\u6620)?/,
  ]);
  if (!customer && /\u5ba2\u6237\u6295\u8bc9|\u5ba2\u6237\u53cd\u9988|\u5ba2\u6237\u53cd\u6620|\u5ba2\u8bc9/.test(source)) {
    customer = '\u5ba2\u6237\u6295\u8bc9';
  }

  const foundLocation = firstHit(source, [
    /location\s*[:\uFF1A]?\s*([^\n,\uFF0C\u3002\uFF1B;]+)/i,
    /\u53d1\u73b0\u5730\u70b9\s*[:\uFF1A]?\s*([^\n,\uFF0C\u3002\uFF1B;]+)/,
    /(\u5ba2\u6237\u73b0\u573a|\u5ba2\u6237\u7aef|\u4ea7\u7ebf\u73b0\u573a|\u88c5\u914d\u7ebf|\u4ea7\u7ebf|\u73b0\u573a)/,
  ]);

  const foundDate = firstHit(source, [
    /(\d{4}[/-]\d{1,2}[/-]\d{1,2})/,
    /(\d{4}\u5e74\d{1,2}\u6708\d{1,2}\u65e5)/,
  ])
    .replace(/\u5e74|\u6708/g, '-')
    .replace(/\u65e5/g, '')
    .replace(/\//g, '-');

  const issueClause = firstHit(source, [
    /(?:\u5b58\u5728|\u51fa\u73b0|\u53d1\u751f)([^\uFF0C\u3002\uFF1B;]+?(?:\u7f3a\u9677|\u5f02\u5e38|\u4e0d\u826f|\u95ee\u9898|\u504f\u5dee|\u5931\u6548|\u4e0d\u8db3|\u677e\u8131|\u7834\u635f|\u8d85\u5dee))/,
    /([^\uFF0C\u3002\uFF1B;]+?(?:\u7f3a\u9677|\u5f02\u5e38|\u4e0d\u826f|\u95ee\u9898|\u504f\u5dee|\u5931\u6548|\u4e0d\u8db3|\u677e\u8131|\u7834\u635f|\u8d85\u5dee))/,
  ]);

  const actualMetric = firstHit(source, [
    /(?:\u5b9e\u9645|\u5b9e\u6d4b|\u6d4b\u5f97|\u68c0\u6d4b\u5230|\u68c0\u6d4b\u7ed3\u679c\u4e3a|\u7ed3\u679c\u4e3a|\u4ec5\u4e3a)\s*([^\uFF0C\u3002\uFF1B;]+?(?:\u6beb\u7c73|mm|cm|%|pcs|\u4ef6|\u4e2a))/i,
    /([<>\u2264\u2265]?\s*\d+(?:\.\d+)?\s*(?:\u6beb\u7c73|mm|cm|%|pcs|\u4ef6|\u4e2a))/i,
  ]);

  const standardMetric = firstHit(source, [
    /(?:\u4f4e\u4e8e|\u5c0f\u4e8e|\u672a\u8fbe\u5230|\u4e0d\u6ee1\u8db3|\u4e0d\u7b26\u5408)\s*([^\uFF0C\u3002\uFF1B;]+?(?:\u6807\u51c6|\u8981\u6c42|\u89c4\u8303))/,
    /(?:\u5408\u683c\u6807\u51c6|\u6807\u51c6\u8981\u6c42|\u89c4\u8303\u8981\u6c42|\u8981\u6c42\u4e3a|\u5e94\u4e3a|\u9700\u8fbe\u5230)\s*([^\uFF0C\u3002\uFF1B;]+)/,
  ]);

  const actualDesc = actualMetric
    ? /\u5b9e\u9645|\u5b9e\u6d4b|\u7ed3\u679c/.test(actualMetric)
      ? actualMetric
      : `\u5b9e\u9645\u7ed3\u679c\u4e3a${actualMetric}`
    : '';

  const standardDesc = standardMetric
    ? /\u6807\u51c6|\u8981\u6c42|\u89c4\u8303/.test(standardMetric)
      ? standardMetric
      : `\u5e94\u6ee1\u8db3${standardMetric}`
    : '';

  const issueCore = issueClause ? issueClause.replace(/^\u5b58\u5728/, '') : '';
  const title = cleanValue([productName, issueCore].filter(Boolean).join('')).slice(0, 40);
  const issueDesc = cleanValue(
    [
      productName ? `${productName}${issueClause || ''}` : issueClause || sentence,
      actualDesc,
      standardDesc,
    ]
      .filter(Boolean)
      .join('\uFF0C')
  );

  const clueDesc = cleanValue(
    [issueClause, actualDesc, standardDesc, sentence.length > 160 ? sentence.slice(0, 160) : '']
      .filter(Boolean)
      .join('\uFF1B')
  );

  const lotScope = firstHit(source, [
    /(?:\u6279\u6b21|\u8303\u56f4|\u6d89\u53ca|\u5f71\u54cd)\s*[:\uFF1A]?\s*([^\n\u3002\uFF1B;]+)/,
    /(\u5e93\u5b58|\u5728\u5236\u54c1|\u5df2\u51fa\u8d27|\u5ba2\u6237\u7aef\u5e93\u5b58|\u751f\u4ea7\u6279\u6b21[^\n\u3002\uFF1B;]*)/,
  ]);

  const containmentDesc = firstHit(source, [
    /(?:\u5df2\u91c7\u53d6|\u5df2\u6267\u884c|\u4e34\u65f6\u63aa\u65bd|\u56f4\u5835\u63aa\u65bd|\u904f\u5236\u63aa\u65bd)\s*[:\uFF1A]?\s*([^\n\u3002\uFF1B;]+)/,
  ]);

  const riskLevel = /\u5ba2\u6237\u6295\u8bc9|\u5ba2\u6237\u53cd\u9988|\u5ba2\u6237\u53cd\u6620|\u5ba2\u8bc9/.test(source)
    ? 'customer_escalation'
    : /\u5b89\u5168|\u4f24\u5bb3|\u6cd5\u89c4/.test(source)
      ? 'safety'
      : /\u505c\u7ebf|\u505c\u4ea7/.test(source)
        ? 'line_stop'
        : /\u91cd\u5927|\u4e25\u91cd/.test(source)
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

  if (!merged.foundLocation && /\u5ba2\u6237\u6295\u8bc9|\u5ba2\u6237\u53cd\u9988|\u5ba2\u6237\u53cd\u6620|\u5ba2\u8bc9/.test(seedText)) {
    merged.foundLocation = normalized === 'zh' ? '\u5ba2\u6237\u73b0\u573a' : 'Customer site';
  }

  if (!merged.riskLevel && /\u5ba2\u6237\u6295\u8bc9|\u5ba2\u6237\u53cd\u9988|\u5ba2\u6237\u53cd\u6620|\u5ba2\u8bc9/.test(seedText)) {
    merged.riskLevel = 'customer_escalation';
  }

  return merged;
}

function wrapTag(text, tag) {
  const value = cleanValue(text);
  if (!value) {
    return '';
  }
  return value.startsWith("\u3010") ? value : tag + value;
}

function pendingText(zh, text) {
  return wrapTag(text || (zh ? "\u5f85\u786e\u8ba4" : "Pending confirmation"), "\u3010\u5f85\u786e\u8ba4\u3011");
}

function assumeText(text, enabled) {
  return enabled ? wrapTag(text, "\u3010AI\u5047\u8bbe\u3011") : cleanValue(text);
}

function manualText(text, enabled) {
  return enabled ? wrapTag(text, "\u3010\u5f85\u4eba\u5de5\u6838\u5b9e\u3011") : cleanValue(text);
}

function deriveCausePack(seed, zh) {
  if (/\u94c6\u63a5/.test(seed)) {
    return zh
      ? {
          occurrence: "\u63a8\u6d4b\u94c6\u63a5\u884c\u7a0b\u3001\u538b\u529b\u6216\u5de5\u88c5\u78e8\u635f\u5f02\u5e38\uff0c\u5bfc\u81f4\u94c6\u63a5\u91cf\u4e0d\u8db3",
          escape: "\u63a8\u6d4b\u5173\u952e\u5c3a\u5bf8\u672a\u7eb3\u5165\u9996\u4ef6\u3001\u5de1\u68c0\u6216\u51fa\u8d27\u5224\u5b9a\u6761\u4ef6",
          actionOccurrence: "\u91cd\u65b0\u6807\u5b9a\u94c6\u63a5\u53c2\u6570\u3001\u5de5\u88c5\u72b6\u6001\u548c\u70b9\u68c0\u9891\u6b21\uff0c\u5e76\u9501\u5b9a\u5408\u683c\u53c2\u6570\u7a97\u53e3",
          actionEscape: "\u5c06\u94c6\u9489\u76f4\u5f84\u7eb3\u5165\u9996\u4ef6\u3001\u8fc7\u7a0b\u5de1\u68c0\u548c\u51fa\u8d27\u62bd\u68c0\u63a7\u5236\u70b9",
          validationMetric: "\u94c6\u9489\u76f4\u5f84\u3001\u4e0d\u826f\u7387\u3001\u5ba2\u8bc9\u8d8b\u52bf",
          systemUpdate: "PFMEA\u3001\u63a7\u5236\u8ba1\u5212\u3001\u68c0\u9a8c\u89c4\u8303\u548c\u8bbe\u5907\u70b9\u68c0\u8868",
        }
      : {
          occurrence: "Probable riveting stroke, pressure, or fixture wear deviation caused insufficient riveting.",
          escape: "Probable miss because the key diameter was not embedded in first-piece, patrol, or shipment criteria.",
          actionOccurrence: "Re-calibrate riveting parameters, fixture checks, and locked setup verification.",
          actionEscape: "Add rivet diameter to first-piece, patrol inspection, and outgoing audit control points.",
          validationMetric: "Rivet diameter, defect rate, and complaint trend",
          systemUpdate: "PFMEA, control plan, inspection standard, and equipment check sheet",
        };
  }
  return zh
    ? {
        occurrence: "\u63a8\u6d4b\u5173\u952e\u5de5\u827a\u53c2\u6570\u3001\u5de5\u88c5\u72b6\u6001\u6216\u4f5c\u4e1a\u6267\u884c\u5b58\u5728\u504f\u5dee",
        escape: "\u63a8\u6d4b\u5f53\u524d\u68c0\u9a8c\u6807\u51c6\u3001\u9891\u6b21\u6216\u9632\u9519\u673a\u5236\u672a\u80fd\u62e6\u622a\u8be5\u7c7b\u504f\u5dee",
        actionOccurrence: "\u91cd\u65b0\u786e\u8ba4\u5173\u952e\u53c2\u6570\u3001\u5de5\u88c5\u4fdd\u517b\u4e0e\u4f5c\u4e1a\u6267\u884c\u8981\u6c42",
        actionEscape: "\u5f3a\u5316\u5173\u952e\u7279\u6027\u62bd\u68c0\u3001\u5f02\u5e38\u54cd\u5e94\u548c\u9632\u9519\u673a\u5236\u8986\u76d6",
        validationMetric: "\u5173\u952e\u5c3a\u5bf8\u6216\u6027\u80fd\u6307\u6807\u3001\u4e0d\u826f\u7387\u3001\u5ba2\u8bc9\u8d8b\u52bf",
        systemUpdate: "SOP\u3001\u68c0\u9a8c\u6807\u51c6\u3001PFMEA\u3001\u63a7\u5236\u8ba1\u5212\u548c\u57f9\u8bad\u8bb0\u5f55",
      }
    : {
        occurrence: "Probable deviation exists in critical process parameters, tooling condition, or execution discipline.",
        escape: "Probable gap exists in inspection standard, frequency, or error-proofing coverage.",
        actionOccurrence: "Reconfirm critical parameters, tooling maintenance, and operation execution requirements.",
        actionEscape: "Strengthen key-characteristic sampling, abnormal response, and error-proofing coverage.",
        validationMetric: "Critical characteristic or performance metric, defect rate, and complaint trend",
        systemUpdate: "SOP, inspection standard, PFMEA, control plan, and training record",
      };
}

function joinSections(parts, zh) {
  return parts.filter(Boolean).join(zh ? "\u3002 " : " ");
}

function buildSections(basic, locale, mode, guidedAnswers = {}) {
  const normalized = normalizeLocale(locale);
  const zh = normalized === "zh";
  const resolvedMode = mode === "guided" ? "full" : mode;
  const fullReport = resolvedMode === "full";
  const risk = pick(RISK_OPTIONS, basic.riskLevel, normalized);
  const template = pick(TEMPLATE_OPTIONS, basic.templateGroup, normalized);
  const seed = [basic.issueDesc, basic.clueDesc, basic.actualDesc, basic.standardDesc].filter(Boolean).join(" ");
  const pack = deriveCausePack(seed, zh);
  const fallback = (value, text) => cleanValue(value) || text;
  const pendingIssue = pendingText(zh, zh ? "\u95ee\u9898\u73b0\u8c61\u5f85\u8865\u5145" : "Problem symptom pending");
  const pendingStandard = pendingText(zh, zh ? "\u6807\u51c6\u8981\u6c42\u5f85\u8865\u5145" : "Standard pending");
  const pendingActual = pendingText(zh, zh ? "\u5b9e\u9645\u7ed3\u679c\u5f85\u8865\u5145" : "Actual result pending");
  const pendingLocation = pendingText(zh, zh ? "\u53d1\u73b0\u5730\u70b9\u5f85\u786e\u8ba4" : "Location pending");
  const pendingScope = pendingText(zh, zh ? "\u5f71\u54cd\u8303\u56f4\u5f85\u786e\u8ba4" : "Scope pending");
  const pendingOwner = pendingText(zh, zh ? "\u8d23\u4efb\u4eba\u4e0e\u5b8c\u6210\u65f6\u70b9\u5f85\u786e\u8ba4" : "Owner and timing pending");
  const assumedContainment = assumeText(zh ? "\u7acb\u5373\u9694\u79bb\u53ef\u7591\u5e93\u5b58\u3001\u5728\u5236\u54c1\u4e0e\u5f85\u53d1\u8d27\u6279\u6b21\uff0c\u6682\u505c\u53ef\u7591\u6279\u6b21\u6d41\u8f6c" : "Immediately isolate suspect stock, WIP, and outbound lots, and stop further movement.", fullReport);
  const assumedScope = assumeText(zh ? "\u5e93\u5b58\u3001\u5728\u5236\u54c1\u3001\u5f85\u53d1\u8d27\u4e0e\u5ba2\u6237\u73b0\u573a\u5e93\u5b58\u540c\u6b65\u7b5b\u67e5" : "Cover stock, WIP, outbound goods, and customer-site inventory in screening.", fullReport);
  const validationPlan = assumeText(zh ? "\u8fde\u7eed3\u6279\u6b21\u91cf\u4ea7\u590d\u6838\uff0c\u6309 " + pack.validationMetric + " \u8fdb\u884c\u9996\u4ef6\u3001\u5de1\u68c0\u4e0e\u672b\u68c0\u786e\u8ba4" : "Run three consecutive production-lot reviews using " + pack.validationMetric + " across first-piece, patrol, and final verification.", fullReport);
  const closureState = manualText(zh ? "\u5b8c\u6574\u62a5\u544a\u4e3aAI\u8349\u6848\uff0c\u5f85\u8d23\u4efb\u4eba\u8bc4\u5ba1\u540e\u5173\u95ed" : "This full report is an AI draft pending owner review before closure.", fullReport);

  return {
    D1: guidedAnswers.s0 || joinSections([
      zh ? "\u56e2\u961f\u914d\u7f6e\uff1a" + (fullReport ? assumeText("\u8d28\u91cf\u5de5\u7a0b\u3001\u5de5\u827a\u5de5\u7a0b\u3001\u751f\u4ea7\u4e3b\u7ba1\u3001\u8bbe\u5907\u5de5\u7a0b\u3001\u4f9b\u5e94\u94fe/\u91c7\u8d2d\u3001\u5ba2\u6237\u8d28\u91cf\u63a5\u53e3", true) : "\u8d28\u91cf\u3001\u5de5\u827a\u3001\u751f\u4ea7\u3001\u8bbe\u5907\u3001\u4f9b\u5e94\u94fe") : "Team setup: " + (fullReport ? assumeText("quality engineer, process engineer, production supervisor, equipment engineer, supply chain/purchasing, and customer quality contact", true) : "quality, process, production, equipment, and supply chain"),
      zh ? "\u5bf9\u8c61\u4ea7\u54c1\uff1a" + fallback(basic.productName, pendingText(true, "\u4ea7\u54c1\u4fe1\u606f\u5f85\u786e\u8ba4")) : "Product: " + fallback(basic.productName, pendingText(false, "Product pending")),
      zh ? "\u6a21\u677f\u5206\u7ec4\uff1a" + template : "Template group: " + template,
      zh ? "\u98ce\u9669\u7b49\u7ea7\uff1a" + risk : "Risk level: " + risk,
      zh ? "\u534f\u540c\u8282\u594f\uff1a" + pendingOwner : "Cadence: " + pendingOwner,
    ], zh),
    D2: guidedAnswers.s1 || joinSections([
      zh ? "\u95ee\u9898\u73b0\u8c61\uff1a" + fallback(basic.issueDesc, pendingIssue) : "Problem symptom: " + fallback(basic.issueDesc, pendingIssue),
      zh ? "\u6807\u51c6\u8981\u6c42\uff1a" + fallback(basic.standardDesc, pendingStandard) : "Standard: " + fallback(basic.standardDesc, pendingStandard),
      zh ? "\u5b9e\u9645\u7ed3\u679c\uff1a" + fallback(basic.actualDesc, pendingActual) : "Actual: " + fallback(basic.actualDesc, pendingActual),
      zh ? "\u53d1\u73b0\u5730\u70b9\uff1a" + fallback(basic.foundLocation, pendingLocation) : "Location: " + fallback(basic.foundLocation, pendingLocation),
      zh ? "\u5f71\u54cd\u8303\u56f4\uff1a" + fallback(basic.lotScope, fullReport ? assumedScope : pendingScope) : "Scope: " + fallback(basic.lotScope, fullReport ? assumedScope : pendingScope),
      zh ? "\u5ba2\u6237/\u9879\u76ee\uff1a" + fallback(basic.customer, pendingText(true, "\u5ba2\u6237\u6216\u9879\u76ee\u5f85\u786e\u8ba4")) : "Customer or project: " + fallback(basic.customer, pendingText(false, "Customer or project pending")),
    ], zh),
    D3: guidedAnswers.s2 || joinSections([
      zh ? "\u4e34\u65f6\u56f4\u5835\uff1a" + fallback(basic.containmentDesc, fullReport ? assumedContainment : pendingText(true, "\u4e34\u65f6\u56f4\u5835\u63aa\u65bd\u5f85\u8865\u5145")) : "Containment: " + fallback(basic.containmentDesc, fullReport ? assumedContainment : pendingText(false, "Containment pending")),
      zh ? "\u8986\u76d6\u8303\u56f4\uff1a" + fallback(basic.lotScope, fullReport ? assumedScope : pendingScope) : "Coverage: " + fallback(basic.lotScope, fullReport ? assumedScope : pendingScope),
      zh ? "\u6d41\u51fa\u63a7\u5236\uff1a" + (fullReport ? assumeText("\u53d1\u8d27\u524d100%\u7b5b\u9009\uff0c\u5e76\u5bf9\u53ef\u7591\u5ba2\u6237\u5e93\u5b58\u540c\u6b65\u963b\u65ad", true) : pendingText(true, "\u6d41\u51fa\u63a7\u5236\u5f85\u786e\u8ba4")) : "Escape control: " + (fullReport ? assumeText("Apply 100% screening before shipment and block suspect customer stock at the same time.", true) : pendingText(false, "Escape control pending")),
      zh ? "\u8d23\u4efb\u4e0e\u65f6\u70b9\uff1a" + pendingOwner : "Owner and timing: " + pendingOwner,
    ], zh),
    D4: guidedAnswers.s3 || joinSections([
      zh ? "\u5f53\u524d\u7ebf\u7d22\uff1a" + fallback(basic.clueDesc, pendingText(true, "\u6839\u56e0\u7ebf\u7d22\u5f85\u8865\u5145")) : "Current clue: " + fallback(basic.clueDesc, pendingText(false, "Root-cause clue pending")),
      zh ? "\u53d1\u751f\u539f\u56e0\uff1a" + (fullReport ? manualText(pack.occurrence, true) : pendingText(true, "\u53d1\u751f\u539f\u56e0\u5f85\u9a8c\u8bc1")) : "Occurrence cause: " + (fullReport ? manualText(pack.occurrence, true) : pendingText(false, "Occurrence cause pending verification")),
      zh ? "\u6d41\u51fa\u539f\u56e0\uff1a" + (fullReport ? manualText(pack.escape, true) : pendingText(true, "\u6d41\u51fa\u539f\u56e0\u5f85\u9a8c\u8bc1")) : "Escape cause: " + (fullReport ? manualText(pack.escape, true) : pendingText(false, "Escape cause pending verification")),
      zh ? "\u5206\u6790\u65b9\u6cd5\uff1a" + (fullReport ? assumeText("\u5efa\u8bae\u63095 Why\u3001\u8fc7\u7a0b\u6d41\u8f6c\u548c\u63a7\u5236\u70b9\u5f02\u5e38\u4e09\u5c42\u8fdb\u884c\u9a8c\u8bc1", true) : pendingText(true, "\u5206\u6790\u65b9\u6cd5\u5f85\u786e\u8ba4")) : "Analysis method: " + (fullReport ? assumeText("Validate through 5 Why, process flow, and control-point review.", true) : pendingText(false, "Analysis method pending")),
    ], zh),
    D5: guidedAnswers.s4 || joinSections([
      zh ? "\u9488\u5bf9\u53d1\u751f\u539f\u56e0\u7684\u63aa\u65bd\uff1a" + fallback(basic.actionDesc, fullReport ? assumeText(pack.actionOccurrence, true) : pendingText(true, "\u6c38\u4e45\u63aa\u65bd\u5f85\u786e\u8ba4")) : "Action for occurrence cause: " + fallback(basic.actionDesc, fullReport ? assumeText(pack.actionOccurrence, true) : pendingText(false, "Permanent action pending")),
      zh ? "\u963b\u65ad\u6d41\u51fa\u7684\u63aa\u65bd\uff1a" + (fullReport ? assumeText(pack.actionEscape, true) : pendingText(true, "\u6d41\u51fa\u963b\u65ad\u63aa\u65bd\u5f85\u786e\u8ba4")) : "Action for escape cause: " + (fullReport ? assumeText(pack.actionEscape, true) : pendingText(false, "Escape-blocking action pending")),
      zh ? "\u5bf9\u5e94\u5173\u7cfb\uff1a" + (fullReport ? assumeText("\u63aa\u65bd\u4e0e\u53d1\u751f\u539f\u56e0/\u6d41\u51fa\u539f\u56e0\u9010\u6761\u5bf9\u5e94\uff0c\u5e76\u5b9a\u4e49\u5173\u95ed\u6761\u4ef6", true) : pendingText(true, "\u63aa\u65bd\u4e0e\u6839\u56e0\u5bf9\u5e94\u5173\u7cfb\u5f85\u786e\u8ba4")) : "Mapping: " + (fullReport ? assumeText("Map each action to the occurrence and escape causes with explicit closure criteria.", true) : pendingText(false, "Cause-action mapping pending")),
      zh ? "\u8d23\u4efb\u4eba\uff1a" + pendingOwner : "Owner: " + pendingOwner,
    ], zh),
    D6: guidedAnswers.s5 || joinSections([
      zh ? "\u9a8c\u8bc1\u6307\u6807\uff1a" + (fullReport ? assumeText(pack.validationMetric, true) : pendingText(true, "\u9a8c\u8bc1\u6307\u6807\u5f85\u786e\u8ba4")) : "Validation metric: " + (fullReport ? assumeText(pack.validationMetric, true) : pendingText(false, "Validation metric pending")),
      zh ? "\u9a8c\u8bc1\u65b9\u6848\uff1a" + (fullReport ? validationPlan : pendingText(true, "\u9a8c\u8bc1\u65b9\u6848\u5f85\u786e\u8ba4")) : "Validation plan: " + (fullReport ? validationPlan : pendingText(false, "Validation plan pending")),
      zh ? "\u5f53\u524d\u7ed3\u8bba\uff1a" + (fullReport ? manualText("\u9700\u4ee5\u6279\u6b21\u6570\u636e\u3001\u8d8b\u52bf\u56fe\u548c\u5ba2\u6237\u53cd\u9988\u4f5c\u4e3a\u6700\u7ec8\u9a8c\u8bc1\u4f9d\u636e", true) : pendingText(true, "\u9a8c\u8bc1\u7ed3\u679c\u5f85\u786e\u8ba4")) : "Current conclusion: " + (fullReport ? manualText("Final validation still requires batch data, trend charts, and customer feedback.", true) : pendingText(false, "Validation result pending")),
    ], zh),
    D7: guidedAnswers.s6 || joinSections([
      zh ? "\u6587\u4ef6\u4e0e\u7cfb\u7edf\u66f4\u65b0\uff1a" + (fullReport ? assumeText(pack.systemUpdate, true) : pendingText(true, "\u7cfb\u7edf\u66f4\u65b0\u5f85\u786e\u8ba4")) : "System update: " + (fullReport ? assumeText(pack.systemUpdate, true) : pendingText(false, "System update pending")),
      zh ? "\u6a2a\u5411\u5c55\u5f00\uff1a" + (fullReport ? assumeText("\u5bf9\u540c\u7c7b\u4ea7\u54c1\u3001\u76f8\u540c\u5de5\u827a\u7ebf\u4f53\u548c\u76f8\u5173\u4f9b\u5e94\u5546\u540c\u6b65\u6392\u67e5", true) : pendingText(true, "\u6a2a\u5411\u5c55\u5f00\u8303\u56f4\u5f85\u786e\u8ba4")) : "Horizontal deployment: " + (fullReport ? assumeText("Check similar products, equivalent process lines, and related suppliers in parallel.", true) : pendingText(false, "Horizontal deployment pending")),
      zh ? "\u57f9\u8bad\u4e0e\u7a3d\u6838\uff1a" + (fullReport ? assumeText("\u5bf9\u4f5c\u4e1a\u4eba\u5458\u8fdb\u884c\u91cd\u70b9\u57f9\u8bad\uff0c\u5e76\u5728\u9996\u4e2a\u6708\u5185\u52a0\u5bc6\u5de1\u68c0\u4e0e\u8fc7\u7a0b\u7a3d\u6838", true) : pendingText(true, "\u57f9\u8bad\u4e0e\u7a3d\u6838\u5b89\u6392\u5f85\u786e\u8ba4")) : "Training and audit: " + (fullReport ? assumeText("Re-train operators and tighten patrol/process audits in the first month after action release.", true) : pendingText(false, "Training and audit plan pending")),
    ], zh),
    D8: guidedAnswers.s7 || joinSections([
      zh ? "\u5f53\u524d\u72b6\u6001\uff1a" + (fullReport ? closureState : pendingText(true, "\u5173\u95ed\u72b6\u6001\u5f85\u786e\u8ba4")) : "Current status: " + (fullReport ? closureState : pendingText(false, "Closure status pending")),
      zh ? "\u672a\u7ed3\u9879\uff1a" + pendingText(true, "\u9700\u8865\u9f50\u6839\u56e0\u9a8c\u8bc1\u3001\u6279\u6b21\u6570\u636e\u548c\u5ba2\u6237\u56de\u590d") : "Open items: " + pendingText(false, "Need root-cause validation, batch data, and customer feedback"),
      zh ? "\u8ddf\u8e2a\u673a\u5236\uff1a" + (fullReport ? assumeText("\u6309\u5468\u8ddf\u8e2a\u63aa\u65bd\u5b8c\u6210\u7387\u3001\u6279\u6b21\u7ed3\u679c\u548c\u5ba2\u6237\u72b6\u6001\uff0c\u76f4\u81f3\u8fbe\u6210\u5173\u95ed\u6761\u4ef6", true) : pendingText(true, "\u8ddf\u8e2a\u673a\u5236\u5f85\u786e\u8ba4")) : "Tracking: " + (fullReport ? assumeText("Track action completion, batch results, and customer status weekly until closure criteria are met.", true) : pendingText(false, "Tracking mechanism pending")),
    ], zh),
  };
}

export function buildSectionPreview(sections) {
  return SECTION_CODES.map(([code]) => `${code}\n${sections[code] || ''}`).join('\n\n');
}

export function createIssueRecord({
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
      (normalized === 'zh' ? '\u672a\u547d\u540d\u95ee\u9898' : 'Untitled Issue'),
    status: mode,
    basic: { ...normalizedBasic },
    guided: { ...guidedAnswers },
    sections: resolvedSections,
    preview: buildSectionPreview(resolvedSections),
    tags: [pick(RISK_OPTIONS, normalizedBasic.riskLevel, normalized), normalizedBasic.customer, pick(TEMPLATE_OPTIONS, normalizedBasic.templateGroup, normalized)].filter(Boolean),
  };
}

export function validateIssueRecord(issue, locale = 'zh') {
  const normalized = normalizeLocale(locale);
  const zh = normalized === 'zh';
  const safeIssue = issue || { basic: {}, sections: {} };
  const findings = [];

  if ((safeIssue.basic.issueDesc || '').trim().length < 12) {
    findings.push({
      id: 'd2',
      sev: 'blocker',
      t: zh ? '\u95ee\u9898\u63cf\u8ff0\u8fc7\u77ed' : 'Problem description is too short',
      d: zh ? '\u5efa\u8bae\u8865\u5145\u73b0\u8c61\u3001\u6807\u51c6\u548c\u504f\u5dee\u3002' : 'Add symptom, standard, and deviation.',
    });
  }

  if ((safeIssue.sections.D4 || '').trim().length < 20) {
    findings.push({
      id: 'd4',
      sev: 'warning',
      t: zh ? '\u6839\u56e0\u5206\u6790\u504f\u5f31' : 'Root cause is too thin',
      d: zh ? '\u5efa\u8bae\u8865\u5145\u5206\u5c42\u539f\u56e0\u3002' : 'Add layered causes and why current controls missed it.',
    });
  }

  if ((safeIssue.sections.D6 || '').includes(zh ? '\u5f85\u8865\u5145' : 'Add')) {
    findings.push({
      id: 'd6',
      sev: 'info',
      t: zh ? '\u9a8c\u8bc1\u65b9\u5f0f\u4ecd\u5f85\u8865\u5145' : 'Validation is still missing',
      d: zh ? '\u5efa\u8bae\u52a0\u5165\u6570\u636e\u3001\u8d8b\u52bf\u6216\u5ba2\u6237\u53cd\u9988\u3002' : 'Add metrics, trends, or customer feedback.',
    });
  }

  return findings;
}

function getMissingFields(basic, labels, locale = 'zh') {
  const enriched = enrichBasicInfo(basic, locale);
  return [
    ['title', labels.title],
    ['foundDate', labels.date],
    ['foundLocation', labels.location],
    ['issueDesc', labels.issue],
  ]
    .filter(([key]) => !String(enriched[key] || '').trim())
    .map(([, label]) => label);
}

function defaultProblemId(problemId) {
  return problemId || `problem_${Date.now()}`;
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

function normalizeReviewItem(value) {
  return cleanValue(String(value || ''));
}

export function buildLocalGuidedAnalysis({ stepCode, content, basic, locale = 'zh' }) {
  const normalized = normalizeLocale(locale);
  const zh = normalized === 'zh';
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
      add(hasSignal(text, [/(数据|验证|试验|5why|5 why|evidence|data|test)/i]), '已体现分析证据', 'Supporting evidence is present', '建议加入 5 Why、试验或数据证据。', 'Add 5 Why, trials, or data-based evidence.', 'info');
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

  return {
    goodPoints: checks.filter((item) => item.sev === 'success').map((item) => normalizeReviewItem(item.t)).filter(Boolean),
    improvePoints: checks.filter((item) => item.sev === 'warning' || item.sev === 'info').map((item) => normalizeReviewItem(`${item.t}：${item.d}`)).filter(Boolean),
    missingItems: checks.filter((item) => item.sev === 'blocker').map((item) => normalizeReviewItem(`${item.t}：${item.d}`)).filter(Boolean),
    measures: checks.filter((item) => !item.ok).map((item) => normalizeReviewItem(item.d)).filter(Boolean),
  };
}

function buildLocalGuidedBrief({ stepCode, basic, locale = 'zh' }) {
  const normalized = normalizeLocale(locale);
  const zh = normalized === 'zh';
  const prompt = getLocalGuidedPrompt(stepCode, normalized);
  const title = getStepTitle(stepCode, normalized);
  const issueType = (() => {
    const seed = [basic?.templateGroup, basic?.title, basic?.issueDesc, basic?.customer].filter(Boolean).join(' ').toLowerCase();
    if (/客户|客诉|投诉|售后|market|customer/.test(seed)) return zh ? '客户投诉/市场问题' : 'customer complaint or market issue';
    if (/设计|结构|图纸|design|drawing|structure/.test(seed)) return zh ? '设计/结构问题' : 'design or structural issue';
    if (/供应商|来料|sqe|supplier|incoming/.test(seed)) return zh ? '供应商质量问题' : 'supplier quality issue';
    if (/生产|工艺|制程|产线|process|line|manufactur/.test(seed)) return zh ? '生产过程问题' : 'production process issue';
    return zh ? '制造质量问题' : 'manufacturing quality issue';
  })();

  const questionMap = {
    s0: zh
      ? ['明确 Champion、Team Leader、SME、Recorder 和现场代表。', '按问题类别补齐质量、工艺、生产、设备、SQE、客户接口等跨职能成员。', '定义会议频率、升级路径和纪要责任人。']
      : ['Clarify Champion, Team Leader, SME, Recorder, and site representative.', 'Complete the cross-functional team based on issue type.', 'Define meeting cadence, escalation path, and minutes owner.'],
    s1: zh
      ? ['用一句话定义问题，避免夹带原因与措施。', '补齐 5W2H、数量、标准值/实测值、范围边界。', '明确 OK/NOK、Is/Is Not 和风险影响。']
      : ['Define the problem in one sentence without causes or actions.', 'Complete 5W2H, quantity, target vs actual, and scope boundary.', 'Clarify OK/NOK, Is/Is Not, and risk impact.'],
    s2: zh
      ? ['覆盖原材料、WIP、成品、在途、客户库存和供应商库存。', '写清临时措施、责任人、计划/实际日期和状态。', '定义 Clean Point/Break Point，并说明客户风险是否受控。']
      : ['Cover raw material, WIP, FG, transit, customer stock, and supplier stock.', 'State interim actions, owner, plan/actual dates, and status.', 'Define the clean point/break point and customer-risk status.'],
    s3: zh
      ? ['区分发生原因、逃逸原因和系统原因。', '形成鱼骨/5Why 逻辑链，不停留在表面现象。', '用验证方法、数据和结论确认真因。']
      : ['Separate occurrence, escape, and system causes.', 'Build a fishbone/5-Why logic chain beyond symptoms.', 'Confirm true causes with methods, data, and conclusions.'],
    s4: zh
      ? ['让每个真因至少对应一条永久措施。', '优先硬措施，培训只能作为辅助措施。', '说明方案比较、风险副作用和验收标准。']
      : ['Map each true cause to at least one permanent action.', 'Prefer hard controls; training is only supportive.', 'Explain option comparison, side effects, and acceptance criteria.'],
    s5: zh
      ? ['把措施落实为实施动作、责任人、日期和证据。', '用样本量、周期和前后数据证明有效。', '明确量产确认条件、D3 撤销依据和新风险监控。']
      : ['Translate actions into implementation steps, owners, dates, and evidence.', 'Use sample size, period, and before/after data to prove effectiveness.', 'Clarify production-release criteria, D3 exit criteria, and new-risk monitoring.'],
    s6: zh
      ? ['把经验固化到 PFMEA、Control Plan、SOP 等系统文件。', '落实横向展开、防错/联锁/报警和知识沉淀。', '明确长期监控标准和责任人。']
      : ['Lock the learning into PFMEA, Control Plan, SOP, and similar system files.', 'Execute read-across, poka-yoke/interlock/alarm, and knowledge capture.', 'Define long-term monitoring criteria and owners.'],
    s7: zh
      ? ['按结案检查表确认闭环条件是否全部满足。', '说明观察期结果、未结项和 Lessons Learned。', '给出团队认可方式和最终签核结论。']
      : ['Use a closure checklist to confirm full closure.', 'Summarize observation-period results, open items, and lessons learned.', 'Provide recognition and the final sign-off conclusion.'],
  };

  return {
    summary: zh
      ? `${title}当前按${issueType}推进。重点是围绕问题基本信息和用户补充输入，输出可直接进入 8D 报告的本步骤内容。`
      : `${title} is being handled as a ${issueType}. Focus on turning the basic info and user input into a report-ready section.`,
    workItems: [normalizeReviewItem(prompt.task), ...(questionMap[stepCode] || [])].filter(Boolean).slice(0, 4),
    principles: zh
      ? ['坚持事实与证据，不把假设写成结论。', '所有措施必须带责任人、时间和状态。', '信息不足时明确标注【待验证】或【待补充】。']
      : ['Stay factual and evidence-based.', 'Every action must include owner, timing, and status.', 'Mark missing points as pending or to be validated.'],
    deliverables: zh
      ? ['形成当前步骤的结构化报告正文。', '识别已完成项、待优化项和缺失项。', '输出下一步可执行的补充建议。']
      : ['Produce structured section content.', 'Identify completed, improvable, and missing items.', 'Output actionable next-step suggestions.'],
  };
}

function getStepTitle(stepCode, locale = 'zh') {
  const prompt = getLocalGuidedPrompt(stepCode, locale);
  return prompt?.task || (locale === 'zh' ? '当前步骤' : 'Current step');
}

function buildLocalGuidedSectionResult({ stepCode, input, basic, currentSection = '', locale = 'zh' }) {
  const mergedInput = [currentSection, input].filter(Boolean).join('\n');
  const content = buildLocalGuidedRewrite({ stepCode, answer: mergedInput, basic, locale });
  return {
    content,
    analysis: buildLocalGuidedAnalysis({ stepCode, content, basic, locale }),
  };
}

function buildLocalD1SectionResult({ input, basic, locale = 'zh' }) {
  const normalized = normalizeLocale(locale);
  const zh = normalized === 'zh';
  const lead = cleanValue(basic?.owner || basic?.teamLeader || (zh ? '待补充/待确认' : 'Pending'));
  const champion = cleanValue(basic?.champion || (zh ? '待补充/待确认' : 'Pending'));
  const baseType = /客户|投诉|售后|market|customer/i.test([basic?.customer, basic?.issueDesc, basic?.title].join(' '))
    ? (zh ? '客户投诉/市场问题' : 'Customer complaint / market issue')
    : (zh ? '制造质量问题' : 'Manufacturing quality issue');
  return {
    content: [
      `问题归属判断：类型=${baseType}；牵头部门=${zh ? '质量' : 'Quality'}；参与部门=${zh ? '质量、工艺、生产、设备、供应链' : 'Quality, Process, Production, Equipment, Supply Chain'}；依据=${cleanValue(input) || cleanValue(basic?.issueDesc) || (zh ? '待补充/待确认' : 'Pending')}`,
      `${zh ? '团队建立说明' : 'Team setup note'}：${cleanValue(input) || (zh ? '待补充/待确认' : 'Pending')}`,
      `${zh ? '信息完整性说明' : 'Information completeness'}：${zh ? '当前成员姓名、联系方式和部分职责仍需补充确认。' : 'Member names, contacts, and some responsibilities still need confirmation.'}`,
    ].join('\n'),
    sectionOverride: buildD1SectionOverrideLocal({
      lead,
      champion,
      input,
      locale: normalized,
      issueType: baseType,
    }),
  };
}

function buildD1SectionOverrideFromPayload(data, locale = 'zh') {
  const normalized = normalizeLocale(locale);
  const zh = normalized === 'zh';
  const ownership = data?.['问题归属判断'] || {};
  const communication = data?.['沟通机制'] || {};
  const rawRows = Array.isArray(data?.['D1团队表']) ? data['D1团队表'] : [];
  const teamRows = rawRows.map((row) => zh ? {
    角色: cleanValue(row?.['角色']) || '待补充/待确认',
    部门岗位: cleanValue(row?.['部门岗位']) || '待补充/待确认',
    姓名: cleanValue(row?.['姓名']) || '待补充/待确认',
    联系方式: cleanValue(row?.['联系方式']) || '待补充/待确认',
    必要性: cleanValue(row?.['必要性']) || '待补充/待确认',
    职责: cleanValue(row?.['职责']) || '待补充/待确认',
    RACI: cleanValue(row?.['RACI']) || '待补充/待确认',
    备注: cleanValue(row?.['备注']),
  } : {
    Role: cleanValue(row?.['角色']) || 'Pending',
    DepartmentRole: cleanValue(row?.['部门岗位']) || 'Pending',
    Name: cleanValue(row?.['姓名']) || 'Pending',
    Contact: cleanValue(row?.['联系方式']) || 'Pending',
    Necessity: cleanValue(row?.['必要性']) || 'Pending',
    Responsibility: cleanValue(row?.['职责']) || 'Pending',
    RACI: cleanValue(row?.['RACI']) || 'Pending',
    Notes: cleanValue(row?.['备注']),
  });

  return {
    code: 'D1',
    title: zh ? '团队建立' : 'Team Establishment',
    summary: cleanValue(data?.['团队建立说明']) || (zh ? '待补充/待确认' : 'Pending'),
    blocks: [
      {
        type: 'table',
        title: zh ? '问题归属判断' : 'Ownership Judgement',
        columns: zh ? ['项目', '内容'] : ['Item', 'Content'],
        rows: zh ? [
          { 项目: '类型', 内容: cleanValue(ownership?.['类型']) || '待补充/待确认' },
          { 项目: '牵头部门', 内容: cleanValue(ownership?.['牵头部门']) || '待补充/待确认' },
          { 项目: '参与部门', 内容: Array.isArray(ownership?.['参与部门']) ? ownership['参与部门'].map(cleanValue).filter(Boolean).join('、') : (cleanValue(ownership?.['参与部门']) || '待补充/待确认') },
          { 项目: '依据', 内容: cleanValue(ownership?.['依据']) || '待补充/待确认' },
        ] : [],
      },
      { type: 'text', title: zh ? '团队建立说明' : 'Team Setup Note', content: cleanValue(data?.['团队建立说明']) || (zh ? '待补充/待确认' : 'Pending') },
      {
        type: 'table',
        title: zh ? 'D1团队表' : 'D1 Team Table',
        columns: Object.keys(teamRows[0] || (zh ? { 角色: '', 部门岗位: '', 姓名: '', 联系方式: '', 必要性: '', 职责: '', RACI: '', 备注: '' } : { Role: '', DepartmentRole: '', Name: '', Contact: '', Necessity: '', Responsibility: '', RACI: '', Notes: '' })),
        rows: teamRows.length ? teamRows : [zh ? { 角色: '待补充/待确认', 部门岗位: '待补充/待确认', 姓名: '待补充/待确认', 联系方式: '待补充/待确认', 必要性: '待补充/待确认', 职责: '待补充/待确认', RACI: '待补充/待确认', 备注: '' } : { Role: 'Pending', DepartmentRole: 'Pending', Name: 'Pending', Contact: 'Pending', Necessity: 'Pending', Responsibility: 'Pending', RACI: 'Pending', Notes: '' }],
      },
      {
        type: 'table',
        title: zh ? '沟通机制' : 'Communication Mechanism',
        columns: zh ? ['项目', '内容'] : ['Item', 'Content'],
        rows: zh ? [
          { 项目: 'Leader', 内容: cleanValue(communication?.['Leader']) || '待补充/待确认' },
          { 项目: 'Champion', 内容: cleanValue(communication?.['Champion']) || '待补充/待确认' },
          { 项目: '启动会', 内容: cleanValue(communication?.['启动会']) || '待补充/待确认' },
          { 项目: '频率', 内容: cleanValue(communication?.['频率']) || '待补充/待确认' },
          { 项目: '升级机制', 内容: cleanValue(communication?.['升级机制']) || '待补充/待确认' },
        ] : [],
      },
      { type: 'text', title: zh ? '信息完整性说明' : 'Information Completeness', content: cleanValue(data?.['信息完整性说明']) || (zh ? '待补充/待确认' : 'Pending') },
    ],
  };
}

function buildD1SectionOverrideLocal({ lead, champion, input, locale = 'zh', issueType }) {
  const zh = locale === 'zh';
  const teamRows = zh ? [
    { 角色: 'Champion / Sponsor', 部门岗位: '管理代表', 姓名: champion || '待补充/待确认', 联系方式: '待补充/待确认', 必要性: '提供资源与升级决策', 职责: '资源协调与决策支持', RACI: 'A', 备注: '' },
    { 角色: 'Team Leader', 部门岗位: '质量工程师', 姓名: lead || '待补充/待确认', 联系方式: '待补充/待确认', 必要性: '统筹推进8D', 职责: '组织团队、推进闭环', RACI: 'R', 备注: '' },
    { 角色: 'SME', 部门岗位: '工艺/生产/设备代表', 姓名: '待补充/待确认', 联系方式: '待补充/待确认', 必要性: '提供现场与技术支持', 职责: cleanValue(input) || '待补充/待确认', RACI: 'C', 备注: '' },
    { 角色: 'Recorder', 部门岗位: '质量专员', 姓名: '待补充/待确认', 联系方式: '待补充/待确认', 必要性: '负责纪要和行动跟踪', 职责: '会议纪要、问题跟踪、资料归档', RACI: 'R', 备注: '' },
    { 角色: '现场代表', 部门岗位: '一线代表', 姓名: '待补充/待确认', 联系方式: '待补充/待确认', 必要性: '提供真实现场信息', 职责: '提供一线事实和异常复现条件', RACI: 'C', 备注: '' },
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

function buildLocalGuidedReviewResult({ stepCode, reportContent, locale = 'zh' }) {
  const normalized = normalizeLocale(locale);
  if (stepCode === 's0') {
    const text = cleanValue(reportContent);
    const missing = [];
    if (!/Champion|Sponsor|Champion \/ Sponsor/.test(text)) missing.push(normalized === 'zh' ? '缺少 Champion / Sponsor 信息' : 'Missing Champion / Sponsor');
    if (!/RACI/i.test(text)) missing.push(normalized === 'zh' ? '缺少 RACI 定义' : 'Missing RACI');
    if (!/升级|Escalation|频率|启动会/.test(text)) missing.push(normalized === 'zh' ? '沟通机制不完整' : 'Communication mechanism is incomplete');
    return {
      conclusion: missing.length ? (normalized === 'zh' ? '暂不建议进入 D2，需先补齐 D1 关键信息。' : 'Do not move to D2 yet.') : (normalized === 'zh' ? 'D1 结构基本完整，可进入 D2。' : 'D1 is structurally complete and can move to D2.'),
      canProceed: missing.length ? (normalized === 'zh' ? '否' : 'No') : (normalized === 'zh' ? '是' : 'Yes'),
      goodPoints: missing.length ? [] : [normalized === 'zh' ? '已体现跨职能团队、关键角色和沟通机制。' : 'Cross-functional team, key roles, and communication are visible.'],
      improvePoints: missing.map((item) => item),
      missingItems: missing,
      measures: missing.length ? missing.map((item) => normalized === 'zh' ? `${item}，建议在 D1 输入框补充对应成员、职责或沟通安排。` : `Add the missing D1 member, responsibility, or communication item.`) : [],
    };
  }
  return buildLocalGuidedAnalysis({ stepCode, content: reportContent, basic: {}, locale: normalized });
}

export const authApi = {
  async sendEmailCode({ email, locale = 'zh' }) {
    if (AI_RUNTIME.useRemoteApi) {
      return request(apiRoutes.sendEmailCode, {
        method: 'POST',
        body: JSON.stringify({ email, locale }),
      });
    }

    return {
      ok: String(email || '').includes('@'),
      email,
      debugCode: DEFAULT_LOGIN_CODE,
      message: locale === 'zh' ? '已发送，若长时间没有收到验证码，请检查垃圾邮件。' : 'Verification code sent. If it does not arrive soon, please check your spam folder.',
    };
  },
  async verifyEmailCode({ email, code, locale = 'zh' }) {
    if (AI_RUNTIME.useRemoteApi) {
      return request(apiRoutes.verifyEmailCode, {
        method: 'POST',
        body: JSON.stringify({ email, code, locale }),
      });
    }

    const plan = String(email || '').toLowerCase().includes('admin') ? 'enterprise' : (String(email || '').toLowerCase().includes('pro') ? 'pro' : 'free');
    return {
      ok: String(email || '').includes('@') && code === DEFAULT_LOGIN_CODE,
      email,
      account: {
        email,
        plan,
        role: plan === 'enterprise' ? 'admin' : (plan === 'pro' ? 'pro' : 'trial'),
        limits: plan === 'enterprise'
          ? { full: null, guided: null, period: 'unlimited' }
          : (plan === 'pro' ? { full: 10, guided: 3, period: 'monthly' } : { full: 3, guided: 1, period: 'lifetime' }),
      },
      message: String(email || '').includes('@') && code === DEFAULT_LOGIN_CODE ? '' : (locale === 'zh' ? '验证码无效或已过期，请重新获取。' : 'The verification code is invalid or expired. Please request a new one.'),
    };
  },
};

function getLocalGuidedPrompt(stepCode, locale = 'zh') {
  return buildSharedGuidedStepPrompt(stepCode, locale);
}

function buildGuidedStepList(locale = 'zh') {
  return ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7'].map((stepCode) => ({
    stepCode,
    prompt: getLocalGuidedPrompt(stepCode, locale),
  }));
}

function buildAiRequestBody(feature, payload = {}) {
  const providers = getAiProviders(feature);
  const requestBody = {
    ...payload,
    model: getAiModel(feature),
  };
  if (providers.length) {
    requestBody.providers = providers;
  }
  if (ACTIVE_ACTOR?.email) {
    requestBody.actor = { ...ACTIVE_ACTOR };
  }
  return requestBody;
}

export function setActiveActor(actor) {
  ACTIVE_ACTOR = actor && actor.email ? {
    email: String(actor.email || '').trim(),
    plan: String(actor.plan || '').trim(),
    role: String(actor.role || '').trim(),
  } : null;
}

export const problemApi = {
  async identifyBasics({ text, locale = 'zh', signal }) {
    if (shouldUseRemoteApi('identifyBasics')) {
      return request(apiRoutes.createProblem, {
        method: 'POST',
        signal,
        body: JSON.stringify(buildAiRequestBody('identifyBasics', { naturalInput: text, locale })),
      });
    }

    return {
      ok: true,
      data: enrichBasicInfo({ naturalInput: text }, locale),
    };
  },

  async checkInfo({ problemId, basic, locale = 'zh', labels, signal }) {
    const resolvedProblemId = defaultProblemId(problemId);
    const normalizedBasic = enrichBasicInfo(basic, locale);
    if (shouldUseRemoteApi('infoCheck')) {
      return request(apiRoutes.checkProblemInfo(resolvedProblemId), {
        method: 'POST',
        signal,
        body: JSON.stringify(buildAiRequestBody('infoCheck', { basic: normalizedBasic, locale })),
      });
    }

    const missingFields = getMissingFields(normalizedBasic, labels, locale);
    return {
      ok: true,
      problemId: resolvedProblemId,
      data: {
        missingFields,
        canGenerate: missingFields.length === 0,
      },
    };
  },

  async generateFullReport({ problemId, basic, locale = 'zh', issueId, createdAt, guidedAnswers = {}, signal }) {
    const resolvedProblemId = defaultProblemId(problemId);
    const normalizedBasic = enrichBasicInfo(basic, locale);
    if (shouldUseRemoteApi('generateFullReport')) {
      return request(apiRoutes.generateFullReport(resolvedProblemId), {
        method: 'POST',
        signal,
        body: JSON.stringify(buildAiRequestBody('generateFullReport', {
          basic: normalizedBasic,
          locale,
          issueId,
          createdAt,
          guidedAnswers,
        })),
      });
    }

    return {
      ok: true,
      problemId: resolvedProblemId,
      data: createIssueRecord({
        basic: normalizedBasic,
        locale,
        mode: 'full',
        issueId,
        createdAt,
        guidedAnswers,
      }),
    };
  },

  async getGuidedSteps({ problemId, locale = 'zh' }) {
    const resolvedProblemId = defaultProblemId(problemId);
    if (shouldUseRemoteApi('getGuidedSteps')) {
      const query = new URLSearchParams({ locale }).toString();
      return request(`${apiRoutes.getGuidedSteps(resolvedProblemId)}?${query}`, { method: 'GET' });
    }

    return {
      ok: true,
      problemId: resolvedProblemId,
      promptBundle: Object.fromEntries(buildGuidedStepList(locale).map((item) => [item.stepCode, item.prompt])),
      data: buildGuidedStepList(locale),
    };
  },

  async saveGuidedStep({ problemId, stepCode, answer, locale = 'zh' }) {
    const resolvedProblemId = defaultProblemId(problemId);
    if (shouldUseRemoteApi('saveGuidedStep') && stepCode !== 's0') {
      return request(apiRoutes.saveGuidedStep(resolvedProblemId, stepCode), {
        method: 'POST',
        body: JSON.stringify({ answer, locale }),
      });
    }

    return {
      ok: true,
      problemId: resolvedProblemId,
      stepCode,
      data: { answer },
    };
  },

  async getGuidedStepBrief({ problemId, stepCode, basic, locale = 'zh' }) {
    const resolvedProblemId = defaultProblemId(problemId);
    const normalizedBasic = enrichBasicInfo(basic, locale);
    if (shouldUseRemoteApi('guidedStepBrief')) {
      return request(apiRoutes.guidedStepBrief(resolvedProblemId, stepCode), {
        method: 'POST',
        body: JSON.stringify(buildAiRequestBody('guidedStepBrief', {
          basic: normalizedBasic,
          locale,
        })),
      });
    }

    return {
      ok: true,
      problemId: resolvedProblemId,
      stepCode,
      data: buildLocalGuidedBrief({ stepCode, basic: normalizedBasic, locale }),
    };
  },

  async generateGuidedSection({ problemId, stepCode, input, basic, currentSection = '', locale = 'zh', signal }) {
    const resolvedProblemId = defaultProblemId(problemId);
    const normalizedBasic = enrichBasicInfo(basic, locale);
    if (shouldUseRemoteApi('generateGuidedSection')) {
      return request(apiRoutes.generateGuidedSection(resolvedProblemId, stepCode), {
        method: 'POST',
        signal,
        body: JSON.stringify(buildAiRequestBody('generateGuidedSection', {
          input,
          currentSection,
          basic: normalizedBasic,
          locale,
        })),
      });
    }

    return {
      ok: true,
      problemId: resolvedProblemId,
      stepCode,
      data: stepCode === 's0'
        ? buildLocalD1SectionResult({ input, basic: normalizedBasic, locale })
        : buildLocalGuidedSectionResult({ stepCode, input, basic: normalizedBasic, currentSection, locale }),
    };
  },

  async reviewGuidedSection({ problemId, stepCode, reportContent, locale = 'zh', signal }) {
    const resolvedProblemId = defaultProblemId(problemId);
    if (shouldUseRemoteApi('reviewGuidedSection')) {
      return request(apiRoutes.reviewGuidedSection(resolvedProblemId, stepCode), {
        method: 'POST',
        signal,
        body: JSON.stringify(buildAiRequestBody('reviewGuidedSection', {
          reportContent,
          locale,
        })),
      });
    }

    return {
      ok: true,
      problemId: resolvedProblemId,
      stepCode,
      data: buildLocalGuidedReviewResult({ stepCode, reportContent, locale }),
    };
  },

  async rewriteGuidedStep({ problemId, stepCode, answer, basic, locale = 'zh' }) {
    const resolvedProblemId = defaultProblemId(problemId);
    const normalizedBasic = enrichBasicInfo(basic, locale);
    if (shouldUseRemoteApi('rewriteGuidedStep')) {
      return request(apiRoutes.rewriteGuidedStep(resolvedProblemId, stepCode), {
        method: 'POST',
        body: JSON.stringify(buildAiRequestBody('rewriteGuidedStep', {
          answer,
          basic: normalizedBasic,
          locale,
        })),
      });
    }

    return {
      ok: true,
      problemId: resolvedProblemId,
      stepCode,
      data: {
        answer: buildLocalGuidedRewrite({ stepCode, answer, basic: normalizedBasic, locale }),
      },
    };
  },

  async assembleGuidedReport({ problemId, basic, locale = 'zh', issueId, createdAt, guidedAnswers = {} }) {
    const resolvedProblemId = defaultProblemId(problemId);
    const normalizedBasic = enrichBasicInfo(basic, locale);
    if (shouldUseRemoteApi('assembleGuidedReport')) {
      return request(apiRoutes.assembleGuided(resolvedProblemId), {
        method: 'POST',
        body: JSON.stringify(buildAiRequestBody('assembleGuidedReport', {
          basic: normalizedBasic,
          locale,
          issueId,
          createdAt,
          guidedAnswers,
        })),
      });
    }

    return {
      ok: true,
      problemId: resolvedProblemId,
      data: createIssueRecord({
        basic: normalizedBasic,
        locale,
        mode: 'guided',
        issueId,
        createdAt,
        guidedAnswers,
      }),
    };
  },
};

export const reportApi = {
  async validate({ reportId, issue, locale = 'zh' }) {
    if (shouldUseRemoteApi('validateReport')) {
      return request(apiRoutes.validateReport(reportId || issue?.id || defaultProblemId()), {
        method: 'POST',
        body: JSON.stringify(buildAiRequestBody('validateReport', {
          issue,
          locale,
        })),
      });
    }

    return {
      ok: true,
      reportId: reportId || issue?.id,
      data: validateIssueRecord(issue, locale),
    };
  },

  async updateSection({ reportId, sectionCode, content }) {
    if (AI_RUNTIME.useRemoteApi) {
      return request(apiRoutes.updateSection(reportId, sectionCode), {
        method: 'PATCH',
        body: JSON.stringify({ content }),
      });
    }

    return {
      ok: true,
      reportId,
      sectionCode,
      data: { content },
    };
  },
};

export const billingApi = {
  async getPlan() {
    if (AI_RUNTIME.useRemoteApi) {
      return request(apiRoutes.getBillingPlan, { method: 'GET' });
    }

    return {
      ok: true,
      data: { currentPlan: 'free' },
    };
  },

  async createCheckoutSession({ plan, cycle, email }) {
    if (AI_RUNTIME.useRemoteApi) {
      return request(apiRoutes.createCheckoutSession, {
        method: 'POST',
        body: JSON.stringify({ plan, cycle, email }),
      });
    }

    return {
      ok: true,
      data: {
        plan,
        cycle,
        email,
        redirectUrl: '/success',
      },
    };
  },
};

export function getAiRuntimeInfo() {
  return {
    useRemoteApi: AI_RUNTIME.useRemoteApi,
    apiBase: AI_RUNTIME.apiBaseUrl,
    provider: AI_RUNTIME.provider,
    providers: AI_RUNTIME.providers,
    gemini: AI_RUNTIME.gemini,
    models: AI_MODELS,
    promptCatalog: getPromptCatalog(),
  };
}




