export function init(db){
 db.exec("CREATE TABLE IF NOT EXISTS outcomes852(mid TEXT REFERENCES messages(id) ON DELETE CASCADE,family TEXT,data TEXT NOT NULL,PRIMARY KEY(mid,family))")
}
export function put(db,mid,family,data,start=false){
 if(!db||!mid)return true
 const stmt=start?'INSERT OR IGNORE INTO outcomes852 VALUES(?,?,?)':'INSERT INTO outcomes852 VALUES(?,?,?) ON CONFLICT(mid,family) DO UPDATE SET data=excluded.data'
 return db.prepare(stmt).run(mid,family,JSON.stringify({...data,time:new Date().toISOString()})).changes===1
}
export function pending(db,id){
 return !!db.prepare("SELECT 1 FROM outcomes852 WHERE mid=? AND json_extract(data,'$.pending')=1").get(id)
}
export async function prior(db,branch,resolve){
 if(!db||!branch)return []
 const rows=db.prepare('SELECT mid,family,data FROM outcomes852 JOIN chat_branch_messages ON message_id=mid WHERE branch_id=? ORDER BY position DESC LIMIT 8').all(branch)
 let checked=false
 for(const r of rows){
  r.data=JSON.parse(r.data)
  if(r.data.pending&&!checked){
   checked=true
   try{
    const states=(await resolve(r.mid)).states
    if(states?.length){
     r.data.confirmations=states
     if(states.every(x=>['done','cancelled','expired'].includes(x.status))){
      r.data.status='see_confirmations';r.data.pending=false
      put(db,r.mid,r.family,r.data)
     }
    }
   }catch{}
  }
 }
 return rows
}
export function outcome(op,a,d){
 const status=d.pending?'pending':d.duplicate?'duplicate':d.saved||d.restored||d.changed?'success':d.unknown?'unknown':d.error?'failed':'unknown'
 const r={operation:op,status,success:status==='success',id:d.id??(typeof a.id==='string'?a.id.slice(0,80):undefined),version:d.version,pending:!!d.pending,partial:d.partial,targets:d.targets,duplicate:d.duplicate,saved:d.saved,changed:d.changed,restored:d.restored}
 if(d.error)r.error=d.unknown?'执行结果未确认，请核对后再操作':String(d.error).slice(0,90)
 return r
}
export function answer(r,t){
 const label=r.operation.includes('core')?'全局记忆':'长期记忆'
 const action=r.restored?'恢复':r.saved?'保存':r.operation.includes('delete')?'移除':'更新'
 const fallback={success:label+'已'+action+'。',pending:'有记忆变更待你确认。'+(r.partial?'部分提案未确认提交。':''),duplicate:'已有相同记录，没有重复保存。',failed:'这次未能完成'+label+'操作。',unknown:'暂时无法确认'+label+'操作结果，请先核对。'}
 if(!t?.trim()||/^\s*@(?:card|st)_/.test(t))return fallback[r.status]
 return t
}
