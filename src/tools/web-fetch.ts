import { lookup } from 'node:dns/promises';
import { isIP, type LookupFunction } from 'node:net';
import { get } from 'node:https';
import { assertSafeSearchQuery } from './web-search.js';
export function publicAddress(address:string):boolean {
  if (isIP(address) === 4) {
    const [a,b] = address.split('.').map(Number);
    return !(a===0 || a===10 || a===127 || a>=224 || a===169&&b===254 || a===172&&b>=16&&b<=31 || a===192&&[0,168].includes(b) || a===100&&b>=64&&b<=127 || a===198&&[18,19].includes(b));
  }
  return isIP(address) === 6 && /^2[0-9a-f]{3}:/i.test(address) && !/^2001:(?:db8|0|10|20):/i.test(address);
}
export async function webFetch(value:string) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.port && url.port !== '443') throw new Error('only public HTTPS pages are allowed');
  assertSafeSearchQuery(decodeURIComponent(value));
  const literal=url.hostname.replace(/^\[|\]$/g,'');
  if(isIP(literal)&&!publicAddress(literal))throw new Error('private network addresses are not allowed');
  let addresses = await lookup(url.hostname,{all:true});
  // Some local proxy DNS servers synthesize RFC 2544 fake-IP addresses.
  // Resolve independently over authenticated HTTPS, then still pin public IPs.
  if(!isIP(literal)&&addresses.length&&addresses.every(a=>/^198\.(18|19)\./.test(a.address))) {
    const resolver=new URL('https://cloudflare-dns.com/dns-query');resolver.searchParams.set('name',url.hostname);resolver.searchParams.set('type','A');
    const answer=await fetch(resolver,{headers:{accept:'application/dns-json'},redirect:'error',signal:AbortSignal.timeout(10000)});
    if(!answer.ok||!answer.body)throw new Error('public DNS verification failed');
    const reader=answer.body.getReader();let size=0;const chunks:Uint8Array[]=[];
    try {while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>65536)throw new Error('DNS response too large');chunks.push(part.value);}}finally{await reader.cancel();}
    const data=JSON.parse(Buffer.concat(chunks).toString('utf8')) as {Answer?:Array<{type:number;data:string}>};
    addresses=(data.Answer||[]).filter(a=>a.type===1&&isIP(a.data)===4).map(a=>({address:a.data,family:4}));
  }
  if (!addresses.length || addresses.some(a=>!publicAddress(a.address))) throw new Error('private network addresses are not allowed');
  // Pin the already-validated address, preventing a second DNS lookup/rebinding.
  const pinned:LookupFunction = (_host,options,callback) => options.all ? callback(null,addresses) : callback(null,addresses[0].address,addresses[0].family);
  const response = await new Promise<import('node:http').IncomingMessage>((resolve,reject)=>{
    const request=get(url,{lookup:pinned,agent:false,signal:AbortSignal.timeout(30000),headers:{accept:'text/plain,text/html,application/json'}},resolve);
    request.on('error',reject);
  });
  try {
    if (!response.statusCode || response.statusCode<200 || response.statusCode>=300) throw new Error(`page HTTP ${response.statusCode}`);
    if (!/text\/|application\/json/i.test(response.headers['content-type'] || '')) throw new Error('only text pages are supported');
    const chunks:Buffer[]=[];let bytes=0;
    for await(const chunk of response){const b=Buffer.from(chunk);bytes+=b.length;if(bytes>1048576)throw new Error('page exceeds 1 MiB');chunks.push(b);}
    let text=Buffer.concat(chunks).toString('utf8');
    if(/text\/html/i.test(response.headers['content-type']||''))text=text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/<[^>]+>/g,' ').replace(/[ \t]+/g,' ');
    return {url:url.href,content:text.slice(0,32000),retrieved_at:new Date().toISOString(),truncated:text.length>32000};
  } finally {response.destroy();}
}
