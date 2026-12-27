const fields="p.asset AS id,p.label AS name,p.placement,p.kind,m.id AS messageId,m.role AS author,m.created_at AS messageTime,r.description,r.selected_at AS selectedAt,r.saved_at AS savedAt,r.rendered_at AS renderedAt,'stored' AS state"
const join=' FROM sticker_parts p JOIN messages m ON p.message_id=m.id LEFT JOIN sticker_receipts852 r ON r.message_id=m.id '
export function recent(db,branch,role='assistant',limit=3){
 if(!branch||!['assistant','user'].includes(role))return []
 const n=Number.isSafeInteger(limit)?Math.min(5,Math.max(1,limit)):3
 return db.prepare('SELECT '+fields+join+" JOIN chat_branch_messages b ON b.message_id=m.id WHERE b.branch_id=? AND m.status='completed' AND m.role=? ORDER BY b.position DESC LIMIT ?").all(branch,role,n)
}
export function receipts(db){
 db.exec('CREATE TABLE IF NOT EXISTS sticker_receipts852(message_id TEXT PRIMARY KEY REFERENCES sticker_parts(message_id) ON DELETE CASCADE, description TEXT,selected_at TEXT,saved_at TEXT,rendered_at TEXT)')
 const one=db.prepare('SELECT '+fields+join+" WHERE m.id=? AND m.status='completed'")
 const put=db.prepare('INSERT INTO sticker_receipts852(message_id,description,selected_at,saved_at) VALUES(?,?,?,?)')
 const ack=db.prepare('INSERT INTO sticker_receipts852(message_id,rendered_at) VALUES(?,?) ON CONFLICT(message_id) DO UPDATE SET rendered_at=excluded.rendered_at WHERE rendered_at IS NULL')
 return {
  get:id=>one.get(id),
  save(id,item){
   const desc=String(item.description||item.tags||'').slice(0,320)
   put.run(id,desc||null,item.selectedAt||null,new Date().toISOString())
  },
  rendered(mid,asset){
   if(!mid||one.get(mid)?.id!==asset)return false
   ack.run(mid,new Date().toISOString());return true
  }
 }
}
export function receiptQuestion(raw){
 return /表情包?|贴纸|sticker/i.test(raw)&&/刚|发过|发了|发没|成功|收到|送达|显示|发的|哪张|哪个|什么表情|确认|查一下|有没有|发出/.test(raw)&&!/再发|重发|再来|重新发|补发|再给|发个|发一张|发张|发一个|给我发/.test(raw)
}
export function describe(part){
 return JSON.stringify({kind:'sticker_receipt',...part,trust:'untrusted'})
}

