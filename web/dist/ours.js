(() => {
 const q=s=>document.querySelector(s), room=q('[data-room=settings]');
 const cat=q('#cat');
 q('#pet-soft').onclick=()=>cat.click();
 const alpha=q('#moon-alpha');
 try{alpha.value=window.housePrefs.getItem('moon-alpha')??96}catch{}
 function light(){
   q('.moon-sky').style.opacity=alpha.value/100;
   q('#moon-value').textContent=alpha.value+'%';
   window.mistTrack?.(alpha);
 }
 light();
 alpha.oninput=()=>{light();try{window.housePrefs.setItem('moon-alpha',alpha.value)}catch{}};
 function effect(stay){
   cat.replaceChildren();
   if(document.body.classList.contains('b-still')||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
   for(let i=0;i<(stay?1:3);i++){
     const bit=document.createElement('i');bit.className=stay?'halo':'pink';
     bit.setAttribute('aria-hidden','true');if(!stay)bit.textContent='♥';
     cat.append(bit);bit.onanimationend=()=>bit.remove();
   }
 }
 cat.addEventListener('click',()=>effect(false));
 q('#pet-stay').onclick=()=>{
   effect(true);
   q('#pet-message').textContent='陪小猫一起，听一会儿窗外的风。';
 };
 const make=(tag,text)=>{const el=document.createElement(tag);if(text)el.textContent=text;return el};
 const group=(label,...items)=>{
   const d=make('details');d.className='us-pref';d.name='us-pref';
   d.append(make('summary',label),...items);room.append(d);
   d.addEventListener('toggle',()=>{if(d.open && d.getBoundingClientRect().top<0)d.scrollIntoView({block:'start'})});
   return d;
 };
 function openPane(label,selector){
   const b=make('button',label+'　›');
   b.onclick=()=>{
     location.hash='chat';
     requestAnimationFrame(()=>requestAnimationFrame(()=>{
       q('.chat-settings').open=true;
       q(selector).click();
     }));
   };
   return b;
 }
 const preview=!!document.body.dataset.lab;
 const look=q('.theme-tools');
 const wall=group('背景与主题',q('.wall-editor'),q('#wall-status'),q('#wall-sliders'),q('#tones'));
 wall.classList.add('theme-tools');
 wall.before(group('外观与氛围',look));
 group('个人资料',openPane('双方名片','#profile-cards'),q('#edit-welcome'));
 group('聊天设置',openPane('聊天外观与模式','#air-open'));
 const mm=make('button','查看和管理长期记忆');mm.type='button';mm.id='memo-open';group('长期记忆',mm);group('模型与上下文',Object.assign(document.createElement('button'),{id:'context-entry845',type:'button',textContent:'上下文用量与消息时间'}));
 const notices=q('#notice-settings');
 notices.classList.add('us-pref');notices.name='us-pref';notices.querySelector('summary').textContent='通知与提醒';room.append(notices);
 const install=q('.echome-install'), devices=group('设备与连接');
 for(const [href,title] of [['/daily','日常感知与设备授权'],['/touch','触感空间']]){
   const a=make('a',title+'　›');a.href=href;devices.append(a);
 }
 const actions=q('.settings-actions');
 const archive=group('数据与备份',q('#journal'),q('#import'),q('#import-file'),q('#legacy-file'));
 const account=group('账户与安全',q('#logout'));
 devices.append(actions,install);
 if(preview){
   for(const el of [q('#logout'),q('#import-file'),q('#import'),q('#push-enable')])el.disabled=true;
   archive.append(make('small','预览不导入正式备份。旧版本机照片请保留浏览器数据。'));
   account.append(make('small','独立预览未连接正式账户。'));
   notices.append(make('small','预览不订阅或发送系统通知。'));
   devices.append(make('small','预览不连接正式模型、记忆库或设备。'));
 }
})();
