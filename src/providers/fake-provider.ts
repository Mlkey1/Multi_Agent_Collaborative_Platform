import type { LlmProvider, LlmRequest, LlmResponse } from "./provider.js";

/** Deterministic provider for local contract and runtime tests; it makes no network call. */
export class DeterministicFakeProvider implements LlmProvider {
  public readonly name = "fake" as const;

  public async complete(request: LlmRequest): Promise<LlmResponse> {
    const last = [...request.messages].reverse().find((message) => message.role === "user")?.content ?? "";
    const system = request.messages.find((message) => message.role === "system")?.content ?? "";
    const taskMessage = request.messages.find(m=>m.role==='user' && m.content.includes('实际任务图：'))?.content ?? '';
    const taskId = taskMessage.match(/当前任务 ID：([^\n]+)/)?.[1];
    const graph = taskMessage.match(/实际任务图：([^\n]+)/)?.[1];
    if (graph && taskId && JSON.parse(graph).find((t:{task_id:string;kind?:string})=>t.task_id===taskId)?.kind==='review' && request.tools?.some(t=>(t as {function?:{name?:string}}).function?.name==='task_review')) {
      const called=(name:string)=>request.messages.some(m=>m.tool_calls?.some(t=>t.function.name===name));
      const tool=(name:string,input:unknown):LlmResponse=>({provider:'fake',model:request.model,content:'Offline review fixture; not a real quality claim.',finish_reason:'tool_call',tool_calls:[{id:'fake-review-'+name,type:'function',function:{name,arguments:JSON.stringify(input)}}]});
      if (!called('task_list')) return tool('task_list',{});
      if (!called('task_review')) {
        const artifacts=request.messages.filter(m=>m.role==='tool').flatMap(m=>{try{return JSON.parse(m.content).output?.artifacts ?? []}catch{return []}});
        return tool('task_review',{decision:'passed',reason:'Fixture review of actual saved text; not evidence of real-world quality.',evidence_ids:artifacts.slice(-1).map((a:{artifact_id:string})=>a.artifact_id),correction_task_ids:[],correction_instructions:[]});
      }
    }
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
