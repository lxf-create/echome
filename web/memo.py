from core851 import core as core851
from ctx845 import state as context845
import router
import json,time,hmac,os,tempfile,subprocess,base64,urllib.request,sqlite3
from pathlib import Path
from flask import request,abort,jsonify

from local_memory import manage_local
def mount(app,path,public):
 file=Path(path).with_name('memo084.sqlite')
 with sqlite3.connect(file) as db:
  db.execute('create table if not exists flags(id integer primary key,search int,save int)')
  db.execute('insert or ignore into flags values(1,1,0)')
  db.execute('create table if not exists recovery(t integer primary key,action text,record text)')
 def call(a):return manage_local(file,a)
 router.init(file)
 file.chmod(0o600)
 def flags():
  with sqlite3.connect(file) as db:s,a=db.execute('select search,save from flags where id=1').fetchone()
  return dict(search=bool(s),save=bool(a),epoch=str(file.with_suffix('.epoch').stat().st_mtime_ns) if file.with_suffix('.epoch').exists() else '')
 @app.post('/internal/084/status')
 def memo_flags():
  secret=Path(os.environ['ASSISTANT_INTERNAL_KEY_FILE']).read_text().strip()
  if not secret or request.remote_addr!='127.0.0.1' or not hmac.compare_digest(request.headers.get('Authorization',''),'Bearer '+secret):abort(403)
  a=request.get_json(silent=True) or {}
  if 'mod87' in a:
   import modules87
   return jsonify(modules87.run(file,a['mod87'],True))
  if 'life86' in a:
   import life86
   return jsonify(life86.run(path,a['life86'],'companion'))
  if 'approval852' in a:return jsonify(states=[dict(id=x['target'],status=x['state']) for x in call(dict(op='cards',message=a['approval852']))['rows']])
  if 'core' in a:return jsonify(core851(file,a['core'],True))
  if 'text' in a:return jsonify(router.route(a['text']) if flags()['search'] else {})
  if 'metric' in a:return jsonify(context845(file,a,True))
  return jsonify(dict(flags(),router=router.settings(),budget=context845(file,internal=True)))
 @app.post('/api/memo084')
 def manage():
  a=request.get_json()
  if not isinstance(a,dict):abort(400)
  op=a.get('op')
  if op=='mod87':
   import modules87
   return jsonify(modules87.run(file,a)),200,{'Cache-Control':'no-store'}
  if op=='core':return jsonify(core851(file,a)),200,{'Cache-Control':'no-store'}
  if op=='context':return jsonify(context845(file,a)),200,{'Cache-Control':'no-store'}
  if op=='router':return jsonify(router.settings(a)),200,{'Cache-Control':'no-store'}
  if op=='flags':
   if a.get('name') in ('search','save') and isinstance(a.get('value'),bool):
    with sqlite3.connect(file) as db:db.execute('update flags set '+a['name']+'=? where id=1',(int(a['value']),))
   return jsonify(flags())
  if op=='restore' and a.get('confirm') is not True:abort(400)
  if op not in ('cards','approve','cancel','restore','history','save_memory','search_memories','list_memories','edit','delete'):abort(400)
  try:
   if op in ('edit','delete'):
    if a.get('confirm') is not True or not a.get('revision'):abort(400)
    rows=call(dict(op='snapshot',id=a['id'],revision=a['revision']))['rows']
    if not rows:return jsonify(error='内容已变化，请重新打开核对。'),409
    with sqlite3.connect(file) as db:db.execute('insert into recovery values(?,?,?)',(time.time_ns(),op,json.dumps(rows[0])))
   result=call(a)
   if op in ('approve','cancel','edit','delete','restore') and (not result['rows'] or result.get('duplicate')):return jsonify(error='记录有变化或内容重复，请刷新。'),409
   if op in ('approve','restore','edit','delete'):file.with_suffix('.epoch').touch()
   res=jsonify(result);res.headers['Cache-Control']='no-store';return res
  except Exception:return jsonify(error='记忆服务暂时不可用，请刷新核对。基础聊天仍可使用。'),503
