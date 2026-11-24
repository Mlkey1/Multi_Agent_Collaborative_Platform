# 阶段 3：工具与隔离

状态：**已实现并通过安全测试**。本阶段加入按角色授权的工具、私有工作区、产物交换、破坏性操作审批和受限代码执行适配器。

## 已实现组件

- `src/tools/tool-registry.ts` 为每个工具声明输入 schema、输出形状、所需能力、超时、输出限制、网络意图和审批要求。角色只有在能力满足定义时才能调用工具。
- `src/tools/tool-service.ts` 校验输入 schema，执行文件、产物、代码和 Docker Git 工具，并记录 `tool_called`/`tool_result` 审计事件。越权和失败调用也会审计，但不会记录输入内容。
- `src/tools/web-search.ts` 只向固定的必应公共 HTML 端点发送查询，并在发送前拒绝疑似 API key、token、密码、Windows/UNC 路径和常见 Unix 本地路径。重定向只能留在 bing.com。查询正文不会写入事件日志。
- `src/isolation/workspace-manager.ts` 为每个角色创建 `input`、`work`、`output`、`temp` 目录，拒绝绝对路径、空路径、NUL 字符和越权目录穿越。
- `src/isolation/artifact-exchange.ts` 将产物复制到 run 专属交换区，记录并校验 SHA-256，只允许 UTF-8 的 `.md`、`.txt` 和明确开启的自包含 `.html`。默认只有发布者和协调器可读，其他角色必须通过 `shared_with` 明确授权；活动 HTML 元素、远程引用、表单和脚本会被拒绝。
- `src/isolation/host-process-sandbox.ts` 不经过 shell 执行命令，限制工作目录、超时、输出字节数和环境，并明确报告 `degraded-host-process` 隔离级别。
- `src/isolation/docker-sandbox.ts` 是优先使用的容器适配器：`--network none`、只读根文件系统、非 root UID、删除 Linux capabilities、禁止提升权限、CPU/内存/进程限制、单一角色工作区挂载和超时强制清理。
- `PhaseTwoRuntime.openTools()` 将这些组件与现有 HITL 状态机组合。Docker 是默认沙箱；`MACS_SANDBOX=host` 仅用于开发降级。`file_delete`、`git_commit`、`git_push` 必须先获得绑定精确输入/版本上下文的一次性批准；内部产物交换不等同于外部发布，不额外要求审批。

## 安全验证

可移植测试运行 15 项（另有 3 项 Docker 专属测试跳过），覆盖 Provider mock 契约、越权代码执行、目录穿越、文本产物发布、办公二进制拒绝、代码超时、输出/隔离报告、删除前审批，以及阶段 1/2 的全部检查。设置 `MACS_DOCKER_TEST=1` 后，18 项测试全部通过，额外覆盖非 root、只读根目录、cgroup 配额、私有挂载、断网、密钥不进入容器、超时子进程清理和 Docker 内 Git 审批。

## 隔离限制

默认运行时使用 Docker，测试 helper 明确选择宿主适配器以保持可移植。设置 `MACS_SANDBOX=host` 才会使用开发降级，或设置 `MACS_DOCKER_IMAGE=<固定镜像或 digest>` 选择 Docker 镜像。宿主进程不能提供完整安全沙箱，结果会明确标记为 `degraded-host-process`。

本机 Docker 冒烟验证使用 Server `29.8.0` 和 `node:24-bookworm-slim`；容器报告 UID `1000`，在 `--network none` 下的网络连接按预期失败。最终评估前仍需在部署配置中固定镜像 digest。

## 当前开放范围

阶段 3 已开放经过用户授权且带敏感信息过滤的固定端点搜索、文件读/写/更新/删除、代码写入/测试/执行、产物发布/读取、Docker 内 Git status/diff/commit 和审批门控。`git_push` 仍因 Docker 断网策略保持拒绝。

使用 `docker build -t macs-sandbox:phase3 -f sandbox/Dockerfile .` 构建专用镜像。之后可通过 `MACS_SANDBOX=docker npm run cli -- tool <run-id> <agent-id> <tool> <json-input> [approval-id]` 调用工具，并用 `npm run cli -- approve <run-id> <approval-id> approved "reason"` 处理待审批请求。
