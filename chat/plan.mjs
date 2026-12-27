import {execFile} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {openLocalSDK} from './official.mjs'
function crypt(mode,input){
 return new Promise((resolve,reject)=>{
  const fail=()=>reject(Error('Local protection unavailable'))
  const proc=execFile(process.env.BREEZE_PYTHON,['-I','-B',fileURLToPath(new URL('./protect.py',import.meta.url)),mode],
    {windowsHide:true,timeout:10000,maxBuffer:2097152,encoding:'buffer'},
    (e,b)=>e||!b.length?fail():resolve(b))
  proc.stdin.on('error',fail)
  proc.stdin.end(input)
 })
}
let ready
const protection={id:'breeze-dpapi-v1',async isAvailable(){
 return ready??=(async()=>process.platform==='win32'&&(await crypt('open',await crypt('seal','check'))).toString()==='check')()
},encrypt:text=>crypt('seal',text),decrypt:async b=>(await crypt('open',Buffer.from(b))).toString('utf8')}
export async function clientForHost(openBrowser){
 if(!await protection.isAvailable())throw Error('Windows protection unavailable')
 const {createChatGPT}=await openLocalSDK(process.env.BREEZE_SDK)
 return createChatGPT({openBrowser,appName:'Breeze Community',appId:'breeze-community',redirectPort:0,
  sendHostId:true,storageDir:join(process.env.ASSISTANT_CHAT_DATA,'plan'),credentialEncryption:protection})
}
function bindProfile(id,create=false){
 const path=join(process.env.ASSISTANT_CHAT_DATA,'profile-binding')
 const digest=createHash('sha256').update(id).digest('hex')
 if(create){
  try{writeFileSync(path,digest,{flag:'wx',mode:0o600})}
  catch(e){if(e.code!=='EEXIST')throw e}
 }
 if(readFileSync(path,'utf8')!==digest)throw Error('Profile mismatch')
}
export async function account(client,action){
 if(action==='disconnect'){await client.disconnect();return 'disconnected'}
 if(action==='login'||action==='reconsent'){
  const result=await client.signIn({reconsent:action==='reconsent',signal:AbortSignal.timeout(180000)})
  if(result.status!=='connected'||result.error)return 'sign_in_failed'
 }
 const s=await client.getSession()
 if(s.error||s.status!=='connected'||!s.profileId)return 'login_required'
 if(s.sharing)bindProfile(s.profileId,action==='login'||action==='reconsent')
 return s.sharing?'plan_authorized':'sharing_required'
}
export async function textProvider(client){
 const first=await client.getSession()
 if(!first.profileId)throw Error('login_required')
 bindProfile(first.profileId)
 async function check(){
  const s=await client.getSession()
  if(!first.profileId||s.profileId!==first.profileId||s.status!=='connected'||!s.sharing||s.error)throw Error('session_unavailable')
 }
 let allowed=[],verification='unverified'
 async function listModels(signal){
  await check()
  const models=await client.listModels({signal})
  await check()
  allowed=models.filter(m=>typeof m.slug==='string'&&m.slug.trim()&&m.slug.length<=200)
  if(!allowed.length)throw Error('no_models')
  return allowed
 }
 const initial=await listModels(AbortSignal.timeout(15000))
 return {initial, listModels,imageCapability:()=>false,verificationState:()=>verification,
 async connectionState(){try{await check();return 'plan_authorized'}catch{return 'reauth_required'}},
 async streamResponse({model,input,instructions,signal,onDelta,referenceData,tools,memoRequest}){
  try{
   await check()
   if(!allowed.some(m=>m.slug===model)||!Array.isArray(input)||!input.length||
    input.some(m=>!['user','assistant'].includes(m.role)||typeof m.content!=='string')||
    referenceData?.records?.length||tools||memoRequest)throw Error('text_only')
   signal?.throwIfAborted()
   const result=await client.streamResponse({model,input:input.map(({role,content})=>({role,content})),instructions,signal,onDelta})
   verification='request_succeeded'
   return result
  }catch(e){verification=e.name==='TimeoutError'?'timeout':'request_failed';throw e}
 }}
}
