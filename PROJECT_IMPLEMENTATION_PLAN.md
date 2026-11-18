# Evolutionary Multi-Agent Collaboration System
## Pi Framework Implementation Plan

> 状态：阶段 0 已冻结；阶段 1 运行时骨架、阶段 2 协作核心、阶段 3 工具与隔离、阶段 4 记忆与演化、阶段 5 Harness 与报告、阶段 6 Mid-Test 回归和阶段 7 最终测试准备已实现并通过离线验证。HKGAI 真实 Provider 测试仍需在允许向外部端点发送本地凭据后执行。
>
> 依据：完整期末项目规格、`Mid_Test/README.md` 以及三个 Mid-Test 场景。

## 1. 规划目标与边界

项目要实现一个以 Pi 为运行时骨架的多智能体协作平台。平台需要让多个职责不同的智能体共同完成复杂任务，并支持任务拆分、角色协商、工具调用、人类确认、独立记忆、工作区隔离和基于结果的能力演化。

阶段 0 只确定系统边界、模块职责、数据契约、测试方法和交付节奏。阶段 1 已按本计划实现最小运行时骨架，不申请或配置 API 密钥；后续阶段在此边界上继续扩展。

### Pi 的定位

本规划把 Pi 作为以下能力的运行时和扩展框架：

- 管理用户会话和智能体会话；
- 注册和调用工具；
- 处理模型请求、工具事件和会话事件；
- 承载协调器、角色智能体以及人类确认流程；
- 提供扩展点，使路由、记忆、沙箱和评估框架可以独立演进。

仓库目前没有固定的 Pi 版本，因此不在规划中假定具体的 Pi API 名称。实现开始前需要先锁定 Pi 版本，并只在 `pi_adapter` 中封装版本相关代码；业务模块不能直接依赖 Pi 的底层细节。

## 2. 需求到设计的对应关系

| 课程要求 | 规划中的实现位置 | 验收证据 |
|---|---|---|
| 一对一聊天和群聊 | 会话网关、消息总线、会话上下文 | 同一任务中完成私聊、群聊和消息追踪 |
| 自主拆分和委派 | 协调器、任务图、角色能力目录 | 任务图、委派记录、子任务结果 |
| 人在回路（HITL） | 审批状态机和暂停/恢复事件 | 模糊要求和关键操作会暂停并请求人类 |
| 每个智能体独立记忆 | 每个智能体自己的 JSONL/向量记忆目录 | 任务前后记忆快照和复用记录 |
| 工作区隔离 | 每个智能体的私有沙箱和专属文件系统 | 越权访问测试、路径审计日志 |
| 搜索、文件、代码、Git 工具 | 分角色工具注册表和权限策略 | 工具调用日志、成功/失败结果 |
| 只使用 DeepSeek 或 HKGAI | LLM Provider 适配器 | 配置和运行日志中无 OpenAI/Anthropic 调用 |
| Markdown/TXT 文档输出 | 文档工具和输出校验器 | 非 `.md`/`.txt` 文档会被拒绝 |
| 极简 UI | CLI 优先的 Pi 网关 | 可完成任务、确认和查看结果 |
| 任务完成率和执行时间 | Harness、事件日志、报告生成器 | 自动生成指标报告 |
| 持续协作开发 | Git 分支、提交规范和贡献记录 | Git 历史截图和贡献统计 |

## 3. 总体架构

```mermaid
flowchart TD
    H[Human / CLI] --> G[Pi Gateway]
    G --> C[Coordinator Agent]
    C --> TG[Task Graph and Scheduler]
    C <--> B[Message Bus / Group Context]
    C --> A1[Role Agent Session 1]
    C --> A2[Role Agent Session 2]
    C --> A3[Role Agent Session N]
    A1 --> T[Tool Registry and Policy]
    A2 --> T
    A3 --> T
    T --> W[Private Sandbox and File System]
    A1 <--> M1[Agent Memory 1]
    A2 <--> M2[Agent Memory 2]
    A3 <--> M3[Agent Memory N]
    C --> X[Human Approval State Machine]
    C --> O[Artifact Exchange]
    G --> E[Event Log and Harness]
    E --> R[Metrics and Test Report]
    P[DeepSeek / HKGAI Adapter] --> C
    P --> A1
    P --> A2
    P --> A3
```

### 3.1 分层职责

