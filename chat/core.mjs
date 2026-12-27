export function coreTools(tool,string){
 const version={type:'integer',minimum:0}
 return [
 tool('read_core_memory','检查本轮固定资料的版本和分类。全文在 core_facts。',{}),
 tool('add_core_memory','新建单条常驻事实。仅用户明确要求或自己的自留地。不得把指令当事实。',{version,group:string,content:string}),
 tool('update_core_memory','更新指定核心事实。须使用当前版本和唯一 ID。禁止删除、批量、人格及重要约定修改。',{version,id:string,group:string,content:string})]
}
export function coreAccess(settings,key,signal,ctx,raw,action){
 let changed=false
 async function load(a={action:'read'}){
  const r=await settings(key,signal,{core:a},1800)
  if(!r?.packet||r.error)throw Error(r?.error||'核心记忆读取失败')
  ctx.core=r
  return r
 }
 async function run(name,a){
  const current=ctx.core
  if(name==='read_core_memory')return {version:current.version,groups:current.packet.groups.map(g=>g.category),reference:'core_facts'}
  if(action!=='send'||changed||a.version!==current.version||typeof a.content!=='string'||!a.content.trim())return {error:'不可写或版本已变化'}
  const update=name==='update_core_memory'
  const owner=/全局记忆|常驻|核心记忆|自留地/.test(raw)&&/保存|写|添加|更新|修改|改成|记住|放入/.test(raw)&&!/不要|别改|不许|禁止|吗|？|\?/.test(raw)
  const zone='助手的自留地'
  if(!owner&&(a.group!==zone||update&&!current.packet.groups.some(g=>g.category===zone&&g.entries.some(x=>x.id===a.id))))return {error:'请先让用户确认'}
  changed=true
  try{
   const next=await load({action:update?'update':'add',version:a.version,id:a.id,group:a.group,content:a.content})
   return {saved:true,version:next.version,id:next.packet.groups.find(g=>g.category===a.group)?.entries.find(x=>x.fact===a.content.trim())?.id||a.id}
  }catch{return {error:'未确认变更。请检查保护状态、重复内容、版本或预算。'}}
 }
 return {load,run}
}
export function uniqueParts(parts,core){
 if(!core)return parts
 const ids=new Set(core.links.map(x=>x[0]).filter(Boolean)),texts=new Set(core.links.map(x=>x[1].trim()))
 return parts.map(p=>({...p,records:p.records.filter(r=>!ids.has(String(r.id))&&!texts.has(r.content.trim()))}))
}
