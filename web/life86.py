"""Shared by the private HTTP handler and the authenticated chat bridge."""
import base64,contextlib,datetime as dt,http.client,json,os,re,sqlite3,time,uuid
from pathlib import Path

TZ=dt.timezone(dt.timedelta(hours=8))
def day(t):return dt.datetime.fromtimestamp(t,TZ).date().isoformat()
def limits(d):
 start=int(dt.datetime.strptime(d,'%Y-%m-%d').replace(tzinfo=TZ).timestamp())
 if day(start)!=d:raise ValueError()
 return start,start+86400
def db(p):
 c=sqlite3.connect(p,timeout=5);c.row_factory=sqlite3.Row
 return contextlib.closing(c)
def install(p):
 with db(p) as c:
  c.executescript("""
  BEGIN IMMEDIATE;
  CREATE TABLE IF NOT EXISTS keepsakes(
  id TEXT PRIMARY KEY,kind TEXT NOT NULL,body TEXT NOT NULL,author TEXT NOT NULL,origin_at TEXT,
  conversation TEXT,branch TEXT,message TEXT,collector TEXT NOT NULL,created INTEGER NOT NULL,
  memo TEXT,tags TEXT,editor TEXT,updated INTEGER,rev INTEGER DEFAULT 1,removed INTEGER);
  CREATE UNIQUE INDEX IF NOT EXISTS kept86 ON keepsakes(message) WHERE message IS NOT NULL AND removed IS NULL;
  CREATE INDEX IF NOT EXISTS box86 ON keepsakes(removed,created DESC);
  CREATE TABLE IF NOT EXISTS kept_media86(item TEXT,idx INTEGER,mime TEXT,data BLOB,PRIMARY KEY(item,idx));
  CREATE TABLE IF NOT EXISTS daily_meta86(post TEXT PRIMARY KEY,author TEXT,created_at INTEGER,updated_at INTEGER,
  visible_from INTEGER NOT NULL,revealed_at INTEGER,read_at INTEGER,source TEXT,rev INTEGER DEFAULT 1);
  CREATE TABLE IF NOT EXISTS life_receipts86(actor TEXT,rid TEXT,op TEXT,item TEXT,stamp INTEGER,PRIMARY KEY(actor,rid));
  INSERT OR IGNORE INTO home_migrations VALUES('086.1');
  COMMIT;""")
def snapshot(branch,mid):
 key=Path(os.environ['ASSISTANT_INTERNAL_KEY_FILE']).read_text().strip()
 conn=http.client.HTTPConnection('127.0.0.1',int(os.environ['ASSISTANT_CHAT_PORT']),timeout=6)
 try:
  conn.request('POST','/snapshot86',json.dumps(dict(branch=branch,mid=mid)),{'Content-Type':'application/json','Authorization':'Bearer '+key,'X-assistant-Principal':'home-owner'})
  r=conn.getresponse()
  if r.status!=200:raise ValueError('原消息不可用')
  return json.load(r)
 finally:conn.close()
def traces(p,c,start,end):
 events=[]
 def add(kind,i,stamp,text):events.append(dict(id=kind+str(i),time=stamp,text=text))
 with db(p.with_name('preferences.sqlite')) as cards:
  for x in cards.execute("SELECT * FROM card_log WHERE stamp>=? AND stamp<? AND kind IN ('avatar','remark')",(start,end)):
   add('card',x['id'],x['stamp'],('助手' if x['actor']=='companion' else '用户')+('更换了头像' if x['kind']=='avatar' else '更新了备注'))
 for table,label in [('reading_marks','书签'),('reading_annotations','划线或批注')]:
  for x in c.execute('SELECT id,created,page FROM '+table+' WHERE created>=? AND created<?',(start,end)):
   add(table,x['id'],x['created'],label+' · 第 '+str(x['page']+1)+' 页')
 for x in c.execute('SELECT id,created,page FROM reading_discussions WHERE created>=? AND created<?',(start,end)):
  add('discussion89',x['id'],x['created'],'书页讨论 · 第 '+str(x['page']+1)+' 页')
 return sorted(events,key=lambda x:-x['time'])
def clean(a,k,n):
 v=a.get(k,'')
 if not isinstance(v,str) or len(v)>n or '\x00' in v:raise ValueError()
 return v.strip()
