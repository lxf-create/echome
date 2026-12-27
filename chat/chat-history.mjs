import {pending as pending852} from './outcomes.mjs'
import {createHmac, timingSafeEqual} from 'node:crypto';

const error = (status, message) => Object.assign(new Error(message), {status});
export const historyRangeSql = `SELECT bm.position,m.* FROM chat_branch_messages bm
  JOIN messages m ON m.id=bm.message_id
  WHERE bm.branch_id=? AND bm.position<? ORDER BY bm.position DESC LIMIT ?`;

import {history871} from './activity.mjs'
export function createChatHistory(store, key) {
  const db = store.db;
  const read = db.prepare(`SELECT c.*,(SELECT bm.message_id FROM chat_branch_messages bm
    WHERE bm.branch_id=c.active_branch_id ORDER BY bm.position DESC LIMIT 1) AS tail_id
    FROM conversations c WHERE c.id=?`);
  const last = db.prepare('SELECT position FROM chat_branch_messages WHERE branch_id=? ORDER BY position DESC LIMIT 1');
  const location = db.prepare('SELECT position FROM chat_branch_messages WHERE branch_id=? AND message_id=?');
  const older = db.prepare(historyRangeSql);
  const sign = value => createHmac('sha256', key).update('chat-history:v1:' + value).digest('base64url');

  function encode(id, branch, position) {
    const payload = Buffer.from(JSON.stringify([id,branch,position])).toString('base64url');
    return payload + '.' + sign(payload);
  }
  function decode(cursor, id, branch) {
    if (typeof cursor !== 'string' || !/^[A-Za-z0-9_-]{10,180}\.[A-Za-z0-9_-]{43}$/.test(cursor))
      throw error(400, '历史游标无效');
    const [payload, signature] = cursor.split('.');
    if (!timingSafeEqual(Buffer.from(signature),Buffer.from(sign(payload))))
      throw error(400, '历史游标无效');
    const [conversationId, branchId, position] = JSON.parse(Buffer.from(payload,'base64url').toString());
    if (id !== conversationId || branch !== branchId || !Number.isSafeInteger(position) || position < 1)
      throw error(400, '历史游标与当前对话或分支不匹配');
    return position;
  }
  function page(id, {branchId, limit='50', before, messageId} = {}) {
    const conversation = read.get(id);
    if (!conversation) throw error(404, '对话不存在');
    if (!/^[1-9][0-9]{0,2}$/.test(limit) || Number(limit)>100) throw error(400, '每页应为 1 至 100 条');
    const size = Number(limit);
    const branches = store.branches(id);
    const branch = branches.find(candidate => candidate.id === (branchId ?? conversation.active_branch_id));
    if (!branch) throw error(404,'分支不存在');
    const upper = (last.get(branch.id)?.position ?? -1) + 1;
    let boundary = before == null ? upper : decode(before,id,branch.id);
    if (messageId !== undefined) {
      const target = location.get(branch.id,messageId);
      if (!target) throw error(404,'该分支没有此消息');
      boundary = Math.min(upper, target.position + Math.ceil(size/2));
      boundary = Math.max(Math.min(upper,size),boundary);
    }
    const rows = older.all(branch.id,boundary,size+1);
    const hasOlder = rows.length > size;
    const messages = store.images.decorate(rows.slice(0,size).reverse());
    const rootIds = [...new Set(messages.map(m=>m.version_root_id))];
    const versions = new Map();
    if (rootIds.length) {
      const found = db.prepare(`SELECT m.id,m.version_root_id,m.role,m.created_at,b.id AS branch_id,b.label AS branch_label
        FROM messages m JOIN chat_branch_messages bm ON bm.message_id=m.id
        JOIN chat_branches b ON b.id=bm.branch_id WHERE m.conversation_id=?
        AND m.version_root_id IN (${rootIds.map(()=>'?').join(',')}) ORDER BY m.rowid,b.rowid`).all(id,...rootIds);
      for (const item of found) {
        const siblings = versions.get(item.version_root_id) ?? new Map();
        if (!siblings.has(item.id)) siblings.set(item.id,item);
        versions.set(item.version_root_id,siblings);
      }
    }
    return {...conversation, branch, branches, messages:messages.map(m=>({
      ...m, activity871:m.role==="assistant"?history871(db,m.id,id):undefined, pending852:m.role==="assistant"&&pending852(store.db,m.id), sticker:store.st?.get(m.id), quote:m.quote_snapshot ? JSON.parse(m.quote_snapshot) : null,
      versions:[...(versions.get(m.version_root_id)?.values() ?? [])].map(item=>({
        ...item, branch_id:item.id===m.id ? branch.id : item.branch_id,
      })),
    })),
      page:{branchId:branch.id, hasOlder, hasNewer:boundary<upper,
        nextCursor:hasOlder ? encode(id,branch.id,messages[0].position) : null},
    };
  }
  return {read: id => read.get(id), page};
}
