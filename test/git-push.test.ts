import assert from "node:assert/strict";
import test from "node:test";
import type { CodeExecutionRequest, CodeExecutionResult, CodeExecutionSandbox } from "../src/isolation/host-process-sandbox.js";
import { GitTools, githubHttpsRepository, githubPushEnvironment } from "../src/tools/git-tools.js";

class RecordingSandbox implements CodeExecutionSandbox {
  public readonly calls: CodeExecutionRequest[] = [];
  public constructor(private readonly remoteUrl = "") {}
  public async execute(request: CodeExecutionRequest): Promise<CodeExecutionResult> {
    this.calls.push(request);
    const readingRemote = request.args?.includes("get-url");
    const known = readingRemote && this.remoteUrl;
    return {
      status: known || !readingRemote ? "completed" : "failed",
      exitCode: known || !readingRemote ? 0 : 2,
      stdout: known ? `${this.remoteUrl}\n` : "",
      stderr: known || !readingRemote ? "" : "No such remote",
      durationMs: 1,
      isolation: "docker",
    };
  }
}

const token = "ghp_testtokenvalue";

test("push sets the approved GitHub remote and sends the token only in push environment", async () => {
  const sandbox = new RecordingSandbox();
  const git = new GitTools(sandbox, { GITHUB_TOKEN: token });
  await git.run("builder", "push", { remote: "origin", branch: "main", repository: "https://github.com/hkust/demo" });
  assert.equal(sandbox.calls.length, 3);
  assert.equal(sandbox.calls[0].args?.includes("get-url"), true);
  assert.deepEqual(sandbox.calls[1].args?.slice(-3), ["add", "origin", "https://github.com/hkust/demo.git"]);
  assert.equal(sandbox.calls[1].network, undefined);
  const push = sandbox.calls[2];
  assert.deepEqual(push.args?.slice(-4), ["push", "--", "origin", "HEAD:refs/heads/main"]);
  assert.equal(push.network, true);
  assert.equal(push.env?.GIT_CONFIG_VALUE_0, githubPushEnvironment(token).GIT_CONFIG_VALUE_0);
  assert.equal(JSON.stringify(push.args).includes(token), false);
});

test("push does not rewrite a remote that already matches", async () => {
  const sandbox = new RecordingSandbox("https://github.com/hkust/demo.git");
  const git = new GitTools(sandbox, { GITHUB_TOKEN: token });
  await git.run("builder", "push", { remote: "origin", branch: "main", repository: "https://github.com/hkust/demo.git" });
  assert.equal(sandbox.calls.length, 2);
  assert.equal(sandbox.calls[0].args?.includes("get-url"), true);
  assert.equal(sandbox.calls[1].args?.includes("push"), true);
});

test("push rejects a repository URL that contains credentials", async () => {
  const sandbox = new RecordingSandbox();
  const git = new GitTools(sandbox, { GITHUB_TOKEN: token });
  await assert.rejects(() => git.run("builder", "push", { remote: "origin", branch: "main", repository: "https://user:secret@github.com/hkust/demo.git" }));
  assert.equal(sandbox.calls.length, 0);
});

test("push output never includes the token", async () => {
  const sandbox = new RecordingSandbox("https://github.com/hkust/demo.git");
  sandbox.execute = async (request) => {
    sandbox.calls.push(request);
    return {
      status: "completed",
      exitCode: 0,
      stdout: request.args?.includes("get-url") ? "https://github.com/hkust/demo.git\n" : `pushed ${token}`,
      stderr: Buffer.from(`x-access-token:${token}`, "utf8").toString("base64"),
      durationMs: 1,
      isolation: "docker",
    };
  };
  const git = new GitTools(sandbox, { GITHUB_TOKEN: token });
  const result = await git.run("builder", "push", { remote: "origin", branch: "main", repository: "https://github.com/hkust/demo.git" }) as CodeExecutionResult;
  assert.equal(JSON.stringify(result).includes(token), false);
  assert.equal(result.stdout.includes("[redacted]"), true);
});

test("github repository must be an https github address", () => {
  assert.equal(githubHttpsRepository("https://github.com/octo/repo.git"), "https://github.com/octo/repo.git");
  assert.throws(() => githubHttpsRepository("git@github.com:octo/repo.git"));
});
