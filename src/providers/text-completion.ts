import type { LlmMessage, LlmRequest, LlmResponse } from './provider.js';

export interface TextCompletionOptions {
  partial?: string;
  maxContinuations?: number;
  onPartial?: (content: string) => Promise<void>;
}

/** Continue truncated text without tools. A partial tool call is never executed or concatenated. */
export async function completeText(
  complete: (request: LlmRequest) => Promise<LlmResponse>, request: LlmRequest,
  options: TextCompletionOptions = {},
): Promise<LlmResponse> {
  const messages: LlmMessage[] = [...request.messages];
  let content = options.partial ?? '';
  let continuations = 0;
  let retries = 0;
  const usage = { input_tokens: 0, output_tokens: 0, total_tokens: 0 };
  const continueRequest = () => {
    if (content) messages.push({ role: 'assistant', content });
    messages.push({ role: 'user', content: content
      ? '正文因长度上限中断。请从上文最后一个字符之后继续，不重复已输出内容，不重新开始，不调用工具。补完剩余内容后结束；若为代码或HTML，请接续未闭合部分。'
      : '上次输出预算已用于推理而没有正文。请直接给出简洁完整的最终文本，不调用工具，不输出冗长推理。' });
  };
  if (content) continueRequest();
  for (;;) {
    const continuing = Boolean(content) || continuations > 0;
    const { tools: _tools, ...plainRequest } = request;
    const response = await complete({ ...(continuing ? plainRequest : request), messages });
    retries += response.recovery?.retries ?? 0;
    for (const key of ['input_tokens', 'output_tokens', 'total_tokens'] as const) usage[key] += response.usage?.[key] ?? 0;
    if (response.tool_calls?.length) {
      if (continuing) throw new Error('Text continuation unexpectedly returned tool calls; no tools were executed.');
      return { ...response, recovery: { retries, continuations } };
    }
    if (response.finish_reason !== 'length' && !response.content.trim())
      throw new Error('模型续写没有返回正文，不能把尚未完成的部分文本记录为成功。');
    const prefix = content;
    content += response.content;
    if (response.finish_reason !== 'length') return {
      ...response, content, usage, recovery: { retries, continuations },
    };
    if (content) await options.onPartial?.(content);
    if (continuations >= (options.maxContinuations ?? 2) || content.length > 200_000) return {
      ...response, content, usage, recovery: { retries, continuations },
    };
    // Keep each piece once in the continuation transcript, preserving whitespace in code.
    if (response.content) messages.push({ role: 'assistant', content: response.content });
    messages.push({ role: 'user', content: prefix || response.content
      ? '继续刚才截断的正文，仅输出剩余部分，不重复或重新开始，不调用工具。完成未闭合的代码/HTML后结束。'
      : '请直接给出简明最终正文，不要继续长篇推理，不调用工具。' });
    continuations++;
  }
}
