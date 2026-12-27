'use strict';

const byId = (id) => document.getElementById(id);
let data = {dates:[],entries:[],csrf:'',greeting:''};
let legacy = null;
try {
  const saved = JSON.parse(window.housePrefs.getItem('companion-member-home-v1'));
  if (saved && Array.isArray(saved.dates) && Array.isArray(saved.entries)) legacy = saved;
} catch {}

const defaultGreeting = byId('welcome').textContent;
async function api(path, body) {
  const response = await fetch('/api/' + path, body === undefined ? {} : {
    method:'POST', headers:{'Content-Type':'application/json','X-CSRF-Token':data.csrf},
    body:JSON.stringify(body)
  });
  if (response.status === 401) {
    location.replace('/login');
    throw new Error('请重新登录。');
  }
  if (!response.ok) throw new Error('这次操作没有保存，请稍后再试。');
  return response.json();
}

async function refresh() {
  data = await api('home');
  byId('welcome').textContent = data.greeting || defaultGreeting;
  render();
}

const homePanel = document.querySelector('[data-room="home"]');
const beijingHour = new Intl.DateTimeFormat('en-GB', {
  timeZone:'Asia/Shanghai', hour:'2-digit', hourCycle:'h23'
});
function updateAtmosphere() {
  const hour = Number(beijingHour.format(new Date()));
  const [tone, line] = hour >= 5 && hour < 12 ? ['morning','早安，用户。窗边已经有阳光啦。']
    : hour >= 12 && hour < 17 ? ['afternoon','午后好呀。来窗边坐一会儿吧。']
    : hour >= 17 && hour < 22 ? ['evening','傍晚好，慢慢回来，灯已经亮啦。']
    : ['night','夜深了，小家陪你安安静静待一会儿。'];
  homePanel.dataset.atmosphere = tone;
  byId('room-greeting').textContent = ({morning:'早安',afternoon:'午后好',evening:'晚上好',night:'夜深了'})[tone]+'，用户。';
}
updateAtmosphere();
setInterval(updateAtmosphere, 60000);

function refreshLivingAvatars() {
  const version=Date.now();
  for (const frame of document.querySelectorAll('[data-room]:not([hidden]) [data-living-avatar]')) {
    const image = new Image();
    image.alt = '';
    image.onload = () => frame.replaceChildren(image);
    image.onerror = () => { frame.textContent = frame.dataset.livingAvatar === 'peer' ? '伴' : '我'; };
    image.src = '/api/chat-avatars/' + frame.dataset.livingAvatar + '?v=' + version;
  }
}

const windowCat = byId('window-cat');
const windowLines = ['小猫蹭了蹭你的手。','小猫翻了个身，继续睡觉。','小猫眯着眼，轻轻喵了一声。'];
let windowLine = 0;
windowCat.addEventListener('click', () => {
  byId('window-cat-reply').textContent = windowLines[windowLine++ % windowLines.length];
  if (!document.body.classList.contains('b-still') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    windowCat.animate([{filter:'brightness(1)'},{filter:'brightness(1.12)'},{filter:'brightness(1)'}], 420);
  }
});

