import {MEMORY_LOOKUP_TIMEOUT_MS} from './memory-deadline.mjs';
import {AsyncLocalStorage} from 'node:async_hooks';
import {readFile,stat} from 'node:fs/promises';
import {extractWWWAuthenticateParams} from '@modelcontextprotocol/sdk/client/auth.js';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {SSEClientTransport} from '@modelcontextprotocol/sdk/client/sse.js';
import {protect} from './secrets.mjs';
import {MemoOAuth} from './memo-oauth.mjs';
function diagnostic(e){const text=String(e?.message??'');const choices=[['oauth_state',/OAuth 尚未开始|请在电脑上授权/],['oauth_grant',/invalid.grant|invalid.token/i],['http_auth',/unauthoriz|forbidden/i],['timeout',/timeout|timed out/i],['session',/session/i],['fetch',/fetch|network|connect/i]];return {code:typeof e?.code==='number'?e.code:'transport',kind:['Error','McpError','UnauthorizedError','StreamableHTTPError','TimeoutError'].includes(e?.name)?e.name:'other',reason:choices.find(([,pattern])=>pattern.test(text))?.[0]??'other'};}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export class MemoryFault extends Error{constructor(code){const messages={auth_required:'记忆服务尚未完成 OAuth 授权，请在电脑上连接；聊天仍可继续。',unconfigured:'记忆服务尚未配置，暂时无法读写记忆；聊天仍可继续。',unavailable:'记忆服务暂时无法连接，当前无法读写记忆；聊天仍可继续。',permission:'记忆服务拒绝访问，请在电脑后端检查凭据。',invalid_response:'记忆工具未返回可确认的结果，不能视为成功。',unsupported:'记忆服务缺少所需工具。',write_uncertain:'写入请求未取得确认，结果未知；不会自动重试，以免重复保存。',tool_failed:'记忆工具报告操作失败。'};super(messages[code]??messages.unavailable);this.code=code;}}
export class MemoClient{
 constructor(path,{encryption,fetcher=fetch,oauthPath,traceRequests=false,readOnly=false}={}){this.readOnly=readOnly;this.path=path;this.encryption=encryption;this.fetcher=fetcher;this.traceRequests=traceRequests;this.searchSignal=new AsyncLocalStorage();this.client=null;this.connecting=null;this.mtime=0;this.state='unconfigured';this.secrets=[];this.tools={};this.retryAt=0;this.oauth=new MemoOAuth(oauthPath??path.replace('memory-config.dpapi','memory-oauth.dpapi'),{encryption,fetcher});}
 scrub(text){let value=String(text);for(const secret of [...this.secrets,this.oauth?.data?.tokens?.access_token,this.oauth?.data?.tokens?.refresh_token,this.oauth?.data?.tokens?.id_token,this.oauth?.data?.client?.client_secret,this.oauth?.data?.verifier])if(secret&&secret.length>=6)value=value.split(secret).join('[后端私密配置已隐藏]');return value.replace(/Bearer\s+[A-Za-z0-9._~+\/-]+/gi,'Bearer [已隐藏]');}
 status(){return {state:this.state,configured:this.state!=='unconfigured',lastFailure:this.lastFailure,message:this.state==='connected'?'记忆服务已连接':new MemoryFault(this.state==='unconfigured'?'unconfigured':this.state==='auth_required'?'auth_required':'unavailable').message};}
 async connect(force=false){
  if(this.connecting)return this.connecting;
  this.connecting=this.open(force).finally(()=>{this.connecting=null;});return this.connecting;
 }
 async open(force){
  let info;try{info=await stat(this.path);}catch{this.state='unconfigured';throw new MemoryFault('unconfigured');}
  if(this.client&&info.mtimeMs===this.mtime&&!force&&this.state==='connected')return;
  if(!force&&info.mtimeMs===this.mtime&&Date.now()<this.retryAt)throw new MemoryFault('unavailable');
  await this.close();this.mtime=info.mtimeMs;this.state='connecting';
  let config;try{config=JSON.parse(this.encryption?await this.encryption.decrypt(await readFile(this.path)):(await protect('decrypt',await readFile(this.path))).toString('utf8'));}catch{this.state='unavailable';throw new MemoryFault('unavailable');}
  let url;try{url=new URL(config.url);if(url.username||url.password||!['http:','https:'].includes(url.protocol)||(url.protocol!=='https:'&&!['127.0.0.1','localhost'].includes(url.hostname)))throw Error();}catch{this.state='unavailable';throw new MemoryFault('unavailable');}
  if(this.readOnly && config.authentication!=='oauth')throw new MemoryFault('auth_required');
  if(config.authentication==='oauth'){await this.oauth.load(url.href);if(!await this.oauth.tokens()){this.state='auth_required';throw new MemoryFault('auth_required');}}
  const headers=config.headers??{};this.secrets=[config.url,...Object.values(headers),...Object.values(headers).map(v=>String(v).replace(/^Bearer\s+/i,''))];
  const safeFetch=async(input,init={})=>{const target=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);if(target.origin!==url.origin)return this.oauth.safeFetch(input,init);let rpc;
  if(typeof init.body==='string')try{rpc=JSON.parse(init.body);}catch{}
  const trace=rpc?.method==='tools/call'?this.searchSignal.getStore():undefined;
  const local=trace?.signal;
  const signal=local&&init.signal?AbortSignal.any([local,init.signal]):local??init.signal;
  const traceHeader=this.traceRequests&&uuid.test(trace?.turnId??'')?{'X-Mock-Turn-Id':trace.turnId}:{};
  return this.fetcher(input,{...init,signal,headers:new Headers({...Object.fromEntries(new Headers(init.headers)),...headers,...traceHeader}),redirect:'error',credentials:'omit'});};
  const choices=config.transport==='sse'?['sse']:['streamable-http','sse'];let last;
  for(const kind of choices){
   const client=new Client({name:'guyan-chat-memory',version:'2.0.0'},{capabilities:{}});client.onerror=()=>{};
   const options={requestInit:{headers,redirect:'error'},fetch:safeFetch,...(config.authentication==='oauth'?{authProvider:this.oauth}:{})};const transport=kind==='sse'?new SSEClientTransport(url,options):new StreamableHTTPClientTransport(url,{...options,reconnectionOptions:{maxRetries:0,initialReconnectionDelay:500,maxReconnectionDelay:500,reconnectionDelayGrowFactor:1}});
   try{
    await client.connect(transport,{timeout:15000});const found=[];let cursor;
    for(let i=0;i<5;i++){const page=await client.listTools(cursor?{cursor}:{},{timeout:15000});found.push(...page.tools);cursor=page.nextCursor;if(!cursor)break;}
    this.tools={};for(const name of ['search_memories','save_memory','delete_memory','list_memories']){const matches=found.filter(t=>t.name===name||t.name.endsWith('_'+name));if(matches.length===1)this.tools[name]=matches[0].name;}
    if(!this.tools.search_memories||(!this.readOnly&&!this.tools.save_memory))throw new MemoryFault('unsupported');
    this.client=client;client.onclose=()=>{if(this.client===client)this.state='unavailable';};this.state='connected';this.retryAt=0;this.lastFailure=undefined;return;
   }catch(e){last=e;await client.close().catch(()=>{});if(![404,405].includes(e.code))break;}
  }
  this.lastFailure={stage:'connect',...diagnostic(last)};this.state='unavailable';this.retryAt=Date.now()+15000;throw new MemoryFault(last?.code===401||last?.code===403?'permission':last instanceof MemoryFault?last.code:'unavailable');
 }
 unpack(result){if(result.isError)throw new MemoryFault('tool_failed');let data=result.structuredContent;if(!data){try{data=JSON.parse((result.content??[]).filter(c=>c.type==='text').map(c=>c.text).join('\n'));}catch{throw new MemoryFault('invalid_response');}}if(!data||data.ok!==true)throw new MemoryFault('tool_failed');return data;}
 async call(name,args,{write=false,signal}={}){
  if(this.readOnly&&(write||name!=='search_memories'))throw new MemoryFault('permission');
  signal?.throwIfAborted();await this.connect();signal?.throwIfAborted();if(!this.tools[name])throw new MemoryFault('unsupported');
  try{return this.unpack(await this.client.callTool({name:this.tools[name],arguments:args},undefined,{timeout:20000,resetTimeoutOnProgress:false,signal}));}
  catch(e){if(signal?.aborted||e instanceof MemoryFault)throw e;this.lastFailure={stage:name,...diagnostic(e)};
   if(!write&&signal)throw new MemoryFault('unavailable');this.state='unavailable';this.retryAt=Date.now()+15000;await this.close();throw new MemoryFault(write?'write_uncertain':'unavailable');}
 }
 normalize(value){if(!value||!uuid.test(value.id)||typeof value.content!=='string')throw new MemoryFault('invalid_response');return {test_only:Boolean(value.metadata?.test_only)||/^聊天工作台第二阶段连通测试/.test(value.content),id:value.id,content:this.scrub(value.content).slice(0,8000),memory_type:typeof value.memory_type==='string'?value.memory_type.slice(0,40):'general',importance:Number(value.importance)||3,
  ...((value.entity_id??value.metadata?.entity_id) && typeof (value.entity_id??value.metadata?.entity_id)==='string'
    ? {entity_id:(value.entity_id??value.metadata.entity_id).slice(0,120)} : {})};}
 async search(query,count=4,options){const signal=options?.signal;
 const deadline=signal?AbortSignal.any([signal,AbortSignal.timeout(MEMORY_LOOKUP_TIMEOUT_MS)]):AbortSignal.timeout(MEMORY_LOOKUP_TIMEOUT_MS);
 const data=await this.searchSignal.run({signal:deadline,turnId:options?.turnId},()=>this.call('search_memories',{query,match_count:count,min_importance:1},{signal:deadline}));if(!Array.isArray(data.memories))throw new MemoryFault('invalid_response');return data.memories.slice(0,count).map(v=>this.normalize(v));}
 async save(content,type='general',metadata={}){const data=await this.call('save_memory',{content,memory_type:type,importance:type==='preference'?4:3,source:'guyan-chat',metadata},{write:true});const memory=data.memory??(data.id?{...data,content}:null);return this.normalize(memory);}
 async delete(id){if(!uuid.test(id))throw new MemoryFault('invalid_response');const data=await this.call('delete_memory',{id},{write:true});if(data.deleted===false||data.deleted===0||data.success===false)throw new MemoryFault('tool_failed');return {id,deleted:true};}
 async ping({signal}={}){signal?.throwIfAborted();await this.connect();try{await this.client.ping({timeout:4000,signal});}catch{signal?.throwIfAborted();this.state='unavailable';throw new MemoryFault('unavailable');}}
 async authorize(){if(this.readOnly)throw new MemoryFault('permission');const config=JSON.parse(this.encryption?await this.encryption.decrypt(await readFile(this.path)):(await protect('decrypt',await readFile(this.path))).toString('utf8'));const response=await this.fetcher(config.url,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'guyan-chat',version:'2.0.0'}}}),signal:AbortSignal.timeout(12000),redirect:'error'});const challenge=extractWWWAuthenticateParams(response);await response.body?.cancel();return this.oauth.begin(config.url,async()=>{this.retryAt=0;await this.connect(true);},challenge.resourceMetadataUrl,challenge.scope);}
 async close(){const old=this.client;this.client=null;if(old)await old.close().catch(()=>{});}
}
