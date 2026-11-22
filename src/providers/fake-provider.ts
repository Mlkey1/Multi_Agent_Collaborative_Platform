import type { LlmProvider, LlmRequest, LlmResponse } from "./provider.js";

/** Deterministic provider for local contract and runtime tests; it makes no network call. */
export class DeterministicFakeProvider implements LlmProvider {
  public readonly name = "fake" as const;

  public async complete(request: LlmRequest): Promise<LlmResponse> {
    const last = [...request.messages].reverse().find((message) => message.role === "user")?.content ?? "";
    const system = request.messages.find((message) => message.role === "system")?.content ?? "";
    let content = "FAKE_PROVIDER_RESPONSE: " + last.trim();
    if(request.messages.some(m=>m.role==='user'&&m.content.includes('当前任务：[AUTONOMOUS_PLAN]')) && request.tools?.some(t=>(t as {function?:{name?:string}}).function?.name==='task_delegate') && !request.messages.some(m=>m.role==='tool')) {
      return {provider:'fake',model:request.model,content:'Infrastructure fixture only: creating sample delegated tasks.',finish_reason:'tool_call',tool_calls:['researcher','builder'].map((owner,index)=>({id:`fake-delegate-${index}`,type:'function' as const,function:{name:'task_delegate',arguments:JSON.stringify({title:`Fake ${owner} task`,description:'Produce a text report for the fixture objective.',owner_id:owner,acceptance_criteria:'Text evidence is available; this fixture does not establish real task quality.'})}}))};
    }

    if(request.messages.some(m=>m.role==='user'&&m.content.includes('当前任务：'))) content='FAKE_PROVIDER_RESPONSE: Infrastructure fixture output only; no real-world completion is established.';
    // Mock the two structured memory contracts, without claiming real model review.
    if (system.includes("[MEMORY_DISTILL_V1]")) {
      const evidence = JSON.parse(last) as { outcome: string; task_summary: string; source_event_id: string };
      content = JSON.stringify({
        strategy: evidence.outcome === "failed"
          ? "Inspect the recorded failure before retrying; do not assume an artifact was completed."
          : "Check recorded tool results and preserve evidence; a completed subtask still needs task-quality validation.",
        applicable_when: evidence.task_summary.slice(0, 400),
        confidence: 0.5,
        evidence_event_ids: [evidence.source_event_id],
      });
    } else if (system.includes("[MEMORY_REVIEW_V1]")) {
      const input = JSON.parse(last) as { evidence: { source_event_id: string } };
      content = JSON.stringify({ decision: "approved", reason: "Mock review of the supplied audit evidence.", evidence_event_ids: [input.evidence.source_event_id] });
    }
    return {
      provider: "fake",
      model: request.model,
      content,
      finish_reason: "stop",
      usage: {
        input_tokens: request.messages.reduce((sum, message) => sum + message.content.length, 0),
        output_tokens: content.length,
        total_tokens: request.messages.reduce((sum, message) => sum + message.content.length, 0) + content.length,
      },
    };
  }
}
