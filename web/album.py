from flask import request,jsonify,abort,Response
import sqlite3,io,secrets,threading,contextlib
from PIL import Image,ImageOps

def mount(app,path):
 lock=threading.Lock()
 def db():return contextlib.closing(sqlite3.connect(path.with_name('album.sqlite'),timeout=10))
 with db() as c:c.execute('create table if not exists photos(id text unique,mime text,original blob,thumb blob)')
 @app.route('/api/album',methods=['GET','POST'])
 def photos():
  if request.method=='GET':
   with db() as c:return jsonify([r[0] for r in c.execute('select id from photos order by rowid')])
  request.max_content_length=20*1024*1024
  with lock:
   data=request.get_data(cache=False)
   try:
    with Image.open(io.BytesIO(data),formats=['JPEG','PNG','WEBP']) as im:
     if im.width*im.height>32000000 or getattr(im,'is_animated',False):abort(413)
     mime=Image.MIME[im.format]
     if request.mimetype!=mime:abort(415)
     im.thumbnail((420,420));thumb=io.BytesIO();ImageOps.exif_transpose(im).convert('RGB').save(thumb,'JPEG',quality=90)
   except (OSError,ValueError,Image.DecompressionBombError):abort(415)
   key=secrets.token_hex(16)
   with db() as c,c:
    if c.execute('select coalesce(sum(length(original)),0) from photos').fetchone()[0]+len(data)>2**30:abort(507)
    c.execute('insert into photos values (?,?,?,?)',(key,mime,data,thumb.getvalue()))
   return jsonify(id=key),201
 @app.get('/api/album/<key>/<any(original,thumb):kind>')
 def photo(key,kind):
  with db() as c:r=c.execute('select mime,'+kind+' from photos where id=?',(key,)).fetchone()
  if not r:abort(404)
  return Response(r[1],mimetype=r[0] if kind=='original' else 'image/jpeg')
 @app.post('/api/album/<key>/remove')
 def remove(key):
  with db() as c,c:
   if not c.execute('delete from photos where id=?',(key,)).rowcount:abort(404)
  return jsonify(ok=True)
