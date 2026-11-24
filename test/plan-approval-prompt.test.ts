import assert from "node:assert/strict";
import test from "node:test";
import { isPlanApprovalPrompt } from "../src/web/team-workflow.js";

test("an approval-only plan question does not ask for another planning round", () => {
  const question = 'Does this plan look good? Reply **"approved"** and I\'ll kick off the build immediately, or let me know if anything needs changing.';
  assert.equal(isPlanApprovalPrompt(question), true);
});

test("a numbered requirements question still needs a planning answer", () => {
  const question = "1. Web app or CLI?\n2. How many rooms?\nReply approved after answering.";
  assert.equal(isPlanApprovalPrompt(question), false);
});
