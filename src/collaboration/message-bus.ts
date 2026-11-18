import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import type { MessageEnvelope, MessageType } from "../domain/contracts.js";
import { EventLog } from "../events/event-log.js";

export interface SendMessageInput {
  message_type: MessageType;
  sender_id: string;
  recipient_id?: string | null;
  group_id?: string | null;
  task_id?: string | null;
  content: string;
  metadata?: Record<string, unknown>;
}

/** Append-only direct/group message storage with an event-log audit record. */
export class MessageBus {
  private readonly path: string;

  public constructor(
    private readonly runsRoot: string,
    private readonly runId: string,
    private readonly teamId: string,
    private readonly eventLog: EventLog,
  ) {
    this.path = join(runsRoot, runId, "messages.jsonl");
  }

  public async send(input: SendMessageInput): Promise<MessageEnvelope> {
    const recipientId = input.recipient_id ?? null;
    const groupId = input.group_id ?? null;
    if ((recipientId === null) === (groupId === null)) {
      throw new Error("a message must target exactly one recipient or group");
    }
    if (!input.content.trim()) throw new Error("message content must not be empty");
    const message: MessageEnvelope = {
      message_id: randomUUID(),
      message_type: input.message_type,
      run_id: this.runId,
      team_id: this.teamId,
      sender_id: input.sender_id,
      recipient_id: recipientId,
      group_id: groupId,
      task_id: input.task_id ?? null,
      sent_at: new Date().toISOString(),
      content: input.content,
      metadata: input.metadata ?? {},
    };
    await mkdir(dirname(this.path), { recursive: true });
    await appendFile(this.path, `${JSON.stringify(message)}\n`, "utf8");
    await this.eventLog.append({
      event_type: "message_sent",
      run_id: this.runId,
      team_id: this.teamId,
      task_id: message.task_id,
      actor_id: message.sender_id,
      trace_id: message.message_id,
      payload: { message },
    });
    return message;
  }

  public async read(): Promise<MessageEnvelope[]> {
    try {
      const contents = await readFile(this.path, "utf8");
      return contents.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line) as MessageEnvelope);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  public async direct(agentId: string): Promise<MessageEnvelope[]> {
    return (await this.read()).filter((message) => message.recipient_id === agentId);
  }

  public async group(groupId: string): Promise<MessageEnvelope[]> {
    return (await this.read()).filter((message) => message.group_id === groupId);
  }
}
