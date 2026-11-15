# 阶段 0 验收记录（中文副本）

日期：2026-11-15  
工作区：`C:\learning\2026fall\nlp\finalproject`

已完成：系统边界、Pi 适配层、DeepSeek/HKGAI 白名单、CLI、Docker 沙箱基线、JSONL 记忆、Task 1 → Task 2 团队连续性、事件/任务/消息/工具/产物/指标契约、三个 Mid-Test 场景映射、威胁登记和阶段 1 入口条件。

验证结果：计划、课程规格、Mid-Test README 及 9 个场景输入均已读取；Node `v24.15.0` 已检测；Docker `29.8.0` 已检测但配置访问有警告，尚未证明隔离；Pi 未安装且离线 registry 未返回版本；Git 已在 `main` 初始化，准备提交阶段 0。

需要集中确认的事项：

1. 是否同意在 registry 可用后解析课程认可的 `@mariozechner/pi-coding-agent`，并在阶段 1 固定精确版本和完整性哈希？若课程提供其他 Pi 包，请给出包名/版本。
2. 课程密钥发放前，是否使用遵循 DeepSeek/HKGAI 内部契约的确定性本地 fake provider 做测试？阶段 0 不调用外部模型。
3. 是否确认证券场景 Task 2 可以输出 UTF-8 `.html` 浏览器幻灯片，而其他文档仍严格使用 `.md`/`.txt`？

