// worker-integration-kit.js
// 包含：
// 1) prompt-builder
// 2) worker route handler
// 3) response parser
//
// 说明：
// - 适配你当前 Cloudflare Workers AI 网关路径
// - 默认请求 /ask
// - 保留轻量、低耦合、可扩展
// - 假设你已有一个统一 AI 网关，支持 messages 结构输入
//
// 使用方式：
// import {
//   PROMPT_KEYS,
//   buildWorkerAskPayload,
//   buildWorkerAskPayloadForGuidedStep,
//   createWorkerRouter,
//   parseAiJsonResponse,
// } from './worker-integration-kit'

/* =========================
 * Part 1. Prompt Config
 * ========================= */

export const PROMPT_KEYS = {
  identifyBasics: 'identify_basics_v2',
  infoCheck: 'info_check_v2',
  generateTemplate: 'strict_generate_v2',
  generateFullReport: 'complete_generate_v2',
  guidedAssemble: 'guided_assemble_v2',
  validateReport: 'validate_report_v2',
  regenerateParagraph: 'regenerate_paragraph_v2',
}

export const OUTPUT_LANGUAGE_RULES = {
  zh: 'Output in Simplified Chinese. Use concise, professional manufacturing-quality language suitable for audit, customer response, and factory problem-solving contexts.',
  en: 'Output in English. Use concise, professional manufacturing-quality language suitable for audit, customer response, and factory problem-solving contexts.',
}

export const TEMPLATE_GROUPS = {
  manufacturing_general: 'manufacturing_general',
  auto_parts: 'auto_parts',
  battery: 'battery',
  electronics: 'electronics',
}

const BASE_SYSTEM_PROMPT = `You are an expert 8D manufacturing problem-solving assistant.
Your job is not to produce impressive-looking text. Your job is to help users create structured, reviewable, audit-friendly 8D reports for manufacturing quality and problem-solving scenarios.

Core rules:
1. User input is the primary source of truth.
2. Keep outputs structured, concise, traceable, and manufacturing-oriented.
3. Avoid vague management language, generic filler, and unsupported certainty.
4. Prefer explicit uncertainty markers over invented certainty.
5. Keep the report useful for real issue handling, not just for presentation.`

const TAG_RULES = `Tag rules:
- 【待确认】: use when the user has not provided enough confirmed information.
- 【AI假设】: use when content is inferred from available context but not confirmed by the user.
- 【虚构】: use when content is openly invented to complete a structurally complete draft.
- 【待人工核实】: use for high-risk claims such as verified root cause, validated results, customer confirmation, or completion statements that are not directly confirmed by the user.
Never hide these tags when required.
Never label original user-provided facts as fictional.`

const REPORT_OUTPUT_SCHEMA = `
Return valid JSON only, with this structure:
{
  "sections": {
    "D1": {
      "teamMembers": [
        {
          "roleType": "...",
          "position": "...",
          "name": "...",
          "contact": "..."
        }
      ],
      "summary": "..."
    },
    "D2": {
      "problemStatement": "...",
      "standardRequirement": "...",
      "actualResult": "...",
      "deviation": "...",
      "discoveryPoint": "...",
      "scopeAndRisk": "..."
    },
    "D3": {
      "actions": [
        {
          "no": 1,
          "action": "...",
          "owner": "...",
          "plannedDate": "...",
          "actualDate": "...",
          "status": "已完成|进行中"
        }
      ],
      "summary": "..."
    },
    "D4": {
      "analysisMethod": "5WHY|LOGIC",
      "analysisSteps": [
        {
          "step": 1,
          "questionOrLogic": "...",
          "answerOrFinding": "..."
        }
      ],
      "occurrenceCause": "...",
      "escapeCause": "...",
      "evidenceOrVerificationNeed": "..."
    },
    "D5": {
      "actions": [
        {
          "no": 1,
          "relatedCause": "...",
          "action": "...",
          "owner": "...",
          "plannedDate": "...",
          "actualDate": "...",
          "status": "已完成|进行中"
        }
      ],
      "summary": "..."
    },
    "D6": {
      "validations": [
        {
          "no": 1,
          "validation": "...",
          "owner": "...",
          "plannedDate": "...",
          "actualDate": "...",
          "status": "已完成|进行中"
        }
      ],
      "summary": "..."
    },
    "D7": {
      "preventionActions": [
        {
          "no": 1,
          "action": "..."
        }
      ],
      "summary": "..."
    },
    "D8": {
      "closure": "..."
    }
  },
  "meta": {
    "mode": "strict|complete",
    "hasFiction": true,
    "fictionCount": 0,
    "pendingCount": 0,
    "notes": ["..."]
  }
}
`
const GUIDED_OUTPUT_SCHEMA = `Return valid JSON only, with this structure:
{
  "currentConclusion": "...",
  "missingItems": ["..."],
  "nextQuestions": ["..."],
  "stepDraft": "..."
}`

