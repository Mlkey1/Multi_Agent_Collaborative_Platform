import { createServer } from "node:http";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { HttpChatProvider } from "../src/providers/http-provider.js";

async function withMockProvider(handler: (body: Record<string, unknown>, authorization: string | undefined) => unknown, run: (endpoint: string) => Promise<void>) {
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(handler(body, request.headers.authorization)));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("mock server did not bind");
  try { await run(`http://127.0.0.1:${address.port}/chat/completions`); } finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
}

test("HTTP provider parses chat responses without exposing the API key", async () => {
  const previous = process.env.MACS_ALLOW_INSECURE_PROVIDER;
  process.env.MACS_ALLOW_INSECURE_PROVIDER = "1";
  try {
  await withMockProvider((body, authorization) => {
    assert.equal(body.model, "mock-model");
    assert.equal(body.max_tokens, 128);
    assert.equal(authorization, "Bearer test-secret");
    return { choices: [{ message: { content: "hello" }, finish_reason: "stop" }], usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 } };
  }, async (endpoint) => {
    const provider = new HttpChatProvider({ provider: "hkgai", endpoint, apiKey: "test-secret", defaultModel: "mock-model" });
    const response = await provider.complete({ model: "mock-model", messages: [{ role: "user", content: "hi" }], max_tokens: 128 });
    assert.deepEqual(response, { provider: "hkgai", model: "mock-model", content: "hello", finish_reason: "stop", usage: { input_tokens: 2, output_tokens: 3, total_tokens: 5 } });
  });
  } finally {
    if (previous === undefined) delete process.env.MACS_ALLOW_INSECURE_PROVIDER;
    else process.env.MACS_ALLOW_INSECURE_PROVIDER = previous;
  }
});

test("HTTP provider enforces the HTTPS endpoint unless explicitly enabled for local tests", () => {
  assert.throws(() => new HttpChatProvider({ provider: "deepseek", endpoint: "http://127.0.0.1:1", apiKey: "test", defaultModel: "mock" }), /HTTPS/);
});
