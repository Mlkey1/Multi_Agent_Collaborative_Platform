import assert from "node:assert/strict";
import test from "node:test";
import { blockingRequiredTasks, humanQuestion, isPlanApprovalPrompt, planningClarification } from "../src/web/team-workflow.js";
import type { TaskRecord } from "../src/domain/contracts.js";

function task(partial: Pick<TaskRecord, "task_id" | "title" | "state" | "owner_id" | "created_at"> & Partial<TaskRecord>): TaskRecord {
  return { run_id: "run", parent_task_id: null, description: "", required: true, dependencies: [], retries: 0, max_retries: 0, updated_at: partial.created_at, ...partial };
}

test("an approval-only plan question does not ask for another planning round", () => {
  const question = 'Does this plan look good? Reply **"approved"** and I\'ll kick off the build immediately, or let me know if anything needs changing.';
  assert.equal(isPlanApprovalPrompt(question), true);
});

test("only an explicitly linked completed replacement can close cancelled required work", () => {
  const cancelled = task({ task_id: "old", title: "Build Meeting Room Booking Web Application", state: "cancelled", owner_id: "builder", created_at: "2026-11-24T16:42:50.000Z" });
  const replacement = task({ task_id: "new", title: "Write booking.py CLI script", state: "completed", owner_id: "builder", created_at: "2026-11-24T16:43:00.000Z" });
  const dropped = task({ task_id: "drop", title: "Extra review", state: "cancelled", owner_id: "reviewer", created_at: "2026-11-24T16:43:10.000Z" });
  const queued = task({ task_id: "wait", title: "Review", state: "queued", owner_id: "reviewer", created_at: "2026-11-24T16:43:20.000Z" });
  assert.deepEqual(blockingRequiredTasks([cancelled, replacement]).map(item => item.task_id), ['old']);
  assert.deepEqual(blockingRequiredTasks([cancelled, {...replacement,replaces_task_id:'old'}]).map(item=>item.task_id), []);
  assert.deepEqual(blockingRequiredTasks([cancelled, {...replacement,replaces_task_id:'old',state:'queued'}]).map(item=>item.task_id), ['old','new']);
  assert.deepEqual(blockingRequiredTasks([replacement, dropped]).map(item => item.task_id), ["drop"]);
  assert.deepEqual(blockingRequiredTasks([queued, replacement]).map(item => item.task_id), ["wait"]);
});

test("a planning message that asks the human is not treated as a missing task graph", () => {
  const questions = "@human - How many meeting rooms do you have?\nWhat time resolution do you need?";
  const waiting = "I've asked the user for clarification. Let me wait for their response before building out the task graph.";
  assert.equal(humanQuestion(waiting), waiting);
  assert.equal(planningClarification([questions, waiting]), questions);
});

test("a numbered requirements question still needs a planning answer", () => {
  const question = "1. Web app or CLI?\n2. How many rooms?\nReply approved after answering.";
  assert.equal(isPlanApprovalPrompt(question), false);
});
