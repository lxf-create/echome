window.mistTrack=el=>{
 const min=Number(el.min||0),max=Number(el.max||100);
 el.style.setProperty('--filled',100*(el.valueAsNumber-min)/(max-min||1)+'%');
};
document.addEventListener('input',e=>{if(e.target.type==='range')mistTrack(e.target)},true);
document.addEventListener('pointerdown',e=>{if(e.target.type==='range')mistTrack(e.target)},true);
document.addEventListener('DOMContentLoaded',()=>document.querySelectorAll('input[type=range]').forEach(mistTrack));
(()=>{
const $=s=>document.querySelector(s),root=document.documentElement;
if(!$('.nest')){
 try{
  const p=JSON.parse(window.housePrefs.breeze02);
  root.dataset.sky=p.theme;
  for(const k of ['saturation','glass','frost'])if(Number.isFinite(p[k]))root.style.setProperty('--look-'+k,p[k]+(k==='frost'?'px':'%'));
 }catch{}
}
window.mistAsk=(title,value)=>new Promise(resolve=>{
 const dlg=document.createElement('dialog'),form=document.createElement('form'),heading=document.createElement('h2'),field=document.createElement('input');
 dlg.className='mist-confirm';dlg.setAttribute('aria-label',title);heading.textContent=title;
 form.method='dialog';form.append(heading);
 if(value!==undefined){field.value=value;field.setAttribute('aria-label',title);form.append(field)}
 const actions=document.createElement('div');
 for(const [label,val] of [['取消','no'],['确定','yes']]){
  const b=document.createElement('button');b.value=val;b.textContent=label;actions.append(b);
 }
 form.append(actions);dlg.append(form);document.body.append(dlg);
 dlg.onclose=()=>{dlg.remove();resolve(dlg.returnValue==='yes'?(value===undefined?true:field.value):null)};
 dlg.onclick=e=>{if(e.target===dlg)dlg.close()};
 dlg.showModal();if(value!==undefined)field.select()
});
const settings=$('.chat-settings');if(!settings)return;
const paths={
 plus:'M12 4v16M4 12h16',clock:'M3 12a9 9 0 1 0 2-5.7L3 9m0-5v5h5m4-2v5l3 2',
 search:'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0ZM15.5 15.5 21 21',
 branch:'M6 8v8m0-8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm0 8a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Zm0 0c0-6 12-1 12-8m0 0a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
 tune:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
 profile:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0',
 refresh:'M20 10a8 8 0 0 0-14-3L4 10m0-5v5h5m-5 4a8 8 0 0 0 14 3l2-3m0 5v-5h-5',
 back:'m15 5-7 7 7 7',photo:'M3 7h4l2-3h6l2 3h4v13H3ZM16 13a4 4 0 1 0-8 0 4 4 0 1 0 8 0Z'
};
for(const b of document.querySelectorAll('[data-line]')){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS(svg.namespaceURI,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');path.setAttribute('d',paths[b.dataset.line]);svg.append(path);b.prepend(svg)
}
const hub=$('#chat-hub'),sub=$('#chat-sub'),back=$('#sub-back'),summary=settings.querySelector('summary');
let opener;
function home(focus=false){
 hub.hidden=false;sub.hidden=true;$('#more-chat').scrollTop=0;
 if(focus)opener?.focus({preventScroll:true})
}
function close(){settings.open=false;home();summary.focus({preventScroll:true})}
function list(section){
 const select=section.querySelector('select');if(!select)return;
 const box=section.querySelector('.mist-items');box.replaceChildren();
 for(const opt of select.options){
  const btn=document.createElement('button');
  btn.textContent=opt.text;btn.disabled=select.disabled||opt.disabled;
  btn.setAttribute('aria-pressed',opt.selected);
  btn.onclick=()=>{if(select.disabled)return;if(!opt.selected){select.value=opt.value;select.dispatchEvent(new Event('change',{bubbles:true}))}close()};
  box.append(btn)
 }
 if(!box.childElementCount)box.textContent='暂无可选记录';
}
for(const b of hub.querySelectorAll('[data-pane]')){
 const section=sub.querySelector('[data-sub="'+b.dataset.pane+'"]');
 b.onclick=()=>{
  opener=b;hub.hidden=true;sub.hidden=false;back.querySelector('span').textContent=b.textContent;
  for(const child of sub.querySelectorAll('section'))child.hidden=child!==section;
  list(section);$('#more-chat').scrollTop=0;
  (section.querySelector('input[type=search]')||back).focus({preventScroll:true})
 };
 const select=section.querySelector('select');
 if(select)new MutationObserver(()=>{if(!sub.hidden&&!section.hidden)list(section)}).observe(select,{childList:true,attributes:true});
}
back.onclick=()=>home(true);
settings.addEventListener('toggle',()=>{if(!settings.open)home()});
settings.addEventListener('keydown',e=>{
 if(e.key==='Escape'){e.preventDefault();sub.hidden?close():home(true)}
});
for(const id of ['#chat-new','#chat-reconnect'])$(id).addEventListener('click',close);
$('#air-back').onclick=()=>{$('#air').close();settings.open=true;home();$('#air-open').focus()};
window.addEventListener('hashchange',()=>{settings.open=false});
})();
