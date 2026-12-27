const activity871=(()=>{
 const pref='breeze.activity871',enabled=()=>localStorage.getItem(pref)!=='off'
 const label=document.createElement('label'),toggle=document.createElement('input')
 toggle.type='checkbox';toggle.checked=enabled();label.append(toggle,' 显示工具活动');label.className='pref871'
 const setup=()=>{const target=document.querySelector('#ctx845-open')||document.querySelector('#memo-open');target?.after(label)}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup);else setup()
 const apply=()=>document.body.classList.toggle('no871',!enabled())
 toggle.onchange=()=>{localStorage.setItem(pref,toggle.checked?'on':'off');apply()};apply()
 function draw(row,entries){
 if(!row||!entries?.length)return
 let d=row.querySelector('.tools871')
 if(!d){
 d=document.createElement('details');d.className='tools871'
 d.append(document.createElement('summary'),document.createElement('ol'))
 const block=row.querySelector('.chat-block')||row.lastElementChild;const nick=block.querySelector('.chat-name');if(nick)nick.after(d);else block.prepend(d);d.items=new Map()
 }
 for(const e of entries)d.items.set(e.seq,e)
 const events=[...d.items.values()].sort((a,b)=>a.seq-b.seq)
 const running=events.find(e=>e.state==='执行中')
 d.dataset.busy=String(!!running)
 d.firstChild.textContent=running?'正在执行操作…':'执行了 '+events.length+' 项操作'
 d.lastChild.replaceChildren(...events.map(e=>{
 const li=document.createElement('li'),a=document.createElement('span'),b=document.createElement('small')
 a.textContent=e.origin+' · '+e.label+' · '+e.state
 const purpose=({'检索长期记忆':'查找相关经历与约定','查看近期记忆':'按保存时间查阅','读取专项记忆':'按模块 ID 读取','回查聊天原文':'定位原始消息','保存长期记忆':'新增长期记录','查找表情包':'匹配私人素材','发送表情包':'附到本轮回复','写小纸条':'留下当天的留言'})[e.label]
 b.textContent=[purpose,e.info,Number.isFinite(e.ms)?e.ms+' ms':''].filter(Boolean).join(' · ')
 li.append(a,b);return li
 }))
 }
 return draw
})()


import {chatEvents,chatRequest as remote} from './chat-api.js';
import {renderAir} from './air.js';
const chatRequest=remote;

const people = {
  peer: {name: '助手', initials: '伴'},
  self: {name: '用户', initials: '我'},
};
const room = document.querySelector('.chat-room');
const history = room.querySelector('#chat-history');
const list = room.querySelector('#chat-messages');
const reports852=new Set()
const watch852=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
 for(const {target:img,isIntersecting} of entries){
  if(!isIntersecting||document.hidden||!img.complete||!img.naturalWidth)continue
  const id=img.dataset.receipt,asset=img.dataset.asset
  if(reports852.has(id)){watch852.unobserve(img);continue}
  requestAnimationFrame(()=>requestAnimationFrame(async()=>{
   if(!img.isConnected||document.hidden||reports852.has(id)||!img.naturalWidth)return
   const r=img.getBoundingClientRect(),l=list.getBoundingClientRect()
   if(!r.width||!r.height||r.bottom<=Math.max(0,l.top)||r.top>=Math.min(innerHeight,l.bottom)||r.left>=innerWidth||r.right<=0)return
   if(img.checkVisibility&&!img.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))return
   reports852.add(id)
   try{await chatRequest('sticker-render',{targetId:id,stickerId:asset});watch852.unobserve(img)}
   catch{reports852.delete(id)}
  }))
 }
},{root:list,threshold:0}):null
function register852(img,part,id){
 if(!watch852||part.renderedAt||!id)return
 img.dataset.receipt=id;img.dataset.asset=part.id
 img.addEventListener('load',()=>{if(img.isConnected)watch852.observe(img)},{once:true})
}
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden&&watch852)for(const img of list.querySelectorAll('img[data-receipt]')){
  if(!img.complete||reports852.has(img.dataset.receipt))continue
  watch852.unobserve(img);watch852.observe(img)
 }
})

const input = room.querySelector('#chat-input');
const send = room.querySelector('#chat-send');
const form = room.querySelector('#chat-compose');
const quoteBox = room.querySelector('#chat-quote');
const editBox = room.querySelector('#chat-edit');
const status = room.querySelector('#chat-status');
const toast = status.parentElement;
let toastTimer;
function feedback(message, success = false) {
  if(message&&document.getElementById('pair-cards').open)document.getElementById('card-status').textContent=message;
  clearTimeout(toastTimer);
  status.textContent = message;
  toast.hidden = !message;
  if (message && success) toastTimer = setTimeout(() => feedback(''), 2000);
}
toast.querySelector('button').onclick = () => feedback('');
const providerStatus = room.querySelector('#chat-provider-status');
const latest = room.querySelector('#chat-latest');
const olderButton = room.querySelector('#chat-older');
let replyTo;
let editing;
let lastTime;
let sending = false;
let composing = false;
const touch = matchMedia('(pointer: coarse)');
const formatTime = new Intl.DateTimeFormat('zh-CN', {dateStyle: 'short', timeStyle: 'short'});

