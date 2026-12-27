(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const inbox = byId('inbox-dialog');
  const prefs = byId('push-prefs');
  const status = byId('push-status');
  const labels = {notes:'小纸条',journal:'日记',chat:'聊天室'};
  let csrf, registration, subscription, publicKey;
  async function request(path, value) {
    if (value && !csrf) {
      const response = await fetch('/api/home');
      if (!response.ok) throw Error('请先登录小家。');
      csrf = (await response.json()).csrf;
    }
    const response = await fetch('/api/'+path,value ? {
      method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(value)
    } : {});
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(result.error || '暂时无法完成，请稍后再试。');
    return result;
  }
  const run = (task, message) => task().catch(error => { message.textContent = error.message; });
  const inboxStatus = byId('inbox-status');
  function button(text, action) {
    const control = document.createElement('button');
    control.type = 'button'; control.textContent = text; control.onclick = () => run(action,inboxStatus);
    return control;
  }
  async function load() {
    const filters = new URLSearchParams({kind:byId('inbox-kind').value,state:byId('inbox-state').value});
    const result = await request('inbox?'+filters);
    const badge = byId('inbox-count');
    badge.hidden = !result.unread;
    badge.textContent = result.unread > 99 ? '99+' : result.unread;
    byId('inbox-open').setAttribute('aria-label',result.unread ? '消息中心，'+result.unread+' 条未读' : '消息中心');
    inboxStatus.textContent = result.items.length ? '' : '目前没有符合条件的消息。';
    byId('inbox-items').replaceChildren(...result.items.map(item => {
      const row = document.createElement('li');
      row.dataset.unread = !item.read;
      const meta = document.createElement('small');
      meta.textContent = labels[item.kind] + ' · ' + new Date(item.created*1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'});
      row.append(meta,button(item.title,async () => {
        if (!item.read) await request('inbox',{id:item.id,read:true});
        inbox.close();
        location.hash = item.kind === 'chat' ? 'chat' : item.kind+'/'+item.id;
        await load();
      }),button(item.read?'标为未读':'标为已读',async () => {
        await request('inbox',{id:item.id,read:!item.read});
        await load();
      }));
      return row;
    }));
  }
  byId('inbox-open').onclick = () => { inbox.showModal(); void run(load,inboxStatus); };
  byId('inbox-close').onclick = () => inbox.close();
  byId('inbox-kind').onchange = byId('inbox-state').onchange = () => run(load,inboxStatus);
  byId('inbox-read-all').onclick = () => run(async () => {
    await request('inbox',{id:'all',read:true}); await load();
  },inboxStatus);
  function loadHome() {
    if (!document.hidden && ['', '#home'].includes(location.hash)) void run(load,inboxStatus);
  }
  window.addEventListener('hashchange',loadHome);
  document.addEventListener('visibilitychange',loadHome);
  setInterval(loadHome,60000);
  loadHome();
  const enable = byId('push-enable');
  const remove = byId('push-remove');
  const test = byId('push-test');
  const supported = 'Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator;
  async function prepare() {
    enable.disabled = true;
    if (!supported) { status.textContent = '此浏览器暂不支持系统推送。站内消息仍可使用。'; return; }
    publicKey = (await request('push')).publicKey;
    if (!publicKey) { status.textContent = '服务器推送尚未启用。站内消息仍可使用。'; return; }
    registration = await navigator.serviceWorker.getRegistration();
    if (!registration?.active) { status.textContent = '通知服务正在准备，请稍后重新打开设置。'; return; }
    subscription = await registration.pushManager.getSubscription();
    const data = subscription ? await request('push',{action:'status',subscription}) : null;
    enable.hidden = prefs.hidden = false;
    enable.hidden = Boolean(data?.enabled);
    remove.hidden = !subscription;
    test.hidden = prefs.hidden = !data?.enabled;
    enable.disabled = false;
    for (const check of prefs.querySelectorAll('[name=type]')) check.checked = (data?.types ?? Object.keys(labels)).includes(check.value);
    prefs.elements.preview.checked = Boolean(data?.preview);
    prefs.elements.start.value = data?.start || ''; prefs.elements.end.value = data?.end || '';
    status.textContent = data?.enabled ? '此设备已订阅。' : Notification.permission === 'denied' ?
      '浏览器已禁止通知，可在此站点的权限设置中恢复。' : '此设备未订阅系统通知。';
  }
  async function save() {
    const fields = new FormData(prefs);
    await request('push',{action:'save',subscription,types:fields.getAll('type'),preview:fields.has('preview'),
      start:fields.get('start'),end:fields.get('end')});
  }
  byId('notice-settings').addEventListener('toggle',event => {
    if (event.currentTarget.open) void run(prepare,status);
  });
  enable.onclick = () => run(async () => {
    if (!registration || !publicKey) return;
    if (await Notification.requestPermission() !== 'granted') { await prepare(); return; }
    const key = Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/')+'='),letter => letter.charCodeAt(0));
    subscription ??= await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
    await save(); await prepare();
  },status);
  remove.onclick = () => run(async () => {
    await request('push',{action:'remove',subscription}); await subscription.unsubscribe(); await prepare();
  },status);
  prefs.onsubmit = event => { event.preventDefault(); void run(async () => { await save(); status.textContent = '通知偏好已保存。'; },status); };
  test.onclick = () => run(async () => {
    await request('push',{action:'test',subscription}); status.textContent = '推送服务已接受测试通知，请查看设备。';
  },status);
})();
