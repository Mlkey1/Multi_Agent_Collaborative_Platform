import type { ResponseDiagnostics } from './response-diagnostics.js';
export interface LlmToolCall { id:string; type:'function'; function:{name:string; arguments:string}; }
export interface LlmMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_call_id?:string;
  tool_calls?:LlmToolCall[];
  /** Transient replay only; never persist or expose reasoning text. */
  reasoning_content?:string;
}

export interface LlmRequest {
  model: string;
  messages: LlmMessage[];
  temperature?: number;
  /** Provider-neutral completion budget; reasoning models may need this to emit content. */
  max_tokens?: number;
  tools?: unknown[];
  signal?: AbortSignal;
}

export interface LlmResponse {
  provider: "deepseek" | "hkgai" | "fake";
  model: string;
  content: string;
  finish_reason: "stop" | "length" | "tool_call";
  tool_calls?:LlmToolCall[];
  /** Keep only in the live model/tool loop. */
  reasoning_content?:string;
  diagnostics?: ResponseDiagnostics;
  usage?: { input_tokens?: number; output_tokens?: number; total_tokens?: number };
}

export interface LlmProvider {
  readonly name: LlmResponse["provider"];
  complete(request: LlmRequest): Promise<LlmResponse>;
}
