import { readdir, readFile, lstat } from 'node:fs/promises';
import { basename } from 'node:path';
import { TextDecoder } from 'node:util';
import { WorkspaceManager } from '../isolation/workspace-manager.js';

export async function generatedFiles(root: string, run: string, agents: string[]) {
  const manager = new WorkspaceManager(root, run);
  const files: { agent: string; path: string; size: number }[] = [];
  for (const agent of agents) {
    const visit = async (directory: string): Promise<void> => {
      const path = directory ? await manager.resolve(agent, directory) : await manager.ensure(agent);
      let entries;
      try { entries = await readdir(path, { withFileTypes: true }); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; throw error; }
      for (const entry of entries) {
        if (entry.name.startsWith('.') || ['input', 'temp', 'node_modules', '__pycache__'].includes(entry.name)) continue;
        const relative = directory ? `${directory}/${entry.name}` : entry.name;
        if (entry.isDirectory()) await visit(relative);
        else if (entry.isFile()) {
          const info = await lstat(await manager.resolve(agent, relative));
          if (info.size <= 1048576) {
            try { await generatedFile(root, run, agent, relative); files.push({ agent, path: relative, size: info.size }); }
            catch { /* Binary files cannot be exported as text. */ }
          }
        }
      }
    };
    await visit('');
  }
  return files;
}

export async function generatedFile(root: string, run: string, agent: string, path: string) {
  if (path.split(/[\\/]/).some(part => part.startsWith('.') || ['input', 'temp', 'node_modules', '__pycache__'].includes(part))) throw new Error('只能下载生成的文件');
  const resolved = await new WorkspaceManager(root, run).resolve(agent, path);
  const info = await lstat(resolved);
  if (!info.isFile() || info.size > 1048576) throw new Error('文件不是文本文件或超过 1 MiB');
  const content = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(resolved));
  if (content.includes('\0')) throw new Error('二进制文件无法导出为文本');
  const name = basename(path);
  return { content, filename: /\.(md|txt)$/i.test(name) ? name : `${name}.txt` };
}
