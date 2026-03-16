import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildPromptById, buildGuidedStepPrompt } from './shared/promptRegistry.js';

const ROOT = process.cwd();
const HTML_PATH = path.join(ROOT, 'Prompt_Catalog_Updated_A3_Landscape.html');
const PDF_PATH = path.join(ROOT, 'Prompt_Catalog_Updated_A3_Landscape.pdf');

const edgeCandidates = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];

const browserPath = edgeCandidates.find((file) => fs.existsSync(file));

const basic = {
  title: '安全带锁扣铆钉直径不足',
  issueDesc: '客户总装线发现安全带锁扣铆钉直径不足，导致装配阻滞和停线风险。',
  standardDesc: '图纸要求铆钉直径 12.3 mm，无装配异常。',
  actualDesc: '现场测得铆钉直径 8.6 mm，客户装配出现干涉。',
  customer: '示例主机厂',
  productName: '安全带锁扣总成',
  partNo: 'PN-001',
  foundDate: '2026-03-14',
  foundLocation: '客户总装线',
  lotScope: '批次 240308A-240309C，共 860 件',
  containmentDesc: '已冻结成品库存、暂停发货，并对客户库存执行 100% 筛查。',
  clueDesc: '怀疑与铆接压力参数漂移和检具适用性不足有关。',
  riskLevel: 'major',
  templateGroup: 'cust',
};

const guidedAnswers = {
  s0: '已建立跨职能团队，明确 Champion、Team Leader、SME、Recorder 与现场代表。',
  s1: '已补充标准值、实测值、批次范围、发现地点、客户影响和 OK/NOK 对比。',
  s2: '已覆盖工厂库存、WIP、在途和客户库存的排查与隔离，并建立 Clean Point。',
  s3: '已区分发生原因、逃逸原因、系统原因，并补充 5Why 与验证思路。',
  s4: '已建立原因-措施映射、方案比较、责任人与验收标准。',
  s5: '已补充实施动作、样本量、验证周期、改善前后数据及 D3 撤销条件。',
  s6: '已补充 PFMEA/Control Plan/SOP 更新、横向展开与长期监控标准。',
  s7: '已补充观察期结果、Lessons Learned、团队认可与签核结论。',
};

const issue = {
  title: basic.title,
  basic,
  sections: { D1: '', D2: '', D3: '', D4: '', D5: '', D6: '', D7: '', D8: '' },
};