function node(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

// Keep selected photos in this tab's memory until the server accepts the turn.
const pictureLimit = 4;
const MiB = 1024 * 1024;
let photos = [];
let preparing = false;
let imageInput = null;
let draftBeforeEdit;
const imageURL = photo => photo.url ||
  '/api/chat/conversations/' + encodeURIComponent(conversation.id) + '/images/' + encodeURIComponent(photo.id);
const photoLabel = images => images?.length > 1 ? '[图片 ×' + images.length + ']' : '[图片]';

const tray = node('div', 'chat-photo-tray');
tray.hidden = true;
tray.setAttribute('aria-label', '待发送图片');
const picker = node('div', 'chat-photo-picker');
import {stickerTray} from './tray.js';
stickerTray(x=>{
 if(!conversation||sending||opening||preparing)return '请等当前对话准备好。';
 if(editing||photos.length)return '请先结束编辑或处理已选照片。';
 void sendTurn({text:'',stickerId:x.id,quoteId:replyTo?.id})
});
const addPhoto = node('button', 'chat-add-photo', '＋');
addPhoto.type = 'button';
addPhoto.title = '添加图片';
addPhoto.setAttribute('aria-label', '添加图片');
addPhoto.setAttribute('aria-expanded', 'false');
const pickMenu = node('div', 'chat-photo-menu');
pickMenu.hidden = true;
function togglePhotos(open) {
  if (open) modelMenu.open = false;
  pickMenu.hidden = !open;
  addPhoto.setAttribute('aria-expanded', String(open));
}
addPhoto.onclick = () => togglePhotos(pickMenu.hidden);
picker.append(addPhoto, pickMenu);
for (const camera of [false,true]) {
  const file = node('input', 'chat-photo-file');
  file.type = 'file';
  file.hidden = true;
  file.accept = camera ? 'image/*' : 'image/jpeg,image/png,image/webp';
  file.multiple = !camera;
  if (camera) file.setAttribute('capture','environment');
  const choose = node('button', camera ? 'chat-photo-camera' : 'chat-photo-album', camera ? '拍照' : '选择图片');
  choose.type = 'button';
  choose.onclick = () => { togglePhotos(false); file.click(); };
  file.onchange = () => {
    const selected = [...file.files];
    file.value = '';
    if (selected.length) void addPictures(selected);
  };
  pickMenu.append(choose);
  picker.append(file);
}
pickMenu.append(node('small', '', '最多 4 张 · 每张 16 MB 以内'));
input.before(picker);
form.querySelector(".chat-input-row").before(tray);
document.addEventListener('pointerdown', event => {
  if (!pickMenu.hidden && !picker.contains(event.target)) togglePhotos(false);
},true);
picker.addEventListener('keydown', event => {
  if (event.key === 'Escape') { togglePhotos(false); addPhoto.focus(); }
});

const viewer = node('dialog', 'chat-photo-viewer');
viewer.setAttribute('aria-label', '查看图片');
const viewport = node('div', 'chat-photo-viewport');
const fullPhoto = node('img', '');
fullPhoto.alt = '聊天图片';
const closePhoto = node('button', 'chat-photo-close', '×');
closePhoto.type = 'button';
closePhoto.setAttribute('aria-label','关闭图片');
closePhoto.onclick = () => viewer.close();
viewport.append(fullPhoto);
viewer.append(viewport, closePhoto);
room.append(viewer);
viewport.onclick = event => {
  if (event.target !== fullPhoto) return viewer.close();
  viewport.classList.toggle('zoomed');
};
viewer.onclose = () => {
  viewport.classList.remove('zoomed');
  fullPhoto.removeAttribute('src');
};
function enlarge(url) {
  fullPhoto.src = url;
  viewer.showModal();
}
function photoButton(photo, index) {
  const url = imageURL(photo);
  const button = node('button','chat-photo-open');
  button.type = 'button';
  button.setAttribute('aria-label', '放大第 ' + (index+1) + ' 张图片');
  const img = node('img','');
  img.alt = '图片 ' + (index+1);
  img.draggable = false;
  img.width = photo.width;
  img.height = photo.height;
  img.loading = 'lazy';
  img.onerror = () => {
    if (!button.isConnected) return;
    img.alt = '图片加载失败';
    button.onclick = () => { img.src = url; };
    img.onload = () => { button.onclick = () => enlarge(url); };
  };
  img.src = url;
  button.append(img);
  button.onclick = () => enlarge(url);
  return button;
}
function discardPhotos(items) {
  for (const photo of items) if (photo.url) URL.revokeObjectURL(photo.url);
}
function renderTray() {
  tray.hidden = !photos.length && !preparing;
  tray.replaceChildren(...photos.map((photo,i) => {
    const item = node('div','chat-photo-thumb');
    const remove = node('button','chat-photo-remove','×');
    remove.type = 'button';
    remove.setAttribute('aria-label','移除第 ' + (i+1) + ' 张图片');
    remove.onclick = () => {
      if (preparing || sending || opening) return;
      discardPhotos(photos.splice(i,1));
      renderTray();
      resize();
    };
    item.append(photoButton(photo,i),remove);
    return item;
  }));
  if (preparing) tray.append(node('span', 'chat-muted', '正在处理图片…'));
}
async function preparePhoto(file) {
  if (!file.size || file.size > 16*MiB) throw Error('请选择非空且不超过 16 MB 的图片。');
  const head = new Uint8Array(await file.slice(0,12).arrayBuffer());
  const png = [137,80,78,71,13,10,26,10].every((v,i)=>head[i]===v);
  const jpeg = head[0]===255 && head[1]===216 && head[2]===255;
  const webp = String.fromCharCode(...head.slice(0,4))==='RIFF' && String.fromCharCode(...head.slice(8))==='WEBP';
  if (!png && !jpeg && !webp) throw Error('请使用 JPG、PNG 或 WebP 图片。');
  let image;
  try { image = await createImageBitmap(file,{imageOrientation:'from-image'}); }
  catch { throw Error('无法解码这张图片，请换成 JPG、PNG 或 WebP。'); }
  const canvas = document.createElement('canvas');
  try {
    const scale = Math.min(1,2560/Math.max(image.width,image.height));
    const width = canvas.width = Math.max(1,Math.round(image.width*scale));
    const height = canvas.height = Math.max(1,Math.round(image.height*scale));
    const context = canvas.getContext('2d',{alpha:false});
    if (!context) throw Error('设备无法处理这张图片，请选择较小的图片。');
    context.fillStyle = '#fff';
    context.fillRect(0,0,width,height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(image,0,0,width,height);
    // Re-encode pixels only. Preserve crisp PNG screenshots when they fit.
    const encode = (type,q) => new Promise(resolve => canvas.toBlob(resolve,type,q));
    let blob = png ? await encode('image/png') : null;
    for (const quality of [.94,.87,.78]) {
      if (blob?.size && blob.size <= 4*MiB) break;
      blob = await encode('image/jpeg',quality);
    }
    if (!blob?.size || blob.size > 4*MiB) throw Error('压缩后仍超过 4 MB，请裁剪图片后再试。');
    return {blob,width,height,url:URL.createObjectURL(blob)};
  } finally {
    image.close();
    canvas.width = canvas.height = 0;
  }
}
async function addPictures(files) {
  if (!conversation || opening || preparing || sending) return feedback('请等本轮处理完成后再添加图片。');
  if (photos.length + files.length > pictureLimit) return feedback('一条消息最多放 4 张图片，请减少后再选。');
  const batch = [];
  preparing = true;
  togglePhotos(false);
  renderTray();
  resize();
  try {
    for (const file of files) batch.push(await preparePhoto(file));
    photos.push(...batch);
    feedback(imageInput === false ? '当前模型不支持识图，请在顶部切换模型。' : '');
  } catch (error) {
    discardPhotos(batch);
    feedback(error.message || '图片处理失败，请换一张图片。');
  } finally {
    preparing = false;
    renderTray();
    resize();
  }
}
room.addEventListener('dragover', event => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
  form.classList.add('chat-dropping');
});
room.addEventListener('dragleave', event => {
  if (!room.contains(event.relatedTarget)) form.classList.remove('chat-dropping');
});
room.addEventListener('drop', event => {
  form.classList.remove('chat-dropping');
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  if (event.dataTransfer.files.length) void addPictures([...event.dataTransfer.files]);
});
function withPhotos(payload) {
  if (!['send','edit'].includes(payload.action ?? 'send')) return payload;
  if (!photos.length && payload.action !== 'edit') return payload;
  const files = [];
  const images = photos.map(photo => photo.id ? {id:photo.id} : {upload:files.push(photo.blob)-1});
  if (!files.length) return {...payload,images};
  const data = new FormData();
  data.append('payload',JSON.stringify({...payload,images}));
  for (const file of files) data.append('files',file,file.type === 'image/png' ? 'image.png' : 'image.jpg');
  return data;
}

function avatar(el, person) {
  el.dataset.avatar = person === people.peer ? 'peer' : 'self';
  el.textContent = person.initials;
  el.setAttribute('aria-label', person.name + '的头像');
  el.setAttribute('role', 'img');
  const source = avatarImages[el.dataset.avatar];
  if (source) {
    const image = node('img', '');
    image.alt = '';
    image.addEventListener('error', () => { if(image.parentNode===el)el.textContent = person.initials; }, {once:true});
    image.src = source;
    el.replaceChildren(image);
  }
  return el;
}

const avatarImages = {self:'', peer:''};
const avatarEndpoint = role => '/api/chat-avatars/' + role;
const avatarFile = room.querySelector('#chat-avatar-file');
const cropDialog = room.querySelector('#chat-avatar-crop');
const cropCanvas = cropDialog.querySelector('canvas');
const cropSave = cropDialog.querySelector('[data-crop-save]');
const cropError = cropDialog.querySelector('[role=status]');
let avatarRole;
let crop;
let avatarPending = false;
window.addEventListener('card-pick',e=>{
 avatarRole=e.detail||'asset';
 const p=document.getElementById('pair-cards');
 p.append(avatarFile);document.body.append(cropDialog);
 p.addEventListener('close',()=>{room.append(avatarFile,cropDialog)},{once:true});
 avatarFile.click()
});
function setAvatar(role, image) {
  avatarImages[role] = image;
  for (const element of room.querySelectorAll('[data-avatar="' + role + '"]')) avatar(element, people[role]);
}
async function saveAvatar(role, image) {
  if (avatarPending) return;
  avatarPending = true;
  try {
    const session = await fetch('/api/home');
    if (!session.ok) throw Error('登录已失效，请重新进入小家。');
    const {csrf} = await session.json();
    const response = await fetch(avatarEndpoint(role), {method:'POST',
      headers:{'Content-Type':'application/json','X-CSRF-Token':csrf}, body:JSON.stringify({image})});
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw Error(error.error || (response.status === 413 ? '头像图片太大。' : '保存失败（HTTP ' + response.status + '）。'));
    }
    await window.syncPairCards();
    document.getElementById('card-status').textContent=image?'头像已同步。':'已恢复默认头像。';
    for (const element of room.querySelectorAll('[data-avatar="' + role + '"]')) {
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
        element.animate([{scale:.94,opacity:.72},{scale:1,opacity:1}], {duration:180});
    }
  } finally { avatarPending = false; }
}
document.getElementById('card-reset').onclick=async()=>{
 if(!await window.mistAsk('恢复我的默认头像？'))return;
 try{await saveAvatar('self',null)}catch(e){feedback(e.message)}
};
function paintCrop() {
  if (!crop) return;
  const range = name => Number(cropDialog.querySelector('[data-crop="' + name + '"]').value);
  const {image} = crop;
  const side = Math.min(image.naturalWidth, image.naturalHeight) / range('zoom');
  const context = cropCanvas.getContext('2d');
  context.clearRect(0,0,128,128);
  context.drawImage(image, (image.naturalWidth-side)*range('x'), (image.naturalHeight-side)*range('y'), side, side, 0, 0, 128, 128);
}
for (const input of cropDialog.querySelectorAll('[data-crop]')) input.addEventListener('input', paintCrop);
cropDialog.querySelector('[data-crop-cancel]').onclick = () => { if (!avatarPending) cropDialog.close(); };
cropDialog.addEventListener('cancel', event => { if (avatarPending) event.preventDefault(); });
cropDialog.addEventListener('close', () => {
  if (crop) URL.revokeObjectURL(crop.url);
  crop = undefined;
});
cropSave.onclick = async () => {
  if (!crop || avatarPending) return;
  cropSave.disabled = true;
  cropError.textContent = '';
  try {
    const image=cropCanvas.toDataURL('image/png').split(',')[1];
    if(crop.role==='asset')await window.addCardAsset(image);
    else await saveAvatar('self',image);
    cropDialog.close();
  } catch (error) { cropError.textContent = error.message; }
  finally { cropSave.disabled = false; }
};
avatarFile.addEventListener('change', async () => {
  const role = avatarRole;
  const file = avatarFile.files[0];
  avatarFile.value = '';
  if (!file || !role) return;
  if (file.size > 15_000_000) {
    feedback('照片超过 15 MB，请选一张较小的图片。');
    return;
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    crop = {role,image,url};
    for (const input of cropDialog.querySelectorAll('[data-crop]')) input.value = input.defaultValue;
    cropError.textContent = '';
    paintCrop();
    cropDialog.showModal();
  } catch {
    crop = undefined;
    URL.revokeObjectURL(url);
    feedback('此浏览器无法读取这张照片，请尝试 JPG、PNG 或 WebP。');
  }
});