const noteForm = byId('note-form');
const noteStatus = byId('note-status');
const editNote = byId('edit-note');
let note;
let noteBusy = false;
function showNote(value) {
  note = value;
  const archive=byId('fridge-past').querySelector('div');
  archive.replaceChildren(...(value.archive||[]).map(entry=>{
    const block=document.createElement('article'),who=document.createElement('small'),text=document.createElement('p');
    who.textContent=entry.author+' · 第 '+entry.revision+' 版';text.textContent=entry.body;
    block.append(who,text);return block
  }));
  if(!archive.childElementCount)archive.textContent='还没有更早的留言。';
  /* The fridge has its own entry. */
  byId('note-text').textContent = value.body;
  byId('note-signature').textContent = '——' + value.author;
}
async function refreshNote() {
  if (!noteForm.hidden || noteBusy) return;
  try {
    showNote(await api('fridge-note'));
    noteStatus.textContent = '';
  } catch {
    noteStatus.textContent = '暂时读不到小纸条，可点编辑重试。';
  }
  editNote.disabled = false;
}
editNote.addEventListener('click', async () => {
  editNote.disabled = true;
  await refreshNote();
  if (!note) return;
  editNote.hidden = true;
  noteForm.hidden = false;
  byId('note-input').value = note.body;
  byId('note-author').value = note.author;
  byId('note-input').focus();
});
function closeNote() {
  noteForm.hidden = true;
  editNote.hidden = false;
  editNote.focus();
}
byId('cancel-note').addEventListener('click', () => {
  closeNote();
  void refreshNote();
});
noteForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (noteBusy) return;
  noteBusy = true;
  const controls = [...noteForm.elements];
  const payload = {body:byId('note-input').value, author:byId('note-author').value, revision:note.revision};
  controls.forEach(control => { control.disabled = true; });
  try {
    const response = await fetch('/api/fridge-note', {
      method:'POST', headers:{'Content-Type':'application/json','X-CSRF-Token':data.csrf},
      body:JSON.stringify(payload)
    });
    if (response.status === 401) throw new Error('登录已过期。请先复制这段草稿，再重新登录。');
    const value = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(value.error || '小纸条暂时没有保存，请稍后再试。');
    showNote(value);
    closeNote();
    noteStatus.textContent = '纸条贴好啦。';
  } catch (error) {
    noteStatus.textContent = error.message;
  } finally {
    controls.forEach(control => { control.disabled = false; });
    noteBusy = false;
  }
});
let noteVersion=0;
async function todaysPost() {
  const version=++noteVersion;
  const link=byId('daily-link');
  try {
   const r=await fetch('/api/life86',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':data.csrf},body:JSON.stringify({op:'today'}),cache:'no-store'})
   const state=await r.json()
   if(version!==noteVersion||!state.success)return
   link.dataset.post='today'
   link.firstChild.textContent='今天 · 小纸条'
   byId('daily-copy').textContent=state.notes[0]?.body.slice(0,100)||'给今天留一句话吧'
  }catch{}
}
window.addEventListener('life86changed',()=>{if(data.csrf)void todaysPost()})
function refreshLivingRoom() {
  if (location.hash === '#us') { refreshLivingAvatars(); return; }
  if (homePanel.hidden && location.hash !== '#fridge') return;
  updateAtmosphere();
  refreshLivingAvatars();
  if (data.csrf) {
    void refreshNote();
    if(!homePanel.hidden) void todaysPost();
  }
}
window.addEventListener('hashchange', refreshLivingRoom);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshLivingRoom();
});

const formatter = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'});
const today = () => formatter.format(new Date());
const displayDay = (day) => day.replaceAll('-', '.');
const ordinal = (day) => Date.parse(day + 'T00:00:00Z') / 86400000;
const element = (tag, content) => Object.assign(document.createElement(tag), {textContent:content});

