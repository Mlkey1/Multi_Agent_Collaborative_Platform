FROM node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54
RUN apt-get update && apt-get install -y --no-install-recommends git python3 python3-flask ca-certificates && rm -rf /var/lib/apt/lists/*
ENV HOME=/tmp
USER 1000:1000
WORKDIR /workspace/work
ENTRYPOINT []