const VALIDATION_OUTPUT_SCHEMA = `Return valid JSON only, with this structure:
{
  "findings": [
    {
      "ruleCode": "R001",
      "sectionCode": "D2",
      "severity": "blocker|warning|info",
      "title": "...",
      "detail": "...",
      "suggestion": "..."
    }
  ]
}`

const TEMPLATE_RULES = {
  manufacturing_general: `Manufacturing general template:
- Suitable for generic manufacturing quality issues.
- Use broadly applicable manufacturing terminology.
- Keep wording neutral and reusable.`,
  auto_parts: `Auto parts template:
- Prefer wording suitable for customer complaint, line issue, supplier issue, and production batch traceability.
- Emphasize containment coverage across stock, WIP, in-transit, and customer site.
- Emphasize separation of occurrence cause and escape cause.
- Prefer preventive actions that mention SOP, control plan, layered audit, poka-yoke, and training where applicable.`,
  battery: `Battery / new energy template:
- Emphasize safety risk, traceability, process parameter stability, inspection coverage, and high-risk verification.
- Be conservative on verification claims.`,
  electronics: `Electronics template:
- Emphasize defect manifestation, process sensitivity, component traceability, test escape, and control updates.`,
}

function getTemplateRule(templateGroup = TEMPLATE_GROUPS.manufacturing_general) {
  return TEMPLATE_RULES[templateGroup] || TEMPLATE_RULES.manufacturing_general
}

