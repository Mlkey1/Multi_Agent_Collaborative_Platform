# Usage (from the project root): source ./env.local.sh
# Fill in your own credentials locally. This file is ignored by Git.

export MACS_PROVIDER='hkgai'
# This adapter expects the full chat endpoint, not just /v1.
# HKUST gateway hosting the DeepSeek model shown in the course catalog.
export HKGAI_BASE_URL='https://hkust.azure-api.net/hkust-genai/v1/chat/completions'
export HKGAI_MODEL='deepseek/deepseek-v4-pro'
export HKGAI_API_KEY='input your api key here'

# Use the provider-specific model configured above.
unset MACS_MODEL

export GITHUB_TOKEN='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'

# To use DeepSeek instead, uncomment these lines and fill in the key:
# export MACS_PROVIDER='deepseek'
# export DEEPSEEK_API_KEY='REPLACE_WITH_YOUR_DEEPSEEK_API_KEY'

# Homebrew Node.js 24 on Apple Silicon / Intel macOS.
if [ -d /opt/homebrew/opt/node@24/bin ]; then
  export PATH="/opt/homebrew/opt/node@24/bin:$PATH"
elif [ -d /usr/local/opt/node@24/bin ]; then
  export PATH="/usr/local/opt/node@24/bin:$PATH"
fi
