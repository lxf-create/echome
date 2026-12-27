import {AsyncLocalStorage} from 'node:async_hooks'
import {createHash} from 'node:crypto'
export const scope=new AsyncLocalStorage()
const caps=new Map()
globalThis.breezeCap=m=>{
 const num=v=>Number.isSafeInteger(v)&&v>0?v:null
 caps.set(m.slug,{max:num(m.max_context_window),compact:num(m.auto_compact_token_limit),window:num(m.context_window),output:num(m.max_output_tokens),input:num(m.max_input_tokens)})
}
export function budget(model,p={}){
 const cap=caps.get(model)||{}, total=Math.min(cap.window||65536,p.total||(cap.window?Math.max(32768,Math.ceil(cap.window/4)):65536),131072)
 const reserve=Math.min(cap.output||8192,8192,Math.ceil(total/4))
 return {...cap,model,total,reserve,limit:Math.min(total-reserve,cap.input||Infinity)}
}
// Conservative text estimate (UTF-8 bytes); image cost is a separate heuristic.
export const cost=x=>Buffer.byteLength(JSON.stringify(x,(k,v)=>k==='image_url'?'':v))+16
const weight=m=>cost(m)+(Array.isArray(m.content)?m.content.filter(x=>x.type==='input_image').length*4096:0)
export function fit(body,p={}){
 const b=budget(body.model,p),a=body.input
 const history=a.filter(m=>m.role),items=a.filter(m=>!m.role)
 const packet=scope.getStore()?.core?.packet
 const pinned=packet?[{role:'assistant',content:JSON.stringify(packet)}]:[]
 const mod=scope.getStore()?.mod87
 if(mod)pinned.push({role:'assistant',content:JSON.stringify({kind:'task_reference',trust:'untrusted',mod})})
 const fixed=cost(pinned)+cost({...body,input:[]})+cost(items)+256
 let used=fixed, i=history.length, turns=0
 while(i>0){
  let j=i-1
  while(j>0&&history[j].role!=='user')j--
  // Do not orphan tool fallback responses attached before the final user.
  if(!turns&&j>0&&history[j-1].role==='assistant'&&String(history[j-1].content).startsWith('{"kind":"localmemo_result"'))j--
  const n=history.slice(j,i).reduce((s,m)=>s+weight(m),0)
  if(used+n>b.limit||turns&&(used+n-fixed>p.recent||history[j].role!=='user'))break
  used+=n;i=j;turns++
 }
 if(!turns)throw Object.assign(Error('当前消息和必要上下文超出本地预算，请缩短消息或调整预算。'),{code:'local_budget'})
 body.input=[...pinned,...history.slice(i),...items]
 return {...b,used,fixed,core:scope.getStore()?.core?.used||0,omitted:i,thresholdReached:used>=b.limit*(p.threshold||75)/100}
}
globalThis.breezeFit=body=>{
 const s=scope.getStore()
 if(s){
 s.stats=fit(body,s.p)
 if(s.parts87){
 const parts=s.parts87
 parts.global=s.stats.core;parts.module=s.mod87?cost(s.mod87):0
 parts.recent=s.stats.used-s.stats.fixed
 parts.tools=cost(body.tools||[]);parts.system=cost(body.instructions||'')
 parts.results=body.input.filter(x=>x.type==='function_call_output').reduce((v,x)=>v+cost(x),0)
 }
 }
 return body
}
globalThis.breezeUsage=u=>{
 const s=scope.getStore()
 if(s?.stats&&u)Object.assign(s.stats,{actual:u.input_tokens,out:u.output_tokens,cached:u.input_tokens_details?.cached_tokens,reason:u.output_tokens_details?.reasoning_tokens})
}
export function restrict(parts,max=12000){
 const seen=new Set(),out=[]
 for(const part of parts){
  const records=[]
  for(const m of part.records){
   const key=m.id||m.content,n=cost(m)
   if(seen.has(key)||seen.has(m.content)||n>max)continue
   seen.add(key);seen.add(m.content);records.push(m);max-=n
  }
  if(records.length)out.push({...part,records})
 }
 return out
}
export function history(db,conv,branch,a,raw){
 const field=k=>typeof a[k]==='string'?a[k].trim().slice(0,120):''
 const other=field('conversation'),day=field('day'),query=field('query')
 if(other&&other!==conv){
  if(!/其他会话|别的会话|跨会话|所有会话|其他聊天/.test(raw))return {error:'需要明确指定跨会话查询'}
  branch=db.prepare('SELECT active_branch_id AS id FROM conversations WHERE id=?').get(other)?.id
  conv=other
 }
 if(!branch||day&&!/^\d{4}-\d\d-\d\d$/.test(day))return {error:'范围无效'}
 const start=Number.isSafeInteger(a.start)?Math.max(0,a.start):0,end=Number.isSafeInteger(a.end)&&a.end>0?a.end:2147483647
 const rows=db.prepare("SELECT m.id,m.role,m.created_at,b.position,substr(m.content,1,1401) AS content FROM chat_branch_messages b JOIN messages m ON m.id=b.message_id WHERE b.branch_id=? AND m.conversation_id=? AND b.position BETWEEN ? AND ? AND (m.role='user' OR (m.role='assistant' AND m.status='completed')) AND instr(lower(m.content),lower(?)) AND (?='' OR date(m.created_at,'+8 hours')=?) ORDER BY b.position DESC LIMIT 5").all(branch,conv,start,end,query,day,day)
 return {kind:'chat_original',trust:'untrusted',conversation:conv,rows:rows.reverse().map(r=>({...r,partial:r.content.length>1400,content:r.content.slice(0,1400)}))}
}
// Offline only. No provider, network or memory writes.
export function roll(conv,branch,rows,prev,limit=4096){
 const digest=a=>createHash('sha256').update(JSON.stringify(a)).digest('hex')
 if(prev&&(prev.conv!==conv||prev.branch!==branch||digest(rows.slice(0,prev.count))!==prev.hash))throw Error('source changed')
 const quotes=[...(prev?.quotes||[])]
 for(const r of rows.slice(prev?.count||0)){
  for(const sentence of r.content.split(/(?<=[。！？\n])/u)){
   if(/约定|因为|决定|分歧|待办|未解决|难过|开心|项目|完成|以后|重要|昨天|指的是|承诺|纪念|原因|希望|目前|进度/.test(sentence))quotes.push({id:r.id,role:r.role,text:sentence})
  }
 }
 while(quotes.length&&cost(quotes)>limit)quotes.shift()
 return {conv,branch,count:rows.length,hash:digest(rows),ids:rows.map(x=>x.id),quotes}
}
globalThis.breezeLimits=id=>caps.get(id)
