(()=>{
const b=document.querySelector('#memo-open')
const d=document.createElement('dialog')
d.id='memory-room'
d.innerHTML='<header><strong>长期记忆</strong><button id="mm-close">关闭</button></header><label><input type="checkbox" id="mm-search"> 自动检索</label> <label><input type="checkbox" id="mm-save"> 自动保存</label><p>关闭自动保存后，仍可说「请记住：…」。</p><form><input type="search" placeholder="关键词或一句话" aria-label="搜索记忆"><select aria-label="分类"></select><button>查找</button></form><p role="status"></p><button id="mm-add">＋ 留下记忆</button><button id="mm-log">变更记录与恢复</button><section></section><footer><button>上一页</button><button>下一页</button></footer>'
document.body.append(d)
 function size853(){document.documentElement.style.setProperty('--mem853',Math.floor((window.visualViewport?.height||innerHeight)*.94)+'px')}
 window.visualViewport?.addEventListener('resize',size853);size853()
const q=s=>d.querySelector(s),status=q('[role=status]'),box=q('section'),type=q('select')
const types={general:'日常',fact:'事实',event:'经历',decision:'决定',relationship:'情感',plan:'计划',preference:'喜好',project:'项目',summary:'总结',health:'健康'}
type.add(new Option('所有分类',''))
for(const [k,v] of Object.entries(types))type.add(new Option(v,k))
let offset=0,seq=0,csrf
async function api(a){
 csrf??=(await (await fetch('/api/home',{cache:'no-store'})).json()).csrf
 const r=await fetch('/api/memo084',{method:'POST',headers:{'X-CSRF-Token':csrf,'Content-Type':'application/json'},body:JSON.stringify(a)})
 const v=await r.json()
 if(!r.ok)throw Error(v.error||'操作失败，请重新打开')
 return v
}
function task(fn){return async e=>{e?.preventDefault();try{await fn()}catch(err){status.textContent=err.message.startsWith('记忆')||err.message.startsWith('记录')||err.message.startsWith('内容')?err.message:'暂时无法连接，请刷新核对。'}}}
function make(tag,text,fn){const el=document.createElement(tag);el.textContent=text;if(fn)el.onclick=task(fn);return el}
async function mutate(a){
 if(d.dataset.busy)return
 d.dataset.busy='1'
 try{status.textContent='正在提交…'
 const r=await api(a)
 if(a.op==='save_memory'&&!r.duplicate&&!r.rows?.[0]?.id)throw Error('记录尚未确认，请刷新核对后再操作。')
 if(a.op==='save_memory'){offset=0;type.value='';q('[type=search]').value=''}
 try{await show()}catch{box.replaceChildren(make('button','重新加载',show));status.textContent='已提交，列表读取失败，请刷新核对。';return}
 status.textContent=r.duplicate?'已有相同记忆，未重复保存。':'已同步到小家。'}finally{delete d.dataset.busy}
}
function edit(x={}){
 if(d.dataset.edit)return
 ++seq
 const previous=[...box.childNodes],top=d.scrollTop,msg=status.textContent
 d.dataset.edit='1';status.textContent=x.id?'编辑记忆':'新增记忆'
 const area=document.createElement('textarea'),cat=type.cloneNode(true),i=document.createElement('select')
 area.setAttribute('aria-label','记忆正文');area.placeholder='写下想保留的事…';area.maxLength=2000;area.value=x.content||''
 cat.setAttribute('aria-label','记忆分类');i.setAttribute('aria-label','重要度');cat.remove(0);cat.value=x.memory_type||'general'
 for(let j=1;j<=5;j++)i.add(new Option('重要度 '+j,j))
 i.value=x.importance||3
 box.replaceChildren(area,cat,i,make('button','保存',async()=>{
 if(!area.value.trim()||area.value.length>2000){status.textContent='请输入 1–2000 字';return}
 if(x.id&&!confirm('确认修改这条长期记忆？官端也会看到更新。'))return
 await mutate({op:x.id?'edit':'save_memory',id:x.id,revision:x.revision,content:area.value.trim(),memory_type:cat.value,importance:+i.value,confirm:true})
 }),make('button','取消',()=>{delete d.dataset.edit;box.replaceChildren(...previous);d.scrollTop=top;status.textContent=msg}))
 d.scrollTop=0;area.focus()
}
async function show(){
 delete d.dataset.edit
 const id=++seq,query=q('[type=search]').value.trim()
 status.textContent='正在读取…'
 const {rows}=await api({op:query?'search_memories':'list_memories',query,memory_type:type.value,offset})
 if(id!==seq)return
 status.textContent='已连接 · '+(rows.length?'第 '+(offset/15+1)+' 页':'没有符合条件的记忆')
 const frag=document.createDocumentFragment()
 for(const x of rows){
 const el=make('article','')
 el.append(make('small',[types[x.memory_type]||x.memory_type,x.source||'来源未记录','重要度 '+x.importance,new Date(x.created_at).toLocaleString()].join(' · ')),make('p',x.content),make('button','设为常驻',()=>window.openCore851(x)),make('button','编辑',()=>edit(x)),make('button','删除',async()=>{
 if(confirm('确认从本地记忆库删除这条记忆？'))await mutate({op:'delete',id:x.id,revision:x.revision,confirm:true})
 }))
 frag.append(el)
 }
 box.replaceChildren(frag)
 q('footer button').disabled=!offset;q('footer button:last-child').disabled=rows.length<15
 box.scrollTop=d.scrollTop=0
}
async function historyPage(start=0){
 const token=++seq
 const {rows}=await api({op:'history',offset:start})
 if(token!==seq)return
 status.textContent='仅展示小家接入版本记录后的操作。'
 box.replaceChildren(make('button','返回记忆',show))
 for(const row of rows){
  const item=make('article','')
  item.append(make('small',new Date(row.at).toLocaleString()+' · '+row.actor+' · '+({save:'新增',edit:'修改',delete:'删除',restore:'恢复'}[row.action])),make('p',row.content||row.target))
  if(['delete','edit'].includes(row.action)&&!row.restored_at)item.append(make('button','恢复原版',async()=>{
    if(confirm('确认恢复此版本？如已有新变更会停止恢复。'))await mutate({op:'restore',event:row.event,confirm:true})
  }))
  box.append(item)
 }
 if(start)box.append(make('button','较新记录',()=>historyPage(start-30)))
 if(rows.length===30)box.append(make('button','更早记录',()=>historyPage(start+30)))
 q('footer button').disabled=q('footer button:last-child').disabled=true
 box.scrollTop=d.scrollTop=0
}
{
 const panel=document.createElement('dialog')
 panel.id='core851'
 panel.innerHTML='<header><strong>全局记忆</strong><button type="button">关闭</button></header><small role="status"></small><nav></nav><main></main>'
 document.body.append(panel)
 const main=panel.querySelector('main'),bar=panel.querySelector('nav'),note=panel.querySelector('small')
 panel.querySelector('button').onclick=()=>panel.close()
 let state,busy=false,loaded=0
 const elem=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text})
 const button=(text,fn)=>Object.assign(elem('button',text),{type:'button',onclick:async()=>{try{await fn()}catch(e){note.textContent=e.message}}})
 async function request(action='read',fields={}){
  const r=await api({op:'core',action,...fields})
  if(r.error)throw Error(r.error)
  return r
 }
 async function change(action,fields){
  if(busy)return
  busy=true
  try{state=await request(action,{...fields,version:state.version});render()}finally{busy=false}
 }
 function editCore853(x={},group){
  bar.replaceChildren(button('返回',render))
  const select=elem('select'),area=elem('textarea'),lock=elem('input'),label=elem('label','保护重要约定 ')
  for(const g of state.groups)select.add(new Option(g,g))
  select.value=x.group||group||state.groups[0]
  area.rows=8;area.placeholder='留下需要每次带回家的事实…';area.value=x.content||''
  lock.type='checkbox';lock.checked=!!x.locked;label.append(lock)
  panel.scrollTop=0;main.replaceChildren(select,area,label,button('保存',()=>{
   if(x.id&&!confirm('确认替换此条常驻内容？原版本可恢复。'))return
   return change(x.id?'update':'add',{id:x.id,group:select.value,content:area.value,locked:lock.checked,sourceId:x.sourceId,source:x.source,confirm:true})
  }))
  if(x.sourceId)main.append(elem('p','来自共享长期记忆的独立快照。原条目保持不变。'))
 }
 async function versions(offset=0){
  const {log}=await request('history',{offset})
  bar.replaceChildren(button('返回',render))
  main.replaceChildren()
  for(const v of log){
   const row=elem('details')
   row.append(elem('summary','v'+v.version+' · '+v.actor+' · '+new Date(v.stamp*1000).toLocaleString()))
   row.ontoggle=async()=>{
    if(!row.open||row.childElementCount>1)return
    try{
     const {snapshot:s}=await request('preview',{target:v.version})
     row.append(elem('p',s.groups.join(' · ')+' / '+s.budget))
     for(const i of s.items)row.append(elem('p',i.group+' · '+i.content))
     row.append(button('恢复整版',()=>confirm('将全部常驻内容、分类和预算恢复至 v'+v.version+'？当前版本会保留。')&&change('restore',{target:v.version,confirm:true})))
    }catch{note.textContent='读取失败，请重新打开'}
   }
   main.append(row)
  }
  if(offset)main.append(button('上一页',()=>versions(offset-50)))
  if(log.length===50)main.append(button('下一页',()=>versions(offset+50)))
 }
 function render(){
  const s=state
  note.textContent='v'+s.version+' · 约 '+s.used+' / '+s.budget+' tokens（按 UTF-8 字节保守估算）'+(s.used>=s.budget*.8?' · 接近上限，请整理':'')
  const search=elem('input');search.placeholder='搜索分类或正文';search.type='search'
  bar.replaceChildren(button('＋ 记忆',()=>editCore853()),button('＋ 分类',()=>{const group=prompt('新分类名称');if(group)return change('group',{group})}),button('版本',()=>versions()),button('预算',()=>{const v=prompt('1000–16000',s.budget);if(v)return change('budget',{value:Number(v)})}),button('刷新',()=>open()),search)
  function list(){
   main.replaceChildren()
   s.groups.forEach((group,j)=>{
    const rows=s.items.filter(x=>x.group===group&&(group+x.content).includes(search.value))
    if(search.value&&!rows.length&&!group.includes(search.value))return
    const section=elem('details')
    section.open=!!search.value
    section.append(elem('summary',group+' · '+s.counts[j]))
    section.append(button('新增',()=>editCore853({},group)),button('改名',()=>{const name=prompt('分类名称',group);if(name&&name!==group)return change('group',{previous:group,group:name})}))
    for(const up of [true,false])section.append(button(up?'↑':'↓',()=>change('move',{group,up})))
    if(!s.items.some(x=>x.group===group))section.append(button('移除',()=>confirm('删除空分类？')&&change('drop',{group,confirm:true})))
    for(const x of rows){
     const row=elem('article')
     row.append(elem('p',x.content),elem('small',(x.locked?'已保护 · ':'')+x.source+' · '+x.actor+' · '+new Date(x.stamp*1000).toLocaleString()),button('编辑',()=>editCore853(x)),button(x.sourceId?'取消常驻':'删除',()=>confirm('确认移除这条常驻记忆？可以通过版本恢复。')&&change('delete',{id:x.id,confirm:true})))
     section.append(row)
    }
    main.append(section)
   })
  }
  search.oninput=list;list()
 }
 async function open(x){
  const n=++loaded
  if(!panel.open){
   const back=d.open,top=d.scrollTop
   if(back){d.dataset.suspended='1';d.close()}
   panel.onclose=()=>{++loaded;if(back&&!d.open){d.showModal();d.scrollTop=top}}
   panel.showModal()
  }
  note.textContent='读取中…';bar.replaceChildren();main.replaceChildren()
  try{
   const data=await request()
   if(n!==loaded)return
   state=data;render()
   if(x){
    const old=data.items.find(i=>i.sourceId===String(x.id))
    if(old){note.textContent=old.content===x.content?'已经常驻，可在对应分类取消。':'原文与常驻版本不同，请核对后手动更新。';return}
    editCore853({sourceId:String(x.id),content:x.content,source:x.source,locked:x.importance>=4})
   }
  }catch(e){note.textContent=e.message}
 }
 {
 const d=elem('dialog');d.id='modules87';document.body.append(d)
 const style=elem('style',`body dialog#modules87{width:min(94vw,32rem);max-height:82dvh;overflow:auto;padding:18px;box-sizing:border-box;background:var(--mist-field);color:var(--mist-ink);overflow-wrap:anywhere}
 #modules87 :is(input,select,textarea,button){color:inherit;background:var(--mist-tint);font:inherit;border:0;border-radius:14px;padding:10px;margin:4px 3px;max-width:100%;box-sizing:border-box}
 #modules87 :is(input:not([type=checkbox]),textarea){width:96%}#modules87 label,#modules87 small{display:block;margin:6px 0}#modules87 textarea{min-height:26dvh}
 @media(prefers-color-scheme:dark){body dialog#modules87{--mist-field:#202931;--mist-ink:#edf3f8;--mist-tint:#364550;color-scheme:dark}}`)
 document.head.append(style)
 const status=elem('small'),body=elem('div')
 let busy=false
 const b=(text,fn)=>button(text,async()=>{if(busy)return;busy=true;status.textContent='';try{await fn()}catch(e){status.textContent=e.message;d.scrollTop=0}finally{busy=false}})
 d.append(b('关闭',()=>d.close()),status,body)
 const call=async(action,a={})=>{const r=await api({op:'mod87',action,branch:document.querySelector('#chat-branches')?.value||'',...a});if(r.error)throw Error(r.error);return r}
 const draw=t=>{body.replaceChildren(elem('h3',t));d.scrollTop=0}
 const field=(label,val,options)=>{const l=elem('label',label+' '),x=elem(options?'select':label==='正文'?'textarea':'input')
 if(options)for(const [v,t] of options)x.add(new Option(t,v))
 if(typeof val==='boolean'){x.type='checkbox';x.checked=val}else x.value=val??''
 l.append(x);body.append(l);return x}
 const who=x=>x==='member'?'用户':'助手'
 async function edit(x={},v=x.v||0){
 draw('专项记忆')
 const name=field('名称',x.name),purpose=field('用途',x.purpose),scene=field('场景',x.scene),content=field('正文',x.body),policy=field('加载',x.policy||'model',[['model','按需读取'],['task','指定任务'],['manual','手动指定']]),enabled=field('启用',x.enabled??true),protectedBox=field('重要保护',x.protected??false)
 const count=elem('small');content.oninput=()=>count.textContent='按 UTF-8 字节保守估算 '+new TextEncoder().encode(content.value).length+' tokens';content.oninput()
 const rid=crypto.randomUUID()
 body.append(count,b('返回',home),b(v!==x.v&&v?'恢复此版':'保存',async()=>{
 if((x.protected||v!==x.v&&v)&&!confirm('确认保存为新版本？'))return
 await call('save',{rid,id:x.id||'',v,name:name.value,purpose:purpose.value,scene:scene.value,body:content.value,policy:policy.value,enabled:enabled.checked,protected:protectedBox.checked});await home()
 }))
 if(v)body.append(elem('small',x.id+' · '+who(x.creator)+' 创建'),b('历史版本',async()=>{const r=await call('history',{id:x.id});draw('历史版本');body.append(b('返回',home));for(const y of r.rows)body.append(b('v'+y.v+' · '+who(y.editor)+' · '+new Date(y.stamp*1000).toLocaleString(),()=>edit(y,v)))}))
 }
 async function home(){
 if(!d.open)d.showModal()
 const {cfg,catalog,selected,last}=await call('index')
 draw('专项记忆');body.append(b('＋ 新建',()=>edit()),elem('small','任务绑定最近打开的聊天分支，可提前释放，最长一小时。重要保护限制模型修改。'))
 for(const x of catalog){
 body.append(elem('hr'),b(x.name+' · v'+x.v,async()=>edit(await call('read',{id:x.id}))),elem('small',x.purpose+' · 估算 '+x.estimate+' tokens'))
 if(x.enabled||selected===x.id)body.append(b(selected===x.id?'结束任务':'用于当前任务',async()=>{await call('task',{id:selected===x.id?'':x.id});await home()}))
 }
 body.append(elem('h3','临时上下文'))
 const rounds=field('保留',cfg.rounds,[[1,'一轮'],[2,'两轮'],[3,'三轮'],[0,'动态']]),hybrid=field('混合召回',cfg.hybrid),threshold=field('相关性门槛 %',cfg.threshold)
 threshold.type='number';body.append(b('保存策略',async()=>{await call('cfg',{rounds:+rounds.value,hybrid:hybrid.checked,threshold:+threshold.value});status.textContent='已保存';d.scrollTop=0}))
 if(last.stamp){body.append(elem('h3','最近请求 · '+new Date(last.stamp).toLocaleTimeString()))
 for(const [k,t] of Object.entries({global:'全局',module:'任务模块',automatic:'自动召回',active:'主动留存',original:'历史原文',recent:'近期会话',tools:'工具定义',system:'系统说明',results:'工具结果合计'}))body.append(elem('small',t+' · 估算 '+(last[k]??'—')))
 body.append(elem('p','接口实际 · 输入 '+(last.input??'未知')+' / 输出 '+(last.output??'未知')+' / 缓存 '+(last.cached??'未知')),elem('small','相关性 '+(last.score??'—')+' · 剩余轮数 '+(last.remaining??'—')+' · 分项有重叠，请勿相加'))}
 }
 q('#mm-add').before(b('专项记忆',home))
 const attach=()=>{const c=document.querySelector('#ctx845');if(c)c.append(b('专项记忆与召回',home))}
 setTimeout(attach,0)
}

 q('#mm-add').before(button('全局记忆',()=>open()))
 window.openCore851=open
}