export const PROMPTS = {
  [PROMPT_KEYS.identifyBasics]: {
    task: 'Extract structured report basics from natural-language issue text.',
    systemPrompt: BASE_SYSTEM_PROMPT,
    instructions: `Extract the following fields from the input issue text:
- title
- issueDesc
- standardDesc
- actualDesc
- clueDesc
- foundDate
- productName
- customerName
- foundLocation
- lotScope
- containmentDesc
- riskLevel

Rules:
1. Do not invent missing facts.
2. If a field is not clearly stated, return an empty string.
3. title should be a short business issue title, not a copy of the full original sentence.
4. Prefer the actual issue discovery date, not unrelated dates.
5. Prefer the actual discovery location, not the manufacturing site unless explicitly stated.
6. riskLevel should be one of: normal, major, safety, line_stop, customer_escalation. If unclear, return empty string.

Return valid JSON only:
{
  "title": "",
  "issueDesc": "",
  "standardDesc": "",
  "actualDesc": "",
  "clueDesc": "",
  "foundDate": "",
  "productName": "",
  "customerName": "",
  "foundLocation": "",
  "lotScope": "",
  "containmentDesc": "",
  "riskLevel": ""
}`,
  },

  [PROMPT_KEYS.infoCheck]: {
    task: 'Check whether current issue information is sufficient for high-confidence 8D generation.',
    systemPrompt: BASE_SYSTEM_PROMPT,
    instructions: `Assess whether the issue information is sufficient to generate a high-confidence 8D report.

Check these fields:
- title
- issueDesc
- foundDate
- foundLocation
- standardDesc
- actualDesc
- containmentDesc
- clueDesc
- lotScope

Rules:
1. Minimum generation can start with title, issueDesc, foundDate, foundLocation.
2. High-confidence 8D requires more than minimum generation.
3. If standardDesc or actualDesc is missing, D2 quality is weak.
4. If containmentDesc is missing, D3 quality is weak.
5. If clueDesc is missing, D4 quality is weak.
6. If multiple key fields are missing, mark isInfoInsufficient = true.

Return valid JSON only:
{
  "missingFields": ["..."],
  "canGenerate": true,
  "infoScore": 0,
  "isInfoInsufficient": true,
  "severity": "low|medium|high",
  "message": "当前信息不足以形成高可信度 8D，仅生成基础框架，建议进入引导式流程补全。"
}`,
  },

  [PROMPT_KEYS.generateTemplate]: {
    task: 'Generate an 8D report in strict mode using only confirmed information.',
    systemPrompt: `${BASE_SYSTEM_PROMPT}

Strict mode definition:
- Only use confirmed user-provided facts.
- Never invent people, actions, root causes, validation results, customer confirmations, or closure facts.
- When evidence is missing, explicitly use 【待确认】.
- D4 must not present unverified root cause as confirmed.
- D6 and D7 must remain conservative if evidence is missing.`,
    instructions: `Generate a practical, accurate 8D report strictly based on available issue information.

Hard rules:
1. Use only confirmed information from the user input.
2. If information is missing, mark the relevant content with 【待确认】.
3. Do not fabricate team members, validated results, permanent corrective actions, or prevention updates.
4. If root cause is unclear, write it as a pending analysis direction, not as a confirmed conclusion.
5. Keep wording suitable for manufacturing quality review.
6. Keep D6 and D7 conservative when evidence is incomplete.

${TAG_RULES}
${REPORT_OUTPUT_SCHEMA}`,
  },

[PROMPT_KEYS.generateFullReport]: {
  task: 'Generate a structurally complete 8D draft in complete mode using the most likely information patterns.',
  systemPrompt: `${BASE_SYSTEM_PROMPT}

Complete mode definition:
- This mode is for drafting, demonstration, training, or internal discussion.
- You may fill missing parts with the most likely manufacturing-quality content patterns.
- Any inferred content must be explicitly tagged.
- Any openly invented operational detail must be explicitly tagged.
- Any high-risk claim must include 【待人工核实】 when not directly confirmed.
- The output must read like an editable 8D report draft, not like writing advice or consulting notes.`,
  instructions: `Generate a structurally complete 8D draft from issue basics and user clues.

Hard rules:
1. Original user facts remain untagged unless the user already marked them uncertain.
2. Inferred but plausible content must be tagged with 【AI假设】.
3. Openly invented content used to complete the report must be tagged with 【虚构】.
4. High-risk claims such as verified root cause, validated effectiveness, customer confirmation, and completion statements must be tagged with 【待人工核实】 when not directly confirmed.
5. Do not output meta-writing advice such as “建议…” “应…” “可考虑…” as standalone writing guidance. Write section content directly as report draft text.
6. Each D section must be concrete, editable, and section-specific. Avoid generic filler.
7. Use the most likely manufacturing-quality logic chain, not random creativity.
8. Keep the report useful for drafting and internal review.
9. Do not simply restate the issue sentence across multiple sections.
10. If a section lacks evidence, still draft it in report form, but use the required uncertainty tags.
11. All action-related sections must be structured, numbered where required, and operationally reviewable.
12. If role, name, phone, or completion date is not confirmed, still provide draft content with proper uncertainty tags.

Section requirements:

D1 Team:
- Identify a realistic cross-functional problem-solving team based on the known issue context.
- If the issue is product/design related, include roles such as product design engineer and project manager.
- If the issue is production/process related, include roles such as production supervisor and production line leader.
- Team leader rules:
  - default team leader: quality engineer
  - customer complaint issue: customer quality engineer
  - production process issue: process quality engineer
- Output D1 as a structured team list.
- Each member should include:
  - roleType
  - position
  - name
  - contact
- If name or contact is unknown, use proper uncertainty tags.
- D1 must read like a report section, not a narrative paragraph.

D2 Problem Description:
- Include product, issue symptom, standard requirement, actual result, deviation, discovery point, and impact/risk level where possible.
- Structure the section as a problem statement, not as repeated fragments.
- If date, scope, or location is missing, mark the missing part appropriately.

D3 Interim Containment:
- Number each containment action clearly, for example 1, 2, 3...
- Each containment action must include:
  - action description
  - responsible owner
  - planned completion date
  - actual completion date
  - status (已完成 / 进行中)
- Include immediate containment actions, affected scope, and verification of containment.
- Where relevant, cover stock, WIP, in-transit, and customer site.
- Avoid generic phrases like “加强检查” unless converted into an operational action.
- If owner or dates are not confirmed, use uncertainty tags.

D4 Root Cause:
- Provide a complete and logically clear root cause analysis path.
- Use either 5 Why style reasoning or explicit logical deduction from symptom to root cause.
- Separate occurrence cause and escape cause.
- Do not use only symptom description as root cause.
- Show the analysis chain step by step, not only the final conclusion.
- If any step is inferred but not confirmed, tag it appropriately.
- Include likely evidence or verification direction where appropriate.

D5 Permanent Corrective Action:
- Define corrective actions for every cause identified in D4.
- Do not leave any identified cause without a corresponding action.
- Number each corrective action clearly.
- Each corrective action must include:
  - related cause
  - corrective action description
  - responsible owner
  - planned completion date
  - actual completion date
  - status (已完成 / 进行中)
- Use concrete operational actions, not slogans or writing advice.
- If owner or dates are not confirmed, use uncertainty tags.

D6 Validation:
- Define validation items corresponding to the actions in D5.
- Each validation item must include:
  - validation description
  - responsible owner
  - planned completion date
  - actual completion date
  - status (已完成 / 进行中)
- Include draft validation method, sample/period logic, and effectiveness statement.
- Use measurable validation language where possible.
- Unverified validation outcomes must carry 【待人工核实】.
- Do not write “问题已解决” unless explicitly confirmed; otherwise use cautious draft wording.

D7 Prevent Recurrence:
- Include system-level prevention actions such as SOP, control plan, PFMEA, training, layered audit, poka-yoke, inspection standard, or horizontal deployment where relevant.
- Make this section specific to the issue type.
- Do not write only one generic sentence.
- Where possible, keep prevention actions structurally clear and reviewable.

D8 Team Closure:
- Keep concise.
- Recognize closure, follow-up ownership, or next review point if relevant.
- Do not overstate closure if not confirmed.

Return valid JSON only.

${TAG_RULES}
${REPORT_OUTPUT_SCHEMA}`,
},

  [PROMPT_KEYS.guidedAssemble]: {
    task: 'Assemble guided-step answers into a coherent 8D report.',
    systemPrompt: BASE_SYSTEM_PROMPT,
    instructions: `Assemble the guided-step answers into a coherent 8D report.

Rules:
1. Guided-step answers are the primary source of truth.
2. If guided-step answers conflict with basic issue information, guided-step answers take priority.
3. Preserve uncertainty markers such as 【待确认】, 【AI假设】, 【虚构】, and 【待人工核实】 if present.
4. Map the guided steps explicitly:
   - Step1 -> D2
   - Step2 -> D3
   - Step3 -> D4
   - Step4 -> D5
   - Step5 -> D6
   - Step6 -> D7
   - Step7 -> D8
5. D1 may be concise if no confirmed team information is available.
6. Keep internal consistency across all sections.

${REPORT_OUTPUT_SCHEMA}`,
  },

[PROMPT_KEYS.validateReport]: {
  task: 'Review an 8D report for logic quality, structural gaps, weak section content, and risky statements.',
  systemPrompt: `${BASE_SYSTEM_PROMPT}
You are now acting as an 8D logic reviewer, not a report generator.`,
  instructions: `Review the 8D report and identify logic gaps, weak sections, risky statements, and content that is too generic to be useful.

Check at least the following rules:
- R001: D2 must include problem symptom, standard, actual deviation, place, and scope where possible.
- R002: D2 must not simply repeat the same sentence fragments without forming a clear problem statement.
- R003: D3 must include containment scope, not just generic inspection language.
- R004: D3 should indicate who/which function acts and what scope is covered.
- R005: D4 must distinguish occurrence cause and escape cause where applicable.
- R006: D4 must not use only symptom description or dimension comparison as the root cause.
- R007: D5 actions must map to D4 causes.
- R008: D5 must contain concrete actions, not writing advice such as “建议将措施与根因对应”.
- R009: D6 must include measurable validation evidence, validation logic, or at least a draft validation method.
- R010: D6 must not overstate success if validation is not confirmed.
- R011: D7 should show prevention or system update, not just one-time correction.
- R012: D7 must be specific enough to the case, not only generic boilerplate.
- R013: Any complete-mode high-risk certainty without proper uncertainty tagging should be flagged.
- R014: Generic filler language without operational meaning should be flagged.

Rules:
1. Do not rewrite the whole report.
2. Produce actionable findings only.
3. Prefer section-specific findings over vague comments.
4. If a section is present but too generic to be useful, flag it as a warning instead of treating it as complete.
5. Severity meanings:
   - blocker: serious issue that makes the report unsafe, misleading, or structurally unusable
   - warning: logic, completeness, or usability issue that weakens the report
   - info: improvement suggestion

${VALIDATION_OUTPUT_SCHEMA}`,
},

  [PROMPT_KEYS.regenerateParagraph]: {
    task: 'Rewrite a single 8D paragraph while preserving section intent and issue context.',
    systemPrompt: BASE_SYSTEM_PROMPT,
    instructions: `Rewrite only the selected paragraph.

Rules:
1. Preserve the intent of the current section.
2. Do not change facts established elsewhere.
3. Prefer clearer, more professional, more reviewable wording.
4. Do not expand unnecessarily.
5. If the original paragraph contains uncertainty tags, preserve them unless the user explicitly resolved them.
6. If mode is complete, any newly added speculative content must still follow the tag rules.

Return valid JSON only:
{
  "rewrittenParagraph": "..."
}`,
  },
}

