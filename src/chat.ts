import { ProviderResponseError, diagnosticSummary } from './providers/response-diagnostics.js';
import { createInterface } from "node:readline";
import { stdin, stdout } from "node:process";
import type { LlmMessage, LlmProvider } from "./providers/provider.js";

/** Conversation history stays in memory and is never written to run logs. */
export async function chat(provider: LlmProvider, model: string): Promise<void> {
  const messages: LlmMessage[] = [];
  const input = createInterface({ input: stdin, output: stdout, terminal: Boolean(stdin.isTTY) });
  console.log(`聊天模式：${provider.name}。输入 /exit 退出，/clear 清空上下文。`);
  if (provider.name === "fake") console.log("当前使用 fake 模型；真实聊天请配置 MACS_PROVIDER 和 API key。");
  const prompt = () => { if (stdin.isTTY) stdout.write("你 > "); };
  prompt();
  try {
    for await (const line of input) {
      const content = line.trim();
      if (content === "/exit") break;
      if (content === "/clear") {
        messages.length = 0;
        console.log("已清空上下文。");
      } else if (content) {
        try {
          const response = await provider.complete({ model, messages: [...messages, { role: "user", content }], max_tokens: 2048 });
          if (!response.content.trim()) { console.error(`模型未生成最终正文${response.diagnostics ? `：${diagnosticSummary(response.diagnostics)}` : ""}`); prompt(); continue; }
          messages.push({ role: "user", content }, { role: "assistant", content: response.content });
          console.log(`模型 > ${response.content}`);
          if (response.finish_reason === "length") console.log("[回复达到输出长度上限]");
        } catch (error) {
          // Do not print arbitrary remote error bodies: they may echo credentials.
          const message = error instanceof Error ? error.message : "";
          const status = message.match(/HTTP (\d{3})\b/)?.[1];
          const reason = error instanceof ProviderResponseError ? `模型没有返回可用正文：${diagnosticSummary(error.diagnostics)}` : /invalid JSON/i.test(message) ? `服务返回了非 JSON 内容${status ? `（HTTP ${status}）` : ""}`
            : status ? `HTTP ${status}`
            : /timed out/i.test(message) ? "请求超时"
            : /empty response|no assistant content/i.test(message) ? "模型返回空内容"
            : /invalid JSON/i.test(message) ? "服务返回了非 JSON 内容"
            : "网络或接口请求失败";
          console.error(`请求失败：${reason}。本轮未加入上下文。`);
          if (status === "401" || status === "403") console.error("请确认密钥属于当前端点，并具有调用权限。");
          if (status === "400" || status === "404") console.error("请确认聊天端点、模型名称和请求参数受服务支持。");
          if (status === "429") console.error("服务限流或额度不足，请检查账户额度并稍后重试。");
        }
      }
      prompt();
    }
  } finally {
    input.close();
  }
}
