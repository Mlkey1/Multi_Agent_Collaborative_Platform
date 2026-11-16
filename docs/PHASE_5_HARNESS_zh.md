# 阶段 5：Harness 与报告

状态：**已实现并通过测试**。

`src/harness/metrics.ts` 从 `runs/<run_id>/events.jsonl` 重新计算指标。必需任务完成率是最终状态为 `completed` 的必需任务数除以必需任务总数。执行时间从第一次任务分配开始（没有分配事件时回退到 `run_started`），到 `run_completed` 或 `run_output_accepted` 结束。报告还包含总体成功、人类审批和等待时间、委派次数、工具失败、重试、每个任务耗时和失败模式。

`RunHarness.generate(runId)` 会写出：

- `metrics.json`：机器可读的重新计算指标；
- `conversation-index.json`：消息 ID 和路由信息；
- `artifacts-index.json`：产物 ID、路径和哈希；
- `report.md`：包含任务表和失败表的可读报告。

生成报告会记录 `harness_report_generated`。`PhaseTwoRuntime.completeRun()` 和 `failRun()` 提供持久化的输出接受与失败事件。CLI 增加 `complete <run-id> [note]` 和 `report <run-id>`。

事件日志是唯一事实来源。删除生成的报告文件不会改变测量结果，之后仍可从事件流重新生成。

验证命令：`npm.cmd test` 会检查委派任务完成、报告文件、对话索引，以及报告指标和重新读取事件日志计算结果的一致性。