def fail(msg):return dict(success=False,status='failed',error=msg)
def run(path,a,actor='member',fetch=snapshot,clock=time.time):
 try:return handle(path,a,actor,fetch,int(clock()))
 except (ValueError,TypeError,KeyError,OverflowError):return fail('请核对日期、内容、标签或原消息。')
 except Exception:return fail('小家暂时无法完成，请刷新核对。')
def handle(path,a,actor,fetch,now):
 if actor not in ('member','companion') or not isinstance(a,dict):raise ValueError()
 op=clean(a,'op',24);ident=clean(a,'id',80);model=actor=='companion'
 off=a.get('offset',0)
 if type(off)!=int or not 0<=off<=100000:raise ValueError()
 with db(path) as c,c:
  if op=='today':
   d=clean(a,'day',10) or day(now);lo,hi=limits(d)
   notes=[dict(x) for x in c.execute("""SELECT p.id,substr(p.body,1,?) body,length(p.body)>2000 long,p.created,coalesce(m.rev,0) rev,
    coalesce(m.author,case when s.author='用户' then 'member' else 'companion' end) author
    FROM life_posts p LEFT JOIN life_signatures s ON s.post=p.id LEFT JOIN daily_meta86 m ON m.post=p.id
    WHERE p.kind='notes' AND p.day=? AND coalesce(m.visible_from,0)<=? ORDER BY p.created DESC,p.rowid DESC LIMIT ? OFFSET ?""",(450 if model else 2000,d,now,6 if model else 21,off))]
   items=[dict(x) for x in c.execute('SELECT id,author,collector,substr(body,1,160) body,created FROM keepsakes WHERE removed IS NULL AND created>=? AND created<? ORDER BY created DESC,rowid DESC LIMIT 4',(lo,hi))]
   return dict(success=True,day=d,today=day(now),notes=notes[:20],more=len(notes)>20,items=items,events=traces(path,c,lo,hi)[:8 if model else 40])
  if op=='box':
   trash=not model and a.get('trash') is True
   q=clean(a,'query',160);tag=clean(a,'tag',32);d=clean(a,'day',10)
   lo,hi=limits(d) if d else (0,99999999999)
   size=5 if model else 20
   sql="""SELECT id,kind,author,origin_at,created,collector,memo,tags,rev,updated,editor,message,branch,conversation,removed,
    (SELECT count(*) FROM kept_media86 WHERE item=k.id) media,substr(body,1,?) body
    FROM keepsakes k WHERE (removed IS NOT NULL)=? AND created>=? AND created<?
    AND (?='' OR id=?) AND instr(lower(body||' '||memo||' '||tags),lower(?))
    AND (?='' OR instr(' '||tags||' ',' '||?||' ')) ORDER BY created DESC,rowid DESC LIMIT ? OFFSET ?"""
   rows=[dict(x) for x in c.execute(sql,(600 if model else 2147483647 if ident else 180,trash,lo,hi,ident,ident,q,tag,tag,size+1,off))]
   return dict(success=True,items=rows[:size],more=len(rows)>size)
  if op not in ('note','edit_note','keep','text','edit_box','remove','restore') or model and op in ('remove','restore'):return fail('没有此操作权限')
  rid=clean(a,'rid',96)
  if not re.fullmatch('[A-Za-z0-9_-]{12,96}',rid):raise ValueError()
  def prior():
   x=c.execute('SELECT * FROM life_receipts86 WHERE actor=? AND rid=?',(actor,rid)).fetchone()
   if x:return dict(success=True,status='already_committed',id=x['item'],operation=x['op'],time=x['stamp'],actor=actor,display='unknown')
  old=prior()
  if old:return old
  body=clean(a,'body',2000 if op in ('note','edit_note') else 12000)
  memo=clean(a,'memo',400);tags=' '.join(dict.fromkeys(re.split(r'[\s,，#]+',clean(a,'tags',180)))).strip()
  if any(len(t)>32 for t in tags.split()):raise ValueError()
  if op in ('note','edit_note','text') and not body:raise ValueError()
  snap=None
  if op=='keep':
   snap=fetch(clean(a,'branch',80),clean(a,'mid',80))
   body=snap['body']
  c.execute('BEGIN IMMEDIATE')
  old=prior()
  if old:return old
  author=actor;rev=a.get('rev',0)
  if type(rev)!=int:raise ValueError()
  if op in ('note','text','keep'):ident=str(uuid.uuid4())
  if op=='note':
   c.execute("INSERT INTO life_posts VALUES (?,'notes','',?,?,?,'','','manual')",(ident,body,day(now),now))
   c.execute("INSERT INTO life_signatures VALUES (?,?)",(ident,'助手' if model else '用户'))
   c.execute('INSERT INTO daily_meta86(post,author,created_at,updated_at,visible_from,source) VALUES(?,?,?,?,?,?)',(ident,actor,now,now,now,'chat' if model else 'today'))
  elif op=='edit_note':
   x=c.execute("""SELECT p.*,s.author signature,m.rev,m.author,m.visible_from FROM life_posts p LEFT JOIN life_signatures s ON p.id=s.post
     LEFT JOIN daily_meta86 m ON p.id=m.post WHERE p.id=? AND p.kind='notes'""",(ident,)).fetchone()
   if not x or (x['author'] or ('member' if x['signature']=='用户' else None))!=actor or (x['visible_from'] or 0)>now:return fail('只能修改自己可见的纸条')
   if len(x['body'])>2000:return fail('旧版长文请在原页面查看')
   if (x['rev'] or 0)!=rev:return fail('纸条已变化，请重新打开')
   c.execute('UPDATE life_posts SET body=? WHERE id=?',(body,ident))
   c.execute("""INSERT INTO daily_meta86(post,author,created_at,updated_at,visible_from,source) VALUES(?,?,?,?,?,?)
    ON CONFLICT(post) DO UPDATE SET updated_at=excluded.updated_at,rev=rev+1""",(ident,actor,x['created'],now,x['created'],'legacy'))
  elif op in ('keep','text'):
   x=snap or {}
   author=x.get('author',actor)
   if snap:
    old=c.execute('SELECT id FROM keepsakes WHERE message=? AND removed IS NULL',(x['mid'],)).fetchone()
    if old:return dict(success=False,status='duplicate',id=old[0],error='这条消息已经在小盒子里了')
   c.execute('INSERT INTO keepsakes(id,kind,body,author,origin_at,conversation,branch,message,collector,created,memo,tags,editor,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    (ident,op,body,author,x.get('time'),x.get('conversation'),x.get('branch'),x.get('mid'),actor,now,memo,tags,actor,now))
   for i,img in enumerate(x.get('images',[])):
    c.execute('INSERT INTO kept_media86 VALUES(?,?,?,?)',(ident,i,img['mime'],base64.b64decode(img['data'],validate=True)))
   if x.get('sticker'):
    with db(path.parent/'private-stickers'/'library.sqlite') as lib:
     img=lib.execute('SELECT mime,original FROM library WHERE id=?',(x['sticker'],)).fetchone()
     if not img:raise ValueError()
     c.execute('INSERT INTO kept_media86 VALUES(?,?,?,?)',(ident,len(x.get('images',[])),*img))
  else:
   x=c.execute('SELECT * FROM keepsakes WHERE id=?',(ident,)).fetchone()
   if not x or x['rev']!=rev or bool(x['removed'])!=(op=='restore'):return fail('收藏已变化，请刷新')
   if model and x['collector']!=actor:return fail('只能整理自己收藏的内容')
   author=x['author']
   if op!='edit_box':memo,tags=x['memo'],x['tags']
   if op=='restore' and c.execute('SELECT 1 FROM keepsakes WHERE message=? AND removed IS NULL',(x['message'],)).fetchone():return fail('已有相同收藏')
   c.execute('UPDATE keepsakes SET memo=?,tags=?,removed=?,editor=?,updated=?,rev=rev+1 WHERE id=?',(memo,tags,now if op=='remove' else None,actor,now,ident))
  c.execute('INSERT INTO life_receipts86 VALUES(?,?,?,?,?)',(actor,rid,op,ident,now))
  return dict(operation=op,success=True,status='committed',id=ident,actor=actor,author=author,time=now,summary=(body or memo)[:220],tags=tags,display='unknown')
def mount(app,path):
 from flask import request,jsonify,abort,Response
 install(path)
 @app.post('/api/life86')
 def living86():
  return jsonify(run(path,request.get_json(silent=True))),200,{'Cache-Control':'private,no-store'}
 @app.get('/api/life86/<uuid:item>/<int:idx>')
 def media86(item,idx):
  with db(path) as c:
   x=c.execute('SELECT mime,data FROM kept_media86 JOIN keepsakes ON id=item WHERE item=? AND idx=? AND removed IS NULL',(str(item),idx)).fetchone()
   if not x or x[0] not in ('image/png','image/jpeg','image/webp','image/gif'):abort(404)
   return Response(x[1],mimetype=x[0],headers={'Cache-Control':'private,no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'})

