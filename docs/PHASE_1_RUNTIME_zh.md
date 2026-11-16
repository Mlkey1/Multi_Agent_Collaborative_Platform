# 阶段 1：运行时骨架

状态：**已实现并通过验证**。本阶段创建团队、角色会话和可恢复的 run；任务图、工具、沙箱、HITL 和真实模型调用属于后续阶段。

## 已实现内容

- `src/pi_adapter/pi-adapter.ts` 是唯一导入 Pi 的边界，固定使用 `@earendil-works/pi-coding-agent@1.5.2`，创建会话时关闭 Pi 内置工具，并支持从已保存的 session 文件恢复。
- `src/domain/contracts.ts` 定义项目自有的事件、角色、run、任务状态和消息类型。
- `src/events/event-log.ts` 将事件按 JSONL 追加写入 `runs/<run_id>/events.jsonl`，并支持重放读取。
- `src/runtime/phase-one-runtime.ts` 为每个角色创建私有工作区和可恢复会话，将 run 状态写入 `runs/<run_id>/state.json`。
- `src/providers/provider.ts` 定义与供应商无关的模型契约；`src/providers/fake-provider.ts` 提供确定性的本地测试响应，不发起网络请求。
- `src/config/runtime-config.ts` 定义根目录、Pi 目录、模型和供应商允许列表；只允许 `fake`、`deepseek`、`hkgai`，不保存密钥。
- `src/gateway/pi-gateway.ts` 是 CLI 使用的项目自有网关，将传输层与运行时分离。
- `src/cli.ts` 提供 `run`、`resume`、`status` 命令。

## 验证结果

已通过：

- `npm run typecheck`
- `npm test`：4 项测试全部通过
- `npm run build`
- CLI 冒烟链路：创建四角色 run 后，`status` 显示 5 个事件，`resume` 后显示 10 个事件，run ID 保持不变。

## 当前边界

运行时不会向真实模型发送提示。Pi 会话使用 `noTools: all` 创建；接入课程指定的模型调用、任务调度、HITL、工具注册、沙箱和报告生成将在后续阶段完成。
