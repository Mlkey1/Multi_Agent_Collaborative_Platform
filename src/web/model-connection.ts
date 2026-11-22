import { assertBackbone } from '../providers/backbone-policy.js';
import { HttpChatProvider } from '../providers/http-provider.js';
import { createConfiguredProvider } from '../providers/provider-factory.js';
import { DeterministicFakeProvider } from '../providers/fake-provider.js';
import type { LlmProvider } from '../providers/provider.js';
import type { RuntimeConfig } from '../config/runtime-config.js';

export class ConnectionInputError extends Error {}
interface Connection {
  provider: LlmProvider;
  model: string;
  endpoint: string;
  auth: 'authorization' | 'api-key';
  apiKey: string;
}

/** Keys remain in server memory; only public metadata is returned to the browser. */
export class ModelConnection {
  private current: Connection;
  public constructor(config: RuntimeConfig, env: NodeJS.ProcessEnv = process.env) {
    const fake: Connection = {provider:new DeterministicFakeProvider(), model:'fake-model', endpoint:'', auth:'authorization', apiKey:''};
    try {
      const endpoint = config.provider === 'hkgai' ? env.HKGAI_BASE_URL?.trim() || 'https://api1.hkgai.net/v1/chat/completions'
        : config.provider === 'deepseek' ? 'https://api.deepseek.com/chat/completions' : '';
      this.current = {
        provider:createConfiguredProvider(config, env),
        model:config.model !== 'fake-model' ? config.model : config.provider === 'hkgai' ? env.HKGAI_MODEL?.trim() || '' : config.provider === 'deepseek' ? 'deepseek-chat' : 'fake-model',
        endpoint, auth:endpoint && new URL(endpoint).hostname === 'hkust.azure-api.net' ? 'api-key' : 'authorization',
        apiKey:config.provider === 'hkgai' ? env.HKGAI_API_KEY?.trim() || '' : config.provider === 'deepseek' ? env.DEEPSEEK_API_KEY?.trim() || '' : '',
      };
      if (this.current.provider.name !== 'fake') this.current.provider = new HttpChatProvider({provider:this.current.provider.name, endpoint:this.current.endpoint, apiKey:this.current.apiKey, defaultModel:this.current.model, authHeader:this.current.auth, timeoutMs:180000});
    } catch { this.current = fake; }
  }
  public snapshot(): Readonly<Connection> { return this.current; }
  public publicConfig(connection: Connection = this.current) {
    return { provider:connection.provider.name, model:connection.model, endpoint:connection.endpoint ? new URL(connection.endpoint).hostname : 'fake',
      endpointUrl:connection.endpoint, auth:connection.auth, hasKey:Boolean(connection.apiKey) };
  }
  public candidate(input: Record<string, unknown>): Connection {
    if (!['hkgai','deepseek'].includes(String(input.provider))) throw new ConnectionInputError('请选择 HKGAI / HKUST 或 DeepSeek 服务。');
    if (typeof input.model !== 'string' || !input.model.trim() || input.model.length > 200) throw new ConnectionInputError('请输入有效的模型名称。');
    if (typeof input.endpoint !== 'string' || input.endpoint.length > 2000) throw new ConnectionInputError('请输入 API 地址。');
    let url: URL;
    try { url = new URL(input.endpoint.trim()); } catch { throw new ConnectionInputError('API 地址格式无效。'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search) throw new ConnectionInputError('请使用 HTTPS 地址，且不要在地址中填写密钥、账号或查询参数。');
    url.pathname = url.pathname.replace(/\/+$/, '');
    if (!url.pathname.endsWith('/chat/completions')) url.pathname += '/chat/completions';
    const endpoint = url.toString();
    try {assertBackbone(String(input.provider),endpoint,String(input.model));}catch(error){throw new ConnectionInputError(error instanceof Error?error.message:String(error));}
    if (!['authorization','api-key'].includes(String(input.auth))) throw new ConnectionInputError('请选择正确的认证方式。');
    const auth = input.auth as Connection['auth'];
    if (input.apiKey !== undefined && typeof input.apiKey !== 'string') throw new ConnectionInputError('API Key 格式无效。');
    const supplied = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
    const sameDestination = endpoint === this.current.endpoint && auth === this.current.auth && input.provider === this.current.provider.name;
    const apiKey = supplied || (sameDestination ? this.current.apiKey : '');
    if (!apiKey || apiKey.length > 4096 || /[\r\n]/.test(apiKey)) throw new ConnectionInputError(sameDestination ? '请输入 API Key。' : '首次配置或更换 API 地址 / 认证方式后，请重新输入 API Key。');
    return { provider:new HttpChatProvider({ provider:input.provider as 'hkgai' | 'deepseek', endpoint, apiKey, defaultModel:input.model.trim(), authHeader:auth, timeoutMs:180000 }), model:input.model.trim(), endpoint, auth, apiKey };
  }
  public save(candidate: Connection) { this.current = candidate; }
  public clear() { this.current = {provider:new DeterministicFakeProvider(), model:'fake-model', endpoint:'', auth:'authorization', apiKey:''}; }
}
