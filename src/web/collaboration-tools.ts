import type { PhaseTwoRuntime } from '../collaboration/phase-two-runtime.js';
import { recordTaskReview } from './task-review.js';
import { loadTraces, VERIFICATION_TOOLS } from './execution-evidence.js';
import type { TaskRecord } from '../domain/contracts.js';
import { objectSchema, pathField, stringField, validateInput } from '../tools/schemas.js';
import type { ToolCallResult } from '../tools/tool-service.js';

const schemas = {
  task_list: objectSchema({}),
  task_delegate: objectSchema({ title: pathField, description: stringField, owner_id: pathField, dependencies: { type: 'array', items: { type: 'string' } }, acceptance_criteria: stringField, required_files: {type:'array',items:{type:'string'}}, required_tools: {type:'array',items:{type:'string'}}, replaces_task_id:pathField }, ['title', 'description', 'owner_id', 'acceptance_criteria']),
  task_review: objectSchema({decision:pathField,reason:stringField,evidence_ids:{type:'array',items:{type:'string'}},correction_task_ids:{type:'array',items:{type:'string'}},correction_instructions:{type:'array',items:{type:'string'}}}),
  task_reassign: objectSchema({ task_id: pathField, owner_id: pathField, reason: pathField }),
  task_cancel: objectSchema({ task_id: pathField, reason: pathField }),
  team_message: objectSchema({ recipient_id: pathField, content: stringField }, ['content']),
  artifact_publish: objectSchema({ path: pathField }),
  artifact_read: objectSchema({ artifact_id: pathField }),
  team_file_read: objectSchema({ agent_id: pathField, path: pathField }, ['agent_id', 'path']),
};
const descriptions: Record<keyof typeof schemas, string> = {
  task_list: 'List the actual task graph, team roster, and published artifact IDs. Use member agent_id values when delegating. Source files under a member work/ directory can be read with team_file_read. Other private files stay hidden.',
  task_delegate: 'Create an executable subtask for another specialist (or yourself), with concrete acceptance criteria. Declare required_files and required_tools (code_write, code_test, code_execute) for operations this task must actually perform. Analysis-only tasks may leave these arrays empty. To replace cancelled required work, set replaces_task_id; original requirements are preserved. It depends on the current task and any supplied existing task IDs. Returns its actual task_id. Delegating does not mean the child work has finished. Use this to decompose the goal, request research, negotiate roles or ask for corrections.',
  task_review: 'Only the running review owner may record a verdict: passed, changes_required, or unverified. Cite actual artifact/event/tool IDs from task_list. For changes_required provide completed execution task IDs and matching concrete correction instructions; this tool creates real correction tasks automatically. Passed requires evidence. A review is not human acceptance. Use empty correction arrays for passed/unverified.',
  task_reassign: 'Reassign a queued task you own, or any queued task if you are coordinator. Explain the negotiated reason. Running/completed tasks cannot be reassigned.',
  task_cancel: 'Cancel a queued task you own, or any queued task if coordinator. A cancelled required task blocks acceptance until an explicitly linked required replacement completes. An unrelated later task cannot waive it. Create the replacement when correcting the plan; do not cancel required work just to drop it.',
  team_message: 'Send a real message to a teammate, or omit recipient_id to send to the group. Questions needing follow-up work must also be delegated as tasks; a message alone does not execute work.',
  artifact_publish: 'Share an actual .md or .txt file from your private workspace with this team. Returns artifact_id. Source code does not need a .txt copy; teammates read it with team_file_read.',
  artifact_read: 'Read a published team artifact by its actual artifact_id. Use team_file_read for a teammate source file under work/.',
  team_file_read: 'Read a UTF-8 source file from a teammate work/ directory. Pass agent_id (builder, researcher, reviewer, or coordinator) and path such as booking.py or meeting_room_booking/app.py. The work/ prefix is optional. This cannot read input, output, temp, or files outside work/.',
};
export const COLLABORATION_TOOLS = Object.keys(schemas);
export const collaborationDefinitions = COLLABORATION_TOOLS.map(name => ({ type: 'function', function: { name, description: descriptions[name as keyof typeof schemas], parameters: schemas[name as keyof typeof schemas] } }));