const promptRows = [
  {
    id: 'identify_basics_v1',
    type: 'AI Prompt',
    trigger: '在新建问题页根据自然语言自动识别基础信息时触发',
    ui: '新建问题页',
    feature: '从问题自然描述中抽取基础字段',
    input: { naturalInput: '客户总装线发现安全带锁扣铆钉直径不足，标准 12.3 mm，实测 8.6 mm，涉及批次 240308A-240309C。', locale: 'zh' },
  },
  {
    id: 'info_check_v1',
    type: 'AI Prompt',
    trigger: '校验基础信息是否足够进入报告生成前触发',
    ui: '新建问题页 / 生成前检查',
    feature: '判断基础信息完整性与是否可生成',
    input: { basic, locale: 'zh' },
  },
  {
    id: 'report_full_v4',
    type: 'AI Prompt',
    trigger: '点击“一键AI生成完整报告”时触发',
    ui: '新建问题页 / 完整报告生成流程',
    feature: '生成完整 D1-D8 8D 报告',
    input: { basic, guidedAnswers, locale: 'zh', mode: 'full' },
  },
  {
    id: 'guided_d1_generate_v1',
    type: 'AI Prompt',
    trigger: 'D1 点击“AI生成报告”时触发',
    ui: '引导式问题解决页 D1',
    feature: '生成 D1 团队建立预览',
    input: { input: guidedAnswers.s0, basic, locale: 'zh' },
  },
  {
    id: 'guided_d1_review_v1',
    type: 'AI Prompt',
    trigger: 'D1 生成报告后自动评审时触发',
    ui: '引导式问题解决页 D1',
    feature: '审核 D1 团队建立质量',
    input: { reportContent: guidedAnswers.s0, locale: 'zh' },
  },
  {
    id: 'guided_d2_generate_v1',
    type: 'AI Prompt',
    trigger: 'D2 点击“AI生成报告”时触发',
    ui: '引导式问题解决页 D2',
    feature: '生成 D2 问题描述预览',
    input: { stepCode: 's1', input: guidedAnswers.s1, currentSection: '', basic, locale: 'zh' },
  },
  {
    id: 'guided_d2_review_v1',
    type: 'AI Prompt',
    trigger: 'D2 生成报告后自动评审时触发',
    ui: '引导式问题解决页 D2',
    feature: '审核 D2 问题描述质量',
    input: { stepCode: 's1', reportContent: guidedAnswers.s1, locale: 'zh' },
  },
  {
    id: 'guided_d3_generate_v1',
    type: 'AI Prompt',
    trigger: 'D3 点击“AI生成报告”时触发',
    ui: '引导式问题解决页 D3',
    feature: '生成 D3 临时遏制措施预览',
    input: { stepCode: 's2', input: guidedAnswers.s2, currentSection: '', basic, locale: 'zh' },
  },
  {
    id: 'guided_d3_review_v1',
    type: 'AI Prompt',
    trigger: 'D3 生成报告后自动评审时触发',
    ui: '引导式问题解决页 D3',
    feature: '审核 D3 临时遏制质量',
    input: { stepCode: 's2', reportContent: guidedAnswers.s2, locale: 'zh' },
  },
  {
    id: 'guided_d4_generate_v1',
    type: 'AI Prompt',
    trigger: 'D4 点击“AI生成报告”时触发',
    ui: '引导式问题解决页 D4',
    feature: '生成 D4 根本原因分析与验证预览',
    input: { stepCode: 's3', input: guidedAnswers.s3, currentSection: '', basic, locale: 'zh' },
  },
  {
    id: 'guided_d4_review_v1',
    type: 'AI Prompt',
    trigger: 'D4 生成报告后自动评审时触发',
    ui: '引导式问题解决页 D4',
    feature: '审核 D4 根本原因分析质量',
    input: { stepCode: 's3', reportContent: guidedAnswers.s3, locale: 'zh' },
  },
  {
    id: 'guided_d5_generate_v1',
    type: 'AI Prompt',
    trigger: 'D5 点击“AI生成报告”时触发',
    ui: '引导式问题解决页 D5',
    feature: '生成 D5 永久纠正措施预览',
    input: { stepCode: 's4', input: guidedAnswers.s4, currentSection: '', basic, locale: 'zh' },
  },
  {
    id: 'guided_d5_review_v1',
    type: 'AI Prompt',
    trigger: 'D5 生成报告后自动评审时触发',
    ui: '引导式问题解决页 D5',
    feature: '审核 D5 永久措施质量',
    input: { stepCode: 's4', reportContent: guidedAnswers.s4, locale: 'zh' },
  },
  {
    id: 'guided_d6_generate_v1',
    type: 'AI Prompt',
    trigger: 'D6 点击“AI生成报告”时触发',
    ui: '引导式问题解决页 D6',
    feature: '生成 D6 实施与验证预览',
    input: { stepCode: 's5', input: guidedAnswers.s5, currentSection: '', basic, locale: 'zh' },
  },
  {
    id: 'guided_d6_review_v1',
    type: 'AI Prompt',
    trigger: 'D6 生成报告后自动评审时触发',
    ui: '引导式问题解决页 D6',
    feature: '审核 D6 实施与验证质量',
    input: { stepCode: 's5', reportContent: guidedAnswers.s5, locale: 'zh' },
  },
  {
    id: 'guided_d7_generate_v1',
    type: 'AI Prompt',
    trigger: 'D7 点击“AI生成报告”时触发',
    ui: '引导式问题解决页 D7',
    feature: '生成 D7 预防再发生预览',
    input: { stepCode: 's6', input: guidedAnswers.s6, currentSection: '', basic, locale: 'zh' },
  },
  {
    id: 'guided_d7_review_v1',
    type: 'AI Prompt',
    trigger: 'D7 生成报告后自动评审时触发',
    ui: '引导式问题解决页 D7',
    feature: '审核 D7 预防再发生质量',
    input: { stepCode: 's6', reportContent: guidedAnswers.s6, locale: 'zh' },
  },
  {
    id: 'guided_d8_generate_v1',
    type: 'AI Prompt',
    trigger: 'D8 点击“AI生成报告”时触发',
    ui: '引导式问题解决页 D8',
    feature: '生成 D8 团队认可与结案预览',
    input: { stepCode: 's7', input: guidedAnswers.s7, currentSection: '', basic, locale: 'zh' },
  },
  {
    id: 'guided_d8_review_v1',
    type: 'AI Prompt',
    trigger: 'D8 生成报告后自动评审时触发',
    ui: '引导式问题解决页 D8',
    feature: '审核 D8 结案质量',
    input: { stepCode: 's7', reportContent: guidedAnswers.s7, locale: 'zh' },
  },
  {
    id: 'guided_rewrite_v3',
    type: 'AI Prompt',
    trigger: '调用引导步骤重写接口时触发',
    ui: 'Worker 兼容接口',
    feature: '润色并重写当前步骤内容',
    input: { stepCode: 's3', answer: guidedAnswers.s3, basic, locale: 'zh' },
  },
  {
    id: 'report_validate_v3',
    type: 'AI Prompt',
    trigger: '进入报告校验或编辑器校验流程时触发',
    ui: '8D 报告编辑器 / 报告校验流程',
    feature: '检查结构缺口、逻辑薄弱点和高风险表述',
    input: { issue, locale: 'zh' },
  },
];

