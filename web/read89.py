"""Book-scoped actions. Only trusted server code selects the peer role."""
import json,secrets,re,uuid
from flask import request,abort,jsonify,Response
from pathlib import Path
import life86

def install(c):
 c.executescript(Path(__file__).with_name('read89.sql').read_text(encoding='utf8'))

def rows(c,sql,*args):
 return [dict(x) for x in c.execute(sql,args)]

def one(c,sql,*args):
 r=c.execute(sql,args).fetchone()
 if not r:abort(404)
 return dict(r)

def bounds(c,book,page):
 p=one(c,'select * from reading_pages where book=? and number=?',book,page)
 # Importer prefixes continuation pages with the same heading plus （续）.
 base=p['heading'].removesuffix('（续）')
 lo=hi=page
 while p['heading']==base+'（续）' and lo:
  prev=one(c,'select * from reading_pages where book=? and number=?',book,lo-1)
  if prev['heading'] not in (base,base+'（续）') or len(prev['body'])!=6000:break
  lo-=1;p=prev
 while True:
  cur=one(c,'select * from reading_pages where book=? and number=?',book,hi)
  if len(cur['body'])!=6000:break
  nxt=c.execute('select heading,body from reading_pages where book=? and number=?',(book,hi+1)).fetchone()
  if not nxt or nxt['heading']!=base+'（续）' or re.match(r'^[ \t]*第.{1,12}[章节回卷]',nxt['body']):break
  hi+=1
 return lo,hi,len(cur['body'])

def text(x,n=1200):
 if not isinstance(x,str) or not x.strip() or len(x)>n or '\0' in x:abort(400)
 return x.strip()

def edit(c,b,a,actor):
 if type(a.get('id'))!=int:abort(400)
 r=one(c,'select * from reading_annotations where book=? and id=?',b,a['id'])
 if r['author']!=actor:abort(403)
 if a.get('before')!=r['note'] or a.get('quote')!=r['quote'] or a.get('created')!=r['created']:abort(409)
 if a['op']=='edit':c.execute('update reading_annotations set note=? where id=?',(text(a.get('note')),r['id']))
 else:c.execute('delete from reading_annotations where id=?',(r['id'],))
 return r

def tool(c,b,key,op,a,now):
 # Caller must own the transaction. No browser-supplied role or arbitrary book lookup.
 if not c.in_transaction:raise RuntimeError('transaction required')
 g=one(c,'select * from grant89 where book=? and token=?',b,key)
 if op=='read':
  page,start=g['cursor'],g['pos']
  if page>g['hi']:return dict(done=True)
  r=one(c,'select heading,body from reading_pages where book=? and number=?',b,page)
  stop=g['stop'] if page==g['hi'] else len(r['body'])
  end=min(stop,start+1000)
  if start>=end:abort(409)
  c.execute('update grant89 set cursor=?,pos=? where book=?',(page+1 if end==stop else page,0 if end==stop else end,b))
  c.execute('insert or replace into peer89 values(?,?,?,?)',(b,page,end,now))
  return dict(page=page,start=start,quote=r['body'][start:end],heading=r['heading'],done=page==g['hi'] and end==stop)
 if op not in ('mark','edit','delete','share'):abort(403)
 r=one(c,'select * from reading_annotations where book=? and id=?',b,a.get('id')) if op in ('edit','delete') else a
 p,i,q=r.get('page'),r.get('start_offset') if op in ('edit','delete') else r.get('start'),r.get('quote')
 if type(p)!=int or type(i)!=int or not isinstance(q,str) or not q.strip() or len(q)>1200 or i<0:abort(400)
 if (p,i)<(g['lo'],g['start']) or (p,i+len(q))>min((g['hi'],g['stop']),(g['cursor'],g['pos'])):abort(403)
 if one(c,'select body from reading_pages where book=? and number=?',b,p)['body'][i:i+len(q)]!=q:abort(409)
 if op in ('edit','delete'):
  edit(c,b,{**a,'op':op},'peer')
  return dict(status='committed',id=r['id'])
 if op=='share':return dict(page=p,start=i,quote=q,status='proposal')
 note=text(a['note']) if a.get('note') else ''
 old=c.execute("select id from reading_annotations where book=? and page=? and start_offset=? and quote=? and note=? and author='peer'",(b,p,i,q,note)).fetchone()
 if old:return dict(status='duplicate',id=old[0])
 ident=c.execute("insert into reading_annotations(book,page,start_offset,quote,note,author,created) values(?,?,?,?,?,'peer',?)",(b,p,i,q,note,now)).lastrowid
 return dict(status='committed',id=ident)