export async function callCollaboration(c: PhaseTwoRuntime, current: TaskRecord, name: string, input: Record<string, unknown>): Promise<ToolCallResult> {
  try {
    if (c.status().scenario_id === 'web-direct') throw new Error('Collaboration tools require a team run');
    validateInput(schemas[name as keyof typeof schemas], input);
    const actor = current.owner_id!;
    const roles = c.status().roles;
    const assertMember = (id: string) => { if (!roles.some(r => r.agent_id === id)) throw new Error('Unknown team member'); };
    assertMember(actor);
    if (name === 'task_list') return { status: 'ok', output: { tasks: await c.tasks.list(), members: roles.map(({ agent_id, role, capabilities }) => ({ agent_id, role, capabilities })), artifacts: (await c.generateReport()).artifacts, tool_evidence:(await loadTraces(c.rootDirectory,c.status().run_id)).slice(-80).map(t=>({id:t.id,task_id:t.task_id,agent_id:t.agent_id,name:t.name,status:t.status,exit_code:(t.output as {exitCode?:number})?.exitCode})) } };
    if (name === 'task_review') return {status:'ok',output:await recordTaskReview(c.rootDirectory,c,current,input)};
    if (name === 'task_delegate') {
      const tasks = await c.tasks.list();
      if (tasks.length >= 64) throw new Error('Run task limit (64) reached; consolidate existing work');
      const owner = String(input.owner_id); assertMember(owner);
      if (!String(input.description).trim() || !String(input.acceptance_criteria).trim()) throw new Error('Description and acceptance criteria must not be empty');
      const files = (input.required_files as string[] | undefined) ?? [];
      const tools = (input.required_tools as string[] | undefined) ?? [];
      if (files.length>16 || tools.some(t=>!VERIFICATION_TOOLS.includes(t as typeof VERIFICATION_TOOLS[number]))) throw new Error('Invalid task verification contract');
      if (input.replaces_task_id) {
        const original = await c.tasks.get(String(input.replaces_task_id));
        if (actor!=='coordinator' && original.owner_id!==actor) throw new Error('Only the coordinator or original owner can replace cancelled work');
      }
      const dependencies = [...new Set([current.task_id, ...((input.dependencies as string[] | undefined) ?? [])])];
      const task = await c.delegate({ requester_id: actor, owner_id: owner, parent_task_id: current.task_id, title: String(input.title), description: String(input.description), dependencies, acceptance_criteria: String(input.acceptance_criteria), verification:{required_files:files,required_tools:tools}, replaces_task_id:input.replaces_task_id as string | undefined, kind: 'execution' });
      return { status: 'ok', output: task };
    }
    if (name === 'task_reassign' || name === 'task_cancel') {
      const task = await c.tasks.get(String(input.task_id));
      if (task.state !== 'queued' || (actor !== 'coordinator' && task.owner_id !== actor)) throw new Error('Only the owner or coordinator may modify a queued task');
      if (!String(input.reason).trim()) throw new Error('Reason is required');
      if (name === 'task_cancel') return { status: 'ok', output: await c.tasks.transition(task.task_id, 'cancelled', actor, String(input.reason)) };
      const owner = String(input.owner_id); assertMember(owner);
      await c.sendMessage({ message_type: 'group_message', sender_id: actor, group_id: c.status().team_id, task_id: task.task_id, content: `Reassigned to ${owner}: ${input.reason}` });
      return { status: 'ok', output: await c.tasks.assign(task.task_id, owner, actor) };
    }
    if (name === 'team_file_read') {
      const owner = String(input.agent_id);
      assertMember(owner);
      return { status: 'ok', output: await c.readMemberWorkFile(owner, String(input.path)) };
    }
    if (name === 'team_message') {
      const recipient = input.recipient_id as string | undefined;
      if (recipient) assertMember(recipient);
      return { status: 'ok', output: await c.sendMessage({ message_type: recipient ? 'direct_message' : 'group_message', sender_id: actor, ...(recipient ? { recipient_id: recipient } : { group_id: c.status().team_id }), task_id: current.task_id, content: String(input.content) }) };
    }
    return await c.openTools({ enabledTools: ['artifact_publish', 'artifact_read'] }).call({ agentId: actor, taskId: current.task_id, toolName: name as 'artifact_publish' | 'artifact_read', input: name === 'artifact_publish' ? { ...input, shared_with: roles.map(r => r.agent_id) } : input });
  } catch (error) { return { status: 'failed', error: error instanceof Error ? error.message : String(error) }; }
}
