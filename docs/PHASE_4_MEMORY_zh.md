# 阶段 4：记忆与演化

状态：**已实现并通过测试**。

`src/memory/memory-store.ts` 将记忆保存到 `memory/<team_id>/<agent_id>/`。每个角色有独立的 `experiences.jsonl` 和 `pending_updates.jsonl`。一条经验包含任务类型、输入摘要、策略、工具、结果、失败原因、反馈、适用条件、置信度和来源事件 ID。

记忆更新必须经过审核：

1. `propose()` 校验记录并写入待审核提议；
2. `retrieve()` 只读取已批准经验，并写入 `memory_retrieved` 事件；
3. `review()` 将提议标为批准或拒绝，只有批准才会写入长期经验。

`PhaseTwoRuntime` 提供 `memoryFor()`、`retrieveMemory()`、`proposeMemoryUpdate()`、`reviewMemoryUpdate()` 和 `recordExperience()`。团队 ID 是连续性边界，因此 Task 1 和 Task 2 使用相同团队 ID 时可以共享已审核经验，同时保留各自运行的审计事件。

当前实现使用有界的词项匹配，不依赖向量数据库或网络模型调用，便于在没有正式凭据时复现验证。它不会自动修改角色提示或工具权限。

验证命令：`npm.cmd test`，其中包含 Task 1 → Task 2 连续性测试，并确认被拒绝的提议不会进入长期检索结果。
