import type { RoleDefinition } from "../domain/contracts.js";
import { objectSchema, pathField, stringField, type InputSchema } from "./schemas.js";

export type ToolName =
  | "web_search" | "web_fetch" | "file_read" | "file_write" | "file_update" | "file_delete"
  | "file_append" | "code_append" | "code_write" | "code_test" | "code_execute" | "git_init" | "git_add" | "git_status" | "git_diff"
  | "git_commit" | "git_push" | "artifact_publish" | "artifact_read" | "human_ask" | "human_approve";

export interface ToolDefinition {
  name: ToolName;
  requiredCapabilities: string[];
  requiresApproval: boolean;
  timeoutMs: number;
  outputLimitBytes: number;
  network: boolean;
  inputSchema: InputSchema;
  outputSchema: Record<string, unknown>;
}

type BaseToolDefinition = Omit<ToolDefinition, "inputSchema" | "outputSchema">;

const BASE_TOOL_DEFINITIONS: BaseToolDefinition[] = [
  ...(["file_append", "code_append"] as const).map(name=>({name,requiredCapabilities:[name==='code_append'?'code':'file'],requiresApproval:false,timeoutMs:5000,outputLimitBytes:1024,network:false})),
  { name: "web_search", requiredCapabilities: ["research"], requiresApproval: false, timeoutMs: 30_000, outputLimitBytes: 256_000, network: true },
  { name: "web_fetch", requiredCapabilities: ["research"], requiresApproval: false, timeoutMs: 30000, outputLimitBytes: 128000, network: true },
  { name: "file_read", requiredCapabilities: ["file"], requiresApproval: false, timeoutMs: 5_000, outputLimitBytes: 1_048_576, network: false },
  { name: "file_write", requiredCapabilities: ["file"], requiresApproval: false, timeoutMs: 5_000, outputLimitBytes: 1_024, network: false },
  { name: "file_update", requiredCapabilities: ["file"], requiresApproval: false, timeoutMs: 5_000, outputLimitBytes: 1_024, network: false },
  { name: "file_delete", requiredCapabilities: ["file"], requiresApproval: true, timeoutMs: 5_000, outputLimitBytes: 1_024, network: false },
  { name: "code_write", requiredCapabilities: ["code"], requiresApproval: false, timeoutMs: 5_000, outputLimitBytes: 1_024, network: false },
  { name: "code_test", requiredCapabilities: ["code"], requiresApproval: false, timeoutMs: 120_000, outputLimitBytes: 1_048_576, network: false },
  { name: "code_execute", requiredCapabilities: ["code"], requiresApproval: false, timeoutMs: 120_000, outputLimitBytes: 1_048_576, network: false },
  { name: "git_init", requiredCapabilities: ["git"], requiresApproval: false, timeoutMs: 30000, outputLimitBytes: 4096, network: false },
  { name: "git_add", requiredCapabilities: ["git"], requiresApproval: false, timeoutMs: 30000, outputLimitBytes: 4096, network: false },
  { name: "git_status", requiredCapabilities: ["git"], requiresApproval: false, timeoutMs: 30_000, outputLimitBytes: 256_000, network: false },
  { name: "git_diff", requiredCapabilities: ["git"], requiresApproval: false, timeoutMs: 30_000, outputLimitBytes: 1_048_576, network: false },
  { name: "git_commit", requiredCapabilities: ["git"], requiresApproval: true, timeoutMs: 30_000, outputLimitBytes: 256_000, network: false },
  { name: "git_push", requiredCapabilities: ["git"], requiresApproval: true, timeoutMs: 30_000, outputLimitBytes: 256_000, network: true },
  { name: "artifact_publish", requiredCapabilities: ["artifacts"], requiresApproval: false, timeoutMs: 10_000, outputLimitBytes: 4_096, network: false },
  { name: "artifact_read", requiredCapabilities: ["artifacts"], requiresApproval: false, timeoutMs: 10_000, outputLimitBytes: 1_048_576, network: false },
  { name: "human_ask", requiredCapabilities: ["delegation"], requiresApproval: false, timeoutMs: 5_000, outputLimitBytes: 16_384, network: false },
  { name: "human_approve", requiredCapabilities: ["delegation"], requiresApproval: false, timeoutMs: 5_000, outputLimitBytes: 16_384, network: false },
];

