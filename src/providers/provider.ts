export interface LlmMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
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
  usage?: { input_tokens?: number; output_tokens?: number; total_tokens?: number };
}

export interface LlmProvider {
  readonly name: LlmResponse["provider"];
  complete(request: LlmRequest): Promise<LlmResponse>;
}