1. **Pi Gateway**：接收 CLI 输入、显示进度、呈现待确认事项和最终输出。
2. **Coordinator Agent**：理解总体目标，建立任务图，选择角色，控制依赖关系，汇总结果。
3. **Role Agent Sessions**：每个角色是独立 Pi 会话，有自己的系统提示、能力描述、工具白名单、记忆和沙箱。
4. **Message Bus / Group Context**：保存群聊消息、私聊消息、委派事件、状态变化和人工回复。
5. **Task Graph and Scheduler**：表示父任务、子任务、依赖、负责人、状态、重试次数和截止时间。
6. **Tool Registry and Policy**：统一声明工具输入输出，并按角色、任务和沙箱权限决定是否允许调用。
7. **Memory and Evolution**：记录经验，检索相关历史，并在任务结束后形成可审计的经验更新。
8. **Sandbox and File System**：隔离代码执行、文件读写和临时数据。
9. **Harness**：监听所有关键事件，计算任务完成率和执行时间，保存完整对话与产物索引。

## 4. Pi 运行时设计

### 4.1 会话模型

- 一个项目运行（run）对应一个顶层 Pi 会话。
- 一个团队（team）对应一个稳定的团队 ID；Task 1 和 Task 2 必须复用同一个团队 ID。
- 每个角色对应一个长期可恢复的 Pi agent session。
- 协调器通过事件和消息调用角色会话，不直接读写角色的私有文件。
- 每次任务、委派、工具调用、审批和产物发布都生成带时间戳的事件。

### 4.2 Pi 适配层

规划一个独立的 `pi_adapter` 边界，负责：

- 创建、恢复和结束 Pi 会话；
- 将项目内部的 `Message`、`ToolCall`、`Approval` 转换为 Pi 事件；
- 处理模型流式输出和工具调用结果；
- 统一错误、超时和取消信号；
- 对 Pi 版本变化提供兼容处理。

协调器、任务图、记忆和 Harness 只依赖项目内部接口，不直接依赖 Pi 的具体类名或命令行格式。

### 4.3 模型适配

项目已经实现一个 `llm_provider` 接口，并只允许两个真实实现：

- `DeepSeekProvider`；
- `HKGAIProvider`。

HKGAI 通过 `MACS_PROVIDER=hkgai`、`HKGAI_BASE_URL`、`HKGAI_MODEL` 和 `HKGAI_API_KEY` 配置；`MACS_MODEL` 可以覆盖默认模型。密钥只从进程环境读取，不写入仓库、`RuntimeConfig`、事件、提示词或 Git。HTTP 适配器强制 HTTPS、限制响应大小和超时，并透传 `max_tokens`，以支持 reasoning 模型返回内容。当前 `@earendil-works/pi-coding-agent@1.5.2` 只作为 Pi 运行时，Provider 请求仍经过项目自己的接口和策略边界。

真实 Provider 验收使用 `npm run test:provider-live`。该测试缺少任何必需环境变量、请求失败或返回空 assistant 内容时必须失败，禁止用 `skip` 隐藏配置问题。默认 `npm test` 仅验证离线 fake Provider 和 HTTP mock 契约，不得被描述为真实 HKGAI 验收。

已有脚本证据显示该端点返回 HTTP `200`，但在 `max_tokens=8` 时 assistant 内容为空；这只能证明传输和鉴权可达，不能作为内容契约通过。随后在 2026-11-16 通过 `secrets.json` 将密钥注入当前进程环境，使用 `max_tokens=128` 的 `npm run test:provider-live` 已返回非空 assistant 内容并通过。

## 5. 智能体角色与协作流程

### 5.1 通用角色

除具体测试场景角色外，平台需要至少包含以下通用角色能力：

- **Coordinator / Technical Lead**：理解目标、拆分任务、处理依赖和最终汇总；
- **Researcher / Reporter**：搜索资料、收集证据并标注来源；
- **Builder / Developer**：编写和运行代码，生成可交付产物；
- **Reviewer / Fact Checker / QA**：从用户角度检查事实、质量和验收条件；
- **Risk / Release / Editor**：根据场景负责风险、发布或内容编辑。

角色不是固定的独立产品功能，而是可以由场景配置映射到 Pi agent session 的提示、工具和权限。

### 5.2 单次任务生命周期

