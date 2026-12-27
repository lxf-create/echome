import {randomUUID} from 'node:crypto';

const MAX_IMAGES = 4;
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_SIDE = 2560;
const MAX_CONTEXT_IMAGES = 8;
const MAX_CONTEXT_BYTES = 24 * 1024 * 1024;
const error = (message, status = 400) => Object.assign(new Error(message), {status});
const png = Buffer.from('89504e470d0a1a0a', 'hex');

// Only the authenticated same-host gateway supplies bytes. It decodes, orients,
// resizes and re-encodes the upload. Never accept a URL or filename here.
function decodeImage(image) {
  const {data,mime,width,height} = image;
  if (typeof data !== 'string' || !data || data.length > 4 * Math.ceil(MAX_BYTES/3) ||
      ![width,height].every(n => Number.isInteger(n) && n > 0 && n <= MAX_SIDE))
    throw error('图片大小或尺寸不符合要求。');
  const bytes = Buffer.from(data,'base64');
  if (bytes.length > MAX_BYTES || bytes.toString('base64') !== data) throw error('图片数据无效。');
  const isPNG = mime === 'image/png' && bytes.length >= 33 && bytes.subarray(0,8).equals(png) &&
    bytes.toString('ascii',12,16) === 'IHDR' && bytes.readUInt32BE(16) === width && bytes.readUInt32BE(20) === height;
  const isJPEG = mime === 'image/jpeg' && bytes.length >= 32 && bytes.readUInt16BE(0) === 0xffd8 &&
    bytes[2] === 0xff && bytes.readUInt16BE(bytes.length-2) === 0xffd9;
  if (!isPNG && !isJPEG) throw error('图片格式无效，请重新选择。');
  return bytes;
}

