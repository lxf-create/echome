import sqlite3,io,secrets,contextlib,time,os,hmac,base64,re
from pathlib import Path
from flask import request,abort,jsonify,Response
from PIL import Image
from cards import text

def mount(app,path):
 root=path.parent/'private-stickers'
 root.mkdir(mode=0o700,exist_ok=True)
 def db():
  c=sqlite3.connect(root/'library.sqlite',timeout=6)
  c.row_factory=sqlite3.Row
  return contextlib.closing(c)
 fields='id,name,tags,description,category,favorite,used,rev'
 with db() as c,c:
  c.execute('''CREATE TABLE IF NOT EXISTS library(id TEXT PRIMARY KEY,name TEXT,tags TEXT,description TEXT,category TEXT,favorite INTEGER DEFAULT 0,used INTEGER DEFAULT 0,rev INTEGER DEFAULT 1,active INTEGER DEFAULT 1,mime TEXT,original BLOB,thumb BLOB)''')
  c.execute('pragma user_version=1')
 def metadata(x):
  if type(x)!=dict:abort(400)
  a=[text(x.get(k,''),n) for k,n in zip(('name','tags','description','category'),(48,100,160,32))]
  if not a[0]:abort(400)
  return a
 @app.route('/api/stickers',methods=['GET','POST'])
 def library():
  with db() as c,c:
   if request.method=='GET':return jsonify([dict(r) for r in c.execute('select '+fields+' from library where active=1 order by rowid desc')])
   request.max_content_length=9*1024*1024
   f=request.files.get('file')
   if not f:abort(400)
   raw=f.read(8388609)
   if len(raw)>8388608:abort(413)
   try:
    with Image.open(io.BytesIO(raw),formats=['PNG','JPEG','WEBP','GIF']) as im:
     if im.width*im.height>16000000:abort(413)
     mime=Image.MIME[im.format]
     im.load();t=im.convert('RGBA');t.thumbnail((180,180));out=io.BytesIO();t.save(out,'PNG')
     for i in range(301):
      try:im.seek(i)
      except EOFError:break
      if i>=300 or im.width*im.height*(i+1)>80000000:abort(413)
      im.load()
   except (OSError,ValueError,Image.DecompressionBombError):abort(400)
   ident=secrets.token_hex(12);values=metadata(request.form.to_dict())
   c.execute('begin immediate')
   if c.execute('select count(*) from library where active=1').fetchone()[0]>=1000:abort(409)
   c.execute('insert into library(id,name,tags,description,category,mime,original,thumb) values(?,?,?,?,?,?,?,?)',(ident,*values,mime,raw,out.getvalue()))
   return jsonify(id=ident),201
 @app.get('/api/stickers/<ident>/<kind>')
 def sticker_image(ident,kind):
  if kind not in ('thumb','original'):abort(404)
  with db() as c:
   r=c.execute('select '+kind+',mime from library where id=? and (active=1 or used>0)',(ident,)).fetchone()
   if not r:abort(404)
   return Response(r[0],mimetype=r[1] if kind=='original' else 'image/png',headers={'Cross-Origin-Resource-Policy':'same-origin'})
 @app.post('/api/stickers/<ident>')
 def sticker_edit(ident):
  x=request.get_json()
  if type(x)!=dict:abort(400)
  with db() as c,c:
   c.execute('begin immediate')
   if type(x.get('rev'))!=int or not c.execute('select 1 from library where id=? and active=1 and rev=?',(ident,x['rev'])).fetchone():abort(409)
   if x.get('remove') is True:
    c.execute('delete from library where id=? and used=0',(ident,))
    c.execute('update library set active=0,rev=rev+1 where id=?',(ident,))
   elif type(x.get('favorite'))==bool:c.execute('update library set favorite=?,rev=rev+1 where id=?',(x['favorite'],ident))
   else:c.execute('update library set name=?,tags=?,description=?,category=?,rev=rev+1 where id=?',(*metadata(x),ident))
   return jsonify(ok=True)
 @app.post('/internal/083/stickers')
 def sticker_tool():
  if request.remote_addr!='127.0.0.1' or any(k in request.headers for k in ['Origin','Cookie','X-Forwarded-For','X-Forwarded-Proto','Forwarded']):abort(403)
  secret=Path(os.environ['ASSISTANT_INTERNAL_KEY_FILE']).read_text().strip()
  if len(secret)<32 or not hmac.compare_digest(request.headers.get('Authorization','').encode(),('Bearer '+secret).encode()):abort(403)
  x=request.get_json()
  if type(x)!=dict:abort(400)
  with db() as c,c:
   if x.get('op')=='search_stickers' and set(x)=={'op','query'}:
    q=text(x['query'],512).lower()
    groups=['开心 高兴 笑 快乐 哈哈 快乐 joy happy','伤心 难过 委屈 呜呜 哭 sad','生气 哼 气死 愤怒 angry','抱抱 安慰 拥抱 贴贴 hug','爱你 喜欢 亲亲 想你 爱心 love','早安 早上好 起床','晚安 睡觉 困了','害羞 脸红 羞涩','加油 鼓励 努力']
    terms=set(re.findall(r'[a-z0-9]+|[一-鿿]',q))|{q[i:i+2] for i in range(len(q)-1)}
    for g in groups:
     if any(t in q for t in g.split()):terms.update(g.split())
    def score(r):
     s=' '.join(r[1:5]).lower()
     return sum(min(5,len(t))**2 for t in terms if t in s and t.strip())+20*bool(q and q in s)
    rows=sorted(c.execute('select '+fields+' from library where active=1 order by favorite desc,used desc,rowid desc'),key=score,reverse=True)
    return jsonify([dict(id=r[0],name=r[1],tags=r[2][:40],description=r[3][:56],category=r[4],match=score(r)) for r in rows[:12]])
   if set(x)!={'op','id'} or x['op'] not in ('send_sticker','inspect_sticker'):abort(403)
   ident=text(x['id'],24)
   if not re.fullmatch('[0-9a-f]{24}',ident):abort(403)
   c.execute('begin immediate')
   r=c.execute('select name,tags,description,mime,length(original) from library where id=? and active=1',(ident,)).fetchone()
   if not r:abort(404)
   if x['op']=='inspect_sticker':
    if r[4]>4194304 or r[3]=='image/gif':return jsonify(image=None)
    return jsonify(image='data:'+r[3]+';base64,'+base64.b64encode(c.execute('select original from library where id=?',(ident,)).fetchone()[0]).decode())
   c.execute('update library set used=? where id=?',(int(time.time()*1000),ident))
   return jsonify(id=ident,name=r[0],tags=r[1],description=r[2])
