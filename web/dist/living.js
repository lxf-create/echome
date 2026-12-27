(()=>{
const el=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text})
const dlg=el('dialog'),head=el('header'),title=el('strong'),hint=el('small'),page=el('div')
dlg.id='living86';hint.setAttribute('role','status');document.body.append(dlg)
let token,seq=0,writing=false,back,refresh
const who=a=>a==='member'?'用户':'助手'
const fmt=t=>new Date(typeof t==='number'?t*1000:t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
const btn=(text,fn)=>Object.assign(el('button',text),{type:'button',onclick:async()=>{
 if(writing)return
 try{await fn()}catch{hint.textContent='暂时无法读取，请重新打开核对。'}
}})
const prev=btn('‹ 返回',()=>back()),close=btn('关闭',()=>dlg.close())
head.append(prev,title,close);dlg.append(head,hint,page)
const input=(ph,v='',tag='input')=>{const x=el(tag);x.placeholder=ph;x.setAttribute('aria-label',ph);x.value=v;return x}
function screen(name,parent,reload){
 title.textContent=name;hint.textContent='';page.replaceChildren();back=parent;refresh=reload
 prev.hidden=!parent
 if(!dlg.open)dlg.showModal();size()
 dlg.scrollTop=0
 return ++seq
}
function line(...parts){let r=el('div');r.className='lrow';r.append(...parts);page.append(r);return r}
function link(label,url){return btn(label,()=>{dlg.close();location.hash=url})}
function size(){if(dlg.open){const v=window.visualViewport;dlg.style.setProperty('--lh',Math.floor(v?.height||innerHeight)+'px');dlg.style.top=(v?.offsetTop||0)+'px'}}
window.visualViewport?.addEventListener('resize',size)
window.visualViewport?.addEventListener('scroll',size)
dlg.addEventListener('cancel',e=>{if(writing||back){e.preventDefault();if(!writing)back()}})
dlg.addEventListener('close',()=>{seq++;refresh=null;window.dispatchEvent(new Event('life86changed'))})
async function api(a){
 token??=(await (await fetch('/api/home',{cache:'no-store'})).json()).csrf
 const r=await fetch('/api/life86',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','X-CSRF-Token':token},body:JSON.stringify(a)})
 if(!r.ok)throw Error()
 return r.json()
}
function persist(label,data,done){
 const rid=crypto.randomUUID()
 return btn(label,async()=>{
 const a=data()
 if(!a)return
 writing=true;hint.textContent='正在收好…'
 try{
 const r=await api({...a,rid})
 if(!r.success){hint.textContent=r.error;dlg.scrollTop=0;return}
 await done(r)
 if(dlg.open)hint.textContent='已同步到小家'
 window.dispatchEvent(new Event('life86changed'))
 }catch{hint.textContent='暂时无法确认，请刷新核对。';dlg.scrollTop=0}
 finally{writing=false}
 })
}
function form(op,x={},parent){
 const note=op.includes('note'),chat=op==='keep',edit=op==='edit_box'
 screen(note?'写一张纸条':edit?'整理收藏':'放进小盒子',parent)
 const area=input(note?'今天，想说些什么？':'写下舍不得丢的那一句…',x.body||'','textarea')
 area.maxLength=note?2000:12000
 if(!edit&&!chat)page.append(area)
 else page.append(el('p',(x.body||'整条消息及附件').slice(0,180)))
 const memo=input('备注 · 可选',x.memo),tags=input('标签 · 用空格分开',x.tags)
 memo.maxLength=400;tags.maxLength=180
 if(!note)page.append(memo,tags)
 line(persist(chat?'直接收藏':'保存',()=>{
 if(!edit&&!chat&&!area.value.trim()){hint.textContent='先写一点内容吧';return}
 return {op,id:x.id,rev:x.rev,branch:x.branch,mid:x.mid,body:edit||chat?'':area.value,memo:memo.value,tags:tags.value}
 },()=>parent?parent():dlg.close()))
 size()
 if(!chat&&!edit)area.focus()
}
function card(x,fn,note=false){
 const article=el('article'),meta=el('small',note?who(x.author)+' · '+fmt(x.created):who(x.author)+' 写下 · '+who(x.collector)+' 收藏 · '+fmt(x.origin_at||x.created))
 article.append(meta,btn(x.body||'打开收藏',fn))
 if(x.tags)article.append(el('small',x.tags.split(' ').map(t=>'#'+t).join(' ')))
 if(x.memo)article.append(el('p',x.memo))
 page.append(article)
 return article
}
async function today(day='',offset=0){
 const reload=()=>today(day,offset),s=screen('今天',null,reload);size()
 const r=await api({op:'today',day,offset});if(s!==seq)return
 if(!r.success){hint.textContent=r.error;return}
 day=r.day;title.textContent=(day===r.today?'今天 · ':'')+day.replaceAll('-','.')
 const date=input('选择日期');date.type='date';date.value=day;date.max=r.today;date.onchange=()=>date.value&&today(date.value)
 const move=n=>today(new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10))
 date.max=r.today;const next=btn('后一天',()=>move(1));next.disabled=day>=r.today
 line(btn('前一天',()=>move(-1)),date,next,btn('今天',()=>today()))
 line(el('h3','这一天的小纸条'),day===r.today?btn('＋ 留一句',()=>form('note',{},reload)):el('span'))
 if(!r.notes.length&&!r.items.length&&!r.events.length)page.append(el('p','这一天没有留下特别的记录。'))
 for(const x of r.notes){
 const a=card(x,()=>{dlg.close();location.hash='#notes/'+x.id},true)
 if(x.author==='member'&&!x.long)a.append(btn('编辑',()=>form('edit_note',x,reload)))
 }
 if(offset)line(btn('较新纸条',()=>today(day,offset-20)))
 if(r.more)line(btn('更早纸条',()=>today(day,offset+20)))
 line(link('所有小纸条','#notes'),link('冰箱留言','#fridge'))
 line(el('h3','放进小盒子的'),btn('查看全部',()=>box({day},reload)))
 r.items.slice(0,3).forEach(x=>card(x,()=>detail(x.id,false,reload)))
 if(r.events.length){
 page.append(el('h3','生活的痕迹'))
 for(const x of r.events)page.append(el('p',fmt(x.time)+'　'+x.text))
 }
}
async function box(f={},parent){
 const reload=()=>box(f,parent),s=screen(f.trash?'最近移除':f.day?'小盒子 · '+f.day:'小盒子',parent,reload);size()
 const search=input('正文、备注、标签',f.query),tag=input('标签',f.tag)
 const go=()=>box({...f,query:search.value,tag:tag.value,offset:0},parent)
 search.type='search';tag.maxLength=32
 for(const x of [search,tag])x.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)go()}
 line(search,tag,btn('查找',go))
 if(!f.trash)line(btn('＋ 写一点',()=>form('text',{},()=>box())),btn('最近移除',()=>box({trash:true},reload)))
 if(f.day||f.query||f.tag)line(btn('全部收藏',()=>box({},parent)))
 const r=await api({...f,op:'box'});if(s!==seq)return
 if(!r.success){hint.textContent=r.error;return}
 if(!r.items.length)page.append(el('p',f.trash?'这里没有移除的收藏。':'这里还没有收藏。'))
 for(const x of r.items)card(x,()=>detail(x.id,!!f.trash,reload))
 if(f.offset)line(btn('上一页',()=>box({...f,offset:f.offset-20},parent)))
 if(r.more)line(btn('下一页',()=>box({...f,offset:(f.offset||0)+20},parent)))
}
async function detail(id,trash,parent){
 const reload=()=>detail(id,trash,parent),s=screen('珍藏的片刻',parent,reload)
 const r=await api({op:'box',id,trash});if(s!==seq)return
 const x=r.items?.[0]
 if(!x){hint.textContent='这条收藏已变化，请返回查看。';return}
 page.append(el('small',who(x.author)+' · '+new Date(x.origin_at||x.created*1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})),el('p',x.body))
 for(let i=0;i<x.media;i++)page.append(Object.assign(el('img'),{src:'/api/life86/'+id+'/'+i,alt:'收藏的图片',loading:'lazy'}))
 page.append(el('small',who(x.collector)+' 于 '+fmt(x.created)+' 收藏'),el('p',x.memo))
 if(x.tags)line(...x.tags.split(' ').map(t=>btn('#'+t,()=>box({tag:t},reload))))
 if(!trash){
 line(btn('整理',()=>form('edit_box',x,reload)),persist('移除',()=>({op:'remove',id,rev:x.rev}),parent))
 if(x.message)line(btn('回到原对话',async()=>{
 try{await window.jump86(x);dlg.close()}catch{hint.textContent='暂时无法定位原消息，快照仍保留。'}
 }))
 }else line(persist('恢复',()=>({op:'restore',id,rev:x.rev}),parent))
}
window.keep86=x=>form('keep',x)
const daily=document.getElementById('daily-link')
daily.addEventListener('click',e=>{e.preventDefault();e.stopImmediatePropagation();today().catch(()=>hint.textContent='暂时无法打开今天。')},true)
const open=btn('小盒子  ›',()=>box());open.id='open86'
document.querySelector('[data-room="life"] h1').append(open)
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&dlg.open&&!writing&&refresh)refresh().catch(()=>{})})
})()
