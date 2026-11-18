import { writeFile, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

/** Readers see either the previous or next complete JSON snapshot. */
export async function writeTextSnapshot(path: string, content: string): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content, { encoding:'utf8', flag:'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, {force:true});
  }
}

export async function writeJsonSnapshot(path:string,value:unknown):Promise<void> {await writeTextSnapshot(path,`${JSON.stringify(value,null,2)}\n`);}