function applyCards(s){
 for(const role of ['peer','self']){
  const person=people[role],card=s[role];
  const value=card.remark.trim()||card.nickname;
  if(role==='peer')room.querySelector('#chat-peer').textContent=value;
  if(person.name!==value){
   person.name=value;
   for(const row of list.querySelectorAll('.chat-row.chat-'+role)){
    row.querySelector('.chat-name').textContent=value;
   }
   for(const face of room.querySelectorAll('[data-avatar="'+role+'"]'))face.setAttribute('aria-label',value+'的头像');
   for(const q of list.querySelectorAll('blockquote[data-author="'+role+'"]'))q.textContent=value+' · '+q.dataset.quote;
   if(replyTo?.role===role){replyTo.name=value;quoteBox.firstElementChild.textContent=value+' · '+replyTo.text}
  }
  const url=card.avatar?avatarEndpoint(role)+'?v='+card.avatar:'';
  if(avatarImages[role]!==url)setAvatar(role,url);
 }
}
window.addEventListener('pair-snapshot',e=>applyCards(e.detail));
if(window.pairSnapshot)applyCards(window.pairSnapshot);
avatar(room.querySelector('#chat-peer-avatar'), people.peer);

function markdown(el, text) {
  const markup = /([*][*][^*\n]+[*][*]|\x60[^\x60\n]+\x60|\*[^*\n]+\*)/g;
  for (const [i, part] of text.split(markup).entries()) {
    if (i % 2 === 0) el.append(part);
    else if (part.startsWith('**')) el.append(node('strong', '', part.slice(2, -2)));
    else el.append(node(part.startsWith('*') ? 'em' : 'code', '', part.slice(1, -1)));
  }
}

