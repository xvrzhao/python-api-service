# Agent Chat Frontend

Vue 3 + TypeScript + Vite 的 Agent 前端，包含登录/注册、流式对话、人工介入审批和技能管理。

## 本地启动

```bash
cd frontend
npm install
npm run dev
```

默认访问 `http://localhost:5173`。开发环境请求 `/api/*` 由 Vite 代理到
`http://localhost:8000`，因此不需要为 `localhost:5173` 额外配置后端 CORS。

`.env` 中的 `VITE_API_BASE_URL` 留空即可使用代理；生产构建时填写后端地址：

```bash
VITE_API_BASE_URL=https://api.example.com npm run build
```

> 如果改为浏览器直连后端（`VITE_API_BASE_URL` 非空），需要把前端 origin 加进后端
> `ALLOW_ORIGINS`。

## 页面

- `/login`、`/register`：JWT 登录/注册，token 存 `localStorage`。
- `/chat`：SSE 流式对话；展示推理、工具调用、人工审批卡片。
- `/skills`：技能列表、创建、查看 Markdown、编辑、删除。

## 技能 API

所有请求带 `Authorization: Bearer <JWT>`，响应错误为 FastAPI 的 `detail` 结构。

| 方法 | 路径 | 说明 |
|---|---|---|
| `GET` | `/api/skills` | 当前用户的技能元数据（不含 content） |
| `POST` | `/api/skills` | 创建技能，body `{name, description, content}`，201 |
| `GET` | `/api/skills/{id}` | 技能详情，包含 content |
| `PATCH` | `/api/skills/{id}` | 部分更新，空/null 字段忽略 |
| `DELETE` | `/api/skills/{id}` | 删除，204 |

约束（前后端一致）：

- `name`：1–64 字符，小写字母/数字/连字符，以字母或数字开头；后端会自动 trim + 小写。
- `description`：1–300 字符，非空白。
- `content`：1–20,000 字符，非空白。
- 每个用户最多 50 个技能；同一用户技能名唯一。
- 别人的技能和不存在的技能统一 404。
- 错误码：`401` 未登录、`404` 不存在/越权、`409` 重名或超限、`422` 参数校验失败。

## 对话 API 与 SSE

实际路径（后端历史原因有双 `/agent` 前缀）：

- `POST /api/agent/agent/chat/stream`，body `{thread_id, message}`
- `POST /api/agent/agent/chat/resume`，body `{thread_id, resume_value}`

响应为 `text/event-stream`，事件：

| event | data |
|---|---|
| `token` | `{node, content}` |
| `reasoning` | `{node, content}` |
| `tool_start` | `{name, input}` |
| `tool_end` | `{name, output, truncated?, output_length?}` |
| `interrupt` | `{items}`，人工审批/选择题 |
| `done` | `{}` |
| `error` | `{message}` |

Agent 会根据系统提示词里的技能目录（name + description）决定是否调用
`load_skill`。前端把 `load_skill` 显示为「加载技能」，并展示技能名。

## 当前边界

后端目前只实现了 **Agent 主动加载**；**用户主动指定技能**（聊天请求携带
`skill_id`，后端校验后强制注入）尚未实现。因此本前端没有技能选择器。

如果后续后端在 chat/resume 请求中加入 `skill_id`，前端可以在 `/chat` 输入框旁
增加技能选择，仅发送 id，不发送 content；resume 是否需要重发取决于后端的注入方式
（run-scoped system prompt 需要重发，写入 checkpoint 的 user message 不需要）。

## 安全

- 后端返回的 Markdown 和用户输入都通过 `marked` 渲染，再用 `DOMPurify` 清洗，
  防止存储型/反射型 XSS。
- token 续期：后端可能返回 `X-New-Access-Token`，`authFetch` 会自动更新
  `localStorage`。

## 联调注意

- 先应用技能表迁移：`psql ... -f migrations/002_create_skills.sql`（或等价 SQL）。
- 后端依赖已固定为兼容组合：`fastmcp>=3.4.4,<4`、`mcp>=1.24,<2`、
  `langchain-mcp-adapters>=0.3.2`。
- mcp 2.x 移除了 `langchain-mcp-adapters 0.3.2` 仍在导入的
  `mcp.shared.context.RequestContext`；fastmcp 4.x 又要求 `mcp>=2.3`，所以暂时
  停留在 fastmcp 3.x。等 adapter 支持 mcp 2.x 后，再一起升级这三者。
