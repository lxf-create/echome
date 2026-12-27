window.housePrefs=(()=>{
 const [remote,csrf]=JSON.parse(atob(document.currentScript.dataset.boot));
 const keys=['breeze02','breeze.chat.3','breeze.wall.1','breeze-date','moon-alpha'];
 const read=k=>{try{return localStorage.getItem(k)}catch{return null}};
 const local=read('breeze.device')==='local', edits=new Map(), queues=new Map(),errors=new Set();
 let changed=false, busy=0;
 const msg=()=>document.getElementById('sync-status');
 function status(){
  if(msg())msg().textContent=local?'仅保存在此设备':errors.size?'部分设置未同步，原值已保留。请刷新核对后再调整。':busy?'正在同步…':changed?'其他设备有更新，刷新后生效。':'跟随小家 · 刷新可读取其他设备的更新';
 }
 function getItem(k){
  if(!keys.includes(k)||local)return read(k);
  return edits.get(k)??remote[k]?.[0]??read(k)
 }
 function push(k,v){
  busy++;status();
  const job=(queues.get(k)||Promise.resolve()).catch(()=>{}).then(async()=>{
   const rev=remote[k]?.[1]||0,img=k.startsWith('img.');
   if(!img&&remote[k]?.[0]===v)return;
   const r=await fetch('/api/preferences/'+k+'?rev='+rev,{method:'POST',headers:{'X-CSRF-Token':csrf,...(img?{}:{'Content-Type':'application/json'})},body:img?v:JSON.stringify(v),keepalive:!img});
   if(!r.ok)throw Error('同步失败 '+r.status);
   remote[k]=[img?null:v,(await r.json()).rev];errors.delete(k)
  }).catch(e=>{errors.add(k);throw e}).finally(()=>{busy--;status()});
  queues.set(k,job);return job
 }
 function setItem(k,v){
  if(local||!keys.includes(k))return localStorage.setItem(k,v);
  edits.set(k,String(v));push(k,String(v)).catch(()=>{})
 }
 async function photo(name,readLocal,file){
  if(local)return readLocal(file);
  const k='img.'+name;
  if(file)return push(k,file);
  if(remote[k]){
   const r=await fetch('/api/preferences/'+k);if(!r.ok)throw Error();return r.blob()
  }
  const blob=await readLocal();
  if(blob)await push(k,blob).catch(()=>{});
  return blob
 }
 if(!local)for(const k of keys){
  const v=read(k);
  if(!remote[k]&&v?.trim()&&v!=='{}')push(k,v).catch(()=>{})
 }
 document.addEventListener('DOMContentLoaded',()=>{
  const mode=document.getElementById('sync-mode');mode.value=local?'local':'home';
  mode.onchange=async()=>{
   const value=mode.value;mode.value=local?'local':'home';
   if(!await mistAsk('切换后会刷新页面，请先保留未发送的内容。继续吗？'))return;
   await Promise.allSettled(queues.values());
   if(errors.size&&!local){status();return}
   localStorage.setItem('breeze.device',value);location.reload()
  };
  status()
 });
 document.addEventListener('visibilitychange',async()=>{
  if(local||document.hidden||busy)return;
  try{const r=await fetch('/api/preferences');if(!r.ok)return;const latest=await r.json();
   changed=Object.keys(latest).some(k=>!/^breeze[.](nickname|remark)[.]|^card[.]/.test(k)&&latest[k][1]!==remote[k]?.[1]);status()
  }catch{}
 });
 return {getItem,setItem,photo,get breeze02(){return getItem('breeze02')},get message(){return local?'已在此设备保存':'同步状态见外观与氛围'}}
})();