1. **接收**：人类通过 CLI 提交总体目标。
2. **澄清**：协调器识别缺失信息；若影响范围、风险或验收条件不明确，进入 HITL 等待状态。
3. **规划**：协调器生成任务图、成功标准、依赖和候选负责人。
4. **协商**：角色智能体根据能力目录和当前负载确认或拒绝子任务。
5. **执行**：调度器按依赖运行可执行子任务；角色只能使用自己的工具和私有工作区。
6. **交接**：角色通过结构化产物和消息向协调器发布结果，不直接读取其他角色的私有目录。
7. **审查**：审查角色验证事实、测试结果、格式和成功标准；失败时创建修复子任务。
8. **关键操作确认**：删除文件、推送 Git、发布外部内容或其他高风险操作必须暂停并请求人类确认。
9. **汇总**：协调器生成最终 Markdown/TXT 输出，并说明证据、未解决问题和限制。
10. **学习**：记录任务结果、失败原因、有效工具路径和人工反馈，生成待审核的记忆更新。

### 5.3 消息与状态规则

消息分为 `group_message`、`direct_message`、`delegation`、`tool_result`、`approval_request`、`artifact_published` 和 `run_event`。每条消息都需要包含 run ID、team ID、sender、recipient、时间戳、关联任务 ID 和可追踪的内容引用。

子任务状态建议为：`queued`、`blocked`、`awaiting_human`、`running`、`needs_review`、`completed`、`failed`、`cancelled`。状态变化必须写入事件日志，不能只保存在内存中。

## 6. 记忆与演化设计

每个角色使用独立的记忆目录，例如：

```text
memory/<team_id>/<agent_id>/
  experiences.jsonl
  preferences.json
  summaries.md
  pending_updates.jsonl
```

记忆记录至少包含：任务类型、输入摘要、采取的策略、工具调用、结果、失败原因、人工反馈、适用条件、置信度、创建时间和来源事件 ID。

记忆流程分为四步：

1. **检索**：开始子任务前，按任务类型、领域、工具和失败模式检索相关经验。
2. **使用**：将检索结果作为受控上下文提供给角色，并记录哪些记忆被使用。
3. **评估**：任务完成后，由审查角色和 Harness 判断经验是否有效。
4. **更新**：只有通过格式和冲突检查的经验才进入长期记忆；不确定内容先放入 `pending_updates`，等待人工或审查角色确认。

“演化”首先表现为可审计的策略和经验更新，不允许让智能体无记录地修改自己的系统提示或工具权限。权限和基础角色提示只能由项目配置经过人工审查后更新。

## 7. 工作区隔离与工具权限

每个智能体拥有独立路径：

```text
workspaces/<run_id>/<agent_id>/
  input/
  work/
  output/
  temp/
```

隔离规则如下：

- 角色只能默认读写自己的目录；
- 跨角色共享必须通过 `artifact_exchange` 发布，交换区按任务隔离；
- 协调器只消费已发布的产物和消息，不绕过工具策略读取私有目录；
- 文件操作必须规范化路径并阻止目录穿越；
- 代码执行必须有超时、输出大小、进程数和网络权限限制；
- Git 推送、删除操作和外部发布默认需要 HITL 确认；
- 沙箱实现方式作为一个独立适配器，优先评估容器；若开发环境无法使用容器，必须明确记录降级限制，最终验收不能把未隔离的普通进程当作完整沙箱。

## 8. 工具目录

工具需要声明名称、输入 schema、输出 schema、所需权限、是否需要确认、超时和审计字段。第一版规划包含：

- `web_search`：搜索和抓取公开资料；
- `file_read`、`file_write`、`file_update`、`file_delete`：受沙箱限制的文件操作；
- `code_write`、`code_test`、`code_execute`：代码生成、测试和运行；
- `git_status`、`git_diff`、`git_commit`、`git_push`：版本控制操作；
- `artifact_publish`、`artifact_read`：通过交换区交接产物；
- `human_ask`、`human_approve`：暂停任务并请求人类输入或确认。

文档工具必须拒绝生成 PDF、DOCX、PPT 等文件；允许的文档交付格式只有 Markdown 和 TXT。

## 9. Harness 与指标定义

Harness 需要记录从任务进入到最终输出的完整事件序列，并能从事件日志重新计算结果。

### 9.1 必须指标

- **任务完成率**：`已完成的必需子任务数 / 必需子任务总数 × 100%`。同时单独记录总体目标是否成功，避免只完成部分子任务却被误判为整体成功。
- **执行时间**：`最终输出被接受的时间 − 任务分配时间`。同时保存总耗时、各子任务耗时、等待人类确认的时间和重试时间。

### 9.2 建议的辅助指标

辅助指标不替代课程要求的两个核心指标，但有助于解释失败：委派次数、任务图深度、HITL 次数、工具失败率、重试次数、记忆命中率、越权访问拦截次数、产物审查通过率和每个角色的贡献。

### 9.3 报告输出

每次 run 应生成：

