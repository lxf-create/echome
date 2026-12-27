'use strict';
const byId = id => document.getElementById(id);
const duration = ms => ms === null ? '缺少数据' : ms > 0 && ms < 60000 ? '不足 1 分钟' : `${Math.floor(ms / 3600000)} 小时 ${Math.floor(ms / 60000) % 60} 分钟`;
const sum = rows => rows === null ? null : rows.reduce((total, [start,end]) => total + end - start, 0);
const range = (rows, left, right) => rows.reduce((total, [start,end]) => total + Math.max(0, Math.min(end,right)-Math.max(start,left)), 0);
function windowUsage(snapshot, start, end) {
  if (!snapshot) return '缺少数据';
  const measured = range(snapshot.apps, start, end);
  const complete = Number.isInteger(snapshot.coverageStart)
    && snapshot.coverageStart <= start && snapshot.observed >= end;
  return complete ? duration(measured) : measured ? duration(measured) + ' · 部分记录' : '缺少完整记录';
}
let csrf;
async function read(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) throw Error('request');
  return response.json();
}
async function refresh() {
  const {today, previous, paired, synced, previousDate} = await read('/api/daily');
  byId('device').textContent = paired ? (synced ? '最近同步 ' + new Date(synced * 1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}) + '（北京时间）' : '已绑定，等待首次同步') : '手机未绑定';
  byId('summary').textContent = today ? `已记录前台 ${windowUsage(today, 0, 86400000)} · 亮屏 ${duration(sum(today.screen))} · 锁屏解除事件 ${today.unlocks === null ? '缺少数据' : today.unlocks.length + ' 次'}` : '今天还没有同步记录。';
  byId('timeline').replaceChildren();
  byId('apps').replaceChildren();
  if (today) {
    const totals = new Map();
    today.apps.forEach(([start,end,app])=>totals.set(app,(totals.get(app)||0)+end-start));
    for (const [app,ms] of [...totals].sort((a,b)=>b[1]-a[1]).slice(0,20)) {
      const item = document.createElement('li');
      item.textContent = `${today.labels?.[app] || app} · ${duration(ms)}`;
      item.title = app;
      byId('apps').append(item);
    }
    for (let hour=0;hour<24;hour++) {
      const block = document.createElement('span');
      const ms = range(today.apps,hour*3600000,(hour+1)*3600000);
      block.className = ms ? 'hour used' : 'hour';
      block.textContent = `${String(hour).padStart(2,'0')}:00`;
      block.title = windowUsage(today, hour*3600000, (hour+1)*3600000);
      block.setAttribute('aria-label',block.textContent+' '+block.title);
      byId('timeline').append(block);
    }
  }
  const late = windowUsage(previous,23*3600000,24*3600000);
  const early = windowUsage(today,0,5*3600000);
  byId('night').textContent = `${previousDate} 晚 · 23:00–00:00（${late}），次日 00:00–05:00（${early}）`;
}
document.querySelectorAll('[data-action]').forEach(button => button.onclick = async () => {
  const action = button.dataset.action;
  if (!await mistAsk({pair:'生成新钥匙会使旧钥匙失效。继续吗？',revoke:'解除绑定并停止接收？',erase:'解除绑定并删除在线使用记录？受保护的备份仍可能留有副本。'}[action])) return;
  byId('key').textContent = '';
  try {
    csrf ||= (await read('/api/home')).csrf;
    const data = await read('/api/daily/device',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({action})});
    byId('key').textContent = data.key || '';
    byId('message').textContent = data.key ? '钥匙只显示一次，请仅输入日常感知应用。' : '已完成。';
    await refresh();
  } catch { byId('message').textContent = '操作失败，请刷新后重试。'; }
});
refresh().catch(()=>{byId('summary').textContent='读取失败，请刷新或重新登录。';});

if(location.port==='18333'){
 document.querySelectorAll('[data-action]').forEach(b=>b.disabled=true);
 byId('message').textContent='独立预览不绑定设备，也不会读取正式记录。';
}