function atBottom() {
  return history.scrollHeight - history.scrollTop - history.clientHeight < 48;
}
function followsLatest() { return !conversation?.page?.hasNewer && atBottom(); }
function scrollLatest() {
  history.scrollTop = history.scrollHeight;
  latest.hidden = true;
}
let lastScroll = 0;
history.addEventListener('scroll', () => {
  for (const menu of history.querySelectorAll('.chat-action-popover:popover-open')) menu.hidePopover();
  const top = history.scrollTop;
  const upward = top < lastScroll;
  lastScroll = top;
  latest.hidden = followsLatest();
  if (upward && top < 72 && !olderFailed) void loadOlder();
});
latest.addEventListener('click', async () => {
  if (!conversation?.page?.hasNewer) return scrollLatest();
  if (opening) return;
  opening = true;
  resize();
  try {
    showConversation(await (await chatRequest(conversationPath())).json());
    scrollLatest();
  } catch (error) { feedback(error.message); }
  finally { opening = false; resize(); }
});
olderButton.addEventListener('click', () => void loadOlder());

function setQuote(message) {
  replyTo = message ? {id: message.id, role:message.from, name: people[message.from].name, text: message.text || (message.images?.length ? photoLabel(message.images) : '')} : undefined;
  quoteBox.hidden = !replyTo;
  quoteBox.firstElementChild.textContent = replyTo ? replyTo.name + ' · ' + replyTo.text : '';
}
function clearEdit() {
  editing = undefined;
  editBox.hidden = true;
  send.textContent = '发送';
  discardPhotos(photos);
  photos = draftBeforeEdit?.photos ?? [];
  input.value = draftBeforeEdit?.text ?? '';
  draftBeforeEdit = undefined;
  renderTray();
}
function abandonPictures() {
  if (editing) clearEdit();
  if (!photos.length) return;
  discardPhotos(photos);
  photos = [];
  renderTray();
}
editBox.querySelector('button').addEventListener('click', () => {
  if (sending || opening || preparing) return;
  clearEdit();
  resize();
  input.focus();
});
quoteBox.querySelector('button').addEventListener('click', () => { setQuote(); input.focus(); });

