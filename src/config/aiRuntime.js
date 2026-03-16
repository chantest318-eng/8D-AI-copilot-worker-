const env = import.meta.env;

const DEFAULT_MODEL = '@cf/meta/llama-3.1-8b-instruct';

export const AI_RUNTIME = {
  provider: 'worker-router',
  useRemoteApi: env.VITE_USE_REMOTE_API !== 'false',
  apiBaseUrl: env.VITE_API_BASE_URL || '',
  debugLoginCode: env.VITE_DEBUG_LOGIN_CODE || '246810',
  providers: {
    primary: env.VITE_AI_PRIMARY_PROVIDER || 'gemini',
    secondary: env.VITE_AI_SECONDARY_PROVIDER || 'cloudflare-worker',
  },
  gemini: {
    enabled: env.VITE_GEMINI_ENABLED !== 'false',
    model: env.VITE_GEMINI_MODEL || 'gemini-2.5-flash-lite',
    baseUrl: env.VITE_GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/models',
  },
};

export const AI_MODELS = {
  default: env.VITE_MODEL_DEFAULT || DEFAULT_MODEL,
  identifyBasics: env.VITE_MODEL_IDENTIFY_BASICS || env.VITE_MODEL_DEFAULT || DEFAULT_MODEL,
  infoCheck: env.VITE_MODEL_INFO_CHECK || env.VITE_MODEL_DEFAULT || DEFAULT_MODEL,
  generateFullReport: env.VITE_MODEL_GENERATE_FULL_REPORT || env.VITE_MODEL_DEFAULT || DEFAULT_MODEL,
  guidedStepBrief: env.VITE_MODEL_GUIDED_BRIEF || env.VITE_MODEL_DEFAULT || DEFAULT_MODEL,
  generateGuidedSection: env.VITE_MODEL_GUIDED_SECTION || env.VITE_MODEL_DEFAULT || DEFAULT_MODEL,
  reviewGuidedSection: env.VITE_MODEL_GUIDED_REVIEW || env.VITE_MODEL_DEFAULT || DEFAULT_MODEL,
  rewriteGuidedStep: env.VITE_MODEL_GUIDED_REWRITE || env.VITE_MODEL_DEFAULT || DEFAULT_MODEL,
  assembleGuidedReport: env.VITE_MODEL_GUIDED_ASSEMBLE || env.VITE_MODEL_DEFAULT || DEFAULT_MODEL,
  validateReport: env.VITE_MODEL_VALIDATE_REPORT || env.VITE_MODEL_DEFAULT || DEFAULT_MODEL,
};

export const apiRoutes = {
  health: '/api/health',
  sendEmailCode: '/api/auth/email-code',
  verifyEmailCode: '/api/auth/email-code/verify',
  createProblem: '/api/problems',
  checkProblemInfo: (problemId) => `/api/problems/${problemId}/info-check`,
  generateFullReport: (problemId) => `/api/problems/${problemId}/complete-generate`,
  getGuidedSteps: (problemId) => `/api/problems/${problemId}/guided-steps`,
  saveGuidedStep: (problemId, stepCode) => `/api/problems/${problemId}/guided-steps/${stepCode}`,
  guidedStepBrief: (problemId, stepCode) => `/api/problems/${problemId}/guided-steps/${stepCode}/brief`,
  generateGuidedSection: (problemId, stepCode) => `/api/problems/${problemId}/guided-steps/${stepCode}/generate`,
  reviewGuidedSection: (problemId, stepCode) => `/api/problems/${problemId}/guided-steps/${stepCode}/review`,
  rewriteGuidedStep: (problemId, stepCode) => `/api/problems/${problemId}/guided-steps/${stepCode}/rewrite`,
  assembleGuided: (problemId) => `/api/problems/${problemId}/guided-steps/assemble`,
  updateSection: (reportId, sectionCode) => `/api/reports/${reportId}/sections/${sectionCode}`,
  validateReport: (reportId) => `/api/reports/${reportId}/validate`,
  getBillingPlan: '/api/billing/plan',
  createCheckoutSession: '/api/billing/create-checkout-session',
};

export const AI_CALL_RULES = {
  identifyBasics: { route: apiRoutes.createProblem, model: AI_MODELS.identifyBasics, providers: ['gemini', 'cloudflare'] },
  infoCheck: { route: apiRoutes.checkProblemInfo, model: AI_MODELS.infoCheck, providers: ['gemini', 'cloudflare'] },
  generateFullReport: { route: apiRoutes.generateFullReport, model: AI_MODELS.generateFullReport, providers: ['gemini', 'cloudflare'] },
  getGuidedSteps: { route: apiRoutes.getGuidedSteps, providers: [] },
  saveGuidedStep: { route: apiRoutes.saveGuidedStep, providers: [] },
  guidedStepBrief: { route: apiRoutes.guidedStepBrief, model: AI_MODELS.guidedStepBrief, providers: ['gemini', 'cloudflare'] },
  generateGuidedSection: { route: apiRoutes.generateGuidedSection, model: AI_MODELS.generateGuidedSection, providers: ['gemini', 'cloudflare'] },
  reviewGuidedSection: { route: apiRoutes.reviewGuidedSection, model: AI_MODELS.reviewGuidedSection, providers: ['gemini', 'cloudflare'] },
  rewriteGuidedStep: { route: apiRoutes.rewriteGuidedStep, model: AI_MODELS.rewriteGuidedStep, providers: ['gemini', 'cloudflare'] },
  assembleGuidedReport: { route: apiRoutes.assembleGuided, model: AI_MODELS.assembleGuidedReport, providers: ['gemini', 'cloudflare'] },
  validateReport: { route: apiRoutes.validateReport, model: AI_MODELS.validateReport, providers: ['gemini', 'cloudflare'] },
};

export function buildApiUrl(path) {
  if (!AI_RUNTIME.apiBaseUrl) {
    return path;
  }
  return `${AI_RUNTIME.apiBaseUrl}${path}`;
}

export function shouldUseRemoteApi(feature) {
  return Boolean(AI_RUNTIME.useRemoteApi && AI_CALL_RULES[feature]);
}

export function getAiModel(feature) {
  return AI_CALL_RULES[feature]?.model || AI_MODELS.default;
}

export function getAiProviders(feature) {
  return AI_CALL_RULES[feature]?.providers || [];
}
