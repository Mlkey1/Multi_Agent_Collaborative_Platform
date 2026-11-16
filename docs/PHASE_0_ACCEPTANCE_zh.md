# 阶段 0 验收记录（中文副本，已完成）

日期：2026-11-15  
工作区：`C:\learning\2026fall\nlp\finalproject`

已完成：系统边界、Pi 适配层、DeepSeek/HKGAI 白名单、CLI、Docker 沙箱基线、JSONL 记忆、Task 1 → Task 2 团队连续性、事件/任务/消息/工具/产物/指标契约、三个 Mid-Test 场景映射、威胁登记和阶段 1 入口条件。

验证结果：计划、课程规格、Mid-Test README 及 9 个场景输入均已读取；Node `v24.15.0` 已检测；Docker `29.8.0` 已检测但配置访问有警告，隔离将在阶段 3 实测；Pi 已升级并锁定为 `@earendil-works/pi-coding-agent@1.5.2`，完整性哈希已写入 lockfile；Git 已在 `main` 初始化并提交阶段 0。

已确认的事项：

1. 使用 `@earendil-works/pi-coding-agent@1.5.2`，由 `package-lock.json` 锁定。
2. 课程密钥发放前使用遵循 DeepSeek/HKGAI 契约的确定性本地 fake provider。
3. 证券场景 Task 2 允许输出自包含 UTF-8 `.html`，其他文档仍使用 `.md`/`.txt`。