function append(message, animate) {
  const person = people[message.from];
  if (lastTime === undefined || message.time - lastTime >= 300000 ||
      new Date(lastTime).toDateString() !== new Date(message.time).toDateString()) {
    const separator = node('li', 'chat-time');
    const stamp = node('time', '', formatTime.format(message.time));
    stamp.dateTime = new Date(message.time).toISOString();
    separator.append(stamp);
    list.append(separator);
  }
  lastTime = message.time;
  const row = node('li', 'chat-row chat-' + message.from);
  if (list.lastElementChild?.classList.contains('chat-' + message.from)) row.classList.add('chat-continuation');
  if (animate) row.classList.add('chat-arrival');
  row.dataset.messageId = message.id;
  if(message.pending852)row.dataset.pending852='1';
  if(message.realTime&&!message.optimistic)row.dataset.at845=message.realTime;
  const block = node('div', 'chat-block');
  block.append(node('div', 'chat-name', person.name + (message.demo ? ' · 演示' : '')));
  const bubble = node('div', 'chat-bubble');
  if(message.quote){
    const q=node('blockquote','',message.quote.name+' · '+message.quote.text);
    q.dataset.author=message.quote.role;q.dataset.quote=message.quote.text;bubble.append(q)
  }
  if (message.images?.length) {
    const gallery = node('div', 'chat-photo-grid');
    gallery.dataset.count = message.images.length;
    gallery.append(...message.images.map(photoButton));
    bubble.append(gallery);
    bubble.classList.add('chat-with-photos');
  }
  const body = node('div', 'chat-text');
  bubble.append(body);
  let stamp;
  if(message.sticker){
   stamp=new Image();stamp.className='st-picture';stamp.alt=message.sticker.name;
   register852(stamp,message.sticker,message.id);
   stamp.src='/api/stickers/'+message.sticker.id+'/original';stamp.draggable=false;
  }
  if(message.sticker?.placement==='only'){body.replaceChildren(stamp);bubble.classList.add('st-only')}
  else if(message.from==='peer')renderAir(body,message.text,markdown);
  else markdown(body,message.text);
  if (!message.text && message.placeholder) body.textContent = message.placeholder;

  const menu = node('button', 'chat-action-trigger', '⋯');
  menu.type = 'button';
  menu.setAttribute('aria-label', '消息操作');
  menu.setAttribute('aria-expanded', 'false');
  const options = node('div', 'chat-menu chat-action-popover');
  options.popover = 'auto';
  const close = () => options.hidePopover();
  function openActions() {
    if (options.matches(':popover-open')) return;
    options.showPopover();
    const anchor = bubble.getBoundingClientRect();
    const bounds = options.getBoundingClientRect();
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft ?? 0;
    const top = viewport?.offsetTop ?? 0;
    const right = left + (viewport?.width ?? innerWidth);
    const bottom = top + (viewport?.height ?? innerHeight);
    const x = message.from === 'self' ? anchor.right - bounds.width : anchor.left;
    const y = anchor.bottom + bounds.height + 8 < bottom ? anchor.bottom + 4 : anchor.top - bounds.height - 4;
    options.style.left = Math.max(left + 8, Math.min(x, right - bounds.width - 8)) + 'px';
    options.style.top = Math.max(top + 8, Math.min(y, bottom - bounds.height - 8)) + 'px';
  }
  menu.onclick = event => {
    if (options.matches(':popover-open')) return close();
    openActions();
    if (event.detail === 0) options.querySelector('button')?.focus();
  };
  options.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); close(); menu.focus(); }
  });
  options.addEventListener('toggle', () => menu.setAttribute('aria-expanded', options.matches(':popover-open')));
  const copy = node('button', '', '复制');
  const quote = node('button', '', '引用');
  copy.type = quote.type = 'button';
  copy.onclick = async () => {
    close();
    try { await navigator.clipboard.writeText(message.text); feedback('已复制。', true); }
    catch { feedback('无法访问剪贴板，请选中文字复制。'); }
  };
  quote.onclick = () => { setQuote(message); close(); input.focus(); };
  let press;
  let start;
  let pressedPhoto;
  bubble.addEventListener('pointerup',e=>{
    if(e.pointerType==='touch' && start && options.matches(':popover-open')){
      const y=history.scrollTop;
      requestAnimationFrame(()=>{if(options.isConnected && history.scrollTop===y && !document.querySelector('dialog[open],:popover-open'))openActions()})
    }
  });
  const cancel = () => { clearTimeout(press); start = undefined; };
  bubble.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch' || !event.isPrimary) return;
    pressedPhoto = false;
    start = [event.clientX, event.clientY];
    press = setTimeout(() => {
      pressedPhoto = !!event.target.closest('.chat-photo-open');
      if (!message.optimistic) openActions();
    }, 480);
  });
  bubble.addEventListener('pointermove', event => {
    if (start && Math.hypot(event.clientX-start[0], event.clientY-start[1]) > 9) cancel();
  });
  for (const name of ['pointerup','pointercancel','pointerleave']) bubble.addEventListener(name, cancel);
  bubble.addEventListener('contextmenu', event => {
    event.preventDefault();
    pressedPhoto = !!event.target.closest('.chat-photo-open');
    cancel();
    if (!message.optimistic) openActions();
  });
  bubble.addEventListener('click',event => {
    if (pressedPhoto && event.detail && event.target.closest('.chat-photo-open')) {
      event.preventDefault();
      event.stopPropagation();
      pressedPhoto = false;
    }
  },true);
  if (message.text) options.append(copy);
  options.append(quote);
  if(!message.demo&&message.id&&(message.status==='completed'||message.from==='self')){
    const keep=node('button','','放进小盒子')
    keep.type='button'
    keep.onclick=()=>{close();window.keep86({mid:message.id,branch:conversation.page?.branchId||conversation.active_branch_id,body:message.text})}
    options.append(keep)
  }
  if (message.from === 'self' ? !message.sticker && (message.text || message.images?.length) : ['completed','error','stopped','interrupted'].includes(message.status)) {
    const action = message.from === 'self' ? 'edit' : message.status === 'completed' ? 'regenerate' : 'retry';
    const operate = node('button', '', {edit:'编辑', regenerate:'重新生成', retry:'重试'}[action]);
    operate.type = 'button';
    operate.onclick = () => {
      if (opening || sending || preparing) return;
      close();
      if (action === 'edit') {
        if (!editing) draftBeforeEdit = {text:input.value, photos};
        else discardPhotos(photos);
        photos = [...(message.images || [])];
        renderTray();
        editing = message.id;
        editBox.hidden = false;
        send.textContent = '保存新版本';
        setQuote();
        input.value = message.text;
        resize();
        input.focus();
      } else if (!editing) sendTurn({action, targetId:message.id});
    };
    options.append(operate);
  }
  if(message.sticker?.placement==='before')block.append(stamp);
  block.append(bubble);
  if(message.sticker?.placement==='after')block.append(stamp);
  if (!message.optimistic) block.append(menu, options);
  row.append(avatar(node('span', 'chat-avatar'), person), block);
  list.append(row);
  if(message.from==="peer")activity871(row,message.activity871)
}

function resize() {
  const pinned=followsLatest();
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight + 2, 114) + 'px';
  if(pinned && !room.hidden) scrollLatest();
  const busy = opening || sending || preparing || !conversation;
  send.disabled = busy || (!input.value.trim() && !photos.length);
  addPhoto.disabled = busy || photos.length >= pictureLimit;
  for (const remove of tray.querySelectorAll('.chat-photo-remove')) remove.disabled = busy;
  editBox.querySelector('button').disabled = busy;
  selector.disabled = sending || opening || preparing;
  room.querySelector('#chat-new').disabled=selector.disabled;
  branches.disabled = sending || opening || preparing;
}
input.addEventListener('input', resize);
input.addEventListener('compositionstart', () => { composing = true; });
input.addEventListener('compositionend', () => { composing = false; });
input.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !touch.matches &&
      !composing && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault();
    if (!send.disabled) form.requestSubmit();
  }
});

const selector = room.querySelector('#chat-conversations');
const branches = room.querySelector('#chat-branches');
const stop = room.querySelector('#chat-stop');
let conversation;
let opening = false;
let turn;
let requestController;
let loadingOlder = false;
let olderFailed = false;
let live;
const conversationPath = () => 'conversations/' + conversation.id;