def simulate(c,b,key,now):
 chunk=tool(c,b,key,'read',{},now)
 if 'quote' not in chunk:return chunk
 match=re.search(r'[^。！？\n]{5,85}[。！？]',chunk['quote'])
 if match:
  q=match.group()
  chunk['receipt']=tool(c,b,key,'mark',dict(page=chunk['page'],start=chunk['start']+match.start(),quote=q,note='【模拟共读】读到这里，我想停一下。你最在意这句里的哪个词？'),now)
 return chunk

def snapshot(c,b):
 book=one(c,'select page,position from reading_books where id=?',b)
 peer=rows(c,'select page,position,stamp from peer89 where book=?',b)
 grant=rows(c,'select token,lo,start,hi,stop,cursor,pos from grant89 where book=?',b)
 if grant:
  from duet892 import revision
  grant[0]['revision']=revision(grant[0])
  del grant[0]['token']
 from flask import current_app
 return dict(manual=bool(current_app.config.get("DUET892") and not current_app.config.get("SIM89")),self=book,peer=peer[0] if peer else None,grant=grant[0] if grant else None,
  annotations=rows(c,'select * from reading_annotations where book=? order by created,id',b),
  discussions=rows(c,'select * from reading_discussions where book=? order by created,id',b))

def mount(app,path,clock,connect,selection,upstream):
 with connect(path) as c:install(c)
 @app.route('/api/reading/<book>/together',methods=['GET','POST'])
 def together(book):
  payload=request.get_json(silent=True) if request.method=='POST' else None
  if isinstance(payload,dict) and payload.get('op')=='read_now':
   if app.config.get('SIM89') or not app.config.get('DUET892') or not isinstance(payload.get('model'),str) or not 0<len(payload['model'])<=120:abort(403)
   from duet892 import run
   return run(connect,path,clock,upstream,book,payload)
  with connect(path) as c:
   c.execute('begin immediate' if request.method=='POST' else 'begin')
   if request.method=='GET':return jsonify(snapshot(c,book))
   a=request.get_json(silent=True)
   if not isinstance(a,dict):abort(400)
   op=a.get('op'); now=int(clock())
   bookrow=one(c,'select * from reading_books where id=?',book)
   if op in ('invite','chapter'):
    if op=='invite':
     lo,start,q=selection(c,book,a);hi=lo;stop=start+len(q)
    else:
     if type(a.get('page'))!=int or a['page']!=bookrow['page']:abort(409)
     lo,hi,stop=bounds(c,book,a['page']);start=0
    key=secrets.token_hex(16)
    c.execute('insert or replace into grant89 values(?,?,?,?,?,?,?,?,?)',(book,key,lo,start,hi,stop,lo,start,now))
    if app.config.get('SIM89'):simulate(c,book,key,now)
   elif op=='continue' and app.config.get('SIM89'):
    g=one(c,'select * from grant89 where book=?',book)
    if [g['cursor'],g['pos']]!=a.get('from'):abort(409)
    simulate(c,book,g['token'],now)
   elif op=='revoke':c.execute('delete from grant89 where book=?',(book,))
   elif op in ('edit','delete'):edit(c,book,a,'self')
   elif op=='keep':
    if 'id' in a:
     r=one(c,'select * from reading_annotations where book=? and id=?',book,a['id'])
     body=r['quote']+('\n\n'+r['note'] if r['note'] else '')
     author='companion' if r['author']=='peer' else 'member';p=r['page']
    else:
     p,_,body=selection(c,book,a);author='member'
    source='《'+bookrow['title']+'》 · 第 '+str(p+1)+' 页'
    ident=str(uuid.uuid4())
    old=c.execute("select id from keepsakes where removed is null and memo=? and body=? and author=? and tags='共读'",(source,body,author)).fetchone()
    if old:return jsonify(status='duplicate',id=old[0])
    c.execute("insert into keepsakes(id,kind,body,author,collector,created,memo,tags,editor,updated) values(?,'text',?,?,'member',?,?,'共读','member',?)",(ident,body,author,now,source,now))
    return jsonify(status='committed',id=ident)
   else:abort(403)
   return jsonify(snapshot(c,book))

def mock_discussion(db,b,page,i,q,question,now):
 prior=rows(db,'select question,answer from reading_discussions where book=? and page=? and start_offset=? and quote=? order by id desc limit 4',b,page,i,q)
 answer='【模拟讨论】'+('接着你刚才说的「'+prior[0]['question'][:45]+'」，' if prior else '')+'读到「'+q[:54]+'」，我想听听你对这个细节的看法。'
 ident=db.execute('insert into reading_discussions(book,page,start_offset,quote,question,answer,created) values(?,?,?,?,?,?,?)',(b,page,i,q,question,answer,int(now))).lastrowid
 return Response(''.join('data: '+json.dumps(x,ensure_ascii=False)+'\n\n' for x in [dict(type='delta',text=answer),dict(type='done',id=ident)]),mimetype='text/event-stream')
