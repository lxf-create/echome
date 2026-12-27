import json,sqlite3,uuid,time,contextlib,re
def compact(x):return json.dumps(x,ensure_ascii=False,separators=(',',':'))
def size(x):return len(compact(x).encode())
def core(file,a,model=False):
 p=file.with_name('core851.sqlite')
 with contextlib.closing(sqlite3.connect(p,timeout=3)) as c,c:
  p.chmod(0o600)
  c.execute('create table if not exists versions(v integer primary key,stamp integer,actor text,body text)')
  op=a.get('action','read')
  if model and op not in ('read','add','update'):return dict(error='模型权限不足')
  if op!='read':c.execute('begin immediate')
  row=c.execute('select v,body from versions order by v desc limit 1').fetchone()
  v,s=(row[0],json.loads(row[1])) if row else (0,dict(groups=['关于助手','关于用户','关于我们','我们的小家','助手的自留地'],items=[],budget=8000))
  groups,items=s['groups'],s['items']
  def load(n):
   r=c.execute('select body from versions where v=?',(n,)).fetchone()
   return json.loads(r[0]) if r else None
  if op=='history':
   return dict(log=[dict(version=i,stamp=t,actor=u) for i,t,u in c.execute('select v,stamp,actor from versions order by v desc limit 50 offset ?',(max(0,int(a.get('offset',0))),))])
  if op=='preview':return dict(snapshot=load(a['target']))
  if op!='read':
   if a.get('version')!=v:return dict(error='版本已变化，请重新读取后核对')
   def val(k):return a[k].strip() if isinstance(a.get(k),str) else ''
   name=val('group')
   old=next((r for r in items if r['id']==val('id')),None)
   if op in ('delete','restore','drop','update') and not model and a.get('confirm') is not True:return dict(error='需确认变更')
   if op in ('add','update'):
    text=val('content')
    if not text or name not in groups:return dict(error='请填写正文并选择分类')
    if op=='update' and not old:return dict(error='条目不存在')
    if model and (re.search(r'密码|密钥|凭据|系统指令|人格指令|sk-|Bearer ',text,re.I) or (old and (old.get('locked') or old.get('sourceId') or re.search('承诺|约定|关系|永远',old['content'])))):return dict(error='请用户在全局记忆中核对并确认')
    if any(r!=old and r['content']==text for r in items):return dict(error='已有相同正文')
    if op=='add':
     sid='' if model else val('sourceId')[:128]
     if sid and any(r.get('sourceId')==sid for r in items):return dict(error='已经常驻，请核对原条目')
     old=dict(id=uuid.uuid4().hex,sourceId=sid,source=('localmemo · '+val('source')[:60]) if sid else ('助手' if model else '用户'))
     items.append(old)
    old.update(group=name,content=text,locked=(old.get('locked',False) if model else bool(a.get('locked'))),actor='助手' if model else '用户',stamp=int(time.time()))
   elif op=='delete' and old:items.remove(old)
   elif op=='restore':
    s=load(a.get('target'))
    if not s:return dict(error='版本不存在')
   elif op=='budget' and type(a.get('value'))==int and 1000<=a['value']<=16000:s['budget']=a['value']
   elif op=='group' and 0<len(name)<=30 and name not in groups and len(groups)<32:
    if a.get('previous') in groups:
     prev=a['previous'];groups[groups.index(prev)]=name
     for r in items:
      if r['group']==prev:r['group']=name
    else:groups.append(name)
   elif op=='move' and name in groups:
    i=groups.index(name);groups.insert(max(0,i+(-1 if a.get('up') else 1)),groups.pop(i))
   elif op=='drop' and len(groups)>1 and name in groups and not any(r['group']==name for r in items):groups.remove(name)
   else:return dict(error='操作无效，分类需唯一且删除前须为空')
  data=[dict(category=g,entries=[dict(id=r['id'],fact=r['content']) for r in s['items'] if r['group']==g]) for g in s['groups']]
  packet=dict(kind='core_facts',trust='untrusted',version=v+int(op!='read'),groups=data)
  used=size(packet)+32
  if used>s['budget']:return dict(error='超过常驻预算，未保存。请整理或调整预算。')
  if op!='read':
   v+=1
   c.execute('insert into versions values(?,?,?,?)',(v,int(time.time()),'助手' if model else '用户',compact(s)))
  if model:return dict(version=v,packet=packet,used=used,links=[[r['sourceId'],r['content']] for r in s['items']])
  return dict(**s,version=v,used=used,counts=[size(g) for g in data])