function visibleAnchor() {
  const top = history.getBoundingClientRect().top;
  const row = Array.from(list.querySelectorAll('.chat-row')).find(item => item.getBoundingClientRect().bottom > top);
  return row ? {id:row.dataset.messageId, offset:row.getBoundingClientRect().top-top} : null;
}
function restoreAnchor(anchor) {
  const row = anchor && list.querySelector('[data-message-id="' + CSS.escape(anchor.id) + '"]');
  if (row) history.scrollTop += row.getBoundingClientRect().top-history.getBoundingClientRect().top-anchor.offset;
}
function showConversation(data, {older=false, merge=false, anchor, skipUserArrival=false}={}) {
  const sameBranch = conversation?.id === data.id && conversation.page?.branchId === data.page?.branchId;
  const known = sameBranch && merge ? new Set(conversation.messages.map(message => message.id)) : null;
  if (sameBranch && (older || merge)) {
    const previous = conversation;
    const disconnected = data.messages.length && previous.messages.length &&
      data.messages[0].position > previous.messages.at(-1).position + 1;
    if (merge && (previous.page.hasNewer || disconnected)) {
      // A search window can be disjoint from the latest page.
      data = {...data,messages:previous.messages,page:{...previous.page,hasNewer:true}};
    } else {
      const updated = new Map([...previous.messages,...data.messages].map(m=>[m.id,m]));
      data = {...data, messages:[...updated.values()].sort((a,b)=>a.position-b.position),
        page:older ? {...previous.page, hasOlder:data.page.hasOlder, nextCursor:data.page.nextCursor}
          : {...data.page, hasOlder:previous.page.hasOlder, nextCursor:previous.page.nextCursor}};
    }
  }
  const prior=conversation;
  conversation = data;
  if(document.body.dataset.lab)sessionStorage.setItem('scene-current',data.id);
  if (!sameBranch) void refreshModel();
  olderFailed = false;
  olderButton.hidden = !data.page?.hasOlder;
  olderButton.textContent = '加载更早消息';
  branches.replaceChildren(...data.branches.map(branch => new Option(branch.label,branch.id)));
  branches.value = data.active_branch_id;
  lastTime = undefined;
  // Keep the stable prefix, including already decoded photos, across stream start/end.
  let keep=0;
  if(known&&!older){
    for(const old of prior.messages){
      const next=data.messages[keep];
      if(!next||old.id!==next.id||old.status!=='completed'||old.content!==next.content)break;
      keep++;
    }
  }
  if(keep){
    const end=String(data.messages[keep-1].id);
    while(list.lastElementChild && list.lastElementChild.dataset.messageId!==end)list.lastElementChild.remove();
    if(!list.lastElementChild) keep=0;
    else lastTime=Date.parse(data.messages[keep-1].created_at);
  }else list.replaceChildren();
  for (const message of data.messages.slice(keep)) {
    const quote = message.quote;
    append({
      activity871:message.activity871,id: message.id, from: message.role === 'assistant' ? 'peer' : 'self',
      realTime:message.created_at,time: Date.parse(message.created_at),
      images:message.images,sticker:message.sticker,pending852:message.pending852,
      text: live?.id===message.id && message.status==='streaming' ? live.text || message.content : message.content,
      status:message.status,
      placeholder: {streaming:'正在生成回复…', pending:'正在生成回复…',
        error:'回复失败，未生成文字。', stopped:'已停止，未生成文字。',
        interrupted:'回复已中断，未生成文字。'}[message.status],
      quote: quote ? {role:quote.role==='assistant'?'peer':'self', name: people[quote.role === 'assistant' ? 'peer' : 'self'].name, text: quote.content} : undefined,
    }, known && !known.has(message.id) && !(skipUserArrival && message.role === 'user'));
  }
  restoreAnchor(anchor);
  latest.hidden = followsLatest();
}

async function loadOlder() {
  if (loadingOlder || opening || !conversation?.page?.nextCursor) return;
  const {id,page} = conversation;
  loadingOlder = true;
  olderFailed = false;
  olderButton.disabled = true;
  olderButton.textContent = '正在加载…';
  try {
    const query = new URLSearchParams({branchId:page.branchId,before:page.nextCursor});
    const previous = await (await chatRequest('conversations/'+id+'/messages?'+query)).json();
    if (conversation?.id !== id || conversation.page?.nextCursor !== page.nextCursor) return;
    showConversation(previous,{older:true,anchor:visibleAnchor()});
  } catch {
    if (conversation?.page?.nextCursor === page.nextCursor) {
      olderFailed = true;
      olderButton.textContent = '重试加载更早消息';
    }
  } finally {
    loadingOlder = false;
    olderButton.disabled = false;
  }
}
const modelMenu = room.querySelector('.chat-model');
const modelCurrent = room.querySelector('#chat-current-model');
const modelOptions = room.querySelector('#chat-model-options');
const modelNote = room.querySelector('#chat-model-note');
let modelRequest = 0;
async function refreshModel(selection) {
  const request = ++modelRequest;
  if (!conversation?.id) {
    imageInput = null;
    modelCurrent.textContent = '模型';
    modelOptions.replaceChildren();
    modelNote.textContent = '请先打开一段会话。';
    return;
  }
  const id = conversation.id;
  const active = () => request === modelRequest && conversation?.id === id;
  if (selection === undefined) modelCurrent.textContent = '正在读取模型…';
  modelNote.textContent = selection === undefined ? '正在读取已授权模型…' : '正在切换…';
  for (const button of modelOptions.querySelectorAll('button')) button.disabled = true;
  try {
    const response = await chatRequest('conversations/' + id + '/model', selection === undefined ? undefined : {model:selection});
    const {current, models} = await response.json();
    if (!active()) return;
    imageInput = models.find(item => item.id === current)?.imageInput ?? null;
    window.models851=models.map(x=>x.id);window.ctxModel845=models.find(m=>m.id===current);modelCurrent.textContent = current === 'mock' ? '模拟模型' : current;
    modelOptions.replaceChildren(...models.map(item => {
      const option = node('button', 'chat-model-option', item.label);
      option.append(node('small','chat-model-image',item.imageInput === true ? '支持图片' :
        item.imageInput === false ? '仅文字' : '图片能力待确认'));
      option.type = 'button';
      option.setAttribute('aria-pressed', String(item.id === current));
      option.onclick = () => void refreshModel(item.id);
      return option;
    }));
    modelNote.textContent = !models.some(item => item.id === current)
      ? '本会话模型已不在授权列表，请选择其他模型。' : imageInput === false ? '当前模型不支持图片，请切换模型后再发图。' : '';
    if (selection !== undefined) {
      modelMenu.open = false;
      if (photos.length && imageInput === false) feedback('当前模型不支持识图，请在顶部切换模型。');
      else feedback('已切换模型', true);
    }
  } catch (error) {
    if (!active()) return;
    if (selection === undefined) {
      modelOptions.replaceChildren();
      modelCurrent.textContent = '模型暂不可用';
    } else for (const button of modelOptions.querySelectorAll('button')) button.disabled = false;
    modelNote.textContent = error.message;
  }
}
modelMenu.addEventListener('toggle', () => { if (modelMenu.open) void refreshModel(); });

async function updateProviderStatus() {
  try {
    const {mode, model} = await (await chatRequest('connections')).json();
    const state = model?.state;
    const issue = {reauth_required:'请停止服务并重新登录',expired:'授权过期或临近到期', identity_only:'套餐用量未授权',
      unauthorized:'未授权', uncertain:'需要人工恢复'}[state] ?? '连接异常';
    let label;
    if (mode === 'mock') label = '本地聊天 · 模拟模型';
    else if (mode === 'siwc') {
      const verification = {
        request_succeeded:'最近一次请求成功', request_failed:'最近一次请求失败',
        timeout:'最近一次请求超时',
      }[model.verification] ?? '本地授权就绪，远端待验证';
      label = 'SIWC · 仅文字 · ' + (state === 'plan_authorized' ? verification : issue);
    } else label = '模型连接状态暂不可用';
    providerStatus.textContent = label;
    if (mode === 'siwc' && state !== 'plan_authorized') feedback(issue);
  } catch {
    providerStatus.textContent = '模型连接状态暂不可用';
  }
}

