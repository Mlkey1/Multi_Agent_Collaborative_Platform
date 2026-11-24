import { notifyRequestProgress } from './provider.js';
import { assertBackbone } from './backbone-policy.js';
import { ProviderResponseError, ProviderTransportError, type ResponseDiagnostics } from "./response-diagnostics.js";
import { setTimeout as delay } from 'node:timers/promises';
import type { LlmProvider, LlmRequest, LlmResponse, LlmToolCall } from "./provider.js";

interface HttpProviderOptions {
  provider: "deepseek" | "hkgai";
  endpoint: string;
  apiKey: string;
  defaultModel: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  authHeader?: "authorization" | "api-key";
  /** Mainly useful for deterministic transport tests. Production defaults to bounded backoff. */
  retryDelayMs?: number;
}

interface ChatResponse {
  choices?: Array<{ message?: { content?: unknown; reasoning_content?: unknown; reasoning?: unknown; tool_calls?: unknown; refusal?: unknown }; finish_reason?: unknown }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number; completion_tokens_details?: { reasoning_tokens?: number } };
  error?: { message?: string };
}
const finiteCount = (value:unknown):number|undefined => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;

/** Shared JSON transport for the explicitly supported DeepSeek/HKGAI chat contracts. */
export class HttpChatProvider implements LlmProvider {
  public readonly name: "deepseek" | "hkgai";

  public constructor(private readonly options: HttpProviderOptions) {
    assertBackbone(options.provider,options.endpoint,options.defaultModel);
    this.name = options.provider;
    if (!options.apiKey.trim()) throw new Error(`${options.provider} API key is missing`);
    const endpoint = new URL(options.endpoint);
    if (endpoint.protocol !== "https:" && process.env.MACS_ALLOW_INSECURE_PROVIDER !== "1") {
      throw new Error(`${options.provider} provider endpoint must use HTTPS`);
    }
  }

  public async complete(request: LlmRequest): Promise<LlmResponse> {
    assertBackbone(this.options.provider,this.options.endpoint,request.model || this.options.defaultModel);
    let current = request;
    for (let attempt = 0; ; attempt++) {
      request.signal?.throwIfAborted();
      try {
        const response = await this.completeOnce(current);
        return attempt ? { ...response, recovery: { retries: attempt, continuations: 0 } } : response;
      } catch (error) {
        if (request.signal?.aborted) throw error;
        const empty = error instanceof ProviderResponseError && ['reasoning_only', 'missing_content'].includes(error.code);
        if (attempt >= 2 || (!empty && !(error instanceof ProviderTransportError && error.retryable))) throw error;
        if (empty) current = { ...request, messages: [...request.messages, {
          role: 'system', content: '上次响应没有最终正文。请直接在 assistant content 中给出简明最终回答；不要只返回推理，也不要声称执行了未执行的操作。',
        }] };
        await notifyRequestProgress(request,{phase:'retrying',attempt:attempt+1});
        await delay((this.options.retryDelayMs ?? 500) * 2 ** attempt, undefined, { signal: request.signal });
      }
    }
  }

