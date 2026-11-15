# 阶段 0：设计冻结（中文副本）

状态：**设计基线已完成；仍有一个外部依赖决策需要确认**  
日期：2026-11-15  
范围：课程规格和三个 Mid-Test 场景要求的演化型多智能体协作系统。

## 已冻结的决策

| 编号 | 决策 | 基线 |
|---|---|---|
| D-001 | Pi 边界 | 所有 Pi 相关代码只允许进入 `pi_adapter`；业务模块只依赖项目内部接口。已锁定 `@mariozechner/pi-coding-agent@0.73.1` 及 npm 完整性哈希。 |
| D-002 | 宿主运行时 | Node.js 24.15.0、TypeScript、CLI 优先。当前环境已检测到 Node `v24.15.0`。 |
| D-003 | 模型 | 默认 DeepSeek，支持 HKGAI；禁止 OpenAI/Anthropic 配置、调用和静默回退。 |
| D-004 | Provider 接口 | 内部统一请求/响应契约；HTTP、认证、流式细节封装在 `llm_provider`。密钥只能从环境或密钥管理器读取。 |
| D-005 | UI | CLI 提供 `run`、`reply`、`approve`、`cancel`、`resume`、`status`、`report`，暂停运行通过事件恢复。 |
| D-006 | 沙箱 | 每个 agent/run 使用 Docker 容器、非 root、只读镜像、专属可写目录、默认禁网、资源与进程限制。Windows Docker Desktop 配置需在阶段 3 实测。普通宿主进程只能作为开发降级方案。 |
| D-007 | 记忆 | 每个 agent 使用 JSONL 经验记录、`preferences.json`、`summaries.md`、`pending_updates.jsonl`；先使用确定性的词法检索。长期记忆更新必须校验和审核。 |
| D-008 | 团队连续性 | 一个场景只创建一个稳定 `team_id`，Task 1 和 Task 2 复用；角色拥有稳定 `agent_id`、私有工作区和可恢复会话。 |
| D-009 | 角色 | 通用能力为 coordinator、researcher、builder、reviewer、release；场景文件映射到四个课程角色，不把场景逻辑硬编码到执行器。 |
| D-010 | 产物 | 默认只允许 UTF-8 Markdown/TXT。证券场景 Task 2 明确要求浏览器幻灯片，因此唯一例外是 UTF-8 `.html`；PDF/DOCX/PPT 继续拒绝。 |
| D-011 | Git | `main` 为发布分支；工作分支采用 `phase/<number>-<topic>` 或 `feat/<topic>`，提交格式为 `type(scope): summary`。当前目录尚未初始化 Git。 |
| D-012 | 标识和时间 | 持久化使用 UTC RFC 3339，run/task/message/event/artifact/approval 使用 UUIDv4；CLI 展示本地时间。 |

用户已确认解析课程认可的 Pi 包；`@mariozechner/pi-coding-agent@0.73.1` 已写入 `package.json` 和 `package-lock.json`。npm 提示该包族未来迁移到 `@earendil-works`，因此所有 Pi 依赖继续隔离在 `pi_adapter`，便于后续局部迁移。

## 内部契约和验收

所有事件以 JSONL 保存，至少包含事件 ID、类型、UTC 时间、run/team/task/actor/trace ID、payload 和 schema 版本。任务状态为 `queued`、`blocked`、`awaiting_human`、`running`、`needs_review`、`completed`、`failed`、`cancelled`。工具注册表包含搜索、文件、代码、Git、产物和人类确认工具；删除、push、外部发布必须经过 HITL。

Harness 只根据事件重算必需子任务完成率、总体目标成功、执行时间、人类等待时间、重试时间、工具失败率和产物审查结果。Task 2 必须在同一个 `team_id` 下读取 Task 1 已发布的产物和经验。

阶段 1 的入口条件已关闭：Pi 版本已 pin、确定性 fake provider 已选定、仓库已初始化并提交阶段 0 文档、Docker 可用性和 Windows 限制已记录、HTML 例外已确认。