async function reconnect(newChat = false) {
  if (opening || sending || preparing) return;
  opening = true;
  resize();
  feedback('正在连接本地聊天…');
  void updateProviderStatus();
  try {
    const collection = 'conversations';
    const created = newChat ? await (await chatRequest(collection, {})).json() : null;
    const result = await (await chatRequest(collection)).json();
    if (!result.conversations.length) {
      abandonPictures();
      conversation = undefined;
      list.replaceChildren();
      void refreshModel();
      olderButton.hidden = true;
      feedback('点击顶部更多菜单中的「新会话」开始聊天。');
      return;
    }
    const id = selector.value || result.conversations.find(c=>c.id===sessionStorage.getItem('scene-current'))?.id || result.conversations[0].id;
    const selected = (newChat ? created.id : id);
    selector.replaceChildren(...result.conversations.map(item => {
      const option = node('option', '', item.title);
      option.value = item.id;
      return option;
    }));
    selector.value = selected;
    const data = await (await chatRequest(collection + '/' + selected)).json();
    if (conversation?.id !== data.id || conversation?.active_branch_id !== data.active_branch_id) {
      abandonPictures();
      imageInput = null;
    }
    showConversation(data);
    setQuote();
    scrollLatest();
    feedback('');
  } catch (error) {
    conversation = undefined;
    feedback(error.message);
  } finally { opening = false; resize(); }
}
selector.addEventListener('change', () => reconnect());
async function changeBranch(branchId) {
  const response = await chatRequest(conversationPath() + '/select-branch', {
    branchId, expectedBranchId:conversation.active_branch_id,
  });
  const data = await response.json();
  abandonPictures();
  showConversation(data);
  setQuote();
  scrollLatest();
}
branches.addEventListener('change', async () => {
  if (!conversation) return;
  const selected = branches.value;
  branches.value = conversation.active_branch_id;
  if (opening || sending || preparing) return;
  opening = true;
  resize();
  try { await changeBranch(selected); feedback(''); }
  catch (error) { feedback(error.message); }
  finally { opening = false; resize(); }
});
room.querySelector('#chat-search').addEventListener('submit', async event => {
  event.preventDefault();
  const output = room.querySelector('#chat-search-results');
  output.textContent='正在查找…';
  try {
    const response = await chatRequest('search', {query:new FormData(event.currentTarget).get('query')});
    const data = await response.json();
    output.replaceChildren(node('p', '', data.total ? '显示 ' + data.results.length + ' / ' + data.total + ' 条' : '没有匹配的聊天记录'));
    for (const result of data.results) {
      const open = node('button', '', result.conversationTitle + ' · ' + result.snippet);
      open.type = 'button';
      open.onclick = async () => {
        if (opening || sending || preparing) return;
        selector.value = result.conversationId;
        await reconnect();
        if (conversation?.id !== result.conversationId || !result.branchId) return;
        opening = true;
        resize();
        try {
          if (conversation.active_branch_id !== result.branchId) await changeBranch(result.branchId);
          const query = new URLSearchParams({branchId:result.branchId,messageId:result.id});
          showConversation(await (await chatRequest(conversationPath() + '/locate?' + query)).json());
          document.querySelector('.chat-settings').open = false;
          list.querySelector('[data-message-id="' + CSS.escape(result.id) + '"]')?.scrollIntoView({block:'center'});
        } catch (error) { feedback(error.message); }
        finally { opening = false; resize(); }
      };
      output.append(open);
    }
  } catch (error) { output.textContent = error.message; }
});
room.querySelector('#chat-new').addEventListener('click', () => reconnect(true));
room.querySelector('#chat-reconnect').addEventListener('click', () => reconnect());
stop.addEventListener('click', async () => {
  if (!turn) return;
  try { await chatRequest(conversationPath() + '/stop', {requestId:turn}); }
  catch { feedback('停止请求失败，请重试。'); }
});
window.addEventListener('pagehide', () => requestController?.abort());

