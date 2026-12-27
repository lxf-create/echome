import sqlite3,json,contextlib
from flask import abort
def state(file,a=None,internal=False):
 a=a or {}
 p=file.with_name('context845.sqlite')
 with contextlib.closing(sqlite3.connect(p,timeout=2)) as c,c:
  p.chmod(0o600)
  c.execute('create table if not exists data(k text primary key,v text)')
  def put(k,v):c.execute('insert or replace into data values(?,?)',(k,json.dumps(v)))
  def get(k):return json.loads((c.execute('select v from data where k=?',(k,)).fetchone() or ('{}',))[0])
  if internal and 'metric' in a:
   if a['metric']:put('stats',a['metric'])
   if a.get('id') and a.get('times'):put('t:'+a['id'],a['times'][:300])
   return {}
  if 'display' in a:
   ident=a.get('id');ts=a['display']
   if not isinstance(ident,str) or not __import__('re').fullmatch('[a-zA-Z0-9_-]{6,96}',ident) or not isinstance(ts,list) or not 1<len(ts)<=300 or any(type(t)!=int or abs(t-__import__('time').time()*1000)>600000 for t in ts) or ts!=sorted(ts):abort(400)
   c.execute('insert or ignore into data values(?,?)',('display:'+ident,json.dumps(ts)))
   return dict(ok=True)
  if 'change' in a:
   for k,v in a['change'].items():
    if k=='summaryModel':
     if not isinstance(v,str) or not __import__('re').fullmatch(r'current|gpt-[a-zA-Z0-9.\-]{1,64}',v):abort(400)
    elif k=='clock':
     if v not in ('simple','minute','second','tap'):abort(400)
    elif k in ('total','recent','memory','threshold'):
     low,high={'total':(32768,131072),'recent':(2048,131072),'memory':(0,32000),'threshold':(50,95)}[k]
     if type(v)!=int or (not low<=v<=high and not(k=='total' and v==0)):abort(400)
    else:abort(400)
    put(k,v)
  prefs=dict(summaryModel='current',clock='simple',total=0,recent=48000,memory=12000,threshold=75)
  for k in prefs:
   v=get(k)
   if v!={}:prefs[k]=v
  if internal:return prefs
  ids=a.get('ids',[])
  if not isinstance(ids,list) or len(ids)>250:abort(400)
  return dict(prefs=prefs,stats=get('stats'),times={i:get('display:'+i) or get('t:'+i) for i in ids if isinstance(i,str) and len(i)<100})
