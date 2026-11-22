/** Course backbone policy, including obvious prohibited destinations/models behind a mislabeled setting. */
export function assertBackbone(provider: string, endpoint: string, model: string): void {
  if(!['deepseek','hkgai'].includes(provider))throw new Error('Only DeepSeek and HKGAI backbones are permitted');
  const hostname=new URL(endpoint).hostname.toLowerCase();
  if(['openai.com','anthropic.com','openai.azure.com'].some(domain=>hostname===domain||hostname.endsWith(`.${domain}`)))throw new Error('OpenAI and Anthropic API destinations are prohibited for this project');
  if(/(?:^|[\s/:_-])(?:gpt(?:[-_.\d]|$)|claude(?:[-_.\d]|$)|o[134](?:[-_.]|$))/i.test(model))throw new Error('Select a DeepSeek or HKGAI model; OpenAI/Anthropic models are prohibited');
}