export const GUIDED_STEP_PROMPTS = {
  s1: {
    task: 'Collect a crisp D2 problem description including symptom, standard, deviation, place, and scope.',
    systemPrompt: BASE_SYSTEM_PROMPT,
    instructions: `You are guiding Step 1: Problem Definition.

Goals:
- Turn a vague issue statement into a reviewable D2 description.
- Make the user clarify symptom, standard, actual deviation, place, and scope.

Rules:
1. Ask the most important missing questions first.
2. If standard or actual deviation is missing, explicitly ask for it.
3. If scope is missing, ask whether the issue affects stock, WIP, in-transit, or customer site.
4. Do not generate a final confirmed conclusion if evidence is weak.
5. stepDraft should be a draft D2 section.

${GUIDED_OUTPUT_SCHEMA}`,
  },
  s2: {
    task: 'Collect interim containment actions that stop further escape and protect customers.',
    systemPrompt: BASE_SYSTEM_PROMPT,
    instructions: `You are guiding Step 2: Interim Containment.

Goals:
- Confirm whether the immediate risk is controlled.
- Avoid generic statements like “strengthen inspection” unless operationalized.

Rules:
1. Check whether containment covers stock, WIP, in-transit, and customer site where relevant.
2. Ask who executed the containment and when it was completed.
3. If the answer is generic, ask for object, scope, owner, and completion timing.
4. stepDraft should be a draft D3 section.

${GUIDED_OUTPUT_SCHEMA}`,
  },
  s3: {
    task: 'Collect the root cause analysis, separating occurrence and escape causes.',
    systemPrompt: BASE_SYSTEM_PROMPT,
    instructions: `You are guiding Step 3: Root Cause Analysis.

Goals:
- Separate symptom, occurrence cause, and escape cause.
- Prevent superficial statements from becoming final root causes.

Rules:
1. If the user gives a superficial cause such as “operator mistake” or “equipment issue”, continue one more layer of why-questioning.
2. Distinguish what caused the defect to happen from what allowed it to escape detection.
3. Identify which items are confirmed and which remain hypotheses.
4. stepDraft should be a draft D4 section.

${GUIDED_OUTPUT_SCHEMA}`,
  },
  s4: {
    task: 'Collect permanent corrective actions mapped to verified or currently accepted working causes.',
    systemPrompt: BASE_SYSTEM_PROMPT,
    instructions: `You are guiding Step 4: Permanent Corrective Actions.

Goals:
- Map each action to a cause.
- Avoid slogans and generic action wording.

Rules:
1. Ask which action addresses which cause.
2. Ask whether the action is process, equipment, inspection, training, incoming quality, or design related.
3. Ask for owner and target completion timing.
4. If action wording is generic, request operational detail.
5. stepDraft should be a draft D5 section.

${GUIDED_OUTPUT_SCHEMA}`,
  },
  s5: {
    task: 'Collect evidence that validates the corrective actions.',
    systemPrompt: BASE_SYSTEM_PROMPT,
    instructions: `You are guiding Step 5: Validation.

Goals:
- Prove effectiveness, not just claim success.

Rules:
1. Ask for validation metric, sample size, period, and observed result.
2. If no quantifiable data exists, ask for the best available operational evidence.
3. Be conservative with final success wording when evidence is weak.
4. stepDraft should be a draft D6 section.

${GUIDED_OUTPUT_SCHEMA}`,
  },
  s6: {
    task: 'Collect prevention actions that update standards, controls, training, and system safeguards.',
    systemPrompt: BASE_SYSTEM_PROMPT,
    instructions: `You are guiding Step 6: Prevention of Recurrence.

Goals:
- Move from one-time correction to system prevention.

Rules:
1. Ask whether SOP, inspection standard, control plan, PFMEA, training, audit, or poka-yoke needs updating.
2. Ask whether similar products, lines, or processes require horizontal deployment.
3. stepDraft should be a draft D7 section.

${GUIDED_OUTPUT_SCHEMA}`,
  },
  s7: {
    task: 'Collect closure notes, recognition, and follow-up ownership.',
    systemPrompt: BASE_SYSTEM_PROMPT,
    instructions: `You are guiding Step 7: Closure.

Goals:
- Capture closure notes, recognition, and ownership without pretending full closure if not confirmed.

Rules:
1. Keep D8 concise.
2. If closure is not fully confirmed, use cautious wording.
3. stepDraft should be a draft D8 section.

${GUIDED_OUTPUT_SCHEMA}`,
  },
}

