import {dirname} from 'node:path';
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {MemoOAuth} from './engine/lib/memo-oauth.mjs';
import {access,open,unlink} from 'node:fs/promises';
import {atomicSecretWrite} from './engine/lib/linux-credentials.mjs';
import lockfile from './vendor/sign-in-with-chatgpt-devkit-main/node_modules/proper-lockfile/index.js';
import {auth} from './engine/node_modules/@modelcontextprotocol/sdk/dist/esm/client/auth.js';

const resource='https://mcp.fixture.invalid/mcp';
const metadata=new URL('https://mcp.fixture.invalid/.well-known/oauth-protected-resource/mcp');
const consent='https://memo-oauth.fixture.invalid/consent';

export function createSyntheticMemoAuthorization({memo,path,encryption,fetcher,now=Date.now}){
  let pending;
  let running=false;
  let refresh;
  let reauthRequired=false;
  const journal=path+'.uncertain';
  const fenced=()=>access(journal).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});
  const removeJournal=async()=>{
    await unlink(journal).catch(error=>{if(error.code!=='ENOENT')throw error;});
    const parent=await open(dirname(path),'r');
    try{await parent.sync();}finally{await parent.close();}
  };
  const locked=async operation=>{
    const release=await lockfile.lock(path,{realpath:false,stale:120000,retries:{retries:8,minTimeout:100,maxTimeout:400}});
    try{return await operation();}finally{await release();}
  };
  async function ensureUsable(){
    if(refresh)return refresh;
    refresh=locked(async()=>{
      if(await fenced())throw Error('Memory authorization needs manual recovery');
      const oauth=new MemoOAuth(path,{encryption,fetcher});
      await oauth.load(resource);
      const tokens=oauth.data.tokens;
      if(!tokens)return;
      const expiresAt=oauth.data.tokensReceivedAt+tokens.expires_in*1000;
      if(!Number.isFinite(expiresAt)||expiresAt>Date.now())return;
      if(!tokens.refresh_token){
        oauth.data.reauthRequired=true;
        await oauth.persist();
        reauthRequired=true;
        throw Error('Memory reauthorization required');
      }
      let rejected=false;
      const transport=async(input,init={})=>{
        if(String(input)==='https://memo-oauth.fixture.invalid/token'){
          await atomicSecretWrite(journal,Buffer.from('uncertain'));
          const response=await fetcher(input,{...init,signal:AbortSignal.timeout(5000)});
          if(response.status===400){
            const problem=await response.clone().json().catch(()=>null);
            rejected=problem?.error==='invalid_grant';
          }
          return response;
        }
        return fetcher(input,{...init,signal:AbortSignal.timeout(5000)});
      };
      try{
        if(await auth(oauth,{serverUrl:resource,resourceMetadataUrl:metadata,fetchFn:transport})!=='AUTHORIZED')
          throw Error('Memory reauthorization required');
      }catch(error){
        if(rejected){
          oauth.data.reauthRequired=true;
          await oauth.invalidateCredentials('tokens');
          await removeJournal();
          reauthRequired=true;
        }
        throw error;
      }
      await removeJournal();
      reauthRequired=false;
      await memo.close();
      memo.oauth.loaded=false;
    }).finally(()=>{refresh=undefined;});
    return refresh;
  }
  const reject=(status,code)=>({status,value:{code}});
  async function act(operation,{state,decision}={}){
    if(running)return reject(409,'busy');
    if(operation==='begin'){
      const verifier=randomBytes(48).toString('base64url');
      pending={state:randomBytes(32).toString('base64url'),verifier,expires:now()+120000};
      return {status:200,value:{state:pending.state,mode:'mock'}};
    }
    if(operation==='complete'){
      if(!pending||now()>=pending.expires){pending=undefined;return reject(410,'callback_expired');}
      const supplied=Buffer.from(typeof state==='string'?state:'');
      const expected=Buffer.from(pending.state);
      if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))return reject(400,'state_mismatch');
      if(!['approve','deny'].includes(decision))return reject(400,'invalid_decision');
      const attempt=pending;
      pending=undefined;
      if(decision==='deny')return reject(403,'consent_denied');
      running=true;
      try{
        const challenge=createHash('sha256').update(attempt.verifier).digest('base64url');
        const approval=await fetcher(consent,{method:'POST',signal:AbortSignal.timeout(5000),
          headers:{'Content-Type':'application/json'},body:JSON.stringify({state:attempt.state,challenge})});
        if(!approval.ok)return reject(502,'consent_unavailable');
        const callback=await approval.json();
        if(callback.state!==attempt.state||typeof callback.code!=='string')return reject(400,'state_mismatch');
        const oauth=new MemoOAuth(path,{encryption,fetcher});
        await oauth.load(resource);
        // Stage protocol state in memory until the SDK has accepted a new token.
        oauth.data={binding:oauth.data.binding,client:{client_id:'closeout-memo'},verifier:attempt.verifier};
        const persist=oauth.persist.bind(oauth);
        oauth.persist=async()=>{};
        const result=await auth(oauth,{serverUrl:resource,resourceMetadataUrl:metadata,
          authorizationCode:callback.code,fetchFn:(input,init={})=>fetcher(input,{
            ...init,signal:AbortSignal.any([AbortSignal.timeout(5000),...(init.signal?[init.signal]:[])])})});
        if(result!=='AUTHORIZED'||!oauth.data.tokens?.access_token)return reject(502,'token_exchange_failed');
        delete oauth.data.verifier;
        await locked(async()=>{
          await atomicSecretWrite(journal,Buffer.from('uncertain'));
          await persist();
          await removeJournal();
        });
        reauthRequired=false;
        await memo.close();
        memo.oauth.loaded=false;
        try{await memo.connect(true);}catch{return reject(502,'memory_unavailable');}
        return {status:200,value:{code:'read_only',mode:'mock'}};
      }catch{return reject(502,'authorization_failed');}
      finally{running=false;}
    }
    if(operation==='disconnect'){
      pending=undefined;
      running=true;
      try{
        const oauth=new MemoOAuth(path,{encryption,fetcher});
        await oauth.load(resource);
        // Preserve resource binding, while removing session and registration data.
        oauth.data={binding:oauth.data.binding};
        await locked(async()=>{await oauth.persist();await removeJournal();});
        reauthRequired=false;
        await memo.close();
        memo.oauth.loaded=false;
        memo.oauth.data={};
        memo.state='unconfigured';
        return {status:200,value:{code:'disconnected',mode:'mock'}};
      }catch{return reject(502,'disconnect_failed');}
      finally{running=false;}
    }
    return reject(404,'unknown_operation');
  }
  return {act,ensureUsable,reauthRequired:()=>reauthRequired,busy:()=>running};
}