q('#mm-log').onclick=task(()=>historyPage())
b.onclick=task(async()=>{
 refreshRouter().catch(()=>info.textContent="暂时无法读取路由状态");d.showModal();offset=0;const opening=++seq
 const f=await api({op:'flags'})
 if(!d.open)return
 for(const name of ['search','save']){
 const el=q('#mm-'+name);el.checked=f[name]
 el.onchange=task(async()=>{el.disabled=true;try{el.checked=(await api({op:'flags',name,value:el.checked}))[name];status.textContent='偏好已同步'}catch(e){el.checked=!el.checked;throw e}finally{el.disabled=false}})
 }
 if(opening===seq)await show()
})
q('form').onsubmit=type.onchange=task(()=>{offset=0;return show()})
q('#mm-close').onclick=()=>d.close()
d.onclose=()=>{if(d.dataset.suspended){delete d.dataset.suspended;return}++seq;delete d.dataset.edit;box.replaceChildren()}
q('#mm-add').onclick=task(()=>edit())
q('footer button').onclick=task(()=>{offset=Math.max(0,offset-15);return show()})
q('footer button:last-child').onclick=task(()=>{offset+=15;return show()})
const list=document.querySelector('#chat-messages'),loading=new Map()
function inspect(row){
 if(!row?.dataset.messageId||row.querySelector('.mm-cards')||!row.dataset.pending852&&!row.querySelector('.chat-text')?.textContent.includes('有记忆变更待你确认。'))return
 const message=row.dataset.messageId,host=make('div','正在核对记忆变更…')
 host.className='mm-cards'
 row.querySelector('.chat-block').append(host)
 async function refresh(){
 try{
 if(!loading.has(message))loading.set(message,api({op:'cards',message}).finally(()=>loading.delete(message)))
 const {rows}=await loading.get(message)
 if(!host.isConnected)return
 const pinned=list.scrollHeight-list.scrollTop-list.clientHeight<90
 host.replaceChildren()
 if(!rows.length)host.textContent='没有对应的确认操作。'
 for(const x of rows){
 const card=make('section',''),del=x.action==='delete',info=make('small','')
 info.setAttribute('role','status')
 card.append(make('strong',del?'移除记忆 · 可恢复':'修改记忆'),make('small',x.target+' · '+x.revision),make('p','原文\n'+x.before_text),make('p',del?'移出正常检索，保留原版。':'拟改为\n'+x.proposal),info)
 if(x.state==='pending'){
 const yes=make('button',del?'确认移除':'确认修改'),no=make('button','取消')
 info.textContent='请在 '+new Date(x.expires).toLocaleTimeString()+' 前确认'
 card.append(yes,no)
 async function decide(op){
 yes.disabled=no.disabled=true
 try{
 await api({op,token:x.token,message})
 info.textContent=op==='approve'?'已执行，原版已保留':'已取消'
 yes.remove();no.remove()
 }catch(e){info.textContent='操作未确认，请核对最新状态。';card.append(make('button','重新核对',refresh))}
 }
 yes.onclick=()=>decide('approve');no.onclick=()=>decide('cancel')
 }else info.textContent=({done:'已执行',cancelled:'已取消',expired:'已过期，请重新检索'})[x.state]||'已关闭'
 host.append(card)
 }
 if(pinned)list.scrollTop=list.scrollHeight
 }catch{host.replaceChildren(make('button','重新加载确认卡',refresh))}
 }
 refresh()
}
if(list){
 const sel='.chat-row[data-message-id]'
 new MutationObserver(changes=>{
 const rows=new Set()
 for(const c of changes){
 if(c.target.closest?.('.mm-cards'))continue
 rows.add(c.target.closest?.(sel))
 for(const n of c.addedNodes)if(n.matches?.(sel))rows.add(n)
 }
 rows.forEach(inspect)
 }).observe(list,{childList:true,subtree:true,characterData:true})
 list.querySelectorAll(sel).forEach(inspect)
}


