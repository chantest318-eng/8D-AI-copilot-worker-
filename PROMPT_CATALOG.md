# Prompt Catalog

The single source of truth for all active prompts is:

- [shared/promptRegistry.js](D:\8D AI copilot\shared\promptRegistry.js)

## Provider rule

- Default provider: `Cloudflare Workers AI`
- Automatic fallback: `Gemini 3 Flash Preview`
- Default order: `cloudflare -> gemini`

Relevant config:

- [cloudflare/worker.js](D:\8D AI copilot\cloudflare\worker.js)
- [src/config/aiRuntime.js](D:\8D AI copilot\src\config\aiRuntime.js)
- [.env.cloudflare](D:\8D AI copilot\.env.cloudflare)

## Active prompts

| Prompt ID | Tags | API | Source |
| --- | --- | --- | --- |
| `report_full_v4` | `worker`, `full-report`, `d1-d8`, `json`, `cloudflare-primary`, `gemini-fallback` | `POST /api/problems/:id/complete-generate` | [shared/promptRegistry.js](D:\8D AI copilot\shared\promptRegistry.js) |
| `guided_team_local_v2` | `worker`, `guided`, `d1`, `team`, `metadata` | `GET /api/problems/:id/guided-steps` | [shared/promptRegistry.js](D:\8D AI copilot\shared\promptRegistry.js) |
| `guided_problem_v2` | `worker`, `guided`, `d2`, `problem-definition`, `metadata` | `GET /api/problems/:id/guided-steps` | [shared/promptRegistry.js](D:\8D AI copilot\shared\promptRegistry.js) |
| `guided_containment_v2` | `worker`, `guided`, `d3`, `containment`, `metadata` | `GET /api/problems/:id/guided-steps` | [shared/promptRegistry.js](D:\8D AI copilot\shared\promptRegistry.js) |
| `guided_root_cause_v2` | `worker`, `guided`, `d4`, `root-cause`, `metadata` | `GET /api/problems/:id/guided-steps` | [shared/promptRegistry.js](D:\8D AI copilot\shared\promptRegistry.js) |
| `guided_action_v2` | `worker`, `guided`, `d5`, `permanent-action`, `metadata` | `GET /api/problems/:id/guided-steps` | [shared/promptRegistry.js](D:\8D AI copilot\shared\promptRegistry.js) |
| `guided_validation_v2` | `worker`, `guided`, `d6`, `validation`, `metadata` | `GET /api/problems/:id/guided-steps` | [shared/promptRegistry.js](D:\8D AI copilot\shared\promptRegistry.js) |
| `guided_prevention_v2` | `worker`, `guided`, `d7`, `prevention`, `metadata` | `GET /api/problems/:id/guided-steps` | [shared/promptRegistry.js](D:\8D AI copilot\shared\promptRegistry.js) |
| `guided_closure_v2` | `worker`, `guided`, `d8`, `closure`, `metadata` | `GET /api/problems/:id/guided-steps` | [shared/promptRegistry.js](D:\8D AI copilot\shared\promptRegistry.js) |
| `guided_rewrite_v3` | `worker`, `guided`, `rewrite`, `json`, `fallback-ready` | `POST /api/problems/:id/guided-steps/:stepCode/rewrite` | [shared/promptRegistry.js](D:\8D AI copilot\shared\promptRegistry.js) |
| `report_validate_v3` | `worker`, `validation`, `review`, `json`, `logic-check` | `POST /api/reports/:id/validate` | [shared/promptRegistry.js](D:\8D AI copilot\shared\promptRegistry.js) |

## Removed

- Frontend prompt registry under `src/prompts/`
- `POST /api/problems/:id/generate`
- `POST /api/reports/:id/paragraphs/:paragraphId/regenerate`
