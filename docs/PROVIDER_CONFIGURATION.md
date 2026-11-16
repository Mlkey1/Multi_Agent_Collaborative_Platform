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

HKGAI uses the verified endpoint `https://api1.hkgai.net/v1/chat/completions` by default. Set `HKGAI_BASE_URL` only when the deployment uses another compatible endpoint:

```powershell
$env:MACS_PROVIDER = "hkgai"
$env:HKGAI_BASE_URL = "https://api1.hkgai.net/v1/chat/completions"
$env:HKGAI_MODEL = "<your-model>"
$env:HKGAI_API_KEY = "<your-key>"
npm run cli -- run demo-team scenario-1 "provider smoke test"
```

The `LlmRequest.max_tokens` field is forwarded to the provider. Reasoning models may need a sufficiently large completion budget before they return assistant content; the HKGAI `t2_hkgai-v3_fp8_1m_e7` smoke test uses `max_tokens: 128`.

The live provider contract test is explicit and mandatory when used:

```powershell
$env:HKGAI_API_KEY = "<your-key>"
$env:HKGAI_BASE_URL = "https://api1.hkgai.net/v1/chat/completions"
$env:HKGAI_MODEL = "<your-model>"
npm run test:provider-live
```

When the key is kept in the local coursework secrets file, inject it into the current PowerShell process without writing it to the repository:

```powershell
$p = Join-Path $env:USERPROFILE '.config\evolutionary-multi-agent\secrets.json'
$s = Get-Content -LiteralPath $p -Raw | ConvertFrom-Json
$env:HKGAI_API_KEY = [string]$s.HKGAI_API_KEY
$env:HKGAI_MODEL = 't2_hkgai-v3_fp8_1m_e7'
$env:HKGAI_BASE_URL = 'https://api1.hkgai.net/v1/chat/completions'
npm.cmd run test:provider-live
```

This command fails when any required variable is missing, when the endpoint rejects the request, or when the response has no assistant content. It never marks a live-provider test as skipped. The ordinary `npm test` suite remains deterministic and offline; it does not claim live-provider acceptance.

Prior script evidence reached this endpoint with HTTP `200` and returned model `t2_hkgai-v3_fp8_1m_e10`, but `max_tokens=8` produced empty assistant content. That confirms transport and authentication, not a successful content contract. A subsequent live run on 2026-11-16 injected the key from `secrets.json`, used `max_tokens=128`, and passed with non-empty assistant content.

`MACS_MODEL` overrides `HKGAI_MODEL` when present. The default provider remains `fake`, so local tests make no network call. The provider factory rejects missing credentials and does not contain OpenAI or Anthropic fallback paths.

The HTTP adapter enforces a 60-second request timeout, a 2 MiB response limit, JSON response validation, and HTTPS endpoints. Local HTTP mock tests may set `MACS_ALLOW_INSECURE_PROVIDER=1`; do not use that setting for real credentials.

The current scheduler and Mid-Test executor still use deterministic test callbacks. The configured Provider is available through `PiGateway.complete()` and is ready for the next model-execution integration step.
