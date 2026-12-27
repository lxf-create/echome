import json,sqlite3,time,uuid,contextlib
from pathlib import Path
def run(file,a,model=False):
 try:return handle(file,a,model)
 except (ValueError,KeyError,TypeError,sqlite3.Error):return dict(error='请求无效或暂时无法读取',status='failed')
def handle(file,a,model):
 p=Path(file).with_name('modules87.sqlite')
 def fail(msg):return dict(error=msg,status='failed',success=False)
 op=a.get('action','index')
 ident=a.get('id','')
 branch=a.get('branch','')
 actor='companion' if model else 'member'
 with contextlib.closing(sqlite3.connect(p,timeout=1)) as c,c:
  p.chmod(0o600)
  c.executescript("""CREATE TABLE IF NOT EXISTS versions(id TEXT,v INTEGER,data TEXT,rid TEXT UNIQUE,PRIMARY KEY(id,v));
  CREATE TABLE IF NOT EXISTS prefs(k TEXT PRIMARY KEY,data TEXT);
  CREATE TABLE IF NOT EXISTS tasks(branch TEXT PRIMARY KEY,id TEXT,until INTEGER);""")
  c.execute('begin immediate')
  def get(k,default):
   row=c.execute('select data from prefs where k=?',(k,)).fetchone()
   return json.loads(row[0]) if row else default
  def put(k,x):c.execute('insert or replace into prefs values(?,?)',(k,json.dumps(x)))
  cfg=get('cfg',dict(rounds=2,hybrid=True,threshold=40))
  now=int(time.time())
  if op=='metric' and model:
   put('last',a['metric']);return {}
  if op=='cfg' and not model:
   if a['rounds'] not in (1,2,3,0) or not 20<=a['threshold']<=90:raise ValueError()
   cfg=dict(rounds=a['rounds'],hybrid=bool(a['hybrid']),threshold=a['threshold']);put('cfg',cfg)
  rows={k:json.loads(v) for k,v in c.execute('select id,data from versions v where v.v=(select max(v) from versions where id=v.id)')}
  old=rows.get(ident)
  if op=='task' and not model:
   if not branch or ident and (not old or not old['enabled']):return fail('请先进入聊天并选定分支')
   c.execute('insert or replace into tasks values(?,?,?)',(branch,ident,now+3600))
  if op in ('index','cfg','task'):
   task=c.execute('select id from tasks where branch=? and until>?',(branch,now)).fetchone()
   selected=task[0] if task else ''
   if model and a.get('task') and rows.get(a['task'],{}).get('policy')=='task':selected=a['task']
   current=rows.get(selected)
   catalog=[{k:v for k,v in x.items() if k!='body'} for x in rows.values() if not model or x['enabled']]
   return dict(catalog=catalog,cfg=cfg,selected=selected,current=current if current and current['enabled'] else None,last={} if model else get('last',{}))
  if op=='read' and old and (not model or old['enabled']):return old
  if op=='history' and not model:return dict(rows=[json.loads(x[0]) for x in c.execute('select data from versions where id=? order by v desc',(ident,))])
  if op!='save':return fail('模块不存在或不可用')
  rid=actor+':'+a['rid']
  hit=c.execute('select id,v from versions where rid=?',(rid,)).fetchone()
  if hit:return dict(status='already_committed',id=hit[0],v=hit[1],success=True)
  if ident and not old or a['v']!=(old or {}).get('v',0):return fail('版本已变化，请重新读取')
  if model and old and (old['protected'] or not old['enabled']):return fail('受保护或停用，请由用户在界面修改')
  if not old and len(rows)>=48:return fail('目录已满')
  x={}
  for k,n in [('name',32),('purpose',100),('scene',120),('body',1800)]:
   t=a[k].strip()
   if len(t)>n or not t and k in ('name','body'):return fail('请检查名称、正文及字数')
   x[k]=t
  if model:x.update({k:(old or {}).get(k,v) for k,v in dict(enabled=True,protected=False,policy='model').items()})
  else:x.update(enabled=bool(a['enabled']),protected=bool(a['protected']),policy=a['policy'])
  if x['policy'] not in ('model','manual','task'):raise ValueError()
  x.update(id=ident or uuid.uuid4().hex,v=a['v']+1,creator=(old or {}).get('creator',actor),editor=actor,stamp=now,estimate=len(x['body'].encode()))
  c.execute('insert into versions values(?,?,?,?)',(x['id'],x['v'],json.dumps(x),rid))
  return dict(status='committed',success=True,id=x['id'],v=x['v'],name=x['name'],actor=actor,time=now)