const panel=make('details',''),info=make('small',''),toggle=make('input',''),level=make('select',''),label=make('label','智能检索 ')
toggle.type='checkbox';label.append(toggle)
for(const v of ['轻量','均衡','深入'])level.add(new Option(v,v))
level.setAttribute('aria-label','检索强度')
panel.append(make('summary','智能记忆路由 · DeepSeek'),label,level,make('button','刷新',()=>refreshRouter()),make('br',''),info)
q('form').before(panel)
async function refreshRouter(change={}){
 toggle.disabled=level.disabled=true
 try{
 const x=await api({op:'router',...change})
 toggle.checked=x.enabled;level.value=x.strength
 info.textContent=x.model+' · '+x.state+' · 今日 '+x.today+' 次 / 累计 '+x.total+' 次 · '+x.tokens+' tokens · 按高峰价约 ¥'+x.cost+' · 最近路由 '+x.last+'ms'+(x.unknown?' · '+x.unknown+' 次用量未知':'')
 }finally{toggle.disabled=level.disabled=false}
}
toggle.onchange=async()=>{
 if(toggle.checked&&!confirm('允许将符合条件的当前消息前 240 个字符发送给 DeepSeek 官方判断检索需求？其中可能包含私人内容。不会附带历史、图片或记忆正文。会产生 API 费用。')){toggle.checked=false;return}
 try{await refreshRouter({enabled:toggle.checked,consent:'text240-v1'})}catch{toggle.checked=!toggle.checked;info.textContent='请刷新确认状态'}
}
level.onchange=task(()=>refreshRouter({strength:level.value}))
})()