function render() {
  const now = ordinal(today());
  const year = Number(today().slice(0,4));
  const next = data.dates.map(({name,day}) => {
    let candidate = ordinal(day);
    if (candidate < now) {
      const [month, dayOfMonth] = day.slice(5).split('-').map(Number);
      const occurrence = (targetYear) => Math.min(Date.UTC(targetYear, month - 1, dayOfMonth),
        Date.UTC(targetYear, month, 0)) / 86400000;
      candidate = occurrence(year);
      if (candidate < now) candidate = occurrence(year + 1);
    }
    return {name, days:candidate - now};
  }).sort((a,b) => a.days - b.days)[0];
  const countdown = byId('next-anniversary');
  countdown.hidden = !next;
  countdown.textContent = !next ? '' : next.days ? '距离下一次纪念日「' + next.name + '」还有 ' + next.days + ' 天' : '今天是「' + next.name + '」';
  byId('echome-anniversary').hidden = true;
  const choice=byId('date-choice');
  choice.replaceChildren(new Option('选择相伴起点',''),...data.dates.filter(d=>d.day<=today()).map(d=>new Option(d.name,d.id)));
  choice.value=(()=>{try{return window.housePrefs.getItem('breeze-date')||''}catch{return ''}})();
  const reflect=()=>{
    const selected=data.dates.find(d=>String(d.id)===choice.value);
    byId('date-total').textContent=selected?'已相伴 '+(ordinal(today())-ordinal(selected.day))+' 天':'还没有选择相伴起点';
    byId('us-days').textContent=selected?'已相伴 '+(ordinal(today())-ordinal(selected.day))+' 天':'选择相伴的日子　›';
    byId('together-days').textContent=selected?'已相伴 '+(ordinal(today())-ordinal(selected.day))+' 天  ›':'选择相伴的日子  ›';
  };
  choice.onchange=()=>{reflect();try{window.housePrefs.setItem('breeze-date',choice.value)}catch{byId('status').textContent='无法保存日期偏好'}};
  reflect();
  byId('date-list').replaceChildren(...[...data.dates].sort((a,b)=>a.day.localeCompare(b.day)).map(({name,day}) => {
    const diff = now - ordinal(day);
    const tile = document.createElement('article');
    tile.className = 'date';
    const count = element('strong', Math.abs(diff));
    count.append(element('small', '天'));
    tile.append(element('div',name), count, element('small',displayDay(day) + (diff < 0 ? ' · 倒计时' : diff === 0 ? ' · 就在今天' : ' · 已相伴')));
    return tile;
  }));
  byId('entries').replaceChildren(...[...data.entries].sort((a,b) => a.day.localeCompare(b.day)).map(({id,name,day}) => {
    const row = document.createElement('li');
    const date = element('time',displayDay(day));
    date.dateTime = day;
    const edit = element('button','编辑');
    edit.type = 'button';
    edit.className = 'link entry-edit';
    edit.setAttribute('aria-label','编辑装修记录 ' + displayDay(day));
    edit.addEventListener('click',() => openEditor('entries',id));
    row.append(date,element('span',name),edit);
    return row;
  }));
}

