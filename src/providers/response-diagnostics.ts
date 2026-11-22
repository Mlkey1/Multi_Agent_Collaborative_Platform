/** Only structural metadata: never include model text, reasoning, URLs or credentials. */
export interface ResponseDiagnostics {
  http_status: number;
  finish_reason: 'stop' | 'length' | 'tool_calls' | 'function_call' | 'content_filter' | 'other';
  content_type: 'string' | 'array' | 'null' | 'missing' | 'other';
  reasoning_present: boolean;
  tool_calls_count: number;
  completion_tokens?: number;
  reasoning_tokens?: number;
}
export class ProviderResponseError extends Error {
  public constructor(public readonly code:'reasoning_only'|'missing_content'|'tool_calls'|'filtered'|'invalid_response', public readonly diagnostics:ResponseDiagnostics) {
    super(`provider response ${code}`);
    this.name = 'ProviderResponseError';
  }
}
/** Structural transport failure only. Never retain a remote response body or credentials. */
export class ProviderTransportError extends Error {
  public constructor(public readonly code: 'http' | 'invalid_json' | 'network' | 'timeout', public readonly httpStatus?: number) {
    super(code === 'http' ? `model HTTP ${httpStatus}` : `model transport ${code}${httpStatus ? ` (HTTP ${httpStatus})` : ''}`);
    this.name = 'ProviderTransportError';
  }
  public get retryable(): boolean {
    return this.code !== 'http' || this.httpStatus === 429 || (this.httpStatus !== undefined && this.httpStatus >= 500);
  }
}
export function diagnosticSummary(d:ResponseDiagnostics):string {
  return `finish_reason=${d.finish_reason}; content=${d.content_type}; reasoning=${d.reasoning_present}; completion_tokens=${d.completion_tokens ?? 'unknown'}; reasoning_tokens=${d.reasoning_tokens ?? 'unknown'}; tool_calls=${d.tool_calls_count}`;
}