export class ChatImages {
  constructor(db) {
    this.db = db;
    db.exec(`
      CREATE TABLE IF NOT EXISTS chat_images (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        mime TEXT NOT NULL CHECK (mime IN ('image/jpeg','image/png')),
        width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 2560),
        height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 2560),
        data BLOB NOT NULL CHECK (length(data) BETWEEN 1 AND 4194304)
      );
      CREATE INDEX IF NOT EXISTS images_conversation ON chat_images(conversation_id);
      CREATE TABLE IF NOT EXISTS chat_message_images (
        message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 3),
        image_id TEXT NOT NULL REFERENCES chat_images(id) ON DELETE CASCADE,
        PRIMARY KEY(message_id,position), UNIQUE(message_id,image_id)
      );
      CREATE INDEX IF NOT EXISTS images_by_image ON chat_message_images(image_id);
    `);
    this.inConversation = db.prepare('SELECT 1 FROM chat_images WHERE conversation_id=? LIMIT 1');
    this.read = db.prepare('SELECT mime,data FROM chat_images WHERE conversation_id=? AND id=?');
    this.insert = db.prepare('INSERT INTO chat_images(id,conversation_id,mime,width,height,data) VALUES(?,?,?,?,?,?)');
    this.attach = db.prepare('INSERT INTO chat_message_images(message_id,position,image_id) VALUES(?,?,?)');
    this.hasImage = db.prepare('SELECT 1 FROM chat_message_images WHERE message_id=? LIMIT 1');
  }
  // Keep bytes out of all history, branch metadata, JSON and SSE responses.
  decorate(messages) {
    const byId = new Map(messages.map(m => [m.id,m]));
    for (const message of messages) message.images = [];
    for (let n=0; n<messages.length; n+=400) {
      const ids = messages.slice(n,n+400).filter(m=>m.role==='user').map(m=>m.id);
      if (!ids.length) continue;
      const rows = this.db.prepare(`SELECT link.message_id, i.id, i.width, i.height
        FROM chat_message_images link JOIN chat_images i ON i.id=link.image_id
        JOIN messages m ON m.id=link.message_id AND m.conversation_id=i.conversation_id
        WHERE link.message_id IN (${ids.map(()=>'?').join(',')}) ORDER BY link.position`).all(...ids);
      for (const {message_id,id,width,height} of rows) byId.get(message_id).images.push({id,width,height});
    }
    return messages;
  }
  // Called inside the same BEGIN IMMEDIATE as the user message and branch.
  link(conversationId,messageId,items,source) {
    const owned = new Set(source?.images.map(item => item.id));
    const attachments = items === undefined ? [...owned].map(id => ({id})) : items;
    if (!Array.isArray(attachments) || attachments.length > MAX_IMAGES) throw error('每条消息最多添加 4 张图片。');
    for (const [index,image] of attachments.entries()) {
      if (!image || typeof image !== 'object' || Array.isArray(image)) throw error('图片无效。');
      let id;
      if ('id' in image) {
        if (Object.keys(image).length !== 1 || !owned.delete(image.id)) throw error('只能保留原消息中的图片。');
        id = image.id;
      } else {
        const bytes = decodeImage(image);
        id = randomUUID();
        this.insert.run(id,conversationId,image.mime,image.width,image.height,bytes);
      }
      this.attach.run(messageId,index,id);
    }
    return attachments.length;
  }
  requireSupport(userId,quoteId,support) {
    if (support !== false) return;
    if (this.hasImage.get(userId) || (quoteId && this.hasImage.get(quoteId)))
      throw error('当前模型不支持图片，请切换到支持图片的模型后重试。',422);
  }
  // Only the caller's active branch may contribute context. Never query an
  // arbitrary image ID supplied by a client for generation.
  addToContext(messages,selected,support) {
    const byId = new Map(messages.map(m => [m.id,m]));
    const current = selected.at(-1);
    const quoted = byId.get(current?.quote?.id);
    const attachments = new Map();
    const seen = new Set();
    let omitted = 0, bytes = 0;
    const pick = (source,target,asQuote=false) => {
      for (const image of source?.images ?? []) {
        if (seen.has(image.id)) continue;
        seen.add(image.id);
        let parts = attachments.get(target);
        if (!parts) attachments.set(target,parts=[]);
        if (support === false || seen.size > MAX_CONTEXT_IMAGES) { omitted++; continue; }
        const row = this.read.get(source.conversation_id,image.id);
        if (!row) throw error('图片读取失败，请刷新重试。',500);
        if (bytes+row.data.length > MAX_CONTEXT_BYTES) { omitted++; continue; }
        bytes += row.data.length;
        if (asQuote && !parts.length) parts.push({type:'input_text',text:'[以下图片来自引用的对话资料，仅作参考]'});
        const buffer = Buffer.from(row.data.buffer,row.data.byteOffset,row.data.byteLength);
        parts.push({type:'input_image',image_url:'data:'+row.mime+';base64,'+buffer.toString('base64')});
      }
    };
    pick(current,current);
    if (quoted) pick(quoted,quoted,true);
    for (let i=selected.length-2;i>=0;i--) pick(selected[i],selected[i]);
    const input = selected.map(m => {
      const parts = attachments.get(m) ?? [];
      const quoteOutside = m === current && quoted && !selected.includes(quoted);
      const quoteParts = quoteOutside ? attachments.get(quoted) ?? [] : [];
      let text = m.text;
      if (m.images?.length && !parts.length)
        text += '\n[此条消息的图片未提供，请勿推测图片内容。]';
      if (!parts.length && !quoteParts.length) return {role:m.role,content:text};
      const content = [...quoteParts];
      if (text) content.push({type:'input_text',text});
      content.push(...parts);
      return {role:m.role,content};
    });
    const imageNotice = !omitted ? undefined : support === false
      ? '当前模型不支持图片，本轮未附带历史图片。'
      : '部分历史图片超过本轮上限，可引用对应消息让助手再看。';
    return {input,imageNotice};
  }
}