const executionSchema = objectSchema({ command: {...pathField,description:'只填可执行程序名，例如 python3、node、sh；不能包含空格或参数。参数放 args 数组。'}, args: { description:'参数逐项填写，例如 ["--version"] 或 ["-c","print(1)"]。', type: "array", items: { type: "string" } }, cwd: pathField, timeout_ms: { type: "integer", minimum: 1, maximum: 120000 }, max_output_bytes: { type: "integer", minimum: 1, maximum: 1048576 } }, ["command"]);
const INPUT_SCHEMAS: Record<ToolName, InputSchema> = {
  web_search: objectSchema({ query: pathField }),
  web_fetch: objectSchema({ url: {type:"string",maxLength:2048} }),
  file_append: objectSchema({path:pathField,content:{...stringField,maxLength:1048576,description:"Append UTF-8 text; resulting file must fit within 1 MiB. Backend handles chunked persistence. Use the last returned byte count as expected_bytes."},expected_bytes:{type:"integer",minimum:0,maximum:1048576}}),
  code_append: objectSchema({path:pathField,content:{...stringField,maxLength:1048576},expected_bytes:{type:"integer",minimum:0,maximum:1048576}}),
  file_read: objectSchema({ path: pathField }),
  file_write: objectSchema({ path: pathField, content: stringField }),
  file_update: objectSchema({ path: pathField, content: stringField }),
  file_delete: objectSchema({ path: pathField }),
  code_write: objectSchema({ path: pathField, content: stringField }),
  code_test: executionSchema, code_execute: executionSchema,
  git_init: objectSchema({}), git_add: objectSchema({ paths:{type:"array",items:{type:"string"}} }),
  git_status: objectSchema({}), git_diff: objectSchema({}),
  git_commit: objectSchema({ message: pathField }),
  git_push: objectSchema({
    remote: { ...pathField, description: "远程名，例如 origin。" },
    branch: { ...pathField, description: "远程分支名。当前提交会推到这个分支；仓库里还没有该分支时会新建，例如 ui-push-test。" },
    repository: { type: "string", maxLength: 300, description: "https://github.com/所有者/仓库.git。不要在地址中写令牌，令牌由服务环境提供。" },
  }, ["remote", "branch", "repository"]),
  artifact_publish: objectSchema({ path: pathField, shared_with: { type: "array", items: { type: "string" } } }, ["path"]),
  artifact_read: objectSchema({ artifact_id: pathField }),
  human_ask: objectSchema({ question: stringField }),
  human_approve: objectSchema({ approval_id: pathField }),
};

export const DEFAULT_TOOL_DEFINITIONS: ToolDefinition[] = BASE_TOOL_DEFINITIONS.map((definition) => ({
  ...definition,
  inputSchema: INPUT_SCHEMAS[definition.name],
  outputSchema: { type: "object", required: ["status"], properties: { status: { enum: ["ok", "failed", "denied", "approval_required"] }, output: {}, error: { type: "string" }, approvalId: { type: "string" } } },
}));

export class ToolRegistry {
  private readonly definitions = new Map<ToolName, ToolDefinition>();
  private readonly roles = new Map<string, RoleDefinition>();

  public constructor(roles: RoleDefinition[], definitions: ToolDefinition[] = DEFAULT_TOOL_DEFINITIONS) {
    for (const role of roles) this.roles.set(role.agent_id, role);
    for (const definition of definitions) this.definitions.set(definition.name, definition);
  }

  public get(name: ToolName): ToolDefinition {
    const definition = this.definitions.get(name);
    if (!definition) throw new Error(`unknown tool: ${name}`);
    return definition;
  }

  public authorize(agentId: string, name: ToolName): ToolDefinition {
    const role = this.roles.get(agentId);
    if (!role) throw new Error(`unknown tool actor: ${agentId}`);
    const definition = this.get(name);
    if (!definition.requiredCapabilities.every((capability) => role.capabilities.includes(capability))) {
      throw new Error(`tool denied for ${agentId}: ${name}`);
    }
    return definition;
  }

  public listFor(agentId: string): ToolDefinition[] {
    return [...this.definitions.values()].filter((definition) => {
      try { this.authorize(agentId, definition.name); return true; } catch { return false; }
    });
  }
}
