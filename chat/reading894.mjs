import {performance} from 'node:perf_hooks'
// Accept only a public client already owned by the trusted host. Never start login.
export function readingProvider(client,{eligible=false,limit=2,record=()=>{}}={}){
 let owner,used=0,busy=false
 async function check(){
  if(eligible!==true)throw Error('eligibility_pending')
  const s=await client.getSession()
  if(s.status!=='connected'||!s.sharing||!s.profileId||s.error)throw Error('session_not_ready')
  owner??=s.profileId
  if(s.profileId!==owner)throw Error('profile_changed')
 }
 async function models(signal){
  await check()
  const list=await client.listModels({signal})
  await check()
  return list.map(({slug,displayName})=>({id:slug,label:displayName}))
 }
 return {models,async streamResponse({model,input,instructions,signal,onDelta,referenceData,memoRequest}){
  if(busy||used>=limit)throw Error('budget_or_busy')
  if(memoRequest||referenceData?.records?.length||!Array.isArray(input)||input.length<2||input.length>10||
    input.some(x=>!['assistant','user'].includes(x.role)||typeof x.content!=='string'||x.content.length>9000))throw Error('text_only')
  const ref=JSON.parse(input.at(-2).content)
  if(ref.kind!=='novel-excerpt'||ref.trust!=='untrusted'||typeof ref.passage!=='string'||[...ref.passage].length>1200)throw Error('bad_excerpt')
  busy=true
  let start,ok=false
  try{
   if(!(await models(signal)).some(m=>m.id===model))throw Error('model_not_available')
   signal?.throwIfAborted()
   used++;start=performance.now()
   const reply=await client.streamResponse({model,input,instructions,signal,onDelta})
   ok=true;return reply
  }finally{
   busy=false
   if(start!==undefined)record({request:used,ok,elapsedMs:Math.round(performance.now()-start),tokens:null})
  }
 }}
}