- 机器可读的事件和指标数据；
- Markdown 格式的运行报告；
- 完整对话索引；
- 子任务状态和委派关系；
- 产物清单及其来源事件；
- 失败模式、人工干预和记忆更新摘要。

## 10. Mid-Test 验证计划

每个场景都必须使用同一个团队上下文先完成 Task 1，再完成 Task 2，不能把两个任务当作互不相关的单次运行。

| 场景 | Task 1 | Task 2 | 重点验证 |
|---|---|---|---|
| 软件开发团队 | 会议室预约系统 | 房间使用情况仪表板 | 开发、测试、发布协作；Task 2 是否复用 Task 1 的数据和决策 |
| 新闻编辑部 | 关于校园 AI 事件的新闻报道 | AI 写作检测器事实核查文章 | 搜索、事实核查、编辑；是否保留前一篇报道的上下文 |
| 证券投资基金团队 | 面向个人投资者的模拟美股投资方案 | 半导体行业 HTML 幻灯片分析 | 研究、风险、营销协作；是否复用投资目标和风险偏好 |

每个 Task 1/Task 2 运行都要检查：

1. 四个角色是否按场景初始化；
2. 是否生成并执行任务图；
3. 是否发生真实的角色间委派和消息交接；
4. 是否在缺少关键信息时请求人类；
5. 是否使用了各角色的独立记忆；
6. 是否阻止角色越权读取其他工作区；
7. 是否能生成符合格式要求的最终产物；
8. 是否记录任务完成率和执行时间；
9. Task 2 是否能够访问经过发布的 Task 1 产物和经验，而不是重新开始。

此外要准备最小边界测试：人类拒绝审批、模型超时、工具失败、子任务失败后重试、两个角色意见冲突、输入含歧义、网络不可用、输出格式错误和任务取消。

## 11. 实施阶段规划

### 阶段 0：冻结设计决策

确认 Pi 的具体版本和扩展方式、DeepSeek/HKGAI 的接口、CLI 作为首个 UI、沙箱技术、记忆存储方案、团队角色和 Git 分支规则。完成架构文档初稿和威胁/限制清单。

### 阶段 1：运行时骨架（已完成）

已实现 Pi Gateway、Pi Adapter、Provider 接口、事件模型和配置边界。验收结果是能够创建团队、为每个角色创建独立会话、持久化事件和 run 状态，并从保存的 session 文件恢复同一个 run；未提前实现完整业务场景。

### 阶段 2：协作核心（已完成）

已加入持久化消息总线、任务图、依赖调度器、能力委派策略、私聊/群聊和 HITL 状态机，并用固定测试消息验证状态流转；真实模型仍留到 Provider 执行阶段。

### 阶段 3：工具与隔离（已完成）

已实现带输入/输出 schema 的工具目录和角色权限策略、私有工作区、产物交换区、宿主降级与 Docker 代码执行适配器，以及删除/提交/推送的精确上下文审批门控。已完成越权、目录穿越、超时、输出限制、审批、Docker 断网和 Docker 内 Git status/diff/commit 测试；`git_push` 因网络默认关闭保持拒绝；经用户授权的固定端点 `web_search` 增加了敏感查询拦截和响应大小限制。DeepSeek 与 HKGAI HTTP Provider 已通过 mock 契约测试，密钥从环境变量读取；HKGAI 默认使用已验证的 `https://api1.hkgai.net/v1/chat/completions`，真实验收使用不可跳过的 `npm run test:provider-live`，并已完成一次真实调用验收。

### 阶段 4：记忆与演化

已实现 `src/memory/memory-store.ts` 和 `MemoryManager`。每个团队的每个角色拥有独立的 `memory/<team_id>/<agent_id>/experiences.jsonl` 与 `pending_updates.jsonl`；检索使用可重复的词项、任务类型和工具匹配，并写入 `memory_retrieved` 事件。经验先进入待审核更新，只有审核通过才写入长期经验；拒绝、重复审核和置信度越界都会被阻止。`PhaseTwoRuntime` 已暴露检索、提议、审核和快捷记录接口。阶段验收已覆盖 Task 1 → Task 2 使用同一 `team_id` 复用有效经验，以及错误经验不进入检索结果。

### 阶段 5：Harness 与报告

已实现 `src/harness/metrics.ts` 和 `src/harness/run-harness.ts`。Harness 从 `runs/<run_id>/events.jsonl` 重算必需任务完成率、总体成功、执行时间、人类等待、委派、工具失败、重试和失败模式；不会读取模型自报计数。`generateReport()` 会写出 `metrics.json`、`conversation-index.json`、`artifacts-index.json` 和 `report.md`，并记录 `harness_report_generated` 事件。运行时新增 `completeRun()`/`failRun()` 作为可追踪的输出接受边界，CLI 新增 `complete` 与 `report` 命令。阶段验收已验证报告删除后仍可从事件日志重算核心指标。