const guidedRows = ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7'].map((stepCode) => ({
  stepCode,
  trigger: `进入 ${stepCode.toUpperCase()} 对应引导步骤时触发`,
  ui: `引导式问题解决页 ${stepCode.toUpperCase()}`,
  feature: '展示本步骤任务、原则与引导说明',
}));

function esc(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildPromptRows() {
  return [
    ...promptRows.map((entry) => {
      const built = buildPromptById(entry.id, entry.input);
      return {
        id: entry.id,
        type: entry.type,
        trigger: entry.trigger,
        ui: entry.ui,
        feature: entry.feature,
        api: built.api || '',
        tags: (built.tags || []).join(', '),
        systemPrompt: built.systemPrompt || '',
        content: built.userPrompt || '',
      };
    }),
    ...guidedRows.map((entry) => {
      const built = buildGuidedStepPrompt(entry.stepCode, 'zh');
      return {
        id: built.id,
        type: '引导元信息',
        trigger: entry.trigger,
        ui: entry.ui,
        feature: entry.feature,
        api: 'GET /api/problems/:id/guided-steps',
        tags: (built.tags || []).join(', '),
        systemPrompt: built.systemPrompt || '',
        content: [built.task || '', built.instructions || ''].filter(Boolean).join('\n\n'),
      };
    }),
  ];
}

function buildHtml(rows) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>Prompt Catalog Updated</title>
  <style>
    @page { size: A3 landscape; margin: 12mm 10mm; }
    body { font-family: "Microsoft YaHei","SimSun",sans-serif; margin: 0; color: #1f2328; background: #fff; }
    .sheet { padding: 0; }
    h1 { margin: 0 0 10px; font-size: 28px; }
    p.meta { margin: 0 0 18px; color: #5f6b76; font-size: 12px; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; background: #eef6ea; color: #365314; font-size: 11px; font-weight: 700; margin-left: 8px; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    thead { display: table-header-group; }
    th, td { border: 1px solid #d0d7de; padding: 8px 9px; vertical-align: top; font-size: 10.5px; line-height: 1.45; word-break: break-word; white-space: pre-wrap; }
    th { background: #eef6ea; font-weight: 700; text-align: left; }
    tr:nth-child(even) td { background: #fafafa; }
    .col-id { width: 10%; }
    .col-type { width: 7%; }
    .col-trigger { width: 10%; }
    .col-ui { width: 10%; }
    .col-feature { width: 11%; }
    .col-api { width: 10%; }
    .col-tags { width: 12%; }
    .col-system { width: 13%; }
    .col-body { width: 17%; }
    .note { margin-top: 16px; font-size: 11px; color: #5f6b76; }
  </style>
</head>
<body>
  <div class="sheet">
    <h1>最新版 Prompt 清单<span class="badge">A3 横向</span></h1>
    <p class="meta">来源：shared/promptRegistry.js；实际调用：cloudflare/worker.js；生成时间：${new Date().toISOString().replace('T', ' ').slice(0, 16)}</p>
    <table>
      <thead>
        <tr>
          <th class="col-id">Prompt ID</th>
          <th class="col-type">类型</th>
          <th class="col-trigger">触发条件</th>
          <th class="col-ui">所在界面</th>
          <th class="col-feature">主要功能</th>
          <th class="col-api">API</th>
          <th class="col-tags">Tags</th>
          <th class="col-system">System Prompt</th>
          <th class="col-body">完整正文 / Task / Instructions</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map((row) => `
          <tr>
            <td>${esc(row.id)}</td>
            <td>${esc(row.type)}</td>
            <td>${esc(row.trigger)}</td>
            <td>${esc(row.ui)}</td>
            <td>${esc(row.feature)}</td>
            <td>${esc(row.api)}</td>
            <td>${esc(row.tags)}</td>
            <td>${esc(row.systemPrompt)}</td>
            <td>${esc(row.content)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
    <p class="note">说明：本清单包含当前 Worker 实际使用的 AI Prompt，以及 D1-D8 引导步骤元信息。D2-D8 已切换为“固定工作指导 + 专用生成 Prompt + 专用评审 Prompt”的结构。</p>
  </div>
</body>
</html>`;
}

function printPdf(htmlPath, pdfPath) {
  if (!browserPath) {
    throw new Error('未找到可用的 Edge/Chrome 浏览器，无法自动打印 PDF。');
  }
  const fileUrl = new URL(`file:///${htmlPath.replace(/\\/g, '/')}`).href;
  execFileSync(browserPath, [
    '--headless=new',
    '--disable-gpu',
    `--print-to-pdf=${pdfPath}`,
    fileUrl,
  ], { stdio: 'ignore' });
}

const rows = buildPromptRows();
const html = buildHtml(rows);
fs.writeFileSync(HTML_PATH, html, 'utf8');
printPdf(HTML_PATH, PDF_PATH);
console.log(path.basename(HTML_PATH));
console.log(path.basename(PDF_PATH));
