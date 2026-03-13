export const PROMPT_KEYS = {
  identifyBasics: 'identify_basics_v1',
  infoCheck: 'problem_info_check_v1',
  generateTemplate: 'one_click_generate_template_v1',
  generateFullReport: 'complete_generate_report_v1',
  guidedAssemble: 'guided_steps_assemble_v1',
  validateReport: 'validate_report_v1',
  regenerateParagraph: 'paragraph_regenerate_v1',
  guidedSteps: {
    s1: 'guided_step1_problem_description_v1',
    s2: 'guided_step2_containment_v1',
    s3: 'guided_step3_root_cause_v1',
    s4: 'guided_step4_corrective_action_v1',
    s5: 'guided_step5_validation_v1',
    s6: 'guided_step6_prevent_recurrence_v1',
    s7: 'guided_step7_team_closure_v1',
  },
};

const BASE_SYSTEM_PROMPT = 'You are an expert 8D manufacturing problem-solving assistant. Keep outputs structured, concise, and traceable to the user input.';

const OUTPUT_LANGUAGE_RULES = {
  zh: 'Return the final content in Simplified Chinese. Keep field values business-friendly and concise.',
  en: 'Return the final content in English. Keep field values business-friendly and concise.',
};

export const PROMPTS = {
  identifyBasics: {
    key: PROMPT_KEYS.identifyBasics,
    scene: 'one_click',
    system: BASE_SYSTEM_PROMPT,
    task: 'Extract report basics from natural-language issue text.',
    instructions: [
      'Fill title, issueDesc, clueDesc, foundDate, productName, customer, and foundLocation when evidence exists.',
      'Do not fabricate missing facts. Use empty strings for missing fields.',
      'Prefer short field values that can be edited later.',
    ],
    outputSchema: {
      title: 'string',
      issueDesc: 'string',
      clueDesc: 'string',
      foundDate: 'YYYY-MM-DD or empty string',
      productName: 'string',
      customer: 'string',
      foundLocation: 'string',
    },
  },
  infoCheck: {
    key: PROMPT_KEYS.infoCheck,
    scene: 'one_click',
    system: BASE_SYSTEM_PROMPT,
    task: 'Check whether the minimum basic info required for 8D generation is present.',
    instructions: [
      'Required fields: title, foundDate, foundLocation, issueDesc.',
      'Return the missing fields using business-facing labels.',
      'Do not suggest solutions in this step.',
    ],
    outputSchema: {
      missingFields: 'string[]',
      canGenerate: 'boolean',
    },
  },
  generateTemplate: {
    key: PROMPT_KEYS.generateTemplate,
    scene: 'one_click',
    system: BASE_SYSTEM_PROMPT,
    task: 'Generate a practical 8D draft template from the provided issue basics.',
    instructions: [
      'Create D1-D8 sections with enough content to start collaboration.',
      'Keep D6 and D7 marked as follow-up items if evidence is still missing.',
      'Stay aligned with manufacturing quality workflows.',
    ],
  },
  generateFullReport: {
    key: PROMPT_KEYS.generateFullReport,
    scene: 'one_click',
    system: BASE_SYSTEM_PROMPT,
    task: 'Generate a more complete 8D report from issue basics and user clues.',
    instructions: [
      'Produce D1-D8 sections with stronger reasoning than the template version.',
      'Add likely validation and prevention actions when supported by the issue context.',
      'Keep recommendations specific and implementation-friendly.',
    ],
  },
  guidedAssemble: {
    key: PROMPT_KEYS.guidedAssemble,
    scene: 'guided_step',
    system: BASE_SYSTEM_PROMPT,
    task: 'Assemble guided-step answers into a coherent 8D report.',
    instructions: [
      'Respect guided answers as the primary source for D2-D8.',
      'Use the basic issue information to fill context gaps only when safe.',
      'Keep the output internally consistent across sections.',
    ],
  },
  validateReport: {
    key: PROMPT_KEYS.validateReport,
    scene: 'validate',
    system: BASE_SYSTEM_PROMPT,
    task: 'Review an 8D report for missing logic, weak root cause analysis, and incomplete validation.',
    instructions: [
      'Prioritize blockers, warnings, and informational findings.',
      'Point to what is missing and how to strengthen it.',
      'Keep findings concise and action-oriented.',
    ],
    outputSchema: {
      findings: '[{ id, severity, title, detail }]',
    },
  },
  regenerateParagraph: {
    key: PROMPT_KEYS.regenerateParagraph,
    scene: 'regenerate',
    system: BASE_SYSTEM_PROMPT,
    task: 'Rewrite a single 8D paragraph while preserving section intent and issue context.',
    instructions: [
      'Keep the rewrite aligned with the selected section.',
      'Do not contradict the rest of the report.',
    ],
  },
  guidedSteps: {
    s1: {
      key: PROMPT_KEYS.guidedSteps.s1,
      scene: 'guided_step',
      task: 'Collect a crisp D2 problem description including symptom, standard, deviation, place, and scope.',
    },
    s2: {
      key: PROMPT_KEYS.guidedSteps.s2,
      scene: 'guided_step',
      task: 'Collect interim containment actions that stop further escape and protect customers.',
    },
    s3: {
      key: PROMPT_KEYS.guidedSteps.s3,
      scene: 'guided_step',
      task: 'Collect the root cause analysis, separating occurrence and escape causes.',
    },
    s4: {
      key: PROMPT_KEYS.guidedSteps.s4,
      scene: 'guided_step',
      task: 'Collect permanent corrective actions mapped to the verified causes.',
    },
    s5: {
      key: PROMPT_KEYS.guidedSteps.s5,
      scene: 'guided_step',
      task: 'Collect evidence that validates the corrective actions.',
    },
    s6: {
      key: PROMPT_KEYS.guidedSteps.s6,
      scene: 'guided_step',
      task: 'Collect prevention actions that update standards, controls, and training.',
    },
    s7: {
      key: PROMPT_KEYS.guidedSteps.s7,
      scene: 'guided_step',
      task: 'Collect closure notes, recognition, and follow-up ownership.',
    },
  },
};

