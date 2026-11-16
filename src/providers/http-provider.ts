import type { LlmMessage, LlmProvider, LlmRequest, LlmResponse } from "./provider.js";

interface HttpProviderOptions {
  provider: "deepseek" | "hkgai";
  endpoint: string;
  apiKey: string;
  defaultModel: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

interface ChatResponse {
  choices?: Array<{ message?: { content?: string | null }; finish_reason?: string | null }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  error?: { message?: string };
}

/** Shared JSON transport for the explicitly supported DeepSeek/HKGAI chat contracts. */
export class HttpChatProvider implements LlmProvider {
  public readonly name: "deepseek" | "hkgai";

  public constructor(private readonly options: HttpProviderOptions) {
    this.name = options.provider;
    if (!options.apiKey.trim()) throw new Error(`${options.provider} API key is missing`);
    const endpoint = new URL(options.endpoint);
    if (endpoint.protocol !== "https:" && process.env.MACS_ALLOW_INSECURE_PROVIDER !== "1") {
      throw new Error(`${options.provider} provider endpoint must use HTTPS`);
    }
  }

  public async complete(request: LlmRequest): Promise<LlmResponse> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.options.timeoutMs ?? 60_000);
    const body = {
      model: request.model || this.options.defaultModel,
      messages: request.messages,
      ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
      ...(request.max_tokens === undefined ? {} : { max_tokens: request.max_tokens }),
      ...(request.tools === undefined ? {} : { tools: request.tools }),
    };
    try {
      const response = await (this.options.fetchImpl ?? fetch)(this.options.endpoint, {
        method: "POST",
        headers: { authorization: `Bearer ${this.options.apiKey}`, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(body),
        signal: request.signal ?? controller.signal,
      });
      const text = await readBoundedBody(response, 2_097_152);
      let payload: ChatResponse;
      try { payload = JSON.parse(text) as ChatResponse; } catch { throw new Error(`${this.name} returned invalid JSON`); }
      if (!response.ok) throw new Error(`${this.name} HTTP ${response.status}: ${payload.error?.message ?? "request failed"}`);
      const choice = payload.choices?.[0];
      if (!choice?.message || typeof choice.message.content !== "string") throw new Error(`${this.name} response has no assistant content`);
      return {
        provider: this.name,
        model: body.model,
        content: choice.message.content,
        finish_reason: choice.finish_reason === "length" ? "length" : choice.finish_reason === "tool_calls" ? "tool_call" : "stop",
        usage: payload.usage ? { input_tokens: payload.usage.prompt_tokens, output_tokens: payload.usage.completion_tokens, total_tokens: payload.usage.total_tokens } : undefined,
      };
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") throw new Error(`${this.name} request timed out`);
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
}

async function readBoundedBody(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) throw new Error("provider returned no response body");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > maxBytes) throw new Error("provider response exceeds 2 MiB");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function createDeepSeekProvider(env: NodeJS.ProcessEnv = process.env, model = env.MACS_MODEL ?? "deepseek-chat"): HttpChatProvider {
  return new HttpChatProvider({ provider: "deepseek", endpoint: "https://api.deepseek.com/chat/completions", apiKey: requireEnv(env, "DEEPSEEK_API_KEY"), defaultModel: model });
}

export function createHkgaiProvider(env: NodeJS.ProcessEnv = process.env, model = env.MACS_MODEL ?? requireEnv(env, "HKGAI_MODEL")): HttpChatProvider {
  return new HttpChatProvider({ provider: "hkgai", endpoint: env.HKGAI_BASE_URL?.trim() || "https://api1.hkgai.net/v1/chat/completions", apiKey: requireEnv(env, "HKGAI_API_KEY"), defaultModel: model });
}

function requireEnv(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key];
  if (!value?.trim()) throw new Error(`${key} is missing`);
  return value;
}
