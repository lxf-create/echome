(()=>{
 const $=id=>document.getElementById(id),grid=$('photo-grid'),input=$('photo-files'),dialog=$('viewer'),info=$('photo-info');
 let pending,index,rows=[],original,thumbs=[],generation=0;
 function db(){
  if(!pending)pending=new Promise((resolve,reject)=>{
   const r=indexedDB.open('community-life-local',1);
   r.onupgradeneeded=()=>{r.result.createObjectStore('thumbs',{keyPath:'id',autoIncrement:true});r.result.createObjectStore('originals')};
   r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
  });
  return pending
 }
 async function transact(write,task){
  const store=await db();
  return new Promise((resolve,reject)=>{
   const t=store.transaction(['thumbs','originals'],write?'readwrite':'readonly');
   const req=task(t.objectStore('thumbs'),t.objectStore('originals'));
   t.oncomplete=()=>resolve(req?.result);t.onabort=()=>reject(t.error);
  })
 }
 async function remote(path='',body){
  const options=body?{method:'POST',headers:{'X-CSRF-Token':(await (await fetch('/api/home')).json()).csrf},body}:{};
  const r=await fetch('/api/album'+path,options);if(!r.ok)throw Error('相册请求失败 '+r.status);return r
 }
 const run=fn=>async()=>{try{await fn()}catch{info.textContent='相册读取失败，请检查网络和登录状态。'}};
 function release(){thumbs.forEach(u=>URL.revokeObjectURL(u));thumbs=[]}
 async function render(){
  const token=++generation;
  const list=await transact(false,t=>t.getAll()).catch(()=>[]);list.push(...(await (await remote()).json()).map(id=>({id}))); 
  if(token!==generation)return;
  release();rows=list.reverse();
  $('cloud-photo-tip').hidden=!rows.some(r=>typeof r.id==='string');
  $('device-photo-tip').hidden=!rows.some(r=>typeof r.id==='number');
  info.textContent=rows.length?rows.length+' 张照片':'还没有照片，点右上角导入。';
  grid.replaceChildren(...rows.map(({thumb},i)=>{
   const button=document.createElement('button'),img=new Image(),url=thumb?URL.createObjectURL(thumb):'/api/album/'+rows[i].id+'/thumb';
   if(thumb)thumbs.push(url);else button.title='私人云相册';img.alt='查看第 '+(i+1)+' 张照片';img.loading='lazy';img.decoding='async';img.src=url;
   if(typeof rows[i].id==='number')button.dataset.local='';button.append(img);button.onclick=run(()=>view(i));return button
  }));
 }
 let version=0;
 async function view(i){
  const n=++version,id=rows[i].id,file=typeof id==='string'?await (await remote('/'+id+'/original')).blob():await transact(false,(_,o)=>o.get(id));
  if(n!==version)return;
  if(!file){dialog.close();return render()}
  index=i;if(original)URL.revokeObjectURL(original);
  original=URL.createObjectURL(file);dialog.querySelector('img').src=original;
  dialog.querySelector('small').textContent=(i+1)+' / '+rows.length;
  $('older-photo').disabled=i===0;$('next-photo').disabled=i===rows.length-1;
  if(!dialog.open)dialog.showModal()
 }
 dialog.onclose=()=>{version++;URL.revokeObjectURL(original);dialog.querySelector('img').removeAttribute('src')};
 $('older-photo').onclick=run(()=>view(index-1));$('next-photo').onclick=run(()=>view(index+1));
 $('exit-photo').onclick=()=>dialog.close();
 $('remove-photo').onclick=run(async()=>{
  const id=rows[index].id;
  if(!await mistAsk(typeof id==='string'?'从私人相册删除？其他设备也将同步删除。':'从本机相册删除这张照片？不会删除手机原文件。'))return;
  if(typeof id==='string')await remote('/'+id+'/remove','delete');else await transact(true,(t,o)=>{t.delete(id);o.delete(id)});dialog.close();await render()
 });
 $('add-photo').onclick=()=>input.click();
 input.onchange=run(async()=>{
  const files=[...input.files];input.value='';let failed=0;
  $('add-photo').disabled=true;
  try{
   for(const [i,file] of files.entries()){
    info.textContent='正在整理 '+(i+1)+' / '+files.length;
    let bitmap;
    try{
     if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>20*1024*1024)throw Error();
     bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});
     await remote('',file);
    }catch{failed++}finally{bitmap?.close()}
   }
   await render();if(failed)info.textContent+= ' · '+failed+' 张未导入，请检查网络、空间及格式（JPG、PNG、WebP，静态图片 ≤20 MB、3200 万像素）。'
  }finally{$('add-photo').disabled=false}
 });
 function tab(local){
  $('local-photos').hidden=!local;$('chat-photos').hidden=local;$('add-photo').hidden=!local;
  $('local-tab').setAttribute('aria-pressed',local);$('chat-tab').setAttribute('aria-pressed',!local)
 }
 $('local-tab').onclick=()=>{tab(true);run(render)()};$('chat-tab').onclick=()=>tab(false);
 function route(){
  if(location.hash==='#album'&&!$('local-photos').hidden)run(render)();
  else{generation++;release();grid.replaceChildren();rows=[];dialog.close()}
  if(location.hash!=='#reading')$('reading-details').close();
 }
 window.addEventListener('pageshow',route);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!dialog.open)route()});window.addEventListener('hashchange',route);route()
})();
