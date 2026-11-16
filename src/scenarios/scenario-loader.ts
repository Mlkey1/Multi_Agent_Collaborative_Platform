import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { RoleDefinition } from "../domain/contracts.js";

export interface ScenarioTask {
  id: string;
  title: string;
  prompt: string;
  sourceFile: string;
}

export interface ScenarioDefinition {
  id: string;
  name: string;
  sourceDir: string;
  roles: RoleDefinition[];
  tasks: [ScenarioTask, ScenarioTask];
}

function capabilities(role: string, prompt: string): string[] {
  const text = `${role} ${prompt}`.toLowerCase();
  const result = new Set<string>(["file", "artifacts"]);
  if (/lead|manager|chief|coordinate|responsib/.test(text)) result.add("planning").add("delegation");
  if (/develop|software|test|qa|engineer|build|release/.test(text)) result.add("code");
  if (/research|report|fact|investigat|market|analyst/.test(text)) result.add("research");
  if (/review|edit|quality|risk|manager|check/.test(text)) result.add("review");
  if (result.has("research")) result.add("web");
  return [...result];
}

function codeBlock(text: string): string {
  const match = text.match(/```(?:text)?\s*\r?\n([\s\S]*?)\r?\n```/i);
  return match?.[1]?.trim() ?? "";
}

function parseRoles(markdown: string): RoleDefinition[] {
  if (!/\|\s*Agent ID\s*\|\s*Role\s*\|/i.test(markdown)) throw new Error("scenario role initialization is missing its Agent ID/Role table");
  const rows = [...markdown.matchAll(/^\|\s*`?([\w-]+)`?\s*\|\s*([^|]+?)\s*\|\s*$/gm)].filter((row) => !/^[-:]+$/.test(row[1]));
  if (rows.length === 0) throw new Error("scenario role table has no agents");
  return rows.map((row) => {
    const agentId = row[1];
    const role = row[2].trim();
    const marker = `(${agentId})`;
    const start = markdown.indexOf(marker);
    const prompt = start >= 0 ? codeBlock(markdown.slice(start)) : "";
    const normalizedPrompt = prompt || `${role} responsibilities for this scenario.`;
    return { agent_id: agentId, role, prompt: normalizedPrompt, capabilities: capabilities(role, normalizedPrompt) };
  });
}

function parseTask(markdown: string, file: string, fallbackId: string): ScenarioTask {
  const heading = markdown.match(/^#\s+[^:]+:\s*(.+)$/m)?.[1]?.trim() ?? fallbackId;
  const prompt = codeBlock(markdown);
  if (!prompt) throw new Error(`task file has no text code block: ${file}`);
  return { id: fallbackId, title: heading, prompt, sourceFile: file };
}

export async function loadScenarioDirectory(directory: string): Promise<ScenarioDefinition> {
  const files = await readdir(directory);
  const roleFile = files.find((file) => /^01_role_initialization\.md$/i.test(file));
  const task1File = files.find((file) => /^02_task_1\.md$/i.test(file));
  const task2File = files.find((file) => /^03_task_2\.md$/i.test(file));
  if (!roleFile || !task1File || !task2File) throw new Error(`scenario directory must contain 01_role_initialization.md, 02_task_1.md, and 03_task_2.md: ${directory}`);
  const roleText = await readFile(join(directory, roleFile), "utf8");
  const task1Path = join(directory, task1File);
  const task2Path = join(directory, task2File);
  const [task1Text, task2Text] = await Promise.all([readFile(task1Path, "utf8"), readFile(task2Path, "utf8")]);
  const scenarioHeading = roleText.match(/^#\s+Scenario\s+[^:]+:\s*(.+)$/m)?.[1]?.trim() ?? directory.split(/[\\/]/).pop() ?? "scenario";
  const id = (directory.split(/[\\/]/).pop() ?? "scenario").replace(/\s*2$/, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
  return { id, name: scenarioHeading, sourceDir: directory, roles: parseRoles(roleText), tasks: [parseTask(task1Text, task1Path, "task-1"), parseTask(task2Text, task2Path, "task-2")] };
}

export async function loadScenarioSet(root: string): Promise<ScenarioDefinition[]> {
  const entries = await readdir(root, { withFileTypes: true });
  const scenarios = [] as ScenarioDefinition[];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || entry.name === "__MACOSX") continue;
    scenarios.push(await loadScenarioDirectory(join(root, entry.name)));
  }
  if (scenarios.length === 0) throw new Error(`no scenario directories found under ${root}`);
  const ids = new Set<string>();
  for (const scenario of scenarios) {
    if (ids.has(scenario.id)) throw new Error(`duplicate scenario id: ${scenario.id}`);
    ids.add(scenario.id);
    if (scenario.roles.length !== 4) throw new Error(`scenario ${scenario.id} must define exactly four roles`);
  }
  return scenarios;
}
