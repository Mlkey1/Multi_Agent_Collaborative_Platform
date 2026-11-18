# Copy to env.local.sh, fill in credentials, then: source ./env.local.sh
# This template contains no real API key. Do not overwrite an existing configuration.
export MACS_PROVIDER='hkgai'
export HKGAI_BASE_URL='https://hkust.azure-api.net/hkust-genai/v1/chat/completions'
export HKGAI_MODEL='your-model-id'
export HKGAI_API_KEY='your-api-key'
unset MACS_MODEL

# Optional: use DeepSeek instead of the settings above.
# export MACS_PROVIDER='deepseek'
# export DEEPSEEK_API_KEY='your-api-key'
# export MACS_MODEL='deepseek-chat'

# Optional local settings:
# export PORT='3000'
# export MACS_ROOT='/absolute/path/to/runtime-data'

# Homebrew Node.js 24, if installed at these locations.
if [ -d /opt/homebrew/opt/node@24/bin ]; then
  export PATH="/opt/homebrew/opt/node@24/bin:$PATH"
elif [ -d /usr/local/opt/node@24/bin ]; then
  export PATH="/usr/local/opt/node@24/bin:$PATH"
fi