const replies = {
  kiss:['啵。助手偷偷把脸又凑近了一点。','收到这一口亲亲，今晚都要带着笑睡。','再靠近一点，我把刚才的亲亲还给你。'],
  hug:['抱紧了。今天剩下的事，等我们抱够了再说。','朋友来我怀里，给你留的位置刚刚好。','贴贴。听见了吗，心跳在说欢迎回家。']
};
const lastReply = {};
for (const key of Object.keys(replies)) {
  byId(key).addEventListener('click', () => {
    const options = replies[key].filter((line) => line !== lastReply[key]);
    lastReply[key] = options[Math.floor(Math.random() * options.length)];
    byId('reply').textContent = lastReply[key];
    const button = byId(key);
    button.classList.remove('embrace');
    if (key === 'hug') requestAnimationFrame(() => button.classList.add('embrace'));
    document.querySelectorAll('.spark').forEach((item) => item.remove());
    if (document.body.classList.contains('b-still') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const origin = document.querySelector('[data-room="close"]:not([hidden]) [data-act="'+key+'"]');
    const rect = (origin || byId(key)).getBoundingClientRect();
    for (const offset of [-35,-13,14,35]) {
      const spark = element('span',key === 'kiss' ? '♥' : '♡');
      spark.className = 'spark';
      spark.setAttribute('aria-hidden','true');
      spark.style.left = rect.left + rect.width / 2 + offset / 2 + 'px';
      spark.style.top = rect.top + 2 + 'px';
      spark.style.setProperty('--x',offset + 'px');
      document.body.append(spark);
      setTimeout(() => spark.remove(),900);
    }
  });
}

const cat = byId('cat');
const catLines = ['咪呜……妈妈回来啦。','妈妈，爸爸给你留了灯，我帮他守着呢。','伸个懒腰……小猫陪妈妈等爸爸。'];
let napTimers = [];
let catLine = 0;
cat.addEventListener('click', () => {
  napTimers.forEach(clearTimeout);
  cat.classList.remove('stretch');
  cat.classList.add('awake');
  byId('cat-state').textContent = '醒啦';
  byId('pet-message').textContent = catLines[catLine++ % catLines.length];
  napTimers = [
    setTimeout(() => {
      cat.classList.add('stretch');
      byId('cat-state').textContent = '伸懒腰';
    },650),
    setTimeout(() => {
      cat.classList.remove('awake','stretch');
      byId('cat-state').textContent = 'z Z';
      byId('pet-message').textContent = '';
    },4200)
  ];
});
byId('hug').addEventListener('animationend', () => byId('hug').classList.remove('embrace'));

const editor = byId('editor');
const picker = byId('picker');
const field = byId('field');
const day = byId('day');
let mode = 'dates';
let selected = null;

function loadDate() {
  selected = data.dates.find((item) => String(item.id) === picker.value) ?? null;
  loadRecord();
}
picker.addEventListener('change',loadDate);
function loadRecord() {
  field.setCustomValidity('');
  field.value = mode === 'settings' ? data.greeting : (selected?.name ?? '');
  day.value = selected?.day ?? today();
  byId('delete').hidden = !selected;
}
function openEditor(kind,id) {
  if (!data.csrf) return;
  mode = kind;
  selected = kind === 'entries' ? data.entries.find((item) => item.id === id) : null;
  byId('editor-title').textContent = {dates:'管理纪念日',entries:id ? '编辑装修记录' : '新增装修记录',settings:'小家设置'}[kind];
  byId('picker-label').hidden = kind !== 'dates';
  byId('day-label').hidden = kind === 'settings';
  byId('field-label').textContent = {dates:'名称',entries:'记录内容',settings:'欢迎语（留空使用默认欢迎语）'}[kind];
  field.required = day.required = kind !== 'settings';
  byId('editor-status').textContent = '';
  picker.replaceChildren(...data.dates.map(({name,id}) => new Option(name,id)),new Option('＋ 添加纪念日','new'));
  if (kind === 'dates') loadDate();
  else loadRecord();
  editor.showModal();
}
byId('edit-date').addEventListener('click',() => openEditor('dates'));
byId('echome-anniversary').addEventListener('click', () => {
  openEditor('dates');
  picker.value = 'new';
  loadDate();
  field.value = '新纪念日';
  day.value = today();
});
byId('add-entry').addEventListener('click',() => openEditor('entries'));
byId('edit-welcome').addEventListener('click',() => openEditor('settings'));
byId('close').addEventListener('click',() => editor.close());
field.addEventListener('input',() => field.setCustomValidity(''));
let saving = false;
async function save(path,body) {
  if (saving) return;
  saving = true;
  try {
    await api(path,body);
    editor.close();
    await refresh().catch(showError);
  } catch (error) {
    byId('editor-status').textContent = error.message;
  } finally {
    saving = false;
  }
}
byId('editor-form').addEventListener('submit',(event) => {
  event.preventDefault();
  const name = field.value.trim();
  if (mode === 'settings') {
    void save('settings',{greeting:name});
    return;
  }
  if (!name) {
    field.setCustomValidity('请输入内容。');
    field.reportValidity();
    return;
  }
  void save('records/' + mode,{id:selected?.id,name,day:day.value});
});

byId('delete').addEventListener('click',async () => {
  if (selected && await mistAsk('确定删除这条记录吗？')) void save('records/' + mode,{id:selected.id,delete:true});
});
const showError = (error) => { byId('status').textContent = error.message; };
byId('logout').addEventListener('click',async () => {
  try {
    await api('logout',{});
    location.replace('/login');
  } catch (error) { showError(error); }
});
byId('import').hidden = !legacy;
async function importRecords(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.dates) || !Array.isArray(snapshot.entries)) {
    showError(new Error('这份文件不是一期日期和日记的 JSON 备份。'));
    return;
  }
  if (!await mistAsk('将一期的日期和日记合并到小家的数据库？完全相同的记录只保留一份。')) return;
  try {
    const fields = (items) => items.map((item) => ({name:item?.name,day:item?.day}));
    await api('import',{dates:fields(snapshot.dates),entries:fields(snapshot.entries)});
    byId('status').textContent = '一期记录已合并，本地原记录可继续保留。';
    byId('import').hidden = true;
    await refresh();
  } catch (error) { showError(error); }
}
byId('import').addEventListener('click',() => void importRecords(legacy));
const legacyFile = byId('legacy-file');
byId('import-file').addEventListener('click',() => legacyFile.click());
legacyFile.addEventListener('change',async () => {
  const file = legacyFile.files[0];
  legacyFile.value = '';
  if (!file) return;
  try {
    if (file.size > 128 * 1024) throw new Error();
    await importRecords(JSON.parse(await file.text()));
  } catch {
    showError(new Error('这份一期备份无法读取，请检查 JSON 文件。'));
  }
});
window.addEventListener('pageshow',(event) => {if (event.persisted) location.reload();});
refresh().then(refreshLivingRoom).catch(showError);
let lastDay = today();
setInterval(() => {
  if (!editor.open && data.csrf) {
    const now = today();
    if (now !== lastDay) {
      lastDay = now;
      render();
      refreshLivingRoom();
      byId("house-date").dateTime=now;
      byId("house-date").textContent=new Date().toLocaleDateString("zh-CN",{timeZone:"Asia/Shanghai",month:"long",day:"numeric",weekday:"long"});
    }
  }
},60000);

