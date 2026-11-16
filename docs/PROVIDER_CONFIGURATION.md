# Provider configuration

The repository now contains live HTTP adapters for DeepSeek and a configurable HKGAI-compatible endpoint. API keys never belong in source files, `RuntimeConfig`, event payloads, prompts, or Git.

In PowerShell, set the variables for the current shell before starting the CLI:

```powershell
$env:MACS_PROVIDER = "deepseek"
$env:MACS_MODEL = "deepseek-chat"
$env:DEEPSEEK_API_KEY = "<your-key>"
npm run cli -- run demo-team scenario-1 "provider smoke test"
```

DeepSeek uses the fixed endpoint `https://api.deepseek.com/chat/completions`. The adapter sends the key only in an HTTP Authorization header and never writes it to the event log.

For HKGAI, provide the endpoint explicitly because the deployment contract is not fixed in this repository:

```powershell
$env:MACS_PROVIDER = "hkgai"
$env:HKGAI_BASE_URL = "https://<your-hkgai-endpoint>/v1/chat/completions"
$env:HKGAI_MODEL = "<your-model>"
$env:HKGAI_API_KEY = "<your-key>"
npm run cli -- run demo-team scenario-1 "provider smoke test"
```

The `LlmRequest.max_tokens` field is forwarded to the provider. Reasoning models may need a sufficiently large completion budget before they return assistant content; the HKGAI `t2_hkgai-v3_fp8_1m_e7` smoke test uses `max_tokens: 128`.

`MACS_MODEL` overrides `HKGAI_MODEL` when present. The default provider remains `fake`, so local tests make no network call. The provider factory rejects missing credentials and does not contain OpenAI or Anthropic fallback paths.

The HTTP adapter enforces a 60-second request timeout, a 2 MiB response limit, JSON response validation, and HTTPS endpoints. Local HTTP mock tests may set `MACS_ALLOW_INSECURE_PROVIDER=1`; do not use that setting for real credentials.

The current scheduler and Mid-Test executor still use deterministic test callbacks. The configured Provider is available through `PiGateway.complete()` and is ready for the next model-execution integration step.