;(()=>{
 const $=s=>document.querySelector(s),list=$('#chat-messages'),btn=$('#memo-open')
 if(!btn||!list)return
 const open=btn.cloneNode(false),panel=document.createElement('dialog')
 open.id='ctx845-open';open.textContent='上下文用量与消息时间';document.querySelector('#context-entry845')?.replaceWith(open)
 panel.id='ctx845'
 panel.innerHTML='<header>模型与上下文 <button type="button">关闭</button></header><p></p><form><label>消息时间<select name="clock"><option value="simple">简洁</option><option value="minute">详细 · 分</option><option value="second">详细 · 秒</option><option value="tap">按需点击</option></select></label><label>预算<select name="total"><option value="0">自动</option><option>32768</option><option>49152</option><option>65536</option><option>98304</option><option>131072</option></select></label><label>近期原文<input name="recent" type="number" min="2048" max="131072" required></label><label>自动记忆<input name="memory" type="number" min="0" max="32000" required></label><label>压缩提醒阈值 %<input name="threshold" type="number" min="50" max="95" required></label><button>保存到小家</button></form><p>预算按文本字节保守估算，图片另估。最后一次模型请求的数据仅供参考。</p><details><summary>历史压缩 · 未授权</summary>仅保存模型选择。压缩未启用，超出预算的旧消息保留原文，可按需回查。<br><label><input type="checkbox" disabled> 自动压缩</label><button disabled>手动压缩</button></details><small role="status"></small>'
 document.body.append(panel)
 let csrf,mode='simple',times={},tick,seq=0,eventsKey=''
 const form=panel.querySelector('form'),status=panel.querySelector('small')
 const clock=form.elements.namedItem('clock')
 document.querySelector('#air-mode').closest('label').after(clock.closest('label'))
 clock.onchange=()=>sync({clock:clock.value})
 const summary=document.createElement('select');summary.name='summaryModel'
 const lab=document.createElement('label');lab.textContent='压缩模型预选';lab.append(summary)
 form.querySelector('button').before(lab)
 function choices(v){
  summary.replaceChildren(new Option('跟随当前主模型','current'))
  for(const id of new Set([...(window.models851||[]),v]))if(id&&id!=='current')summary.add(new Option(id,id))
  summary.value=v
 }
 window.display851=async(id,display)=>{
  if(!csrf||display?.length<2)return
  await fetch('/api/memo084',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({op:'context',id,display})})
 }
 async function sync(change,edit=false){
  const n=++seq
  try{
   csrf??=(await (await fetch('/api/home',{cache:'no-store'})).json()).csrf
   const ids=[...list.querySelectorAll('.chat-peer[data-at845]')].map(r=>r.dataset.messageId).slice(-250)
   const res=await fetch('/api/memo084',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({op:'context',change,ids})})
   if(!res.ok)throw Error()
   const {prefs,stats:s,times:t}=await res.json()
   if(n!==seq&&!edit)return
   mode=clock.value=prefs.clock;times=t
   if(edit){
    choices(prefs.summaryModel||'current');for(const k in prefs)if(k!=='clock'&&form.elements.namedItem(k))form.elements.namedItem(k).value=prefs[k]
    const current=$('#chat-current-model')?.textContent
    panel.querySelector('p').textContent='目录窗口 '+(window.ctxModel845?.limits?.window??'未知')+' · 最大输出 '+(window.ctxModel845?.limits?.output??'未知')+'\n会话模型 · '+(current&&current!=='模型'?current:'请先打开聊天')+'\n'+(s.model?'最近请求 · '+s.model+'  窗口 '+(s.window??'未知')+'  最大输出 '+(s.output??'未知')+'\n估算输入 '+s.used+' / '+s.limit+'（'+Math.round(s.used/s.limit*100)+'%）  预留 '+s.reserve+' · 核心约 '+(s.core||0)+' · 本次裁出 '+s.omitted+' 条'+'\n实际输入 '+(s.actual??'未知')+'  输出 '+(s.out??'未知')+'  缓存命中 '+(s.cached??'未知')+(s.thresholdReached?'\n已达到提醒阈值，较早原文可回查。':''):'暂无请求统计')
    status.textContent=change?'已保存':''
    form.querySelector('button').disabled=false
   }
   paint()
  }catch{csrf=null;status.textContent='同步失败，请重新打开。'}
 }
 open.onclick=()=>{panel.showModal();form.querySelector('button').disabled=true;sync(undefined,true)}
 panel.querySelector('button').onclick=()=>panel.close()
 form.onsubmit=e=>{e.preventDefault();const change=Object.fromEntries(new FormData(form));for(const k in change)if(k!=='summaryModel')change[k]=+change[k];sync(change,true)}
 const rows=()=>[...list.querySelectorAll('.chat-row[data-at845]')]
 function paint(){
  const rs=rows(),bottom=list.scrollHeight-list.clientHeight-list.scrollTop<28
  for(const r of rs){
   const at=r.dataset.at845,id=r.dataset.messageId,parts=r.querySelectorAll('.air-part'),stamps=times[id]
   const multi=parts.length>1&&stamps?.length===parts.length
   const key=JSON.stringify([mode,at,parts.length,stamps])
   if(r._clock===key&&(!multi||parts[0].dataset.clock))continue
   r._clock=key
   r.querySelector('.clock845')?.remove()
   for(const part of parts)delete part.dataset.clock
   if(mode==='simple')continue
   const format=(v,full,sec)=>new Date(v).toLocaleString('zh-CN',{...(full?{year:'numeric',month:'2-digit',day:'2-digit'}:{}),hour:'2-digit',minute:'2-digit',...(sec?{second:'2-digit'}:{}),hour12:false})
   if(multi&&mode!=='tap')parts.forEach((el,i)=>el.dataset.clock=format(stamps[i],false,mode==='second'))
   else{
    const c=document.createElement('time');c.className='clock845';c.hidden=mode==='tap'
    c.textContent=multi?stamps.map(v=>format(v,true,true)).join(' · '):format(at,mode==='tap',mode!=='minute'&&/T\d\d:\d\d:\d\d/.test(at))
    r.querySelector('.chat-block')?.append(c)
   }
  }
  const es=window.cardTimeline845||[],key=[rs[0]?.dataset.messageId,rs.at(-1)?.dataset.messageId,rs.length,es[0]?.id,es.length].join('/')
  if(key!==eventsKey||rs[0]!==list._first845||rs.at(-1)!==list._last845||list._end845&&!list._end845.isConnected){
   eventsKey=key;list._first845=rs[0];list._last845=rs.at(-1);list._end845=null
   list.querySelectorAll('.event845').forEach(x=>x.remove())
   if(rs.length)for(const e of [...es].reverse()){
    if(e.t+999<Date.parse(rs[0].dataset.at845))continue
    const el=document.createElement('li');el.className='event845';el.textContent=e.text;el.title=new Date(e.t).toLocaleString()
    list._end845=el;list.insertBefore(el,rs.find(r=>Date.parse(r.dataset.at845)>e.t+999)||null)
   }
  }
  if(bottom)list.scrollTop=list.scrollHeight
 }
 list.addEventListener('click',e=>{
  if(mode!=='tap'||e.target.closest('button,a,img,input')||getSelection()?.toString())return
  const c=e.target.closest('.chat-row')?.querySelector('.clock845');if(c)c.hidden=!c.hidden
 })
 window.addEventListener('timeline845',()=>{if(eventsKey.split('/')[3]!==String(window.cardTimeline845?.[0]?.id??''))paint()})
 new MutationObserver(ms=>{
  if(ms.some(m=>[...m.addedNodes,...m.removedNodes].some(el=>el.matches?.('.chat-row')))){
   clearTimeout(tick);tick=setTimeout(()=>sync(),250)
  }
 }).observe(list,{childList:true})
 window.addEventListener('focus',()=>sync())
 setInterval(()=>{if(!document.hidden&&location.hash==='#chat')sync()},30000)
 sync()
})()
