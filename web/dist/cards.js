(()=>{
 const $=id=>document.getElementById(id),panel=$('pair-cards'),status=$('card-status'),note=$('his-note');
 let state,seen=-1,timer,dirty=false,rev,loading=false;
 const el=(tag,t)=>{const e=document.createElement(tag);e.textContent=t;return e};
 const api=async (path='',data)=>{
  const options={};if(data!==undefined){
   const {csrf}=await (await fetch('/api/home')).json();
   Object.assign(options,{method:'POST',headers:{'X-CSRF-Token':csrf,'Content-Type':'application/json'},body:JSON.stringify(data)})
  }
  const r=await fetch('/api/'+path,options);
  if(!r.ok)throw Error(r.status===409?'已有更新，请重新打开名片核对，或检查素材是否已满。':'名片未能保存或读取，请检查登录与网络。');
  return r.json()
 };
 const action=fn=>async()=>{try{await fn()}catch(e){status.textContent=e.message}};
 function toast(t){
  if(location.hash!=='#chat')return;
  const b=$('card-toast');clearTimeout(timer);b.textContent=t;b.hidden=false;timer=setTimeout(()=>b.hidden=true,4200)
 }
 function message(e){
  const who=e.actor==='companion'?'助手':'你';
  if(e.kind==='avatar')return who+'换了头像'+(e.value?' · '+e.value:'')+' ♡';
  return who+'把'+(e.actor==='companion'?'你的':'助手的')+'备注'+(e.value?'改成了「'+e.value+'」':'清空了')
 }
 function display(s){
  for(const role of ['self','peer']){
   const face=$('face-'+role);face.textContent=role==='self'?'我':'伴';
   if(s[role].avatar){const img=new Image();img.alt=s[role].nickname;img.src='/api/chat-avatars/'+role+'?v='+s[role].avatar;face.replaceChildren(img)}
   $('nick-'+role).textContent=s[role].nickname
  }
  if(!dirty){note.value=s.peer.remark;rev=s.rev}
  $('mine').textContent=s.self.remark||'还没有备注';
  $('card-notify').checked=s.notify;
  $('card-history').replaceChildren(...s.events.map(e=>el('p',new Date(e.time*1000).toLocaleString('zh-CN')+' · '+message(e))));
  if(!s.events.length)$('card-history').textContent='还没有变更。';
  $('card-pool').replaceChildren(...s.assets.map(a=>{
   const row=el('div',''),img=new Image(),del=el('button','移出');img.src='/api/cards/assets/'+a.id;img.alt='';
   del.onclick=action(async()=>{if(confirm('从可选素材中移出这张头像？')){await api('cards/assets/'+a.id,{remove:true});await refresh()}});
   row.append(img,el('span',a.label),del);return row
  }))
 }
 async function refresh(){
  if(loading){await loading.catch(()=>{});return refresh()}
  loading=api('cards');
  try{
   const s=await loading,prior=state;state=s;
   if(prior&&['peer','self'].some(k=>prior[k].avatar!==s[k].avatar)){
    window.refreshLivingAvatars?.()
   }
   if(!prior||['peer','self'].some(k=>JSON.stringify(prior[k])!==JSON.stringify(s[k]))){
    window.pairSnapshot=s;window.dispatchEvent(new CustomEvent('pair-snapshot',{detail:s}))
   }
   if(panel.open&&(!prior||JSON.stringify(prior)!==JSON.stringify(s)))display(s);
   if(seen>=0&&s.notify&&s.revision>seen&&s.events.length){
    const fresh=s.events.filter(x=>x.id>seen).reverse();
    void fresh
   }
   window.cardTimeline845=s.notify?s.events.map(e=>({id:e.id,t:e.time*1000,text:message(e)})):[]
   window.dispatchEvent(new Event('timeline845'))
   seen=s.revision;
  }finally{loading=null}
 }
 function check(){if(!document.hidden&&(panel.open||['#us','#chat'].includes(location.hash)))refresh().catch(()=>{if(panel.open)status.textContent='名片暂时无法同步。'})}
 window.syncPairCards=refresh;
 const openPanel=action(async()=>{document.querySelector('.chat-settings').open=false;dirty=false;status.textContent='';if(!panel.open)panel.showModal();if(state)display(state);await refresh();display(state)});
 $('cards-close').onclick=()=>panel.close();
 note.oninput=()=>dirty=true;
 $('his-save').onclick=action(async()=>{
  await api('preferences/breeze.remark.peer?rev='+rev,note.value.trim());dirty=false;status.textContent='备注已同步 ♡';await refresh();display(state)
 });
 $('card-notify').onchange=action(async()=>{await api('cards/notifications',$('card-notify').checked?'on':'off');await refresh()});
 $('my-pick').onclick=()=>window.dispatchEvent(new CustomEvent('card-pick',{detail:'self'}));
 $('profile-cards').onclick=$('cards-open').onclick=openPanel;
 $('asset-pick').onclick=()=>{if(!$('asset-label').value.trim()){status.textContent='先给这张素材起个名字。';return}window.dispatchEvent(new Event('card-pick'))};
 window.addCardAsset=async image=>{await api('cards/assets',{image,label:$('asset-label').value.trim()});$('asset-label').value='';status.textContent='已加入助手可选的头像。';await refresh()};
 window.addEventListener('cards-result',e=>{refresh().catch(()=>toast('名片同步失败，稍后重试。'))});
 window.addEventListener('hashchange',()=>{$('card-toast').hidden=true;if(panel.open)panel.close();check()});
 document.addEventListener('visibilitychange',check);window.addEventListener('focus',check);setInterval(check,5000);
 async function migrate(){
  const legacy={};
  try{for(const k of ['breeze.nickname.self','breeze.nickname.peer','breeze.remark.peer']){
   const v=localStorage.getItem(k)?.trim();if(v&&v.length<=(k.includes('nickname')?24:48))legacy[k]=v
  }}catch{}
  if(Object.keys(legacy).length){
   const saved=await api('preferences')
   for(const k of Object.keys(legacy))if(Object.hasOwn(saved,k))delete legacy[k]
   if(Object.keys(legacy).length)await api('cards/import-missing',legacy)
  }
 }
 migrate().catch(()=>{}).finally(check)
})();
