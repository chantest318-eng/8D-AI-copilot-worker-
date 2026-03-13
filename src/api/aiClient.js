import { getGuidedStepPrompt, getPrompt, getPromptBundle } from '../prompts/index.js';
import { AI_RUNTIME, apiRoutes, buildApiUrl, getAiModel, shouldUseRemoteApi } from '../config/aiRuntime.js';

export const DEFAULT_LOGIN_CODE = AI_RUNTIME.debugLoginCode;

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

function resolvePromptMode(mode, promptContext = {}) {
  const promptKey = String(promptContext?.promptKey || "").toLowerCase();
  const scene = String(promptContext?.scene || "").toLowerCase();
  if (promptKey.includes("complete") || promptKey.includes("full") || scene.includes("full")) {
    return "full";
  }
  if (promptKey.includes("strict") || promptKey.includes("template") || scene.includes("template")) {
    return "template";
  }
  return mode === "guided" ? "full" : mode;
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

function buildSections(basic, locale, mode, guidedAnswers = {}, promptContext = {}) {
  const normalized = normalizeLocale(locale);
  const zh = normalized === "zh";
  const resolvedMode = resolvePromptMode(mode, promptContext);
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

export const authApi = {
  async sendEmailCode({ email }) {
    if (AI_RUNTIME.useRemoteApi) {
      return request(apiRoutes.sendEmailCode, {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
    }

    return {
      ok: String(email || '').includes('@'),
      email,
      debugCode: DEFAULT_LOGIN_CODE,
      message: DEFAULT_LOGIN_CODE,
    };
  },
  async verifyEmailCode({ email, code }) {
    if (AI_RUNTIME.useRemoteApi) {
      return request(apiRoutes.verifyEmailCode, {
        method: 'POST',
        body: JSON.stringify({ email, code }),
      });
    }

    return {
      ok: String(email || '').includes('@') && code === DEFAULT_LOGIN_CODE,
      email,
    };
  },
};

export const problemApi = {
  async identifyBasics({ text, locale = 'zh' }) {
    const prompt = getPrompt('identifyBasics', locale);
    if (shouldUseRemoteApi('identifyBasics')) {
      return request(apiRoutes.createProblem, {
        method: 'POST',
        body: JSON.stringify({
          model: getAiModel('identifyBasics'),
          promptKey: prompt?.key,
          scene: prompt?.scene,
          prompt,
          naturalInput: text,
        }),
      });
    }

    return {
      ok: true,
      promptKey: prompt?.key,
      prompt,
      data: enrichBasicInfo({ naturalInput: text }, locale),
    };
  },

  async checkInfo({ problemId, basic, locale = 'zh', labels }) {
    const prompt = getPrompt('infoCheck', locale);
    const resolvedProblemId = defaultProblemId(problemId);
    const normalizedBasic = enrichBasicInfo(basic, locale);
    if (shouldUseRemoteApi('infoCheck')) {
      return request(apiRoutes.checkProblemInfo(resolvedProblemId), {
        method: 'POST',
        body: JSON.stringify({
          model: getAiModel('infoCheck'),
          promptKey: prompt?.key,
          scene: prompt?.scene,
          prompt,
          basic: normalizedBasic,
        }),
      });
    }

    const missingFields = getMissingFields(normalizedBasic, labels, locale);
    return {
      ok: true,
      problemId: resolvedProblemId,
      promptKey: prompt?.key,
      prompt,
      data: {
        missingFields,
        canGenerate: missingFields.length === 0,
      },
    };
  },

  async generateTemplate({ problemId, basic, locale = 'zh', issueId, createdAt, guidedAnswers = {} }) {
    const prompt = getPrompt('generateTemplate', locale);
    const resolvedProblemId = defaultProblemId(problemId);
    const normalizedBasic = enrichBasicInfo(basic, locale);
    if (shouldUseRemoteApi('generateTemplate')) {
      return request(apiRoutes.generateTemplate(resolvedProblemId), {
        method: 'POST',
        body: JSON.stringify({
          model: getAiModel('generateTemplate'),
          promptKey: prompt?.key,
          scene: prompt?.scene,
          prompt,
          basic: normalizedBasic,
          guidedAnswers,
        }),
      });
    }

    return {
      ok: true,
      problemId: resolvedProblemId,
      promptKey: prompt?.key,
      prompt,
      data: createIssueRecord({
        basic: normalizedBasic,
        locale,
        mode: 'template',
        issueId,
        createdAt,
        guidedAnswers,
        promptContext: { promptKey: prompt?.key, scene: prompt?.scene },
      }),
    };
  },

  async generateFullReport({ problemId, basic, locale = 'zh', issueId, createdAt, guidedAnswers = {} }) {
    const prompt = getPrompt('generateFullReport', locale);
    const resolvedProblemId = defaultProblemId(problemId);
    const normalizedBasic = enrichBasicInfo(basic, locale);
    if (shouldUseRemoteApi('generateFullReport')) {
      return request(apiRoutes.generateFullReport(resolvedProblemId), {
        method: 'POST',
        body: JSON.stringify({
          model: getAiModel('generateFullReport'),
          promptKey: prompt?.key,
          scene: prompt?.scene,
          prompt,
          basic: normalizedBasic,
          guidedAnswers,
        }),
      });
    }

    return {
      ok: true,
      problemId: resolvedProblemId,
      promptKey: prompt?.key,
      prompt,
      data: createIssueRecord({
        basic: normalizedBasic,
        locale,
        mode: 'full',
        issueId,
        createdAt,
        guidedAnswers,
        promptContext: { promptKey: prompt?.key, scene: prompt?.scene },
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
      promptBundle: { ...getPromptBundle(locale).guidedSteps, s0: buildLocalGuidedTeamPrompt(locale) },
      data: [
        { stepCode: 's0', prompt: buildLocalGuidedTeamPrompt(locale) },
        { stepCode: 's1', prompt: getGuidedStepPrompt('s1', locale) },
        { stepCode: 's2', prompt: getGuidedStepPrompt('s2', locale) },
        { stepCode: 's3', prompt: getGuidedStepPrompt('s3', locale) },
        { stepCode: 's4', prompt: getGuidedStepPrompt('s4', locale) },
        { stepCode: 's5', prompt: getGuidedStepPrompt('s5', locale) },
        { stepCode: 's6', prompt: getGuidedStepPrompt('s6', locale) },
        { stepCode: 's7', prompt: getGuidedStepPrompt('s7', locale) },
      ],
    };
  },

  async saveGuidedStep({ problemId, stepCode, answer, locale = 'zh' }) {
    const resolvedProblemId = defaultProblemId(problemId);
    const prompt = stepCode === 's0' ? buildLocalGuidedTeamPrompt(locale) : getGuidedStepPrompt(stepCode, locale);
    if (shouldUseRemoteApi('saveGuidedStep') && stepCode !== 's0') {
      return request(apiRoutes.saveGuidedStep(resolvedProblemId, stepCode), {
        method: 'POST',
        body: JSON.stringify({ model: getAiModel('saveGuidedStep'), answer, promptKey: prompt?.key, scene: prompt?.scene, prompt }),
      });
    }

    return {
      ok: true,
      problemId: resolvedProblemId,
      stepCode,
      promptKey: prompt?.key,
      prompt,
      data: { answer },
    };
  },

  async rewriteGuidedStep({ problemId, stepCode, answer, basic, locale = 'zh' }) {
    const resolvedProblemId = defaultProblemId(problemId);
    const prompt = stepCode === 's0' ? buildLocalGuidedTeamPrompt(locale) : getGuidedStepPrompt(stepCode, locale);
    const normalizedBasic = enrichBasicInfo(basic, locale);
    if (shouldUseRemoteApi('rewriteGuidedStep')) {
      return request(apiRoutes.rewriteGuidedStep(resolvedProblemId, stepCode), {
        method: 'POST',
        body: JSON.stringify({
          model: getAiModel('rewriteGuidedStep'),
          answer,
          basic: normalizedBasic,
          promptKey: prompt?.key,
          scene: prompt?.scene,
          prompt,
        }),
      });
    }

    return {
      ok: true,
      problemId: resolvedProblemId,
      stepCode,
      promptKey: prompt?.key,
      prompt,
      data: {
        answer: buildLocalGuidedRewrite({ stepCode, answer, basic: normalizedBasic, locale }),
      },
    };
  },

  async assembleGuidedReport({ problemId, basic, locale = 'zh', issueId, createdAt, guidedAnswers = {} }) {
    const prompt = getPrompt('guidedAssemble', locale);
    const resolvedProblemId = defaultProblemId(problemId);
    const normalizedBasic = enrichBasicInfo(basic, locale);
    if (shouldUseRemoteApi('assembleGuidedReport')) {
      return request(apiRoutes.assembleGuided(resolvedProblemId), {
        method: 'POST',
        body: JSON.stringify({
          model: getAiModel('assembleGuidedReport'),
          promptKey: prompt?.key,
          scene: prompt?.scene,
          prompt,
          basic: normalizedBasic,
          guidedAnswers,
        }),
      });
    }

    return {
      ok: true,
      problemId: resolvedProblemId,
      promptKey: prompt?.key,
      prompt,
      data: createIssueRecord({
        basic: normalizedBasic,
        locale,
        mode: 'guided',
        issueId,
        createdAt,
        guidedAnswers,
        promptContext: { promptKey: prompt?.key, scene: prompt?.scene },
      }),
    };
  },
};

export const reportApi = {
  async validate({ reportId, issue, locale = 'zh' }) {
    const prompt = getPrompt('validateReport', locale);
    if (shouldUseRemoteApi('validateReport')) {
      return request(apiRoutes.validateReport(reportId || issue?.id || defaultProblemId()), {
        method: 'POST',
        body: JSON.stringify({
          model: getAiModel('validateReport'),
          promptKey: prompt?.key,
          scene: prompt?.scene,
          prompt,
          issue,
        }),
      });
    }

    return {
      ok: true,
      reportId: reportId || issue?.id,
      promptKey: prompt?.key,
      prompt,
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

  async regenerateParagraph({ reportId, paragraphId, sectionCode, issue, locale = 'zh' }) {
    const prompt = getPrompt('regenerateParagraph', locale);
    if (shouldUseRemoteApi('regenerateParagraph')) {
      return request(apiRoutes.regenerateParagraph(reportId, paragraphId), {
        method: 'POST',
        body: JSON.stringify({
          model: getAiModel('regenerateParagraph'),
          promptKey: prompt?.key,
          scene: prompt?.scene,
          prompt,
          sectionCode,
          issue,
        }),
      });
    }

    return {
      ok: true,
      reportId,
      paragraphId,
      promptKey: prompt?.key,
      prompt,
      data: {
        content: issue?.sections?.[sectionCode] || '',
      },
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
    promptBundle: getPromptBundle('zh'),
  };
}