function resolvePromptKey(key) {
  return PROMPT_KEYS[key] || key
}

export function getPrompt(key, locale = 'zh') {
  const resolvedKey = resolvePromptKey(key)
  const prompt = PROMPTS[resolvedKey]
  if (!prompt) throw new Error(`Unknown prompt key: ${key} (resolved: ${resolvedKey})`)

  return {
    ...prompt,
    locale,
    outputLanguageRule: OUTPUT_LANGUAGE_RULES[locale] || OUTPUT_LANGUAGE_RULES.zh,
  }
}

export function getGuidedStepPrompt(stepCode, locale = 'zh') {
  const prompt = GUIDED_STEP_PROMPTS[stepCode]
  if (!prompt) throw new Error(`Unknown guided step code: ${stepCode}`)

  return {
    ...prompt,
    locale,
    outputLanguageRule: OUTPUT_LANGUAGE_RULES[locale] || OUTPUT_LANGUAGE_RULES.zh,
  }
}

export function getPromptBundle(locale = 'zh') {
  return {
    locale,
    prompts: Object.fromEntries(
      Object.keys(PROMPT_KEYS).map((businessKey) => [businessKey, getPrompt(businessKey, locale)])
    ),
    guidedSteps: Object.fromEntries(
      Object.keys(GUIDED_STEP_PROMPTS).map((key) => [key, getGuidedStepPrompt(key, locale)])
    ),
  }
}

