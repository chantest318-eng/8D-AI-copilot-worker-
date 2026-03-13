const env = import.meta.env;

export const AI_RUNTIME = {
  provider: env.VITE_AI_PROVIDER || 'mock-local',
  useRemoteApi: env.VITE_USE_REMOTE_API === 'true',
  apiBaseUrl: env.VITE_API_BASE_URL || '',
  debugLoginCode: env.VITE_DEBUG_LOGIN_CODE || '246810',
};

export const AI_MODELS = {
  identifyBasics: env.VITE_MODEL_IDENTIFY_BASICS || 'mock-identify-basics-v1',
  infoCheck: env.VITE_MODEL_INFO_CHECK || 'mock-info-check-v1',
  generateTemplate: env.VITE_MODEL_GENERATE_TEMPLATE || 'mock-8d-template-v1',
  generateFullReport: env.VITE_MODEL_GENERATE_FULL_REPORT || 'mock-8d-full-report-v1',
  guidedStep: env.VITE_MODEL_GUIDED_STEP || 'mock-guided-step-v1',
  guidedRewrite: env.VITE_MODEL_GUIDED_REWRITE || 'mock-guided-rewrite-v1',
  guidedAssemble: env.VITE_MODEL_GUIDED_ASSEMBLE || 'mock-guided-assemble-v1',
  validateReport: env.VITE_MODEL_VALIDATE_REPORT || 'mock-validate-report-v1',
  regenerateParagraph: env.VITE_MODEL_REGENERATE_PARAGRAPH || 'mock-regenerate-paragraph-v1',
};

export const apiRoutes = {
  sendEmailCode: '/api/auth/email-code',
  verifyEmailCode: '/api/auth/email-code/verify',
  createProblem: '/api/problems',
  updateProblem: (problemId) => `/api/problems/${problemId}`,
  getProblem: (problemId) => `/api/problems/${problemId}`,
  checkProblemInfo: (problemId) => `/api/problems/${problemId}/info-check`,
  generateTemplate: (problemId) => `/api/problems/${problemId}/generate`,
  generateFullReport: (problemId) => `/api/problems/${problemId}/complete-generate`,
  getGuidedSteps: (problemId) => `/api/problems/${problemId}/guided-steps`,
  saveGuidedStep: (problemId, stepCode) => `/api/problems/${problemId}/guided-steps/${stepCode}`,
  rewriteGuidedStep: (problemId, stepCode) => `/api/problems/${problemId}/guided-steps/${stepCode}/rewrite`,
  assembleGuided: (problemId) => `/api/problems/${problemId}/guided-steps/assemble`,
  updateSection: (reportId, sectionCode) => `/api/reports/${reportId}/sections/${sectionCode}`,
  regenerateParagraph: (reportId, paragraphId) => `/api/reports/${reportId}/paragraphs/${paragraphId}/regenerate`,
  validateReport: (reportId) => `/api/reports/${reportId}/validate`,
  exportReport: (reportId) => `/api/reports/${reportId}/export`,
  getTemplates: '/api/templates',
  getBillingPlan: '/api/billing/plan',
  createCheckoutSession: '/api/billing/create-checkout-session',
};

export const AI_CALL_RULES = {
  identifyBasics: {
    mode: 'hybrid',
    route: apiRoutes.createProblem,
    method: 'POST',
    promptKey: 'identifyBasics',
    model: AI_MODELS.identifyBasics,
    input: ['naturalInput', 'locale'],
    output: 'basic fields',
  },
  infoCheck: {
    mode: 'hybrid',
    route: apiRoutes.checkProblemInfo,
    method: 'POST',
    promptKey: 'infoCheck',
    model: AI_MODELS.infoCheck,
    input: ['basic', 'locale'],
    output: 'missing field list',
  },
  generateTemplate: {
    mode: 'hybrid',
    route: apiRoutes.generateTemplate,
    method: 'POST',
    promptKey: 'generateTemplate',
    model: AI_MODELS.generateTemplate,
    input: ['basic', 'guidedAnswers', 'locale'],
    output: '8D template report',
  },
  generateFullReport: {
    mode: 'hybrid',
    route: apiRoutes.generateFullReport,
    method: 'POST',
    promptKey: 'generateFullReport',
    model: AI_MODELS.generateFullReport,
    input: ['basic', 'guidedAnswers', 'locale'],
    output: 'full 8D report',
  },
  getGuidedSteps: {
    mode: 'hybrid',
    route: apiRoutes.getGuidedSteps,
    method: 'GET',
    promptKey: 'guidedStep',
    model: AI_MODELS.guidedStep,
    input: ['problemId', 'locale'],
    output: 'guided prompt bundle',
  },
  saveGuidedStep: {
    mode: 'hybrid',
    route: apiRoutes.saveGuidedStep,
    method: 'POST',
    promptKey: 'guidedStep',
    model: AI_MODELS.guidedStep,
    input: ['problemId', 'stepCode', 'answer', 'locale'],
    output: 'saved guided answer',
  },
  rewriteGuidedStep: {
    mode: 'hybrid',
    route: apiRoutes.rewriteGuidedStep,
    method: 'POST',
    promptKey: 'guidedRewrite',
    model: AI_MODELS.guidedRewrite,
    input: ['problemId', 'stepCode', 'answer', 'basic', 'locale'],
    output: 'rewritten guided answer',
  },
  assembleGuidedReport: {
    mode: 'hybrid',
    route: apiRoutes.assembleGuided,
    method: 'POST',
    promptKey: 'guidedAssemble',
    model: AI_MODELS.guidedAssemble,
    input: ['basic', 'guidedAnswers', 'locale'],
    output: 'guided 8D report',
  },
  validateReport: {
    mode: 'hybrid',
    route: apiRoutes.validateReport,
    method: 'POST',
    promptKey: 'validateReport',
    model: AI_MODELS.validateReport,
    input: ['issue', 'locale'],
    output: 'validation findings',
  },
  regenerateParagraph: {
    mode: 'hybrid',
    route: apiRoutes.regenerateParagraph,
    method: 'POST',
    promptKey: 'regenerateParagraph',
    model: AI_MODELS.regenerateParagraph,
    input: ['reportId', 'paragraphId', 'sectionCode', 'issue', 'locale'],
    output: 'updated paragraph',
  },
};

export function buildApiUrl(path) {
  if (!AI_RUNTIME.apiBaseUrl) {
    return path;
  }
  return `${AI_RUNTIME.apiBaseUrl}${path}`;
}

export function shouldUseRemoteApi(feature) {
  const rule = AI_CALL_RULES[feature];
  if (!AI_RUNTIME.useRemoteApi || !rule) {
    return false;
  }
  return rule.mode !== 'local';
}

export function getAiModel(feature) {
  return AI_CALL_RULES[feature]?.model || AI_RUNTIME.provider;
}
