import assert from 'node:assert/strict';
import test from 'node:test';
import { HttpChatProvider } from '../src/providers/http-provider.js';
import { ProviderResponseError, ProviderTransportError } from '../src/providers/response-diagnostics.js';
import { executionFailure } from '../src/web/execution-error.js';
import { completeText } from '../src/providers/text-completion.js';
import type { LlmRequest, LlmResponse } from '../src/providers/provider.js';

const request:LlmRequest={model:'test',messages:[{role:'user',content:'Write a report.'}],max_tokens:8192};
const answer=(content='Final answer'):Response=>new Response(JSON.stringify({choices:[{message:{content},finish_reason:'stop'}]}));
const reply=(content:string,finish_reason:LlmResponse['finish_reason']='stop'):LlmResponse=>({provider:'fake',model:'test',content,finish_reason});

function transport(sequence:Array<() => Response | Promise<Response>>) {
  const requests:LlmRequest[]=[];
  const provider=new HttpChatProvider({provider:'hkgai',endpoint:'https://model.example/chat/completions',apiKey:'test-key',defaultModel:'test',retryDelayMs:0,
    fetchImpl:async(_url,init)=>{requests.push(JSON.parse(String(init?.body)));const next=sequence.shift();assert.ok(next,'Unexpected unbounded retry');return next();},
  });
  return {provider,requests};
}

test('a tool-free reply keeps its text when the model also emits a tool call',async()=>{
  const {provider}=transport([()=>new Response(JSON.stringify({choices:[{message:{content:'Review complete. All checks passed.',tool_calls:[{id:'extra',type:'function',function:{name:'code_execute',arguments:'{}'}}]},finish_reason:'tool_calls'}]}))]);
  const response=await provider.complete(request);
  assert.equal(response.content,'Review complete. All checks passed.');
  assert.equal(response.tool_calls,undefined);
  assert.equal(response.finish_reason,'stop');
});

test('a tool-free reply with only a tool call is still rejected',async()=>{
  const {provider}=transport([()=>new Response(JSON.stringify({choices:[{message:{content:null,tool_calls:[{id:'extra',type:'function',function:{name:'code_execute',arguments:'{}'}}]},finish_reason:'tool_calls'}]}))]);
  await assert.rejects(()=>provider.complete(request),(error:unknown)=>error instanceof ProviderResponseError&&error.code==='tool_calls');
});

test('HTML HTTP 500 recovers without losing its status or treating it as a bad URL',async()=>{
  const {provider,requests}=transport([()=>new Response('<html>Gateway error</html>',{status:500}),()=>answer()]);
  const response=await provider.complete(request);
  assert.equal(response.content,'Final answer');assert.equal(response.recovery?.retries,1);assert.equal(requests.length,2);
});

test('authentication failure is not retried, including a non-JSON error body',async()=>{
  const {provider,requests}=transport([()=>new Response('<html>Denied secret remote body</html>',{status:401})]);
  await assert.rejects(()=>provider.complete(request),(error:unknown)=>{
    assert.ok(error instanceof ProviderTransportError);assert.equal(error.httpStatus,401);
    assert.doesNotMatch(String(error),/secret remote body|test-key/);return true;
  });assert.equal(requests.length,1);
});

test('bodyless HTTP errors keep their status, while a bodyless success may recover',async()=>{
  const denied=transport([()=>new Response(null,{status:403})]);
  await assert.rejects(()=>denied.provider.complete(request),(error:unknown)=>error instanceof ProviderTransportError&&error.httpStatus===403);
  assert.equal(denied.requests.length,1);
  const empty=transport([()=>new Response(null,{status:204}),()=>answer()]);
  assert.equal((await empty.provider.complete(request)).content,'Final answer');assert.equal(empty.requests.length,2);
});

test('persistent service failures stop after three attempts and retain HTTP status',async()=>{
  const {provider,requests}=transport(Array.from({length:3},()=>()=>new Response('gateway',{status:503})));
  await assert.rejects(()=>provider.complete(request),(error:unknown)=>{
    assert.match(executionFailure(error),/HTTP 503/);assert.doesNotMatch(executionFailure(error),/地址/);return true;
  });assert.equal(requests.length,3);
});

test('HTTP 200 with invalid JSON has a distinct, bounded error',async()=>{
  const {provider,requests}=transport(Array.from({length:3},()=>()=>new Response('<html>Portal</html>')));
  await assert.rejects(()=>provider.complete(request),(error:unknown)=>{
    assert.ok(error instanceof ProviderTransportError);assert.equal(error.code,'invalid_json');
    assert.match(executionFailure(error),/不一定是地址配置错误/);return true;
  });assert.equal(requests.length,3);
});

