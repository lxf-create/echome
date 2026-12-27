import tempfile,secrets
from pathlib import Path
from start import start
with tempfile.TemporaryDirectory() as t:
    pw=secrets.token_hex(16)
    import json
    (Path(t)/'profile.json').write_text(json.dumps(dict(self='Reader',peer='Guide')))
    app,p=start(Path(t),pw)
    try:
        app.config['SERVER_NAME']='127.0.0.1:18796';c=app.test_client()
        assert c.get('/api/home').status_code in (401,302,403)
        r=c.post('/login',data={'password':pw},headers={'Origin':'http://127.0.0.1:18796'})
        assert r.status_code in (302,303),r.status_code
        for url in ['/','/api/home','/api/reading','/api/chat/conversations','/api/cards']:
            r=c.get(url);print(url,r.status_code);assert r.status_code==200
        assert b'Guide' in c.get('/api/cards').data
        for url in ['/api/album','/api/preferences','/api/reading-models']:
            r=c.get(url);print(url,r.status_code);assert r.status_code==200
        headers={'Origin':'http://127.0.0.1:18796','X-CSRF-Token':c.get('/api/home').json['csrf']}
        def api(op,**kw):
            res=c.post('/api/memo084',json=dict(op=op,**kw),headers=headers)
            assert res.status_code==200,res.status_code
            return res.json['rows']
        row=api('save_memory',content='Synthetic',memory_type='general',importance=2)[0]
        assert api('list_memories')[0]==row
        assert api('edit',id=row['id'],content='New',revision=1,confirm=True,memory_type='general',importance=2)[0]['revision']==2
        from local_memory import manage_local
        call=lambda **a:manage_local(Path(t)/'unit.sqlite',a)['rows']
        a=dict(content='Sample',importance=2,memory_type='general')
        row=call(op='save_memory',**a)[0]
        assert call(op='search_memories',query='amp')==[row]
        call(op='delete',id=row['id'],revision=1,confirm=True)
        assert not call(op='list_memories')
        assert call(op='restore',event=call(op='history')[0]['event'],confirm=True)[0]['content']=='Sample'
    finally:p.terminate();p.wait();import gc;gc.collect()