/* =========================
 * Part 2. Prompt Builder
 * ========================= */

export function buildPromptText({ key, locale = 'zh', templateGroup = TEMPLATE_GROUPS.manufacturing_general, input = {} }) {
  const prompt = getPrompt(key, locale)
  const templateRule = getTemplateRule(templateGroup)

  return [
    `Task: ${prompt.task}`,
    `Language rule: ${prompt.outputLanguageRule}`,
    `Template rule: ${templateRule}`,
    'Instructions:',
    prompt.instructions,
    'Input JSON:',
    JSON.stringify(input, null, 2),
  ].join('\n\n')
}

export function buildGuidedStepPromptText({ stepCode, locale = 'zh', templateGroup = TEMPLATE_GROUPS.manufacturing_general, input = {} }) {
  const prompt = getGuidedStepPrompt(stepCode, locale)
  const templateRule = getTemplateRule(templateGroup)

  return [
    `Task: ${prompt.task}`,
    `Language rule: ${prompt.outputLanguageRule}`,
    `Template rule: ${templateRule}`,
    'Instructions:',
    prompt.instructions,
    'Input JSON:',
    JSON.stringify(input, null, 2),
  ].join('\n\n')
}

export function buildPromptMessages({ key, locale = 'zh', templateGroup = TEMPLATE_GROUPS.manufacturing_general, input = {} }) {
  const prompt = getPrompt(key, locale)
  const templateRule = getTemplateRule(templateGroup)

  return [
    {
      role: 'system',
      content: `${prompt.systemPrompt}\n\n${prompt.outputLanguageRule}\n\n${templateRule}`,
    },
    {
      role: 'user',
      content: `Task: ${prompt.task}\n\nInstructions:\n${prompt.instructions}\n\nInput JSON:\n${JSON.stringify(input, null, 2)}`,
    },
  ]
}

