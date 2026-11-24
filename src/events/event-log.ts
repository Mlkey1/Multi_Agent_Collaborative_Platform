import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import type { EventEnvelope, EventType } from "../domain/contracts.js";

export class EventLog {
  private writeChain: Promise<void> = Promise.resolve();

  public constructor(private readonly runsRoot: string) {}

  private pathFor(runId: string): string {
    return join(this.runsRoot, runId, "events.jsonl");
  }

  public async append<TPayload extends Record<string, unknown>>(
    input: Omit<EventEnvelope<TPayload>, "event_id" | "occurred_at" | "schema_version"> &
      Partial<Pick<EventEnvelope<TPayload>, "occurred_at">>,
  ): Promise<EventEnvelope<TPayload>> {
    const event: EventEnvelope<TPayload> = {
      ...input,
      event_id: randomUUID(),
      occurred_at: input.occurred_at ?? new Date().toISOString(),
      schema_version: 1,
    };
    const path = this.pathFor(event.run_id);
    const write = this.writeChain.then(async () => {
      await mkdir(dirname(path), { recursive: true });
      await appendFile(path, `${JSON.stringify(event)}\n`, "utf8");
    });
    this.writeChain = write.then(() => undefined, () => undefined);
    await write;
    return event;
  }

  public async read(runId: string): Promise<EventEnvelope[]> {
    try {
      const contents = await readFile(this.pathFor(runId), "utf8");
      return contents
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line) as EventEnvelope);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") return [];
      throw error;
    }
  }

  public static isTerminal(eventType: EventType): boolean {
    return eventType === "run_completed" || eventType === "run_failed" || eventType === "run_cancelled";
  }
}
