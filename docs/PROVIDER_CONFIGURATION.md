# 模型连接配置

完整安装、启动和排错步骤见 [README](../README.md#模型与-api-配置)。

## 网页方式

启动 `npm run web`，在“模型连接”填写服务、模型 ID、API 地址、认证方式和密钥。网页接受 `/v1` 基地址或完整 `/chat/completions` 地址，自动补全路径。先测试，再保存；测试会请求真实服务并可能消耗配额。

- HKUST：`https://hkust.azure-api.net/hkust-genai/v1`，选择 `api-key`。
- HKGAI：`https://api1.hkgai.net/v1/chat/completions`，选择 Bearer。
- DeepSeek：`https://api.deepseek.com/chat/completions`，选择 Bearer。

可以填写兼容 Chat Completions 的自定义 HTTPS 端点。支持工具还要求网关和模型支持标准 function tools / tool_calls。

网页保存的配置位于服务端内存，密钥不回传浏览器、不进入 localStorage。重启后重新配置，或改用环境变量。

## 环境变量方式

复制项目根目录的 `env.example.sh` 为 `env.local.sh`，填写自己的信息。如果已经存在可用文件，不要覆盖。

```bash
source ./env.local.sh
npm run web
```

服务不会自动加载 source 文件或 `.env`。修改后重新 source 并重启。

| 变量 | 作用 |
| --- | --- |
| `MACS_PROVIDER` | `fake`、`hkgai` 或 `deepseek`，默认 fake |
| `HKGAI_API_KEY` | HKGAI / HKUST 密钥 |
| `HKGAI_MODEL` | 完整模型 ID |
| `HKGAI_BASE_URL` | 完整 HTTPS `/chat/completions` 地址 |
| `DEEPSEEK_API_KEY` | DeepSeek 密钥 |
| `MACS_MODEL` | 覆盖服务模型默认值；HKGAI 通常 unset，使用 HKGAI_MODEL |

HKUST 域名使用 `api-key`，其他 HKGAI 地址默认 Bearer；需要自定义认证方式时使用网页配置。`COURSE_API_KEY`、`OPENAI_BASE_URL`、`COURSE_LLM_MODEL` 等变量需映射为本项目变量，参见 README。

## 请求与诊断

网页模型请求时限为 180 秒，HTTP 适配限制响应体为 2 MiB。解析标准 assistant 字符串或显式文本分块，不把 reasoning 当作最终正文。启用工具后将模型 tool_calls 执行为真实本地操作，并回传结果。

401 优先核对认证方式及密钥与服务是否匹配；非 JSON 核对端点路径；空正文或仅推理要检查输出预算、模型支持及结束原因。HTTP 200 不保证生成了正文。诊断持久化脱敏状态与白名单元数据，不保存任意远端错误正文。

项目自身测试入口已删除。连接验证请使用网页“测试连接”，或 source 配置后执行 `npm run cli -- chat`；终端聊天不等同于网页工具与记忆流程。
