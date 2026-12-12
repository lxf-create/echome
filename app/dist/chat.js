import {chatRequest, chatEvents} from './chat-api.js';

const people = {
  peer: {name: '助手', initials: '助'},
  self: {name: '用户', initials: '用'},
};
const room = document.querySelector('.chat-room');
const history = room.querySelector('#chat-history');
const list = room.querySelector('#chat-messages');
const input = room.querySelector('#chat-input');
const send = room.querySelector('#chat-send');
const form = room.querySelector('#chat-compose');
const quoteBox = room.querySelector('#chat-quote');
const editBox = room.querySelector('#chat-edit');
const status = room.querySelector('#chat-status');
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

function avatar(el, person) {
  el.textContent = person.initials;
  el.setAttribute('aria-label', person.name + '的临时文字头像');
  el.setAttribute('role', 'img');
  el.title = '临时文字头像';
  return el;
}

room.querySelector('#chat-peer').textContent = people.peer.name;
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
  } catch (error) { status.textContent = error.message; }
  finally { opening = false; resize(); }
});
olderButton.addEventListener('click', () => void loadOlder());

function setQuote(message) {
  replyTo = message ? {id: message.id, name: people[message.from].name, text: message.text} : undefined;
  quoteBox.hidden = !replyTo;
  quoteBox.firstElementChild.textContent = replyTo ? replyTo.name + ' · ' + replyTo.text : '';
}
function clearEdit() {
  editing = undefined;
  editBox.hidden = true;
  send.textContent = '发送';
}
editBox.querySelector('button').addEventListener('click', () => {
  clearEdit();
  input.value = '';
  resize();
  input.focus();
});
quoteBox.querySelector('button').addEventListener('click', () => { setQuote(); input.focus(); });

