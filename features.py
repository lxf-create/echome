from start import start
import io,uuid,tempfile,secrets,gc
from pathlib import Path
from PIL import Image
origin='http://127.0.0.1:18796'
with tempfile.TemporaryDirectory() as t:
 pw=secrets.token_urlsafe(20)
 for turn in range(2):
  app,proc=start(Path(t),pw)
  try:
   app.config.update(SERVER_NAME='127.0.0.1:18796',TESTING=True)
   c=app.test_client()
   assert c.post('/login',data={'password':pw},headers={'Origin':origin}).status_code==303
   headers={'Origin':origin,'X-CSRF-Token':c.get('/api/home').json['csrf']}
   def post(url,**kw):
    r=c.post('/api/'+url,headers=headers,**kw)
    assert r.status_code in (200,201),(url,r.status_code,r.data[:120])
    return r.json
   def life(op,**a):
    d=post('life86',json=dict(op=op,**a));assert d['success'],d;return d
   def memo(op,action,**kw):
    d=post('memo084',json=dict(op=op,action=action,**kw));assert 'error' not in d,d;return d
   if not turn:
    core=memo('core','read')
    memo('core','add',group=core['groups'][0],content='Example',version=core['version'])
    module=memo('mod87','save',rid=secrets.token_hex(16),v=0,name='Demo',purpose='',scene='',body='Sample',enabled=True,protected=False,policy='manual')['id']

    for op in ('note','text'):
     rid=secrets.token_hex(12)
     row=life(op,rid=rid,body='sample')
     assert life(op,rid=rid,body='sample')['id']==row['id']
    post('life/journal',json=dict(requestId=str(uuid.uuid4()),title='Sample',body='Test',day='2001-02-03',mood='',tags=''))
    picture=io.BytesIO();Image.new('RGB',(16,16),'white').save(picture,'PNG')
    photo=post('album',data=picture.getvalue(),content_type='image/png')['id']
    post('preferences/breeze02?rev=0',json='{"motion":false}')
    quote='河岸上有一块灰色石头。'
    book=post('reading',data={'book':(io.BytesIO((quote+'\n第二章\n此页未获授权。').encode()),'fiction.txt')})['id']
    root='reading/'+book
    x=dict(page=0,start=0,quote=quote)
    post(root+'/annotation',json=dict(x,note='Sample'))
    post(root+'/together',json=dict(x,op='invite'))
    assert c.post('/api/'+root+'/together',headers=headers,json=dict(x,op='invite',page=1)).status_code==409
   assert memo('core','read')['items'][0]['content']=='Example'
   assert memo('mod87','read',id=module)['body']=='Sample'
   assert len(life('box')['items'])==1 and len(life('today')['notes'])==1
   assert c.get('/api/life/journal').json['posts'][0]['title']=='Sample'
   assert c.get('/api/album/'+photo+'/original').data==picture.getvalue()
   assert c.get('/api/preferences').json['breeze02'][1]==1
   d=c.get('/api/'+root+'/together').json
   assert d['peer']['position']==len(quote) and len(d['annotations'])==2 and d['self']['position']==0
   print('PASS',turn,'notes, keepsakes, journal, photo, preferences, reading')
  finally:proc.terminate();proc.wait();gc.collect()