  private async completeOnce(request: LlmRequest): Promise<LlmResponse> {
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
        redirect: "error",
        headers: {
          ...(this.options.authHeader === "api-key"
            ? { "api-key": this.options.apiKey }
            : { authorization: `Bearer ${this.options.apiKey}` }),
          "content-type": "application/json", accept: "application/json",
        },
        body: JSON.stringify(body),
        signal: request.signal ? AbortSignal.any([request.signal, controller.signal]) : controller.signal,
      });
      // Preserve the real HTTP failure even when an upstream gateway returns HTML.
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new ProviderTransportError('http', response.status);
      }
      if (!response.body) throw new ProviderResponseError('missing_content', {
        http_status:response.status,finish_reason:'other',content_type:'missing',reasoning_present:false,tool_calls_count:0,
      });
      const text = await readBoundedBody(response, 2_097_152);
      let payload: ChatResponse;
      try { payload = JSON.parse(text) as ChatResponse; } catch { throw new ProviderTransportError('invalid_json', response.status); }
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new ProviderResponseError("invalid_response", {http_status:response.status,finish_reason:"other",content_type:"missing",reasoning_present:false,tool_calls_count:0});
      const choice = Array.isArray(payload?.choices) ? payload.choices[0] : undefined;
      const message = choice?.message;
      const rawContent = message?.content;
      const finish = ['stop','length','tool_calls','function_call','content_filter'].includes(String(choice?.finish_reason)) ? choice!.finish_reason as ResponseDiagnostics['finish_reason'] : 'other';
      const diagnostics:ResponseDiagnostics = {
        http_status:response.status, finish_reason:finish,
        content_type:rawContent === null ? 'null' : rawContent === undefined ? 'missing' : typeof rawContent === 'string' ? 'string' : Array.isArray(rawContent) ? 'array' : 'other',
        reasoning_present:Boolean(message?.reasoning_content || message?.reasoning),
        tool_calls_count:Array.isArray(message?.tool_calls) ? message.tool_calls.length : 0,
        ...(finiteCount(payload?.usage?.completion_tokens) === undefined ? {} : {completion_tokens:payload.usage!.completion_tokens}),
        ...(finiteCount(payload?.usage?.completion_tokens_details?.reasoning_tokens) === undefined ? {} : {reasoning_tokens:payload.usage!.completion_tokens_details!.reasoning_tokens}),
      };
      let content = '';
      if (typeof rawContent === 'string') content = rawContent;
      else if (Array.isArray(rawContent)) content = rawContent.filter(part => part && (part.type === 'text' || part.type === 'output_text') && typeof part.text === 'string').map(part => part.text).join('\n');
      if (finish === 'content_filter' || message?.refusal) throw new ProviderResponseError('filtered', diagnostics);
      let toolCalls:LlmToolCall[]|undefined;
      const unsolicitedTools = !request.tools?.length && (diagnostics.tool_calls_count > 0 || finish === 'tool_calls' || finish === 'function_call');
      if (unsolicitedTools && content.trim()) {
        // A tool-free wrap-up can keep its text. The extra tool call is not executed.
      } else if (diagnostics.tool_calls_count || finish === 'tool_calls' || finish === 'function_call') {
        if (!request.tools?.length || !Array.isArray(message?.tool_calls) || !message.tool_calls.length || message.tool_calls.length > 16) throw new ProviderResponseError('tool_calls', diagnostics);
        const seen = new Set<string>();
        toolCalls = message.tool_calls.map((call:unknown) => {
          const c = call as Partial<LlmToolCall>;
          if (!c || c.type !== 'function' || typeof c.id !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(c.id) || seen.has(c.id) || typeof c.function?.name !== 'string' || typeof c.function.arguments !== 'string' || c.function.arguments.length > 1048576) throw new ProviderResponseError('invalid_response', diagnostics);
          seen.add(c.id); return c as LlmToolCall;
        });
      }
      // A null body at the token limit is still a length result, not a schema error.
      if (finish !== 'length' && !toolCalls && !content.trim()) throw new ProviderResponseError(diagnostics.reasoning_present ? 'reasoning_only' : 'missing_content', diagnostics);
      return {
        provider: this.name,
        model: body.model,
        content,
        finish_reason: finish === "length" ? "length" : toolCalls ? "tool_call" : "stop",
        ...(toolCalls ? {tool_calls:toolCalls, ...(typeof message?.reasoning_content === 'string' ? {reasoning_content:message.reasoning_content} : {})} : {}),
        ...(finish === "length" ? {diagnostics} : {}),
        usage: payload.usage ? { input_tokens: payload.usage.prompt_tokens, output_tokens: payload.usage.completion_tokens, total_tokens: payload.usage.total_tokens } : undefined,
      };
    } catch (error) {
      if (request.signal?.aborted) throw error;
      if (controller.signal.aborted) throw new ProviderTransportError('timeout');
      if (error instanceof TypeError && /fetch|network/i.test(error.message)) throw new ProviderTransportError('network');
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
  const endpoint = env.HKGAI_BASE_URL?.trim() || "https://api1.hkgai.net/v1/chat/completions";
  return new HttpChatProvider({ provider: "hkgai", endpoint, apiKey: requireEnv(env, "HKGAI_API_KEY"), defaultModel: model,
    authHeader: new URL(endpoint).hostname === "hkust.azure-api.net" ? "api-key" : "authorization" });
}

function requireEnv(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key];
  if (!value?.trim()) throw new Error(`${key} is missing`);
  return value;
}
