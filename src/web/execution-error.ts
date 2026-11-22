import { ProviderResponseError, ProviderTransportError, diagnosticSummary } from '../providers/response-diagnostics.js';
export class ExecutionError extends Error {}
/** Preserve useful causes without persisting arbitrary remote messages or secrets. */
export function executionFailure(error:unknown):string {
  if (error instanceof ProviderTransportError) {
    if (error.code === 'invalid_json') return `模型服务返回非 JSON 响应（HTTP ${error.httpStatus ?? '未知'}），有限重试后仍未恢复；不一定是地址配置错误。`;
    if (error.code === 'timeout') return '模型请求超时，有限重试后仍未恢复。已有工具结果与部分文本已保留。';
    if (error.code === 'network') return '模型网络连接失败，有限重试后仍未恢复。';
    return `模型接口 HTTP ${error.httpStatus}${error.retryable ? '，有限重试后仍未恢复' : '，请检查认证、权限或请求参数'}。`;
  }
  if (error instanceof ProviderResponseError) {
    const reasons = {
      reasoning_only:'模型只返回了推理内容，未返回最终正文；不会把推理内容当成交付物。',
      missing_content:'模型响应中没有可显示的文本正文。',
      tool_calls:'模型返回了工具调用；当前网页流程没有执行该调用，任务未完成。',
      filtered:'模型服务拒绝或过滤了本次输出。',
      invalid_response:'模型返回的 JSON 结构不是预期的聊天响应。',
    };
    return `${reasons[error.code]} 诊断：${diagnosticSummary(error.diagnostics)}`;
  }
  if (error instanceof ExecutionError) return error.message;
  const message = error instanceof Error ? error.message : '';
  if (/invalid JSON/i.test(message)) return '模型接口返回非 JSON 内容；可能是上游服务异常，请检查响应状态及连接配置。';
  const status = message.match(/HTTP (\d{3})\b/)?.[1];
  if (status) return `模型接口 HTTP ${status}${status === '429' ? '（限流或额度不足）' : status === '401' || status === '403' ? '（认证或权限失败）' : ''}。`;
  if (/timed out|timeout/i.test(message)) return '模型请求超时（超过当前请求时限）。可从失败阶段重试。';
  if (/no assistant content/i.test(message)) return '模型响应缺少 assistant 文本内容。';
  if (/fetch failed|ECONN|ENOTFOUND|network|redirect/i.test(message)) return '模型网络连接失败，请检查服务地址、网络或重定向。';
  return '阶段执行失败（未识别的本地或接口错误）。';
}
