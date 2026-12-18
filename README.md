# Evolutionary Multi-Agent Collaboration System

[Mid-Test 项目报告](docs/MAIE5221_Report/REPORT.md) · [提交历史与截图](docs/MAIE5221_Report/01_REPOSITORY.md) · [系统架构](docs/MAIE5221_Report/02_ARCHITECTURE.md) · [性能分析](docs/MAIE5221_Report/03_PERFORMANCE.md)

一个在本机运行的多智能体协作平台，支持直接与模型聊天，也支持四个 Agent 在人类参与下完成任务。项目以网页作为主要入口，连接兼容 Chat Completions 的模型 API，通过真实工具调用完成资料检索、文件处理和隔离代码执行，并为每个团队中的每个 Agent 保存独立、可追溯的经验记忆。

界面支持中文 / English 切换，模型回答支持 Markdown 渲染、源码预览和 `.md` 下载。

## 目录

- [主要功能](#主要功能)
- [环境要求](#环境要求)
- [快速启动](#快速启动)
- [模型与 API 配置](#模型与-api-配置)
- [网页使用流程](#网页使用流程)
- [工具与 Docker](#工具与-docker)
- [记忆与经验学习](#记忆与经验学习)
- [模块结构与数据存储](#模块结构与数据存储)
- [运行命令](#运行命令)
- [常见问题](#常见问题)
- [当前边界](#当前边界)

## 主要功能

| 功能 | 说明 |
| --- | --- |
| 模型聊天 | 问候直接简短回复；普通解释无工具，明确查询或执行请求才开放对应工具；支持记忆、历史和工具记录 |
| 团队配置 | 单独设置四位 Agent 的名字与系统提示词，保存后供任务选择 |
| 团队任务 | 模型自主创建子任务、分配负责人和依赖；成员可继续委派，审查可发起返工 |
| 测试集评估 | 导入配置、逐例运行和恢复批次；区分流程完成、独立质量评估及人类验收 |
| 人类反馈 | 计划完成后暂停等待答复；需要澄清或工具审批时等待人类操作；最终版本由人类验收 |
| Markdown | 渲染表格、代码块等内容，查看源码，下载回复或最终版本 |
| 全局工具权限 | 勾选并保存后，对单聊和团队任务统一生效 |
| 文件上传 | 向当前聊天或团队提供纯文本文件，由启用的文件工具读取 |
| 经验记忆 | 根据执行事件、人类反馈及验收结果形成独立 Agent 经验 |
| 运行记录 | 保留任务状态、对话、事件日志、工具参数与结果、运行报告 |
| 界面语言 | 右上角即时切换中英文；保留草稿并记住偏好 |

## 环境要求

- **Node.js 24**：项目的 `.nvmrc` 指定 `24.15.0`，建议使用 Node.js 24 系列。
- **npm**：随 Node.js 安装，用于安装依赖和启动服务。
- **浏览器**：访问本机网页。
- **模型 API**：使用真实模型时需要模型名称、HTTPS API 地址和对应密钥。
- **Docker（可选）**：使用代码执行、代码测试和本地 Git 工具时需要。仅运行网页、聊天和文档工具不需要 Docker。

无需安装独立的前端开发服务器、数据库服务或向量数据库。主应用使用 Node.js / TypeScript；Python 和 Flask 位于可选的 Docker 执行环境中。

## 快速启动

### 1. 进入项目并安装依赖

在终端进入当前项目根目录：

```bash
cd /path/to/Multi_Agent_Collaborative_Platform-develop
node --version
npm --version
npm ci
```

`/path/to/...` 需要替换为实际路径。已有 `package-lock.json`，使用 `npm ci` 安装锁定的依赖版本。首次安装后，日常启动无需重复安装。

如果使用 nvm，可先运行：

```bash
nvm install
nvm use
```

### 2. 启动网页

```bash
npm run web
```

浏览器打开：

**http://127.0.0.1:3000**

未配置真实模型时，服务使用 `fake` 离线演示模型，可以查看界面及基本流程；它不代表真实模型推理结果。接入真实 API 请继续下一节。

终端需要保持运行。停止服务按 `Ctrl+C`。端口被占用时：

```bash
PORT=3001 npm run web
```

然后访问 `http://127.0.0.1:3001`。修改后端代码后重启服务，修改网页文件后刷新页面；更新依赖后重新执行 `npm ci`。

### 3. 已配置过 env.local.sh 的启动方式

macOS / Linux 的 bash 或 zsh：

```bash
source ./env.local.sh
npm run web
```

环境变量只影响当前终端及其启动的进程。**修改配置后，需要重新 source，并重启网页服务**。应用不会自动读取 `.env` 或自动执行 `env.local.sh`。

## 模型与 API 配置

### 方式一：在网页填写（推荐）

1. 启动网页，在左侧打开 **模型连接**。
2. 选择 HKGAI / HKUST 或 DeepSeek。
3. 填写 API 地址、完整模型 ID、认证方式和 API Key。
4. 点击测试连接，确认接口能返回正文。
5. 点击保存连接，再进入模型聊天或团队任务。

测试连接只验证当前填写的配置，**不会自动保存**。测试会实际请求服务，可能消耗 API 配额。网页中保存的连接保留在服务端进程内存，重启后需重新填写，或使用环境变量初始化。

模型名称应复制服务实际提供的完整 ID，包含供应商前缀时也需保留。项目不把模型名限定为某一个固定模型；使用工具时，模型和网关还需支持标准 `tool_calls`。

| 服务配置示例 | API 地址 | 认证方式 |
| --- | --- | --- |
| HKUST 课程网关 | `https://hkust.azure-api.net/hkust-genai/v1` | `api-key` |
| HKGAI | `https://api1.hkgai.net/v1/chat/completions` | `Authorization: Bearer` |
| DeepSeek | `https://api.deepseek.com/chat/completions` | `Authorization: Bearer` |

地址与密钥必须属于同一服务。网页允许填写 `/v1` 基地址或完整 `/chat/completions` 地址，后端会补全聊天路径。其他兼容网关也可填写自定义 HTTPS 地址及正确认证方式；本项目发送的是 Chat Completions 格式，不支持仅提供 Responses API 的服务。

API Key 不会回传给页面或存入浏览器 localStorage。语言及侧栏偏好保存在浏览器本地。当前服务仅监听本机，未提供公网多用户登录系统。

### 方式二：使用 source 配置文件

直接编辑项目根目录的 `env.local.sh`，填入自己的密钥。此文件已被 `.gitignore` 忽略。

HKUST 示例（将占位符替换为实际值）：

```bash
export MACS_PROVIDER='hkgai'
export HKGAI_BASE_URL='https://hkust.azure-api.net/hkust-genai/v1/chat/completions'
export HKGAI_MODEL='your-model-id'
export HKGAI_API_KEY='your-api-key'
unset MACS_MODEL
```

然后执行：

```bash
source ./env.local.sh
npm run web
```

环境变量方式的 `HKGAI_BASE_URL` 应填写**完整聊天地址**。HKUST 域名会使用 `api-key` 请求头，其他 HKGAI 地址默认使用 Bearer。不要在 URL 中写反斜杠，例如应写 `https://`，而不是 `https\://`；每个 `export` 单独一行，不需要行末续行符。

如果只有 `COURSE_API_KEY`、`OPENAI_BASE_URL` 和 `COURSE_LLM_MODEL`，本项目不会直接读取这些名字，需要映射：

```bash
export MACS_PROVIDER='hkgai'
export HKGAI_API_KEY="$COURSE_API_KEY"
export HKGAI_MODEL="$COURSE_LLM_MODEL"
export HKGAI_BASE_URL="${OPENAI_BASE_URL%/}/chat/completions"
unset MACS_MODEL
```

上例假设 `OPENAI_BASE_URL` 以 `/v1` 结尾；若它已是完整聊天地址，不要重复追加路径。单聊与团队均使用网页当前保存的同一模型连接，不读取 `TAU2_USER_MODEL`。

DeepSeek 环境变量示例：

```bash
export MACS_PROVIDER='deepseek'
export DEEPSEEK_API_KEY='your-api-key'
export MACS_MODEL='deepseek-chat'
npm run web
```

`MACS_MODEL` 优先于服务默认模型及 `HKGAI_MODEL`，切换服务时注意旧值。`env.local.sh` 已被 `.gitignore` 忽略，请勿将真实密钥放入 README 或提交到代码仓库。

## 网页使用流程

### 单独聊天

1. 配置并保存真实模型连接。
2. 在 **模型聊天** 选择对话团队和角色。
3. 输入消息，按 Enter 发送，Shift + Enter 换行。
4. 回复完成后查看 Markdown，可预览源码并下载 `.md`。
5. 右上方查看当前 Agent 记忆；下方单聊运行历史可查看已保存对话。

工具调用记录显示在聊天发送按钮下方；历史详情也提供事件和工具结果。清空当前对话会清除当前界面上下文，不会删除已持久化的运行历史。刷新页面后可通过历史查看已保存对话。

### 设置团队并执行任务

1. 在 **团队设置** 创建或选择团队，分别填写四位 Agent 的名字和系统提示词，保存。
2. 在 **团队任务** 选择已保存团队，单独输入任务目标，按需上传文件并启动。
3. 协调者生成计划后，系统暂停。人类在反馈窗口回答问题或提出修改意见，提交后继续执行。
4. 后续阶段由研究员、构建者和审查员依次处理；需要澄清或审批时再次等待人类。
5. 最终版本生成后，查看 Markdown 并下载；可提交修改意见、接受版本或拒绝结束。

四个槽位内部 ID 分别为 `coordinator`、`researcher`、`builder`、`reviewer`。显示名字与系统提示词可自定义，任务数量、标题、负责人和依赖由实际工具调用动态形成；最后统一审查并等待人类验收。团队设置与任务目标分开；运行保存角色快照，后续修改团队不会改写已有运行记录。

反馈窗口位于最终版本之前。等待人类时，系统不会让模型代替人类填写答复。模型可通过 `[[ASK_HUMAN]]...[[/ASK_HUMAN]]` 表达需要人类澄清的问题；首次计划暂停由程序保证。

### 失败后继续

失败记录会保留已完成计划、人类答复及已完成阶段。修正配置或工具环境后，点击 **从失败阶段重试**，仅重新执行失败阶段及后续步骤，不重做已完成阶段。重试由用户主动触发，可能产生新的模型费用。

模型生成遇到临时 HTTP 429 / 5xx、网络超时、非 JSON 响应或空正文时，最多自动尝试 3 次；认证和权限错误不自动重试。模型请求恢复可能增加延迟及 API 用量，但不会因此重新执行已完成的工具操作。服务中断时结果不确定的工具操作仍不会自动重放。暂停等待反馈的运行可在重启后从持久记录恢复；中断中的运行应根据页面状态处理，不能假设所有步骤会自动恢复。

模型工具参数不是合法 JSON 时，该调用不会执行，错误会反馈给模型重新生成；旧运行中的无效检查点也会被安全消耗，避免点击重试后反复卡在同一参数上。两批参数错误后改为不带工具的文本收尾，明确未执行的事项；新的关键操作仍需单独审批。

长文本达到单次输出上限时，最多自动续写 2 次，续写不带工具。部分文本保存在 `.local/runs/<run-id>/response-partials/<task-id>.json`；仍未完成时保留失败状态，手动重试可接着该部分继续。不会把截断文本或只有推理的响应当作已完成正文。

## 工具与 Docker

### 全局授权

在 **全局工具** 勾选并保存，权限同时应用于单聊、全部团队和所有 Agent。默认全部关闭；未勾选的工具不会发送给模型，后端也会拦截越权调用。已有请求正在执行时不能修改设置。

| 工具类别 | 能力 | 环境 |
| --- | --- | --- |
| 互联网 | 搜索、读取公共 HTTPS 网页 | 主机网络可用 |
| 文档 | 读取、生成、更新、删除文本文件 | 当前 Agent 私有工作区 |
| 代码 | 写代码、执行程序、运行测试 | 执行和测试需要 Docker |
| Git | 初始化、暂存、状态、差异、提交 | Docker；commit 另需逐次审批 |
| GitHub push | 预留工具入口 | 当前不可用，容器禁网且未提供凭据通道 |

勾选只代表允许调用，不强制模型调用。只有工具记录中的实际成功结果才证明操作发生；模型文字里的“已执行”不是执行证据。系统自动保存 Markdown 交付物，也不等同于模型主动调用了工具。

只需要文本、Markdown 或代码方案时，可以关闭全局工具，直接让模型输出文字，不要求实际执行、部署或推送。

删除文件、Git commit 和 push 需要针对具体参数的人类审批。默认每阶段每次尝试最多 32 次工具请求、12 轮模型工具交互；可在全局页面调整为 8–128 次、4–32 轮。预算耗尽后提供一次不带工具的收尾机会。

### 构建隔离环境

先安装并启动 Docker Desktop（或可用的 Docker Engine），在项目根目录运行：

```bash
docker info
docker build -t macs-sandbox:phase3 -f sandbox/Dockerfile .
```

构建完成后刷新全局工具页面，再勾选需要的代码 / Git 工具。镜像包含 Node.js、Python 3、Flask 和 Git。构建需要下载基础镜像及系统包；执行任务时的容器默认断网，不支持任意在线安装 pip/npm 依赖。项目更新 Dockerfile 后，需要重新构建镜像。

代码工具的 `command` 是可执行程序名，参数放进 `args` 数组，例如 `command="python3"`、`args=["main.py"]`，不能把 `python3 main.py` 整段放进 `command`。

这里的“运行测试”是 Agent 为用户任务提供的工具能力，属于保留功能。删除的项目测试文件是仓库自身的开发测试和课程评测数据。

### 上传文件

单聊和团队任务均有上传入口。最多 5 个文件，每个 1 MiB，支持 Markdown / TXT 和常见纯文本源码，不支持 PDF、DOCX、PPTX 等二进制文档。

上传不会自动开启工具权限。模型读取前必须启用 `file_read`。单聊文件复制到当前 Agent 的 `input/`；团队文件分别复制到四位成员的私有工作区。

## 记忆与经验学习

记忆以 **team_id + agent_id** 隔离，使用本地 JSONL 保存，不要求额外数据库。查看入口在单聊和团队运行详情中，界面只读，不提供手工编辑记忆的操作。

更新过程：

1. 阶段完成或失败后，根据实际执行事件生成经验提议，包含任务类型、策略、成功工具、失败原因及人类反馈。
2. 团队成功经验在用户接受最终交付后审核入库；拒绝的成功经验不会进入长期记忆。
3. 失败经验可按本地可验证的失败事件自动审核；单聊经验自动审核仅表示回复或工具确实执行。
4. 未来同一团队、同一 Agent 的任务检索已审核经验，供模型参考。

`pending` 表示待审核，`approved` 表示已审核，`rejected` 表示已拒绝。记忆依靠关键词、任务类型和工具等匹配检索，并非向量数据库，也不训练或修改模型权重。执行成功不代表回答内容全部正确。

如果旧运行没有经验记录，可在页面使用 **同步已有运行的执行经验**。该操作读取本地历史事件、按来源去重，不请求模型，也不外传历史内容。更换团队 ID 或 Agent 槽位会使用不同的记忆空间；仅修改显示名字不会自动迁移或清空原槽位记忆。

## 模块结构与数据存储

```text
.
├── web/                    网页 HTML、CSS、交互逻辑及中英文翻译
├── src/
│   ├── web/                HTTP 服务、单聊/团队流程、连接配置、工具循环、经验更新
│   ├── providers/          模型接口、请求响应校验、错误诊断、离线演示 Provider
│   ├── memory/             独立 Agent 经验存储、审核和检索
│   ├── collaboration/      任务图、状态机、人类反馈、消息和调度
│   ├── runtime/            运行创建、状态持久化和恢复
│   ├── gateway/            模型与运行时入口
│   ├── pi_adapter/         Pi 会话适配
│   ├── tools/              搜索、网页、文件、代码与 Git 工具
│   ├── isolation/          私有工作区、Docker 隔离、产物交换
│   ├── events/             持久事件日志
│   ├── harness/            网页运行指标与报告计算（运行功能依赖，保留）
│   ├── storage/            原子写入 JSON / 文本快照
│   ├── config/             环境变量及默认角色
│   ├── domain/             数据类型与契约
│   ├── chat.ts             终端聊天
│   └── cli.ts              终端运行管理入口
├── sandbox/Dockerfile      可选代码执行镜像
├── docs/                   功能说明及早期设计资料
├── env.local.sh    本机配置（不提交）
├── package.json
├── package-lock.json
└── .local/                 默认运行数据（不提交）
```

关键入口：网页服务 `src/web/server.ts`；团队阶段 `src/web/team-workflow.ts`；单聊 `src/web/direct-workflow.ts`；工具循环 `src/web/agent-tools.ts`；模型 HTTP 适配 `src/providers/http-provider.ts`；记忆存储 `src/memory/memory-store.ts`；经验更新 `src/web/learning.ts`。

默认运行数据：

| 路径 | 内容 |
| --- | --- |
| `.local/runs/` | 运行状态、任务、消息、事件、审批及相关记录；Pi 会话默认也位于此目录下 |
| `.local/workspaces/<run>/<agent>/` | 每个 Agent 的 `input/`、`work/`、`output/`、`temp/` |
| `.local/memory/<team>/<agent>/experiences.jsonl` | 已审核长期经验 |
| `.local/memory/<team>/<agent>/pending_updates.jsonl` | 经验提议与审核记录 |
| `.local/team-profiles/` | 保存的团队角色配置 |
| `.local/settings/tools.json` | 全局工具白名单和预算 |
| `.local/uploads/` | 上传文件记录 |

使用 `MACS_ROOT` 可指定其他数据根目录；`MACS_PI_ROOT` 可单独指定 Pi 会话目录。换根目录会看到另一套历史、配置和记忆，不会自动迁移旧数据。备份应在服务停止后复制整个数据根目录。

本次整理保留运行数据和本机密钥配置，删除仓库开发测试目录、Mid-Test 数据及压缩包、测试专用执行模块和相应测试命令。`docs/PHASE_*` 与原实施计划属于早期设计资料，可能记录已移除的测试命令；当前运行方法以本 README 为准。

## 运行命令

| 命令 | 用途 |
| --- | --- |
| `npm ci` | 按锁定版本安装依赖 |
| `npm run web` | 启动网页及后端 API，主要使用方式 |
| `npm run typecheck` | 静态检查 TypeScript 类型，不调用模型 |
| `npm run build` | 编译 TypeScript 到 `dist/` |
| `npm run cli -- chat` | 终端直接聊天，读取当前终端环境变量 |
| `npm run cli -- status <run-id>` | 查看已有运行状态 |
| `npm run cli -- report <run-id>` | 计算已有运行报告 |

网页推荐从源码通过 `npm run web` 启动。`build` 只编译 TypeScript，不复制网页资源，也不构成独立部署包；不要直接把 `dist/` 当作完整网站。

终端聊天示例：

```bash
source ./env.local.sh
npm run cli -- chat
```

输入 `/clear` 清空终端聊天上下文，`/exit` 退出。终端聊天主要用于直接 API 对话，不等同于网页的工具与经验学习流程。四阶段团队自动执行请使用网页；CLI 的 `run` 仅创建底层运行记录。

已恢复记忆模块及 Web 记忆集成的自动化测试，可使用 `npm test`；`npm run typecheck` 检查代码与测试类型。模拟测试、类型检查和构建不代表真实模型质量验收，真实接口与 Docker 专项验收仍应另行执行。

## 常见问题

### 网页无法打开或没有更新

确认终端输出了本地操作台地址，且进程仍在运行。使用输出的端口访问 `127.0.0.1`。若有旧服务，先 `Ctrl+C`，重新 `npm run web`，再刷新页面。更换端口后也要使用新地址。

### 显示 fake 模型

默认未配置真实服务，或环境变量配置不完整。进入模型连接页配置并保存，或在当前终端 source 后重启。终端聊天和网页内存中的连接不是同一个配置来源，网页里保存不会自动修改终端环境变量。

### HTTP 401

核对请求头认证方式、密钥与服务地址是否匹配。HKUST 通常使用 `api-key`，HKGAI / DeepSeek 通常使用 Bearer；模型名称正确不能证明认证方式正确。无需把密钥粘贴到聊天记录中排查。

### 非 JSON、空正文或“缺少 assistant 文本内容”

核对完整聊天地址，确保不是门户网页地址。接口返回 HTTP 200 也可能没有最终正文：模型可能只生成推理、耗尽输出预算、被服务过滤或返回不兼容格式。本项目不会把 reasoning 内容冒充最终回答。运行详情中查看脱敏失败分类，修正连接或更换可用模型后主动重试。

### 工具没有调用或 Docker 工具不可用

先在全局工具中勾选并保存；上传文件不会自动启用 `file_read`。代码执行需 Docker 正在运行，并存在 `macs-sandbox:phase3` 镜像。模型是否主动调用取决于任务和工具支持，查看实际调用记录确认。

### 工具达到请求上限

检查是否重复失败或工具参数格式错误，修正后再重试；必要时调整全局预算。单纯提高预算不能解决持续失败的命令或缺失依赖。失败阶段主动重试会开启新的尝试预算，普通审批暂停/恢复不会重置预算。

### 执行结束但 Memory 没变化

检查是否选择同一团队和 Agent；团队成功经验还需最终人类验收。查看“记忆更新记录”是否处于 pending；历史同步仅保存已有模型审核凭证且经人类验收的提案，不再通过固定模板回填旧任务。记忆记录在服务端，不由界面手工编辑。

### npm 提示 funding、升级或 install scripts

funding 和 npm 升级提示不表示安装失败。安装脚本策略可能影响 esbuild 等依赖：如果启动出现二进制缺失，按本机 npm 的提示检查 `npm install-scripts ls`，确认需要的包后按提示批准，再安装。无需为了运行本项目强制升级 npm 大版本。

## 当前边界

- 面向本地单用户使用，未提供公网部署、多用户账号与权限隔离方案。
- 四个 Agent 的名字和提示词可定制，任务按持久化依赖图串行执行；不是并行调用模型。
- 网页响应完成后显示正文，未实现逐 token 流式输出。
- GitHub push 已有受控工具、一次性审批和凭据路径；真实推送依赖 Docker、GITHUB_TOKEN、网络和人类批准。
- 上传仅支持纯文本类文件；容器执行环境不支持任意联网安装依赖。
- 中英文切换只作用于界面，不会自动翻译模型回答、系统提示词、历史内容或下载文件。
- 经验学习基于执行记录和检索，不是模型训练，不能保证模型回答事实正确。

进一步阅读：[网页功能说明](docs/WEB_WORKSPACE.md)、[模型连接配置](docs/PROVIDER_CONFIGURATION.md)、[记忆模块设计](docs/PHASE_4_MEMORY_zh.md)。

### 记忆模块迁入（2026-11-18）

Web 已接入 CHEN Ziyang 的 feature/memory-loop（244e980）记忆检索、模型经验提炼及独立审核。团队成功经验仍需最终人类接受；旧记录继续保留。详见 [Web 记忆整合与验证](docs/WEB_MEMORY_INTEGRATION_zh.md)。


## 自主协作与测试集评估

新任务仅预建规划节点。协调 Agent 必须调用 `task_delegate` 创建实际子任务，成员可用 `team_message` 协商、重新分配排队任务并显式发布 `.md/.txt` 文件。页面展示实际任务图、依赖及验收条件。回复和生成文件正文默认英文，用户明确要求中文时才使用中文。

网页“测试集评估”可导入 [示例配置](examples/evaluation-dataset.json)，处理真实审批后继续批次。CLI 使用 `npm run cli -- benchmark DATASET.json [BATCH_UUID]`；单次独立评估使用 `npm run cli -- evaluate RUN_UUID`。批次保存数据集哈希和配置快照，并提供记忆启用/禁用的对照统计。fake 结果不会被评估为真实质量通过。

当前设计见 [系统架构](docs/FINAL_ARCHITECTURE.md)，运行方法见 [评估指南](docs/EVALUATION_GUIDE.md)，项目证据索引见 [提交材料](docs/SUBMISSION_EVIDENCE.md)。历史文档中的固定四阶段和 HTML 文档发布例外已由当前设计取代。
