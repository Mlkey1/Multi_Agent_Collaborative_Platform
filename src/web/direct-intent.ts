import type { LlmMessage } from '../providers/provider.js';
export type DirectIntent = 'greeting' | 'conversation' | 'lookup' | 'execution';

/** Conservative routing from human messages only; role prompts/memory never authorize actions. */
export function directIntent(history: readonly LlmMessage[]): DirectIntent {
  const users=history.filter(m=>m.role==='user').map(m=>m.content.trim());
  const latest=users.at(-1)??'';
  const normalized=latest.replace(/[!！?？。.,，~～\s]+$/u,'').toLowerCase();
  if(/^(hello(?: there)?|hi(?: there)?|hey|greetings|good (?:morning|afternoon|evening)|你好(?:呀|啊)?|您好|嗨|哈喽|在吗)$/iu.test(normalized))return 'greeting';
  if(/^(?:yes|ok(?:ay)?|go ahead|continue|do it|继续|好的|可以|执行吧)[.!！。\s]*$/iu.test(latest)) {
    const previous=users.slice(0,-1).reverse().find(text=>!/^(?:yes|ok(?:ay)?|go ahead|continue|do it|继续|好的|可以|执行吧)[.!！。\s]*$/iu.test(text));
    return previous?classify(previous):'conversation';
  }
  return classify(latest);
}
function classify(text:string):DirectIntent {
  const content=text.replace(/^(?:hello|hi|hey|你好|您好)[,，!！:：\s]+/iu,'').replace(/^(?:please\s+|(?:can|could|would) you\s+|请你?|能否|可以|麻烦|帮我|帮忙|替我|给我)\s*/iu,'');
  if(/^(?:explain|describe|tell me|what\b|why\b|how\b|什么是|为什么|如何|怎么|解释|介绍|说明)/iu.test(content))return 'conversation';
  if(/^(?:create|build|implement|fix|repair|modify|update|delete|remove|save|write|run|execute|test|commit|push|deploy|append|generate|process|produce|make)\b/iu.test(content)||/^(?:创建|搭建|实现|修复|修改|更新|删除|保存|写入|运行|执行|测试|提交|推送|生成|制作|编写|处理|写|做)/u.test(content)||/^i (?:want|need) you to (?:create|build|fix|write|run|save|delete|test)\b/iu.test(content))return 'execution';
  if(/^(?:search|look up|browse|fetch|check|inspect|read|find)\b/iu.test(content)||/^(?:搜索|查找|读取|查看|检索|检查)/u.test(content))return 'lookup';
  return 'conversation';
}