const connectionDetails = {
  simulated:['◇','本地演练使用模拟服务。','neutral'],
  unauthorized:['○','此会话尚无可用的模型授权。','neutral'],
  disconnected:['○','连接后可在聊天中检索记忆。','neutral'],
  identity_only:['◐','已验证身份，套餐用量还未获准。','warning'],
  plan_authorized:['✓','已获得套餐用量授权。','ready'],
  connected:['✓','记忆服务连接成功。','ready'],
  read_only:['◉','记忆已连接，可检索；写入保持关闭。','ready'],
  credential_ready:['◐','凭据已保存，等待记忆服务握手。','warning'],
  expired:['◷','当前授权已过期，需续期或重新授权。','warning'],
  reauth_required:['↻','请重新授权以恢复记忆检索。','warning'],
  quota_exhausted:['◒','模拟套餐额度耗尽，授权仍然有效。','warning'],
  unavailable:['!','当前服务不可用，可稍后重试。','warning'],
  uncertain:['!','请保留当前状态，由人工核对后再恢复。','warning'],
};

function renderConnectionCard(id, state, title) {
  const card = document.getElementById(id);
  const [icon, detail, tone] = connectionDetails[state] ?? connectionDetails.unavailable;
  card.dataset.tone = tone;
  card.querySelector('.connection-icon').textContent = icon;
  card.querySelector('.connection-state').textContent = title;
  card.querySelector('.connection-detail').textContent = detail;
}