form.addEventListener('submit', event => {
  event.preventDefault();
  const draft = input.value;
  if (send.disabled) return;
  void sendTurn({text:draft, quoteId:replyTo?.id, ...(editing ? {action:'edit',targetId:editing} : {})});
});
async function sendTurn(operation) {
  if (!conversation || opening || sending || preparing) return;
  const draft = operation.text;
  const submittingPhotos = draft !== undefined && photos.length > 0;
  if (submittingPhotos && imageInput === false) {
    modelMenu.open = true;
    feedback('当前模型不支持图片，请选择支持识图的模型。');
    return;
  }
  togglePhotos(false);
  sending = true;
  selector.disabled = true;
  turn = crypto.randomUUID();
  requestController = new AbortController();
  resize();
  let terminal = false;
  let memoryNotice = '';
  let imageNotice = '';
  const followOnSend = followsLatest();
  const optimistic = operation.action === undefined && (draft || submittingPhotos) && followOnSend;
  if (optimistic) {
    append({id:turn,from:'self',time:Date.now(),text:draft,images:photos,optimistic:true},true);
    scrollLatest();
  }
  let accepted = false;
  let pendingFrame = 0;
  let dirtyText = false;
  function paintDelta() {
    cancelAnimationFrame(pendingFrame);
    pendingFrame = 0;
    if (!dirtyText) return;
    dirtyText = false;
    const body = activeBody();
    if (!body) return;
    const follow = followsLatest();
    body.classList.remove('chat-waiting');
    renderAir(body,live.text,markdown,true);
    if(!document.hidden){
     const count=body.querySelectorAll('.air-part').length
     live.first851??=Date.now()
     if(count>1){
      live.times851??=[live.first851]
      while(live.times851.length<count)live.times851.push(Date.now())
     }
    }
    if (follow) scrollLatest();
    else latest.hidden = false;
  }
  const activeBody = () => live && list.querySelector('[data-message-id="' + CSS.escape(live.id) + '"] .chat-text');
  try {
    const response = await chatRequest(conversationPath() + '/messages', withPhotos({
      ...operation, requestId:turn, branchId:conversation.active_branch_id,
      tailId:conversation.tail_id,
    }), requestController.signal);
    stop.hidden = false;
    await chatEvents(response, (event, data) => {
      if(event==='activity871'){
        if(live?.id===data.assistantId){
         const follow=followsLatest()
         activity871(list.querySelector('[data-message-id="'+CSS.escape(live.id)+'"]'),[data.record])
         if(follow)scrollLatest()
        }
        return
      }
      if(event==='sticker-error'){imageNotice='表情已下架或不可用，未发送。';return}
      if(event==='card-result'){window.dispatchEvent(new CustomEvent('cards-result',{detail:data}));return}
      if (event === 'delta' && live) {
        live.text += data.text;
        dirtyText = true;
        if (!pendingFrame) pendingFrame = requestAnimationFrame(paintDelta);
        return;
      }
      if (dirtyText) paintDelta();
      const follow = followsLatest();
      if (event === 'start') {
        const anchor = follow ? null : visibleAnchor();
        accepted = true;
        imageNotice = data.imageNotice || '';
        live = {id:data.assistantId,text:data.prefix||''};
        showConversation(data.conversation,{merge:true,anchor,skipUserArrival:optimistic});
        if (input.value === draft) input.value = '';
        if (operation.action === 'edit') clearEdit();
        else if (submittingPhotos) abandonPictures();
        setQuote();
        resize();
        if(!data.prefix) activeBody()?.classList.add('chat-waiting');
      } else if (event === 'memory') {
        memoryNotice = data.reason === 'timeout' ? '记忆检索超时，本轮已继续聊天。'
          : data.status === 'unavailable' ? '暂时无法检索记忆，本轮已继续聊天。' : '';

      }
      else if (event === 'done' || event === 'failure') {
        terminal = true;
        if(live?.times851)window.display851?.(live.id,live.times851)?.catch(()=>{})
        const streamBody = activeBody();
        if (streamBody && !live.text && event === 'failure')
          streamBody.textContent = data.status === 'stopped' ? '已停止，未生成文字。' : '回复失败，未生成文字。';
        streamBody?.classList.remove('chat-waiting');
        feedback(event === 'failure' ? data.message : [imageNotice,memoryNotice,data.older?'较早的原文未随本轮发送，未生成摘要。可说「查聊天记录」回看。':''].filter(Boolean).join(' '));
        void updateProviderStatus();
      }
      if (follow) scrollLatest();
      else latest.hidden = false;
    });
    if (!terminal) throw Error('连接中断。请重连以确认本轮状态。');
    const follow = followsLatest();
    const updated = await (await chatRequest(conversationPath())).json();
    showConversation(updated,{merge:true,anchor:follow ? null : visibleAnchor()});
    if (follow) scrollLatest();
  } catch (error) {
    paintDelta();
    feedback(error.message);
    const streamBody = activeBody();
    if (streamBody && !live.text) streamBody.textContent = '连接中断，请重连确认。';
  }
  finally {
    activeBody()?.classList.remove('chat-waiting');
    if (optimistic && !accepted) list.querySelector('[data-message-id="' + CSS.escape(turn) + '"]')?.remove();
    sending = false;
    selector.disabled = false;
    stop.hidden = true;
    requestController = undefined;
    turn = undefined;
    live = undefined;
    resize();
  }
}

const viewportMeta = document.querySelector('meta[name=viewport]');
const standardViewport = viewportMeta.content;
let restingViewportHeight = 0, viewportWidth = 0, viewportFrame = 0;

function resizeRoom() {
  if (room.hidden) return;
  const follow = followsLatest();
  const viewport = window.visualViewport;
  const width = document.documentElement.clientWidth;
  const height = viewport?.height || innerHeight;
  const top = Math.max(0, viewport?.offsetTop || 0);
  const focused = document.activeElement === input;
  if (width !== viewportWidth || !focused) {
    viewportWidth = width;
    restingViewportHeight = Math.max(innerHeight,height);
  }
  const keyboard = focused && Math.abs((viewport?.scale || 1)-1)<0.01 &&
    height < Math.max(innerHeight,restingViewportHeight)*0.82;
  document.body.classList.toggle('chat-keyboard', keyboard);
  // When Chrome resizes layout, let fixed insets follow it directly.
  // A panned visual viewport (Safari) supplies its own origin and height.
  const nativeFit = top === 0 && Math.abs(height-innerHeight)<1;
  room.classList.toggle('layout-fit', nativeFit);
  room.style.setProperty('--chat-vh', height + 'px');
  room.style.setProperty('--chat-offset', top + 'px');
  if (follow) scrollLatest();
}
function queueViewport(){
  if (!viewportFrame) viewportFrame=requestAnimationFrame(()=>{
    viewportFrame=0;
    resizeRoom();
  });
}

window.jump86=async x=>{
 if(opening||sending||preparing||input.value||editing||photos.length)throw Error()
 const path='conversations/'+encodeURIComponent(x.conversation)
 const query=new URLSearchParams({branchId:x.branch,messageId:x.message})
 const snapshot=await (await chatRequest(path+'/locate?'+query)).json()
 const collection=await (await chatRequest('conversations')).json()
 if(!collection.conversations.some(c=>c.id===x.conversation))throw Error()
 selector.replaceChildren(...collection.conversations.map(c=>new Option(c.title,c.id)))
 selector.value=x.conversation
 conversation=await (await chatRequest(path)).json()
 if(conversation.active_branch_id!==x.branch)await changeBranch(x.branch)
 location.hash='#chat'
 showConversation(snapshot.active_branch_id===x.branch?snapshot:await (await chatRequest(path+'/locate?'+query)).json())
 setQuote()
 requestAnimationFrame(()=>requestAnimationFrame(()=>list.querySelector('[data-message-id="'+CSS.escape(x.message)+'"]')?.scrollIntoView({block:'center'})))
}
function activate() {
  const open = location.hash === '#chat';
  const policy = open ? standardViewport+', interactive-widget=resizes-content' : standardViewport;
  if (viewportMeta.content!==policy) viewportMeta.content=policy;
  document.body.classList.toggle('chat-active', open);
  if (!open) document.body.classList.remove('chat-keyboard');
  else {
    window.scrollTo(0, 0);

    resizeRoom();
    resize();
    if (!conversation) reconnect();
  }
}
window.addEventListener('hashchange', activate);

window.addEventListener('resize', queueViewport);
window.addEventListener('pageshow', queueViewport);
room.addEventListener('focusin', queueViewport);
room.addEventListener('focusout', () => requestAnimationFrame(resizeRoom));
window.visualViewport?.addEventListener('resize', queueViewport);
window.visualViewport?.addEventListener('scroll', queueViewport);
new ResizeObserver(() => room.style.setProperty('--compose-height', form.offsetHeight + 'px')).observe(form);
activate();

