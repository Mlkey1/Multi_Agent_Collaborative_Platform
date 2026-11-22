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
  /** Set by the tool executor from actual validation evidence, never by the model. */
  execution_failure?: string;
  provider: "deepseek" | "hkgai" | "fake";
  model: string;
  content: string;
  finish_reason: "stop" | "length" | "tool_call";
  tool_calls?:LlmToolCall[];
  /** Keep only in the live model/tool loop. */
  reasoning_content?:string;
  diagnostics?: ResponseDiagnostics;
  usage?: { input_tokens?: number; output_tokens?: number; total_tokens?: number };
  /** Recovery metadata, without reasoning or raw service errors. */
  recovery?: { retries: number; continuations: number };
}

export interface LlmProvider {
  readonly name: LlmResponse["provider"];
  complete(request: LlmRequest): Promise<LlmResponse>;
}

export interface RequestProgress {phase:'retrying';attempt:number;}
const progressObservers=new WeakMap<LlmRequest,(progress:RequestProgress)=>Promise<void>>();
export function observeRequest(request:LlmRequest,observer:(progress:RequestProgress)=>Promise<void>):void {progressObservers.set(request,observer);}
export async function notifyRequestProgress(request:LlmRequest,progress:RequestProgress):Promise<void> {await progressObservers.get(request)?.(progress);}
