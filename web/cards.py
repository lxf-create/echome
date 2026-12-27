"""Candidate only. Browser and service principals use disjoint write operations."""
import base64,contextlib,hashlib,hmac,io,json,os,re,secrets,sqlite3,time
from pathlib import Path
from flask import request,abort,jsonify,Response
from PIL import Image

def text(value,n=48):
 if not isinstance(value,str) or len(value)>n or any(not ch.isprintable() for ch in value):abort(400)
 return value.strip()

def png(value):
 if not isinstance(value,str) or len(value)>100000:abort(400)
 try:
  data=base64.b64decode(value,validate=True)
  with Image.open(io.BytesIO(data),formats=['PNG']) as im:
   if im.size!=(128,128) or getattr(im,'is_animated',False):abort(400)
   buf=io.BytesIO();im.convert('RGBA').save(buf,'PNG');return buf.getvalue()
 except (ValueError,OSError,Image.DecompressionBombError):abort(400)

def mount(app,path,public):
 def db():return contextlib.closing(sqlite3.connect(path.with_name('preferences.sqlite'),timeout=6))
 with db() as c,c:
  c.execute('begin immediate')
  c.execute('create table if not exists card_images(role text primary key, data blob, asset text)')
  c.execute('create table if not exists card_assets(id text primary key,label text,data blob)')
  c.execute('create table if not exists card_log(id integer primary key,stamp integer,actor text,kind text,value text,req text unique)')
  c.execute('create table if not exists card_migrations(version integer primary key,stamp integer)')
  if not c.execute('select 1 from card_migrations where version=1').fetchone():
   for role in ('self','peer'):
    name=path.parent/'profile.json'
    if name.exists():
     v=text(json.loads(name.read_text('utf-8-sig'))[role],24)
     c.execute('insert or ignore into prefs(k,v,rev) values(?,?,1)',('breeze.nickname.'+role,v))
    c.execute('insert into card_images values(?,?,null)',(role,None))
   c.execute('insert into card_migrations values(1,?)',(int(time.time()),))
 def pref(c,k,default=''):
  row=c.execute('select v from prefs where k=?',(k,)).fetchone()
  return row[0] if row else default
 def log(c,actor,kind,value='',req=None):
  c.execute('insert into card_log(stamp,actor,kind,value,req) values(?,?,?,?,?)',(int(time.time()),actor,kind,value,req))
 def remark(c,role,v,req=None):
  key='breeze.remark.'+role
  if pref(c,key)==v:return False
  c.execute('insert into prefs(k,v,rev) values(?,?,1) on conflict(k) do update set v=excluded.v,rev=rev+1',(key,v))
  log(c,'companion' if role=='self' else 'member','remark',v,req);return True
 def snapshot(c):
  result={'assets':[dict(id=i,label=n) for i,n in c.execute('select id,label from card_assets order by rowid')]}
  for role,d,a in c.execute('select role,data,asset from card_images'):
   result[role]=dict(nickname=pref(c,'breeze.nickname.'+role).strip() or ('用户' if role=='self' else '助手'),remark=pref(c,'breeze.remark.'+role),avatar=hashlib.sha256(d).hexdigest()[:16] if d else None,asset=a)
  result['revision']=c.execute('select coalesce(max(id),0) from card_log').fetchone()[0]
  return result
 def avatar(role):
  if role not in ('self','peer'):abort(404)
  with db() as c,c:
   if request.method=='GET':
    data=c.execute('select data from card_images where role=?',(role,)).fetchone()[0]
    if not data:return Response((public/'placeholder.svg').read_bytes(),mimetype='image/svg+xml')
    return Response(data,mimetype='image/png')
   if role!='self':abort(403)
   p=request.get_json()
   if type(p)!=dict or set(p)!={'image'}:abort(400)
   data=None if p['image'] is None else png(p['image'])
   if c.execute("update card_images set data=? where role='self' and data is not ?",(data,data)).rowcount:log(c,'member','avatar')
   return jsonify(saved=True)
 app.view_functions['chat_avatar']=avatar
 legacy=app.view_functions['preference']
 def guarded(key):
  if request.method=='POST' and key.startswith('breeze.nickname.'):abort(403)
  if request.method!='POST' or not key.startswith('breeze.remark.'):return legacy(key)
  if key!='breeze.remark.peer':abort(403)
  with db() as c,c:
   c.execute('begin immediate')
   rev=(c.execute('select rev from prefs where k=?',(key,)).fetchone() or (0,))[0]
   if request.args.get('rev',type=int)!=rev:abort(409)
   v=text(request.get_json())
   if v or rev:rev+=int(remark(c,'peer',v))
   return jsonify(rev=rev)
 app.view_functions['preference']=guarded
 @app.get('/cards.<any(css,js):ext>')
 def card_file(ext):
  return Response((public/('cards.'+ext)).read_bytes(),mimetype='text/css' if ext=='css' else 'text/javascript')
 @app.post('/api/cards/import-missing')
 def import_missing():
  x=request.get_json()
  allowed={'breeze.nickname.self','breeze.nickname.peer','breeze.remark.peer'}
  if type(x)!=dict or set(x)-allowed:abort(403)
  with db() as c,c:
   c.execute('begin immediate')
   for k,v in x.items():
    v=text(v,24 if 'nickname' in k else 48)
    if v:c.execute('insert or ignore into prefs(k,v,rev) values(?,?,1)',(k,v))
   return jsonify(ok=True)
 @app.get('/api/cards')
 def read_cards():
  with db() as c:
   c.execute('begin')
   x=snapshot(c)
   x['events']=[dict(id=i,time=t,actor=a,kind=k,value=v) for i,t,a,k,v in c.execute('select id,stamp,actor,kind,value from card_log order by id desc')]
   x['notify']=pref(c,'card.notifications','on')=='on'
   x['rev']=(c.execute("select rev from prefs where k='breeze.remark.peer'").fetchone() or (0,))[0]
   return jsonify(x)
 @app.post('/api/cards/notifications')
 def notices():
  v=request.get_json()
  if v not in ('on','off'):abort(400)
  with db() as c,c:c.execute("insert into prefs(k,v,rev) values('card.notifications',?,1) on conflict(k) do update set v=excluded.v,rev=rev+1",(v,))
  return jsonify(ok=True)
 @app.post('/api/cards/assets')
 def add_asset():
  p=request.get_json()
  if type(p)!=dict or set(p)!={'label','image'}:abort(400)
  label=text(p['label'],24);data=png(p['image'])
  if not label:abort(400)
  with db() as c,c:
   c.execute('begin immediate')
   if c.execute('select count(*) from card_assets').fetchone()[0]>=24:abort(409)
   i=secrets.token_hex(8);c.execute('insert into card_assets values(?,?,?)',(i,label,data))
   return jsonify(id=i),201
 @app.route('/api/cards/assets/<asset>',methods=['GET','POST'])
 def asset_file(asset):
  with db() as c,c:
   if request.method=='GET':
    row=c.execute('select data from card_assets where id=?',(asset,)).fetchone()
    if not row:abort(404)
    return Response(row[0],mimetype='image/png')
   if request.get_json()!={'remove':True}:abort(400)
   c.execute('delete from card_assets where id=?',(asset,))
   c.execute('update card_images set asset=null where asset=?',(asset,))
   return jsonify(ok=True)
 @app.post('/internal/081/cards')
 def card_tool():
  # Only the loopback chat service authenticates here. Browser cookies never grant access.
  if request.remote_addr!='127.0.0.1' or any(k in request.headers for k in ['Origin','Cookie','X-Forwarded-For','X-Forwarded-Proto','Forwarded']):abort(403)
  secret=Path(os.environ['ASSISTANT_INTERNAL_KEY_FILE']).read_text().strip()
  if len(secret)<32 or not hmac.compare_digest(request.headers.get('Authorization','').encode(),('Bearer '+secret).encode()):abort(403)
  x=request.get_json()
  if type(x)!=dict:abort(400)
  with db() as c,c:
   if x=={'op':'read'} or x=={'op':'view'}:
    c.execute('begin');state=snapshot(c)
    if x['op']=='view':
     state['photos']={r:base64.b64encode(data).decode() for r,data in c.execute('select role,data from card_images where data is not null')}
    return jsonify(state)
   if set(x)!={'op','value','request','revision'} or x['op'] not in ('remark','avatar'):abort(403)
   rid=text(x['request'],64)
   if not re.fullmatch('[a-f0-9-]{32,36}',rid):abort(400)
   c.execute('begin immediate')
   if c.execute('select 1 from card_log where req=?',(rid,)).fetchone():return jsonify(ok=True,duplicate=True)
   if snapshot(c)['revision']!=x['revision']:abort(409)
   v=text(x['value'])
   if x['op']=='remark':changed=remark(c,'self',v,rid)
   else:
    row=c.execute('select data,label from card_assets where id=?',(v,)).fetchone()
    if not row:abort(403)
    changed=bool(c.execute("update card_images set data=?,asset=? where role='peer' and asset is not ?",(row[0],v,v)).rowcount)
    if changed:log(c,'companion','avatar',row[1],rid)
   return jsonify(ok=True,changed=changed,revision=snapshot(c)['revision'])
