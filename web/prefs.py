import base64,io,json,sqlite3,contextlib,time,threading
from flask import Response,request,jsonify,abort,g
from PIL import Image
keys={'breeze02','breeze.chat.3','breeze.wall.1','breeze-date','moon-alpha',
      'breeze.nickname.peer','breeze.nickname.self','breeze.remark.peer','breeze.remark.self','img.home','img.chat'}
lock=threading.Lock()
def mount(app,path,public):
 def db():return contextlib.closing(sqlite3.connect(path.with_name('preferences.sqlite'),timeout=8))
 with db() as c,c:
  v=c.execute('pragma user_version').fetchone()[0]
  if v==0:
   c.execute('begin immediate')
   c.execute('create table if not exists prefs(k text primary key,v text,rev integer not null,mime text,data blob)')
   c.execute('pragma user_version=1')
  elif v!=1:raise RuntimeError('Unknown preferences schema')
 def snapshot():
  with db() as c:return {k:[v,r] for k,v,r in c.execute('select k,v,rev from prefs')}
 def page():
  raw=base64.b64encode(json.dumps([snapshot(),g.session['csrf']]).encode())
  return Response((public/'index.html').read_bytes().replace(b'__PREFS_BOOT__',raw),mimetype='text/html')
 app.view_functions['home']=page
 @app.get('/prefs.js')
 def pref_asset():return Response((public/'prefs.js').read_bytes(),mimetype='text/javascript')
 @app.get('/api/preferences')
 def current():return jsonify(snapshot())
 @app.route('/api/preferences/<key>',methods=['GET','POST'])
 def preference(key):
  if key not in keys:abort(404)
  img=key.startswith('img.')
  if request.method=='GET':
   if not img:abort(404)
   with db() as c:r=c.execute('select data,mime from prefs where k=?',(key,)).fetchone()
   if not r:abort(404)
   return Response(r[0],mimetype=r[1])
  rev=request.args.get('rev',type=int)
  if rev is None or rev<0:abort(400)
  data=mime=value=None
  if img:
   request.max_content_length=20*1024*1024
   with lock:
    data=request.get_data(cache=False)
    try:
     with Image.open(io.BytesIO(data),formats=['JPEG','PNG','WEBP']) as im:
      if im.width*im.height>32000000 or getattr(im,'is_animated',False):abort(413)
      mime=Image.MIME[im.format];im.load()
    except (ValueError,OSError,Image.DecompressionBombError):abort(415)
  else:
   value=request.get_json()
   if not isinstance(value,str) or len(value)>8192:abort(400)
   if key in ('breeze02','breeze.chat.3','breeze.wall.1'):
    try:obj=json.loads(value)
    except ValueError:abort(400)
    if not isinstance(obj,dict) or not obj or any(k in obj for k in ('__proto__','constructor','prototype')):abort(400)
   elif len(value)>96:abort(400)
  with db() as c,c:
   c.execute('begin immediate')
   old=c.execute('select rev from prefs where k=?',(key,)).fetchone()
   if (old[0] if old else 0)!=rev:return jsonify(conflict=True),409
   c.execute('insert or replace into prefs values (?,?,?,?,?)',(key,value,rev+1,mime,data))
  return jsonify(rev=rev+1)