export function getPrompt(key, locale = 'zh') {
  const normalized = locale === 'en' ? 'en' : 'zh';
  const prompt = PROMPTS[key];
  if (!prompt) {
    return null;
  }
  return {
    ...prompt,
    locale: normalized,
    outputLanguageRule: OUTPUT_LANGUAGE_RULES[normalized],
  };
}

export function getGuidedStepPrompt(stepCode, locale = 'zh') {
  const normalized = locale === 'en' ? 'en' : 'zh';
  const prompt = PROMPTS.guidedSteps[stepCode];
  if (!prompt) {
    return null;
  }
  return {
    ...prompt,
    locale: normalized,
    system: BASE_SYSTEM_PROMPT,
    outputLanguageRule: OUTPUT_LANGUAGE_RULES[normalized],
  };
}

export function getPromptBundle(locale = 'zh') {
  return {
    identifyBasics: getPrompt('identifyBasics', locale),
    infoCheck: getPrompt('infoCheck', locale),
    generateTemplate: getPrompt('generateTemplate', locale),
    generateFullReport: getPrompt('generateFullReport', locale),
    guidedAssemble: getPrompt('guidedAssemble', locale),
    validateReport: getPrompt('validateReport', locale),
    regenerateParagraph: getPrompt('regenerateParagraph', locale),
    guidedSteps: {
      s1: getGuidedStepPrompt('s1', locale),
      s2: getGuidedStepPrompt('s2', locale),
      s3: getGuidedStepPrompt('s3', locale),
      s4: getGuidedStepPrompt('s4', locale),
      s5: getGuidedStepPrompt('s5', locale),
      s6: getGuidedStepPrompt('s6', locale),
      s7: getGuidedStepPrompt('s7', locale),
    },
  };
}