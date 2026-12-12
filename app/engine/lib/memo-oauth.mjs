import http from 'node:http';
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {readFile,writeFile,rename} from 'node:fs/promises';
import {auth} from '@modelcontextprotocol/sdk/client/auth.js';
import {protect} from './secrets.mjs';
import {atomicSecretWrite} from './linux-credentials.mjs';
export class MemoOAuth{
 constructor(path,{encryption,fetcher=fetch}={}){this.path=path;this.encryption=encryption;this.fetcher=fetcher;this.data={};this.loaded=false;this.resource=null;this.pending=null;this.interactive=false;this.error=null;}
 get redirectUrl(){return 'http://127.0.0.1:3211/memory/oauth/callback';}
 get clientMetadata(){return {client_name:'聊天工作台 · 记忆连接',redirect_uris:[this.redirectUrl],grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none'};}
 async load(resource){const binding=createHash('sha256').update(resource).digest('hex');if(this.loaded&&this.data.binding===binding){this.resource=resource;return;}let saved={};try{const bytes=await readFile(this.path);saved=JSON.parse(this.encryption?await this.encryption.decrypt(bytes):(await protect('decrypt',bytes)).toString('utf8'));}catch(e){if(e.code!=='ENOENT')throw Error('记忆 OAuth 凭据无法解密；原记录已保留。');}this.data=saved.binding===binding?saved:{binding};this.loaded=true;this.resource=resource;}
 async persist(){if(this.encryption){await atomicSecretWrite(this.path,await this.encryption.encrypt(JSON.stringify(this.data)));return;}const temp=this.path+'.tmp';await writeFile(temp,await protect('encrypt',Buffer.from(JSON.stringify(this.data))));await rename(temp,this.path);}
 async clientInformation(){return this.data.client;}
 async saveClientInformation(value){this.data.client=value;await this.persist();}
 async tokens(){return this.data.tokens;}
 async saveTokens(value){this.data.tokens=value;this.data.tokensReceivedAt=Date.now();try{await this.persist();}catch(error){delete this.data.tokens;throw error;}}
 state(){if(!this.pending)throw Error('记忆 OAuth 尚未开始');return this.pending.state;}
 async saveCodeVerifier(value){this.data.verifier=value;await this.persist();}
 codeVerifier(){if(!this.data.verifier)throw Error('记忆 OAuth 校验信息缺失');return this.data.verifier;}
 async redirectToAuthorization(url){if(!this.interactive||!this.pending)throw Error('请在电脑上授权记忆服务');this.pending.authorizationUrl=url.href;}
 async invalidateCredentials(scope){if(scope==='all'||scope==='tokens')delete this.data.tokens;if(scope==='all'||scope==='client')delete this.data.client;if(scope==='all'||scope==='verifier')delete this.data.verifier;if(scope==='all'||scope==='discovery')delete this.data.discovery;await this.persist();}
 async saveDiscoveryState(value){this.data.discovery=value;await this.persist();}
 async discoveryState(){return this.data.discovery;}
 view(){return {pending:Boolean(this.pending),linkReady:Boolean(this.pending?.authorizationUrl),authorized:Boolean(this.data.tokens),error:this.error};}
 safeFetch(input,init={}){const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);if(url.protocol!=='https:'||url.username||url.password)throw Error('不安全的 OAuth 地址');const timeout=AbortSignal.timeout(12000),signal=init.signal?AbortSignal.any([timeout,init.signal]):timeout;return this.fetcher(input,{...init,signal,redirect:'error',credentials:'omit'});}
 async begin(resource,onComplete,resourceMetadataUrl,scope){
  if(this.pending)return this.view();await this.load(resource);if(!this.data.tokens)await this.invalidateCredentials('discovery');this.error=null;const state=randomBytes(32).toString('base64url');
  const callback=http.createServer(async(req,res)=>{
   res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Type','text/plain; charset=utf-8');
   let url;try{url=new URL(req.url,'http://127.0.0.1:3211');}catch{res.writeHead(400).end('无效请求');return;}
   if(req.headers.host!=='127.0.0.1:3211'||url.pathname!=='/memory/oauth/callback'){res.writeHead(404).end('未找到');return;}
   const returned=url.searchParams.get('state')??'';if(!this.pending||Buffer.byteLength(returned)!==Buffer.byteLength(state)||!timingSafeEqual(Buffer.from(returned),Buffer.from(state))){res.writeHead(400).end('授权状态无效，请从助手重新开始。');return;}
   if(this.pending.exchanging){res.writeHead(409).end('正在核验授权，请稍候。');return;}
   if(url.searchParams.has('error')){this.error='你未完成记忆服务授权；聊天仍可继续。';res.writeHead(400).end(this.error);this.finish();return;}
   const code=url.searchParams.get('code');if(!code||url.searchParams.getAll('code').length!==1){res.writeHead(400).end('缺少授权结果');return;}this.pending.exchanging=true;this.pending.authorizationUrl=null;
   try{const result=await auth(this,{serverUrl:resource,authorizationCode:code,resourceMetadataUrl:resourceMetadataUrl?new URL(resourceMetadataUrl):undefined,scope,fetchFn:this.safeFetch.bind(this)});if(result!=='AUTHORIZED')throw Error();await onComplete();res.end('记忆服务授权已完成。请返回聊天工作台，刷新记忆面板。');}
   catch{this.error='记忆服务授权未完成，未确认连接成功。请回到应用查看状态并重试。';res.writeHead(400).end(this.error);}
   finally{this.finish();}
  });
  try{await new Promise((ok,fail)=>{callback.once('error',fail);callback.listen(3211,'127.0.0.1',ok);});}catch{throw Error('记忆授权回调端口不可用。');}
  const timer=setTimeout(()=>{this.error='记忆服务授权已超时，请重新开始。';this.finish();},10*60000);timer.unref();this.pending={state,server:callback,timer,authorizationUrl:null};this.interactive=true;
  try{const result=await auth(this,{serverUrl:resource,resourceMetadataUrl:resourceMetadataUrl?new URL(resourceMetadataUrl):undefined,scope,fetchFn:this.safeFetch.bind(this)});if(result==='AUTHORIZED'){await onComplete();this.finish();}return this.view();}
  catch(e){this.error=String(e.message).includes('dynamic client registration')?'记忆服务要求预注册 OAuth 客户端，目前不能自动注册。需要服务方提供现成的客户端配置，不能擅改服务。':String(e.message).includes('code challenge')?'记忆服务不支持所需的 PKCE 校验，未启动授权。':'记忆服务暂时不能启动 OAuth。请检查其授权配置；没有显示地址或凭据。';this.finish();throw Error(this.error);}
  finally{this.interactive=false;}
 }
 finish(){const p=this.pending;this.pending=null;if(p){clearTimeout(p.timer);p.server.close();}}
}