function append(message) {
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
  row.dataset.messageId = message.id;
  const block = node('div', 'chat-block');
  block.append(node('div', 'chat-name', person.name + (message.demo ? ' · 演示' : '')));
  const bubble = node('div', 'chat-bubble');
  if (message.quote) bubble.append(node('blockquote', '', message.quote.name + ' · ' + message.quote.text));
  const body = node('div', 'chat-text');
  markdown(body, message.text);
  if (!message.text && message.placeholder) body.textContent = message.placeholder;
  bubble.append(body);
  const details = node('details', 'chat-actions');
  const menu = node('summary', '', '⋯');
  menu.setAttribute('aria-label', '消息操作');
  const options = node('div', 'chat-menu');
  const copy = node('button', '', '复制');
  const quote = node('button', '', '引用');
  copy.type = quote.type = 'button';
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(message.text); status.textContent = '已复制。'; }
    catch { status.textContent = '无法访问剪贴板，请选中文字复制。'; }
    details.open = false;
  };
  quote.onclick = () => { setQuote(message); details.open = false; input.focus(); };
  row.addEventListener('contextmenu', event => {
    event.preventDefault();
    details.open = true;
    menu.focus();
  });
  options.append(copy, quote);
  if (message.from === 'self' ? message.text : ['completed','error','stopped','interrupted'].includes(message.status)) {
    const action = message.from === 'self' ? 'edit' : message.status === 'completed' ? 'regenerate' : 'retry';
    const operate = node('button', '', {edit:'编辑', regenerate:'重新生成', retry:'重试'}[action]);
    operate.type = 'button';
    operate.onclick = () => {
      if (opening || sending) return;
      details.open = false;
      if (action === 'edit') {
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
  details.append(menu, options);
  block.append(bubble, details);
  row.append(avatar(node('span', 'chat-avatar'), person), block);
  list.append(row);
}

function resize() {
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight + 2, 114) + 'px';
  send.disabled = opening || sending || !conversation || !input.value.trim();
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
function showConversation(data, {older=false, merge=false, anchor}={}) {
  const sameBranch = conversation?.id === data.id && conversation.page?.branchId === data.page?.branchId;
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
  conversation = data;
  olderFailed = false;
  olderButton.hidden = !data.page?.hasOlder;
  olderButton.textContent = '加载更早消息';
  branches.replaceChildren(...data.branches.map(branch => new Option(branch.label,branch.id)));
  branches.value = data.active_branch_id;
  lastTime = undefined;
  list.replaceChildren();
  for (const message of data.messages) {
    const quote = message.quote;
    append({
      id: message.id, from: message.role === 'assistant' ? 'peer' : 'self',
      time: Date.parse(message.created_at),
      text: live?.id===message.id && message.status==='streaming' ? live.text || message.content : message.content,
      status:message.status,
      placeholder: {streaming:'正在生成回复…', pending:'正在生成回复…',
        error:'回复失败，未生成文字。', stopped:'已停止，未生成文字。',
        interrupted:'回复已中断，未生成文字。'}[message.status],
      quote: quote ? {name: people[quote.role === 'assistant' ? 'peer' : 'self'].name, text: quote.content} : undefined,
    });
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
async function updateProviderStatus() {
  try {
    const {mode, model} = await (await chatRequest('connections')).json();
    const state = model?.state;
    const issue = {expired:'授权过期或临近到期', identity_only:'套餐用量未授权',
      unauthorized:'未授权', uncertain:'需要人工恢复'}[state] ?? '连接异常';
    let label;
    if (mode === 'mock') label = '本地聊天 · 模拟模型';
    else if (mode === 'siwc') {
      const modelId = typeof model?.id === 'string' && model.id ? ' · ' + model.id : '';
      const verification = {
        request_succeeded:'最近一次请求成功', request_failed:'最近一次请求失败',
        timeout:'最近一次请求超时',
      }[model.verification] ?? '本地授权就绪，远端待验证';
      label = 'SIWC · ' + (state === 'plan_authorized' ? verification : issue) + modelId;
    } else label = '模型连接状态暂不可用';
    providerStatus.textContent = label;
  } catch {
    providerStatus.textContent = '模型连接状态暂不可用';
  }
}

async function reconnect(newChat = false) {
  if (opening || sending) return;
  opening = true;
  resize();
  status.textContent = '正在连接本地聊天…';
  void updateProviderStatus();
  try {
    const collection = 'conversations';
    if (newChat) conversation = await (await chatRequest(collection, {})).json();
    const result = await (await chatRequest(collection)).json();
    if (!result.conversations.length) {
      conversation = undefined;
      list.replaceChildren();
      olderButton.hidden = true;
      status.textContent = '点击顶部更多菜单中的「新会话」开始聊天。';
      return;
    }
    const id = selector.value || result.conversations[0].id;
    const selected = (newChat ? conversation.id : id);
    selector.replaceChildren(...result.conversations.map(item => {
      const option = node('option', '', item.title);
      option.value = item.id;
      return option;
    }));
    selector.value = selected;
    showConversation(await (await chatRequest(collection + '/' + selected)).json());
    if (editing) {clearEdit(); input.value = '';}
    setQuote();
    scrollLatest();
    status.textContent = '';
  } catch (error) {
    conversation = undefined;
    status.textContent = error.message;
  } finally { opening = false; resize(); }
}
selector.addEventListener('change', () => reconnect());
async function changeBranch(branchId) {
  const response = await chatRequest(conversationPath() + '/select-branch', {
    branchId, expectedBranchId:conversation.active_branch_id,
  });
  showConversation(await response.json());
  if (editing) {clearEdit(); input.value = '';}
  setQuote();
  scrollLatest();
}
branches.addEventListener('change', async () => {
  if (!conversation) return;
  const selected = branches.value;
  branches.value = conversation.active_branch_id;
  if (opening || sending) return;
  opening = true;
  resize();
  try { await changeBranch(selected); status.textContent = ''; }
  catch (error) { status.textContent = error.message; }
  finally { opening = false; resize(); }
});
room.querySelector('#chat-search').addEventListener('submit', async event => {
  event.preventDefault();
  const output = room.querySelector('#chat-search-results');
  try {
    const response = await chatRequest('search', {query:new FormData(event.currentTarget).get('query')});
    const data = await response.json();
    output.replaceChildren(node('p', '', data.total ? '显示 ' + data.results.length + ' / ' + data.total + ' 条' : '没有匹配的聊天记录'));
    for (const result of data.results) {
      const open = node('button', '', result.conversationTitle + ' · ' + result.snippet);
      open.type = 'button';
      open.onclick = async () => {
        if (opening || sending) return;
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
        } catch (error) { status.textContent = error.message; }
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
  catch { status.textContent = '停止请求失败，请重试。'; }
});
window.addEventListener('pagehide', () => requestController?.abort());

form.addEventListener('submit', event => {
  event.preventDefault();
  const draft = input.value;
  if (send.disabled) return;
  void sendTurn({text:draft, quoteId:replyTo?.id, ...(editing ? {action:'edit',targetId:editing} : {})});
});
async function sendTurn(operation) {
  if (!conversation || opening || sending) return;
  const draft = operation.text;
  sending = true;
  selector.disabled = true;
  turn = crypto.randomUUID();
  requestController = new AbortController();
  resize();
  let terminal = false;
  let memoryNotice = '';
  const activeBody = () => live && list.querySelector('[data-message-id="' + CSS.escape(live.id) + '"] .chat-text');
  try {
    const response = await chatRequest(conversationPath() + '/messages', {
      ...operation, requestId:turn, branchId:conversation.active_branch_id,
      tailId:conversation.tail_id,
    }, requestController.signal);
    stop.hidden = false;
    await chatEvents(response, (event, data) => {
      const follow = followsLatest();
      if (event === 'start') {
        const anchor = follow ? null : visibleAnchor();
        live = {id:data.assistantId,text:''};
        showConversation(data.conversation,{merge:true,anchor});
        if (input.value === draft) input.value = '';
        if (operation.action === 'edit') clearEdit();
        setQuote();
        resize();
        const budget = Number(data.memoryTimeoutMs);
        status.textContent = Number.isFinite(budget) ? '正在检索记忆，最多 '+budget/1000+' 秒…' : '正在检索记忆…';
      } else if (event === 'memory') {
        memoryNotice = data.reason === 'timeout' ? '记忆检索超时，本轮已继续聊天。'
          : data.status === 'unavailable' ? '暂时无法检索记忆，本轮已继续聊天。' : '';
        status.textContent = memoryNotice || '正在生成回复…';
      } else if (event === 'delta' && live) {
        live.text += data.text;
        const streamBody = activeBody();
        if (streamBody) streamBody.textContent = live.text;
      }
      else if (event === 'done' || event === 'failure') {
        terminal = true;
        const streamBody = activeBody();
        if (streamBody && !live.text && event === 'failure')
          streamBody.textContent = data.status === 'stopped' ? '已停止，未生成文字。' : '回复失败，未生成文字。';
        status.textContent = event === 'failure' ? data.message : memoryNotice;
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
    status.textContent = error.message;
    const streamBody = activeBody();
    if (streamBody && !live.text) streamBody.textContent = '连接中断，请重连确认。';
  }
  finally {
    sending = false;
    selector.disabled = false;
    stop.hidden = true;
    requestController = undefined;
    turn = undefined;
    live = undefined;
    resize();
  }
}

function resizeRoom() {
  if (room.hidden) return;
  const follow = followsLatest();
  const viewport = window.visualViewport;
  const height = viewport?.height ?? innerHeight;
  document.body.classList.toggle('chat-keyboard', touch.matches && innerHeight - height > 100);
  room.style.setProperty('--chat-vh', height + 'px');
  room.style.setProperty('--chat-offset', (viewport?.offsetTop ?? 0) + 'px');
  if (follow) requestAnimationFrame(scrollLatest);
}

function activate() {
  const open = !location.hash || location.hash === '#chat';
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
window.addEventListener('resize', resizeRoom);
window.visualViewport?.addEventListener('resize', resizeRoom);
window.visualViewport?.addEventListener('scroll', resizeRoom);
activate();
