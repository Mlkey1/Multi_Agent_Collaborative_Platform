import { strict as assert } from "node:assert";
import { test } from "node:test";
import { createHkgaiProvider } from "../src/providers/http-provider.js";

/**
 * This file is intentionally outside the default *.test.ts glob. It is a
 * mandatory live-provider check when invoked through `npm run test:provider-live`:
 * missing credentials fail the test instead of silently skipping it.
 */
test("HKGAI live provider returns assistant content", async () => {
  const required = ["HKGAI_API_KEY", "HKGAI_MODEL"];
  const missing = required.filter((name) => !process.env[name]?.trim());
  assert.deepEqual(missing, [], `live HKGAI test requires environment variables: ${missing.join(", ")}`);
  const provider = createHkgaiProvider(process.env);
  const response = await provider.complete({
    model: process.env.MACS_MODEL?.trim() || process.env.HKGAI_MODEL!,
    messages: [{ role: "user", content: "Reply with exactly: provider-live-ok" }],
    max_tokens: 128,
    temperature: 0,
  });
  assert.equal(response.provider, "hkgai");
  assert.ok(response.content.trim().length > 0, "HKGAI returned empty assistant content");
});