test('reasoning-only output requests a real final answer and never exposes/replays reasoning',async()=>{
  const reasoning=()=>new Response(JSON.stringify({choices:[{message:{content:null,reasoning_content:'PRIVATE_REASONING'},finish_reason:'stop'}]}));
  const {provider,requests}=transport([reasoning,()=>answer('Visible final answer')]);
  const result=await provider.complete(request);
  assert.equal(result.content,'Visible final answer');assert.equal(requests.length,2);
  assert.doesNotMatch(JSON.stringify(result)+JSON.stringify(requests),/PRIVATE_REASONING/);
  assert.match(JSON.stringify(requests[1].messages),/没有最终正文/);
});

test('persistent missing content never becomes a successful answer',async()=>{
  const empty=()=>new Response(JSON.stringify({choices:[{message:{content:null},finish_reason:'stop'}]}));
  const {provider,requests}=transport([empty,empty,empty]);
  await assert.rejects(()=>provider.complete(request),ProviderResponseError);assert.equal(requests.length,3);
});

test('aborted request performs no retry or fetch',async()=>{
  const {provider,requests}=transport([]);const controller=new AbortController();controller.abort();
  await assert.rejects(()=>provider.complete({...request,signal:controller.signal}));assert.equal(requests.length,0);
});

test('rate limiting and network failures recover with a finite retry budget',async()=>{
  const {provider,requests}=transport([()=>new Response('busy',{status:429}),()=>{throw new TypeError('fetch failed');},()=>answer()]);
  assert.equal((await provider.complete(request)).content,'Final answer');assert.equal(requests.length,3);
});

test('a timed out generation can recover without disabling request timeouts',async()=>{
  let calls=0;
  const provider=new HttpChatProvider({provider:'hkgai',endpoint:'https://model.example/chat/completions',apiKey:'test-key',defaultModel:'test',retryDelayMs:0,timeoutMs:5,
    fetchImpl:async(_url,init)=>{
      if(++calls>1)return answer();
      return new Promise<Response>((_resolve,reject)=>init!.signal!.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
    },
  });
  assert.equal((await provider.complete(request)).content,'Final answer');assert.equal(calls,2);
});

test('a filtered response does not trigger automatic retries',async()=>{
  const {provider,requests}=transport([()=>new Response(JSON.stringify({choices:[{message:{content:null,refusal:'No'},finish_reason:'content_filter'}]}))]);
  await assert.rejects(()=>provider.complete(request),(error:unknown)=>error instanceof ProviderResponseError&&error.code==='filtered');
  assert.equal(requests.length,1);
});

test('long HTML is continued as text, with tools removed and all pieces retained',async()=>{
  const requests:LlmRequest[]=[];const partials:string[]=[];
  const queue=[reply('<html>\n<body>', 'length'),reply('\n<h1>Report</h1>','length'),reply('\n</body></html>')];
  const result=await completeText(async r=>{requests.push(structuredClone(r));return queue.shift()!;},{...request,tools:[{type:'function'}]},
    {onPartial:async text=>{partials.push(text);}});
  assert.equal(result.content,'<html>\n<body>\n<h1>Report</h1>\n</body></html>');
  assert.equal(result.finish_reason,'stop');assert.equal(result.recovery?.continuations,2);
  assert.ok(requests[0].tools);assert.equal(requests[1].tools,undefined);assert.equal(requests[2].tools,undefined);
  assert.equal(partials.length,2);
});

test('unending long output stays incomplete and retains the full partial at a finite limit',async()=>{
  let calls=0;let saved='';
  const result=await completeText(async()=>{calls++;return reply('piece','length');},request,{onPartial:async text=>{saved=text;}});
  assert.equal(calls,3);assert.equal(result.finish_reason,'length');assert.equal(result.content,'piecepiecepiece');assert.equal(saved,result.content);
});

test('a previous partial resumes without requesting tools or regenerating its prefix',async()=>{
  const result=await completeText(async r=>{
    assert.equal(r.tools,undefined);assert.ok(r.messages.some(m=>m.role==='assistant'&&m.content==='Part one\n'));
    return reply('Part two');
  },{...request,tools:[{}]},{partial:'Part one\n'});
  assert.equal(result.content,'Part one\nPart two');
});

test('an empty continuation cannot silently mark an unfinished document complete',async()=>{
  await assert.rejects(()=>completeText(async()=>reply(''),request,{partial:'<html><body>'}),/没有返回正文/);
});

test('a partial tool call during text continuation is never returned for execution',async()=>{
  await assert.rejects(()=>completeText(async()=>({...reply(''),finish_reason:'tool_call',tool_calls:[{id:'x',type:'function',function:{name:'file_delete',arguments:'{"path":"x"}'}}]}),request,{partial:'Unfinished text'}),/no tools were executed/);
});
