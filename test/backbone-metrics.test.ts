import assert from 'node:assert/strict';
import test from 'node:test';
import { assertBackbone } from '../src/providers/backbone-policy.js';
import { computeRunMetrics } from '../src/harness/metrics.js';
import type { EventEnvelope } from '../src/domain/contracts.js';

test('prohibited backbones cannot be selected by relabeling the provider',()=>{
  assert.throws(()=>assertBackbone('deepseek','https://api.openai.com/v1/chat/completions','deepseek-chat'),/prohibited/);
  assert.throws(()=>assertBackbone('hkgai','https://api.anthropic.com/v1/messages','hkgai'),/prohibited/);
  assert.throws(()=>assertBackbone('hkgai','https://gateway.example/v1/chat/completions','vendor/claude-sonnet-4'),/prohibited/);
  assert.throws(()=>assertBackbone('hkgai','https://gateway.example/v1/chat/completions','gpt-4o'),/prohibited/);
  assert.doesNotThrow(()=>assertBackbone('hkgai','https://gateway.example/v1/chat/completions','DeepSeek-R1'));
});

test('final output time excludes subsequent acceptance delay and remains available before acceptance',()=>{
  const event=(event_type:EventEnvelope['event_type'],seconds:number,payload:Record<string,unknown>={},task_id:string|null=null):EventEnvelope=>({event_id:`${event_type}-${seconds}`,event_type,occurred_at:new Date(Date.UTC(2026,10,22,0,0,seconds)).toISOString(),run_id:'run',team_id:'team',actor_id:'test',task_id,trace_id:'test',payload,schema_version:1});
  const events=[event('run_started',0),event('task_created',1,{task:{task_id:'task',title:'Task',required:true,state:'queued'}},'task'),event('task_assigned',2,{},'task'),event('task_state_changed',3,{to:'running'},'task'),event('task_state_changed',8,{to:'completed'},'task'),event('final_output_generated',10,{},'task')];
  const generated=computeRunMetrics(events);assert.equal(generated.execution_time_ms,8000);assert.equal(generated.acceptance_time_ms,null);assert.equal(generated.overall_success,false);
  const accepted=computeRunMetrics([...events,event('run_output_accepted',40),event('run_completed',40)]);
  assert.equal(accepted.execution_time_ms,8000);assert.equal(accepted.acceptance_time_ms,38000);assert.equal(accepted.overall_success,true);
});
