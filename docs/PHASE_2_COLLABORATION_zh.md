# 阶段 2：协作核心

状态：**已实现并通过冒烟验证**。本阶段在阶段 1 的 run 和会话边界之上，加入与模型无关的协作状态机。

## 已实现组件

- `src/collaboration/message-bus.ts` 将私聊和群聊消息持久化到 `runs/<run_id>/messages.jsonl`，并生成 `message_sent` 事件。
- `src/collaboration/task-graph.ts` 将任务持久化到 `runs/<run_id>/tasks.json`，校验依赖，记录委派，并限制任务状态只能按合法路径变化。
- `src/collaboration/delegation-policy.ts` 按角色能力选择负责人，没有委派权限的角色不能分配任务。
- `src/collaboration/scheduler.ts` 只有在依赖完成后才执行任务。执行器由外部注入，因此阶段 2 测试使用固定消息，不调用模型。
- `src/collaboration/hitl-state-machine.ts` 将待审批事项保存到 `runs/<run_id>/approvals.json`，并生成审批请求/结果事件。
- `src/collaboration/phase-two-runtime.ts` 组合上述模块；审批等待时暂停 run 和任务，批准后恢复并将任务重新排队。
- `PiGateway.openCollaboration(runId)` 提供阶段 2 入口，同时不把 Pi SDK 类型泄漏到协作模块。

## 固定消息验证

`npm test` 的 7 项测试全部通过，覆盖：确定性 fake provider、阶段 1 会话恢复、Provider 允许列表、Gateway、私聊/群聊持久化、能力委派与依赖调度、HITL 暂停/批准/恢复。

阶段 2 不需要真实模型请求或 API key。调度器接收可注入的任务执行器；DeepSeek/HKGAI 适配器在协作契约稳定后再接入。

## 运行记录

```text
runs/<run_id>/state.json
runs/<run_id>/events.jsonl
runs/<run_id>/messages.jsonl
runs/<run_id>/tasks.json
runs/<run_id>/approvals.json
```

消息、任务创建/委派/状态变化和审批请求/结果都会追加到 `events.jsonl`，后续 Harness 可以从事件源重新计算指标。

## 当前边界

本阶段尚未开放工具、任意代码执行、Docker 隔离或真实 Provider 调用，这些属于阶段 3 或后续 Provider 接入工作。
