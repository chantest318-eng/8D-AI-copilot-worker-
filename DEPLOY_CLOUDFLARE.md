# Cloudflare Worker 一键部署

这个仓库现在已经改成了“一个 Cloudflare Worker 同时托管前端静态资源和 `/api/*` 后端接口”的模式。

前端构建会自动使用仓库内的 [`.env.cloudflare`](./.env.cloudflare)，所以不需要你再手动把 `VITE_USE_REMOTE_API` 改成 `true`。

## 当前结构

- Worker 入口：[cloudflare/worker.js](./cloudflare/worker.js)
- Cloudflare 配置：[wrangler.jsonc](./wrangler.jsonc)
- Cloudflare 构建环境：[.env.cloudflare](./.env.cloudflare)

## 第一次部署

先登录 Cloudflare：

```powershell
npx wrangler login
```

如果你想改 Worker 名称，先编辑 [wrangler.jsonc](./wrangler.jsonc) 里的 `name`。

然后直接部署：

```powershell
npm install
npm run deploy:cloudflare
```

这条命令会自动执行两步：

1. `vite build --mode cloudflare`
2. `wrangler deploy`

## 本地预览 Worker 版

```powershell
npm run dev:cloudflare
```

## 健康检查

部署完成后可以访问：

```txt
https://<你的worker域名>/api/health
```

正常会返回：

```json
{
  "ok": true,
  "service": "8d-ai-copilot-worker",
  "aiBound": true
}
```

## AI 模式说明

这个 Worker 有两种运行方式：

- 默认可用：本地规则兜底模式
  - 不依赖外部数据库
  - 不依赖额外 API Key
  - 问题识别、引导流程、报告组装都能跑
- 可选增强：Cloudflare Workers AI
  - 已经在 [wrangler.jsonc](./wrangler.jsonc) 里绑定了 `AI`
  - 如果 Workers AI 可用，完整报告生成、步骤润色、段落重写、校验会优先走 AI
  - 如果 AI 临时失败，会自动回退到本地规则，不会把 app 直接跑挂

默认模型是 `@cf/meta/llama-3.1-8b-instruct`。如果你想换模型，可以在 Cloudflare Dashboard 给 Worker 增加普通变量：

- `CF_AI_MODEL`
- `DEBUG_LOGIN_CODE`

## 这个 Worker 已覆盖的接口

- `POST /api/auth/email-code`
- `POST /api/auth/email-code/verify`
- `POST /api/problems`
- `POST /api/problems/:id/info-check`
- `POST /api/problems/:id/generate`
- `POST /api/problems/:id/complete-generate`
- `GET /api/problems/:id/guided-steps`
- `POST /api/problems/:id/guided-steps/:stepCode`
- `POST /api/problems/:id/guided-steps/:stepCode/rewrite`
- `POST /api/problems/:id/guided-steps/assemble`
- `PATCH /api/reports/:id/sections/:sectionCode`
- `POST /api/reports/:id/validate`
- `POST /api/reports/:id/paragraphs/:paragraphId/regenerate`
- `GET /api/billing/plan`
- `POST /api/billing/create-checkout-session`

## 你之后怎么更新

代码改完后重新部署：

```powershell
npm run deploy:cloudflare
```
