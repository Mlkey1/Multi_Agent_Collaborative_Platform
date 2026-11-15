import type { LlmProvider, LlmRequest, LlmResponse } from "./provider.js";

/** Deterministic provider for local contract and runtime tests; it makes no network call. */
export class DeterministicFakeProvider implements LlmProvider {
  public readonly name = "fake" as const;

  public async complete(request: LlmRequest): Promise<LlmResponse> {
    const last = [...request.messages].reverse().find((message) => message.role === "user")?.content ?? "";
    const content = `FAKE_PROVIDER_RESPONSE: ${last.trim()}`;
    return {
      provider: "fake",
      model: request.model,
      content,
      finish_reason: "stop",
      usage: {
        input_tokens: request.messages.reduce((sum, message) => sum + message.content.length, 0),
        output_tokens: content.length,
        total_tokens: request.messages.reduce((sum, message) => sum + message.content.length, 0) + content.length,
      },
    };
  }
}