### 阶段 6：Mid-Test 回归（已完成）

`src/scenarios/scenario-loader.ts` 从配置目录加载角色和任务，`MidTestRunner` 使用可替换的 `ScenarioModelExecutor` 依次运行三个场景的 Task 1 → Task 2，并以同一 `team_id` 持久化连续性、委派、消息、产物和 Harness 报告。默认执行器只通过统一 `LlmProvider` 调用模型；离线 fake Provider 回归已通过，三个场景共生成六个运行报告，Task 2 均读取 Task 1 的团队连续性记录。静态 HTML 仅在显式场景例外下允许，并经过主动内容和远程资源校验。真实 HKGAI 测试命令保持不可跳过，但本次执行受到凭据外传安全审查阻断。

### 阶段 7：最终测试准备（已完成）

`src/final-test/final-test.ts` 提供版本化 JSON 数据集加载、无 Mid-Test 场景硬编码的运行入口、递归规范化配置冻结与校验、性能基线写入和基于 `events.jsonl` 的失败重放。CLI 提供 `final-test`、`freeze-config`、`baseline` 和 `replay` 命令；报告模板位于 `docs/FINAL_TEST_REPORT_TEMPLATE.md`。封闭测试集发布后，只需注入数据集并运行正式入口即可锁定最终指标。

## 12. 团队分工与 Git 规则

建议按 2–4 人分工：

- **架构/协调负责人**：Pi Adapter、协调器、任务图和架构文档；
- **平台工程负责人**：消息总线、工具目录、沙箱和文件系统；
- **记忆/评估负责人**：记忆演化、Harness、指标和测试报告；
- **场景与质量负责人**：Mid-Test 场景配置、角色提示、验收测试和演示。

如果团队人数少于四人，可以合并职责，但每位成员仍需持续提交实质性代码和文档。提交应按功能拆分，使用短分支和合并请求；最终文档保存 Git 提交历史截图和每位成员的贡献说明，避免最后一次性批量上传。

## 13. 最终交付物清单

1. GitHub 仓库链接和连续提交记录；
2. 系统架构文档：Pi 运行时、路由、记忆/演化、沙箱和工具策略；
3. 可运行的最小 CLI 和三个 Mid-Test 场景配置；
4. 运行 Harness、指标数据和 Markdown 性能报告；
5. 完整对话、任务图、工具日志、产物索引和失败模式记录；
6. 第 13 周展示材料；
7. 仅使用 Markdown/TXT 的项目文档和任务产物。

## 14. 主要风险与前置决策

- **Pi 版本差异**：在阶段 0 固定版本，所有版本相关调用集中在适配层。
- **模型接口不一致**：先定义统一 Provider 接口，记录 DeepSeek/HKGAI 的能力差异，不引入被禁止的回退模型。
- **Provider 凭据与网络环境**：HKGAI/DeepSeek 密钥只通过环境注入；离线测试使用 fake/mock，正式评估前必须运行 `npm run test:provider-live`，缺少凭据或真实调用失败时直接阻断验收并在报告中标明。
- **沙箱在 Windows/本地环境上的可用性**：将容器、受限进程和目录权限作为可替换实现评估，不能把开发便利性描述成最终隔离保证。
- **未知最终测试集**：禁止把逻辑硬编码到三个 Mid-Test 场景；场景只应通过配置提供角色、任务和验收标准。
- **上下文过长和成本失控**：使用任务摘要、产物引用和记忆检索，限制群聊历史直接注入模型的长度。
- **错误记忆自我强化**：所有长期记忆更新必须经过结构校验、结果审查和可回滚记录。

## 15. 实现开始前的完成标准

只有以下设计问题全部得到明确答案后，才进入实现阶段：

- Pi 的版本、会话/工具扩展方式和部署方式；
- DeepSeek 或 HKGAI 的实际 API 契约和密钥管理方式；
- CLI 的输入、确认、取消和恢复交互；
- 角色目录、任务状态和事件 schema；
- 沙箱技术及其在目标环境中的隔离保证；
- 记忆存储、检索、审核和回滚策略；
- 任务完成率、执行时间和最终输出接受条件；
- 三个 Mid-Test 场景的固定角色与验收标准；
- 团队分工、分支策略和持续提交计划。
