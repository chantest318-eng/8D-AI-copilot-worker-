import fs from 'node:fs';
import { buildPromptById, buildGuidedStepPrompt } from './shared/promptRegistry.js';

const basic = {
  title: '示例问题',
  issueDesc: '客户现场发现装配异响，标准要求无异响，实际出现明显异响。',
  standardDesc: '无异响',
  actualDesc: '存在明显异响',
  customer: '示例客户',
  productName: '示例产品',
  partNo: 'PN-001',
  foundDate: '2026-03-14',
  foundLocation: '客户现场',
  lotScope: '2批次 / 150件',
  containmentDesc: '库存隔离并暂停发货',
  clueDesc: '怀疑与装配间隙及检验漏检有关',
  riskLevel: 'major',
};
const guidedAnswers = {
  s0: '已建立跨职能团队并明确职责。',
  s1: '问题已量化并定义范围。',
  s2: '已完成库存与在制围堵。',
  s3: '已识别发生原因、逃逸原因和系统原因。',
  s4: '已制定原因-措施映射。',
  s5: '已完成阶段性验证。',
  s6: '已更新系统文件并横向展开。',
  s7: '正在观察期跟踪。',
};
const uiMap = {
  report_full_v4: { trigger: '点击“一键AI生成完整报告”', ui: '新建问题页 / 完整报告生成流程', feature: '生成完整 D1-D8 8D 报告' },
  guided_rewrite_v3: { trigger: '引导页点击“AI重新生成”', ui: '引导式问题解决页', feature: '润色并重写当前步骤内容' },
  report_validate_v3: { trigger: '进入报告校验或编辑器校验流程', ui: '8D 报告编辑器 / 报告校验流程', feature: '检查结构缺口、逻辑薄弱点和高风险表述' },
  guided_team_local_v2: { trigger: '进入引导页 D1 步骤', ui: '引导式问题解决页 D1', feature: '展示 D1 任务原则与补充方向' },
  guided_problem_v2: { trigger: '进入引导页 D2 步骤', ui: '引导式问题解决页 D2', feature: '展示 D2 任务原则与补充方向' },
  guided_containment_v2: { trigger: '进入引导页 D3 步骤', ui: '引导式问题解决页 D3', feature: '展示 D3 任务原则与补充方向' },
  guided_root_cause_v2: { trigger: '进入引导页 D4 步骤', ui: '引导式问题解决页 D4', feature: '展示 D4 任务原则与补充方向' },
  guided_action_v2: { trigger: '进入引导页 D5 步骤', ui: '引导式问题解决页 D5', feature: '展示 D5 任务原则与补充方向' },
  guided_validation_v2: { trigger: '进入引导页 D6 步骤', ui: '引导式问题解决页 D6', feature: '展示 D6 任务原则与补充方向' },
  guided_prevention_v2: { trigger: '进入引导页 D7 步骤', ui: '引导式问题解决页 D7', feature: '展示 D7 任务原则与补充方向' },
  guided_closure_v2: { trigger: '进入引导页 D8 步骤', ui: '引导式问题解决页 D8', feature: '展示 D8 任务原则与补充方向' },
};
const rows = [];
for (const id of ['report_full_v4', 'guided_rewrite_v3', 'report_validate_v3']) {
  const input = id === 'report_full_v4'
    ? { basic, guidedAnswers, locale: 'zh', mode: 'full' }
    : id === 'guided_rewrite_v3'
      ? { stepCode: 's3', answer: '当前步骤答案示例', basic, locale: 'zh' }
      : { issue: { title: '示例问题', basic, sections: { D1: '', D2: '', D3: '', D4: '', D5: '', D6: '', D7: '', D8: '' } }, locale: 'zh' };
  const built = buildPromptById(id, input);
  rows.push({ id, type: 'AI主Prompt', trigger: uiMap[id].trigger, ui: uiMap[id].ui, feature: uiMap[id].feature, api: built.api || '', tags: (built.tags || []).join(', '), systemPrompt: built.systemPrompt || '', userPromptOrTask: built.userPrompt || '', instructions: built.instructions || '' });
}
for (const stepCode of ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7']) {
  const built = buildGuidedStepPrompt(stepCode, 'zh');
  rows.push({ id: built.id, type: '引导步骤元信息', trigger: uiMap[built.id].trigger, ui: uiMap[built.id].ui, feature: uiMap[built.id].feature, api: 'GET /api/problems/:id/guided-steps', tags: (built.tags || []).join(', '), systemPrompt: built.systemPrompt || '', userPromptOrTask: built.task || '', instructions: built.instructions || '' });
}
const esc = (value = '') => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8" /><title>Prompt Catalog Full</title><style>@page{size:A3 landscape;margin:14mm 12mm}body{font-family:"Microsoft YaHei","SimSun",sans-serif;margin:0;color:#1f2328;background:#fff}h1{margin:0 0 10px;font-size:28px}p.meta{margin:0 0 18px;color:#5f6b76;font-size:12px}.sheet{padding:0}table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}tfoot{display:table-footer-group}th,td{border:1px solid #d0d7de;padding:9px 10px;vertical-align:top;font-size:11px;line-height:1.5;word-break:break-word;white-space:pre-wrap}th{background:#eef6ea;font-weight:700;text-align:left}tr:nth-child(even) td{background:#fafafa}.col-id{width:9%}.col-type{width:7%}.col-trigger{width:9%}.col-ui{width:10%}.col-feature{width:10%}.col-api{width:10%}.col-tags{width:11%}.col-system{width:17%}.col-body{width:17%}.note{margin-top:16px;font-size:11px;color:#5f6b76}.badge{display:inline-block;padding:2px 8px;border-radius:999px;background:#eef6ea;color:#365314;font-size:11px;font-weight:700;margin-left:8px}</style></head><body><div class="sheet"><h1>Prompt 清单完整版 <span class="badge">A3 横向版</span></h1><p class="meta">来源：shared/promptRegistry.js；实际调用：cloudflare/worker.js；生成时间：2026-03-14</p><table><thead><tr><th class="col-id">Prompt ID</th><th class="col-type">类型</th><th class="col-trigger">触发条件</th><th class="col-ui">所在界面</th><th class="col-feature">主要功能</th><th class="col-api">API</th><th class="col-tags">Tags</th><th class="col-system">System Prompt</th><th class="col-body">完整正文 / Task / Instructions</th></tr></thead><tbody>${rows.map((row) => `<tr><td>${esc(row.id)}</td><td>${esc(row.type)}</td><td>${esc(row.trigger)}</td><td>${esc(row.ui)}</td><td>${esc(row.feature)}</td><td>${esc(row.api)}</td><td>${esc(row.tags)}</td><td>${esc(row.systemPrompt)}</td><td>${esc([row.userPromptOrTask, row.instructions ? `Instructions:\n${row.instructions}` : ''].filter(Boolean).join('\n\n'))}</td></tr>`).join('')}</tbody></table><p class="note">说明：D1-D8 guided_*_v2 当前主要用于引导页步骤任务说明；真正调用模型的主 Prompt 是 report_full_v4、guided_rewrite_v3、report_validate_v3。</p></div></body></html>`;
fs.writeFileSync('Prompt_Catalog_Full.html', html, 'utf8');
console.log('Prompt_Catalog_Full.html');