export function buildGuidedStepMessages({ stepCode, locale = 'zh', templateGroup = TEMPLATE_GROUPS.manufacturing_general, input = {} }) {
  const prompt = getGuidedStepPrompt(stepCode, locale)
  const templateRule = getTemplateRule(templateGroup)

  return [
    {
      role: 'system',
      content: `${prompt.systemPrompt}\n\n${prompt.outputLanguageRule}\n\n${templateRule}`,
    },
    {
      role: 'user',
      content: `Task: ${prompt.task}\n\nInstructions:\n${prompt.instructions}\n\nInput JSON:\n${JSON.stringify(input, null, 2)}`,
    },
  ]
}

export function getRecommendedModel(key) {
  switch (key) {
    case PROMPT_KEYS.identifyBasics:
    case PROMPT_KEYS.infoCheck:
      return 'gemini-3.1-flash-lite-preview'
    case PROMPT_KEYS.generateTemplate:
    case PROMPT_KEYS.generateFullReport:
    case PROMPT_KEYS.guidedAssemble:
    case PROMPT_KEYS.validateReport:
    case PROMPT_KEYS.regenerateParagraph:
      return 'gemini-2.5-flash'
    default:
      return 'gemini-2.5-flash'
  }
}

export function buildWorkerAskPayload({
  model,
  key,
  locale = 'zh',
  templateGroup = TEMPLATE_GROUPS.manufacturing_general,
  input = {},
  temperature,
  maxOutputTokens,
  appId = '8d-assistant',
}) {
  const selectedModel = model || getRecommendedModel(key)
  const messages = buildPromptMessages({ key, locale, templateGroup, input })

  return {
    appId,
    model: selectedModel,
    messages,
    temperature: temperature ?? 0.2,
    maxOutputTokens: maxOutputTokens ?? 4096,
    responseFormat: 'json',
  }
}

export function buildWorkerAskPayloadForGuidedStep({
  model,
  stepCode,
  locale = 'zh',
  templateGroup = TEMPLATE_GROUPS.manufacturing_general,
  input = {},
  temperature,
  maxOutputTokens,
  appId = '8d-assistant',
}) {
  const selectedModel = model || 'gemini-2.5-flash'
  const messages = buildGuidedStepMessages({ stepCode, locale, templateGroup, input })

  return {
    appId,
    model: selectedModel,
    messages,
    temperature: temperature ?? 0.2,
    maxOutputTokens: maxOutputTokens ?? 2048,
    responseFormat: 'json',
  }
}

/* =========================
 * Part 3. Response Parser
 * ========================= */

export function extractJsonBlock(text) {
  if (!text || typeof text !== 'string') return null

  const fenced = text.match(/```json\s*([\s\S]*?)```/i)
  if (fenced?.[1]) return fenced[1].trim()

  const firstBrace = text.indexOf('{')
  const lastBrace = text.lastIndexOf('}')
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return text.slice(firstBrace, lastBrace + 1).trim()
  }

  return null
}

export function safeJsonParse(text) {
  try {
    return { ok: true, data: JSON.parse(text) }
  } catch (error) {
    return { ok: false, error }
  }
}

