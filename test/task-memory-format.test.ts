import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { MemoryMatch, RecordExperienceInput } from "../src/memory/memory-store.js";
import { formatTaskMemories } from "../src/memory/task-memory-context.js";

function experience(marker: string, overrides: Partial<RecordExperienceInput> = {}): RecordExperienceInput {
  return {
    task_type: "csv-processing",
    input_summary: "CSV encoding",
    strategy: marker + " Inspect encoding before parsing.",
    tool_calls: ["code_execute"],
    result: "Parsing failed.",
    failure_reason: "Incorrect CSV encoding.",
    human_feedback: "Check UTF-8 first.",
    applicable_when: "CSV encoding",
    confidence: 0.8,
    source_event_id: "fixture-source-" + marker,
    ...overrides,
  };
}

test("memory reference bounds long records and preserves valid structured data", () => {
  const matches: MemoryMatch[] = Array.from({ length: 5 }, (_, index) => ({
    score: 10 - index,
    experience: {
      ...experience("LONG", {
        input_summary: "CSV".repeat(10_000), strategy: "策略".repeat(10_000),
        result: "result".repeat(10_000), applicable_when: "condition".repeat(10_000),
        failure_reason: "\\\n\t".repeat(10_000), human_feedback: "feedback".repeat(10_000),
        tool_calls: Array.from({ length: 100 }, () => "tool".repeat(1_000)),
      }),
      tool_calls: Array.from({ length: 100 }, () => "tool".repeat(1_000)),
      failure_reason: "\\\n\t".repeat(10_000), human_feedback: "feedback".repeat(10_000),
      experience_id: "long-" + index, team_id: "fixture", agent_id: "builder", created_at: new Date(0).toISOString(),
    },
  }));
  const formatted = formatTaskMemories(matches);
  assert.ok(formatted.length > 0 && formatted.length <= 6_000);
  const records = formatted.split("\n").slice(1).map((line) => JSON.parse(line) as Record<string, unknown>);
  assert.ok(records.length > 0 && records.length <= 3);
  assert.equal(records[0].experience_id, "long-0");
  assert.ok((records[0].strategy as string).length <= 240);
  assert.ok((records[0].tool_calls as string[]).length <= 5);
  assert.equal(formatTaskMemories([]), "");
});
