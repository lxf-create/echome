import {AsyncLocalStorage} from 'node:async_hooks'
const local=new AsyncLocalStorage(),ready=new WeakSet()
const labels={
search_memories:'检索长期记忆',list_memories:'查看近期记忆',save_memory:'保存长期记忆',update_memory:'更新长期记忆',delete_memory:'移除长期记忆',restore_memory:'恢复长期记忆',propose_memory_batch:'提交变更确认',
read_core_memory:'读取全局记忆',add_core_memory:'新增全局记忆',update_core_memory:'修改全局记忆',module_index:'查看专项目录',read_module:'读取专项记忆',save_module:'保存专项记忆',renew_recall:'续留临时记忆',search_chat_history:'回查聊天原文',
read_today:'翻看今天',find_keepsakes:'查找小盒子',keep_chat:'收藏聊天',keep_text:'收藏文字',edit_keepsake:'整理收藏',leave_daily_note:'写小纸条',edit_daily_note:'修改小纸条',send_sticker:'发送表情包',search_stickers:'查找表情包',cards:'修改名片',list_sent_stickers:'查询表情回执'}
function init(db){
 if(ready.has(db))return
 db.exec("CREATE TABLE IF NOT EXISTS activity871(seq INTEGER PRIMARY KEY,mid TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,conv TEXT,branch TEXT,label TEXT,origin TEXT,state TEXT,info TEXT,ms INTEGER);CREATE INDEX IF NOT EXISTS activity871_mid ON activity871(mid);UPDATE activity871 SET state='未知',info='记录中断' WHERE state='执行中'")
 ready.add(db)
}
export function history871(db,mid,conv){
 try{init(db);return db.prepare('SELECT seq,label,origin,state,info,ms FROM activity871 WHERE mid=? AND conv=? ORDER BY seq').all(mid,conv)}catch{return []}
}
export async function track871(o,fn){
 const db=o.store?.db
 if(!db||!o.ids?.assistantId)return fn()
 try{init(db)}catch{return fn()}
 const c={db,mid:o.ids.assistantId,conv:o.conversationId,branch:o.ids.branchId,emit:o.emit,signal:o.signal}
 const send=o.emit;o.emit=(event,value)=>{if(event==='done'&&c.stamp){try{if(o.store.st?.get(c.mid))c.stamp({success:true})}catch{}}return send(event,value)};try{return await local.run(c,fn)}finally{
 if(c.stamp){let ok=false;try{ok=!!o.store.st.get(c.mid)}catch{}c.stamp(ok?{success:true}:{unknown:true})}
 }
}
export function start871(name,auto=false){
 const c=local.getStore()
 if(!c||!Object.hasOwn(labels,name))return ()=>{}
 const {db,mid,conv,branch}=c,label=labels[name],origin=auto?'自动':'助手',start=performance.now()
 let seq,done=false
 function publish(state,info,ms){try{c.emit('activity871',{assistantId:mid,conversationId:conv,branchId:branch,record:{seq,label,origin,state,info,ms}})}catch{}}
 try{seq=Number(db.prepare("INSERT INTO activity871(mid,conv,branch,label,origin,state,info) VALUES(?,?,?,?,?,'执行中','')").run(mid,conv,branch,label,origin).lastInsertRowid)}catch{return ()=>{}}
 publish('执行中','',null)
 return (r={},thrown=false)=>{
 if(done)return;done=true
 try{
 const rows=Array.isArray(r)?r:r?.records??r?.rows??r?.catalog??r?.items
 const write=/^(save|add|keep|edit|update|delete|restore|leave|propose|send|cards)/.test(name)
 const state=auto&&r?.diag?r.diag:r?.unknown||r?.status==='unknown'?'未知':r?.pending?'待确认':r?.duplicate||r?.status==='duplicate'?'未重复执行':thrown?(write?'未知':c.signal?.aborted?'已取消':'失败'):r?.error||r?.ok===false||r?.success===false?'失败':r?.success||r?.saved||r?.changed||r?.restored||r?.ok||r?.status==='committed'||(!write&&r!=null)?'成功':'未知'
 const info=auto&&r?.diag?r.note:state==='成功'?(Array.isArray(rows)?'返回 '+rows.length+' 条':name==='renew_recall'?(r.renewed?'已续留':'无可续留内容'):write?'已完成操作':'读取完成'):state==='未知'?'未取得确定回执':state==='失败'?'操作未完成':state
 const ms=Math.max(0,Math.round(performance.now()-start))
 db.prepare('UPDATE activity871 SET state=?,info=?,ms=? WHERE seq=?').run(state,info,ms,seq)
 publish(state,info,ms)
 }catch{}
 }
}
export async function watch871(name,fn,auto=false){
 const finish=start871(name,auto)
 try{const r=await fn();if(name==='send_sticker'&&local.getStore())local.getStore().stamp=finish;else finish(r);return r}
 catch(e){finish({},true);throw e}
}



