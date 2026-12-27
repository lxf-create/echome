import sqlite3,json,uuid,datetime,contextlib
def manage_local(file,a):
    op=a['op']
    now=datetime.datetime.now(datetime.timezone.utc).isoformat()
    with contextlib.closing(sqlite3.connect(file)) as db,db:
        db.execute('create table if not exists items(id text primary key,data text)')
        db.execute('create table if not exists changes(seq integer primary key,event text unique,data text)')
        def latest(i):
            r=db.execute('select data from items where id=?',(i,)).fetchone()
            return json.loads(r[0]) if r else {}
        def result(rows):return {'rows':rows}
        start=max(0,int(a.get('offset',0)))
        if op in ('list_memories','search_memories','history'):
            if op=='history':
                return result([json.loads(r[0]) for r in db.execute('select data from changes order by seq desc limit 15 offset ?',(start,))])
            rows=[]
            for r, in db.execute('select data from items order by rowid desc'):
                d=json.loads(r)
                if d['deleted'] or a.get('memory_type') not in (None,'','all',d['memory_type']):continue
                if (a.get('query') or '').casefold() in d['content'].casefold():rows.append(d)
                if len(rows)>=start+15:break
            return result(rows[start:])
        if op not in ('snapshot','save_memory','edit','delete','restore'):return result([])
        db.execute('begin immediate')
        i=str(uuid.uuid4()) if op=='save_memory' else a.get('id')
        if op=='restore':
            if a.get('confirm') is not True:return result([])
            r=db.execute('select data from changes where event=?',(a['event'],)).fetchone()
            if not r:return result([])
            e=json.loads(r[0]);i=e['target']
            if not e['before'] or e['action'] not in ('edit','delete') or latest(i).get('revision')!=e['revision']:return result([])
            d=e['before']
        old=latest(i)
        if op in ('snapshot','edit','delete'):
            if not old or old['deleted'] or old['revision']!=a.get('revision'):return result([])
            if op=='snapshot':return result([old])
            if a.get('confirm') is not True:return result([])
        if op in ('save_memory','edit'):
            t=a['content'].strip()
            if not 0<len(t)<=16000 or not 1<=int(a['importance'])<=5:raise ValueError()
            d=dict(id=i,content=t,memory_type=str(a['memory_type'])[:64],importance=int(a['importance']),source='local',created_at=old.get('created_at',now),deleted=False)
        if op=='delete':d=dict(old,deleted=True)
        d['revision']=old.get('revision',0)+1
        event=str(uuid.uuid4())
        log=dict(event=event,action='save' if not old else op,actor='用户',at=now,target=i,before=old,revision=d['revision'],content=(old or d)['content'])
        db.execute('insert into changes(event,data) values(?,?)',(event,json.dumps(log)))
        db.execute('insert or replace into items values(?,?)',(i,json.dumps(d)))
        return result([d])