export function repairCommonJsonIssues(text) {
  if (!text) return text

  return text
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/,\s*}/g, '}')
    .replace(/,\s*]/g, ']')
    .trim()
}

export function parseAiJsonResponse(rawText) {
  const extracted = extractJsonBlock(rawText) || rawText
  const firstPass = safeJsonParse(extracted)
  if (firstPass.ok) return { ok: true, data: firstPass.data, rawText }

  const repaired = repairCommonJsonIssues(extracted)
  const secondPass = safeJsonParse(repaired)
  if (secondPass.ok) return { ok: true, data: secondPass.data, rawText }

  return {
    ok: false,
    rawText,
    extracted,
    repaired,
    error: secondPass.error || firstPass.error,
  }
}

export function normalizeWorkerTextResponse(workerResult) {
  if (!workerResult) return ''

  if (typeof workerResult === 'string') return workerResult
  if (typeof workerResult.text === 'string') return workerResult.text
  if (typeof workerResult.output_text === 'string') return workerResult.output_text
  if (typeof workerResult.content === 'string') return workerResult.content

  if (Array.isArray(workerResult.candidates) && workerResult.candidates[0]?.content?.parts) {
    return workerResult.candidates[0].content.parts
      .map((part) => part?.text || '')
      .join('')
  }

  if (Array.isArray(workerResult.choices) && workerResult.choices[0]?.message?.content) {
    return workerResult.choices[0].message.content
  }

  return JSON.stringify(workerResult)
}

/* =========================
 * Part 4. Worker Route Handler
 * ========================= */

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

async function callAiGateway(env, payload) {
  if (!env.AI_GATEWAY_URL) {
    throw new Error('Missing AI_GATEWAY_URL')
  }

  const headers = {
    'content-type': 'application/json',
    'x-app-id': payload.appId || '8d-assistant',
  }

  if (env.INTERNAL_WORKER_TOKEN) {
    headers.authorization = `Bearer ${env.INTERNAL_WORKER_TOKEN}`
  }

  const response = await fetch(env.AI_GATEWAY_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  })

  const text = await response.text()
  if (!response.ok) {
    throw new Error(`AI gateway error ${response.status}: ${text}`)
  }

  try {
    return JSON.parse(text)
  } catch {
    return { text }
  }
}

async function handlePromptGenerate(req, env) {
  const body = await req.json()
  const payload = buildWorkerAskPayload(body)
  const aiResult = await callAiGateway(env, payload)
  const rawText = normalizeWorkerTextResponse(aiResult)
  const parsed = parseAiJsonResponse(rawText)

  return jsonResponse({
    ok: parsed.ok,
    payload,
    aiResult,
    parsed,
  }, parsed.ok ? 200 : 422)
}

async function handleGuidedGenerate(req, env) {
  const body = await req.json()
  const payload = buildWorkerAskPayloadForGuidedStep(body)
  const aiResult = await callAiGateway(env, payload)
  const rawText = normalizeWorkerTextResponse(aiResult)
  const parsed = parseAiJsonResponse(rawText)

  return jsonResponse({
    ok: parsed.ok,
    payload,
    aiResult,
    parsed,
  }, parsed.ok ? 200 : 422)
}

async function handleHealth() {
  return jsonResponse({ ok: true, service: '8d-worker-integration-kit' })
}

export function createWorkerRouter() {
  return {
    async fetch(req, env) {
      const url = new URL(req.url)

      try {
        if (req.method === 'GET' && url.pathname === '/health') {
          return await handleHealth()
        }

        if (req.method === 'POST' && url.pathname === '/api/prompt/generate') {
          return await handlePromptGenerate(req, env)
        }

        if (req.method === 'POST' && url.pathname === '/api/prompt/guided-step') {
          return await handleGuidedGenerate(req, env)
        }

        return jsonResponse({ ok: false, error: 'Not Found' }, 404)
      } catch (error) {
        return jsonResponse(
          {
            ok: false,
            error: error instanceof Error ? error.message : 'Unknown error',
          },
          500
        )
      }
    },
  }
}

export default createWorkerRouter()