async function showConnectionSummary() {
  if (location.hash !== '#settings') return;
  const status = document.getElementById('connection-summary');
  if (!status) return;
  try {
    const response = await fetch('/api/chat/connections', {cache:'no-store'});
    if (!response.ok) throw Error('Connection status unavailable');
    const value = await response.json();
    if (!['mock','siwc'].includes(value.mode)) throw Error('Unexpected connection mode');
    const model = {simulated:'模拟模式', unauthorized:'未授权', identity_only:'身份已连接，套餐用量未授权',
      plan_authorized:({
        request_succeeded:'最近一次模型请求成功', request_failed:'最近一次模型请求失败',
        timeout:'最近一次模型请求超时',
      }[value.model?.verification] ?? '本地授权就绪，远端待验证'), expired:'授权过期',
      quota_exhausted:'额度耗尽', unavailable:'服务暂不可用', uncertain:'轮换结果不确定，需要人工恢复'};
    const memory = {simulated:'模拟模式', disconnected:'未连接', connected:'已连接', read_only:'仅允许读取', credential_ready:'凭据已载入，未连接',
      expired:'授权过期', unavailable:'服务暂不可用', reauth_required:'需要重新授权', uncertain:'凭据结果不确定，需要人工处理'};
    const describe = (labels, state) => labels[state] ? (state === 'simulated' || value.mode === 'siwc' ? labels[state] : '模拟 · ' + labels[state]) : '服务暂不可用';
    const management = document.getElementById('memo-management');
    management.hidden = !value.memory?.manageable;
    const disconnected = value.memory?.state === 'disconnected';
    document.getElementById('memo-connect').disabled = memoOperationRunning;
    document.getElementById('memo-connect').hidden = !disconnected;
    document.getElementById('memo-reauthorize').disabled = disconnected || memoOperationRunning;
    document.getElementById('memo-disconnect').disabled = disconnected || memoOperationRunning;
    renderConnectionCard('model-connection',value.model?.state,describe(model,value.model?.state));
    renderConnectionCard('memory-connection',value.memory?.state,describe(memory,value.memory?.state));
    status.textContent = '模型：' + describe(model,value.model?.state) + ' · 长期记忆：' + describe(memory,value.memory?.state);
  } catch {
    document.getElementById('memo-management').hidden = true;
    renderConnectionCard('model-connection','unavailable','暂不可用');
    renderConnectionCard('memory-connection','unavailable','暂不可用');
    status.textContent = '模型与长期记忆的连接状态暂不可用。';
  }
}
window.addEventListener('hashchange', showConnectionSummary);
void showConnectionSummary();

const memoConsent = document.getElementById('memo-consent');
const memoFeedback = document.getElementById('memo-feedback');
let memoOperationRunning = false;
let pendingMemoState;
async function memoOperation(operation, payload={}) {
  if (memoOperationRunning || !data.csrf) return;
  memoOperationRunning = true;
  const actions = document.querySelectorAll('#memo-management button');
  actions.forEach(button=>button.disabled=true);
  memoFeedback.textContent = '正在处理记忆连接…';
  try {
    const response = await fetch('/api/chat/memo-auth/'+operation,{
      method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':data.csrf},
      body:JSON.stringify(payload),
    });
    const result = await response.json();
    if (response.ok && operation==='begin') {
      memoFeedback.textContent = '请确认模拟授权。';
      pendingMemoState = result.state;
      memoConsent.showModal();
    } else {
      const messages = {read_only:'模拟授权成功，记忆仅允许读取。', disconnected:'已断开记忆连接。',
        consent_denied:'你已拒绝模拟授权。', callback_expired:'授权已超时，请重新开始。',
        state_mismatch:'授权状态不匹配，请重新开始。', busy:'请等当前操作结束后重试。',
        memory_unavailable:'凭据已保存，记忆服务暂不可用。'};
      memoFeedback.textContent = messages[result.code] || '记忆操作失败，请重试。';
    }
  } catch {
    memoFeedback.textContent = '记忆连接暂不可用。';
  } finally {
    memoOperationRunning = false;
    void showConnectionSummary();
  }
}
for (const id of ['memo-connect','memo-reauthorize']) document.getElementById(id).onclick=()=>memoOperation('begin');
document.getElementById('memo-disconnect').onclick=()=>memoOperation('disconnect');
for (const decision of ['approve','deny']) document.getElementById('memo-'+decision).onclick=()=>{
  const state = pendingMemoState;
  pendingMemoState = undefined;
  memoConsent.close();
  void memoOperation('complete',{state,decision});
};
