import os,sys,secrets,subprocess,getpass,time,socket
from pathlib import Path
root=Path(__file__).resolve().parent
sys.path.insert(0,str(root/'web'))
def configure_network(network="inherit"):
    from urllib.parse import urlsplit
    if network not in ("inherit","off","env"):
        raise ValueError("Invalid network mode")
    flag=os.environ.get("NODE_USE_ENV_PROXY","0")
    if network=="inherit" and flag not in ("0","1",""):
        raise ValueError("Expected NODE_USE_ENV_PROXY=0 or 1")
    enabled=network=="env" or (network=="inherit" and flag=="1")
    if enabled:
        try:
            for name in ("HTTP_PROXY","HTTPS_PROXY"):
                value=os.environ.get(name.lower()) or os.environ.get(name)
                if not value:
                    if name=="HTTPS_PROXY":raise ValueError()
                    continue
                u=urlsplit(value)
                if (u.scheme not in ("http","https") or not u.hostname or u.port==0
                    or u.username is not None or u.path not in ("","/") or u.query or u.fragment
                    or any(c.isspace() or ord(c)<32 for c in value) or chr(92) in value):
                    raise ValueError()
        except ValueError:
            raise ValueError("Expected HTTP(S) proxy URL without credentials; HTTPS_PROXY required") from None
    for k in list(os.environ):
        if k.upper().startswith(('HOUSE_','ASSISTANT_','BREEZE_','VAPID_','ECHOME_','NODE_','OPENAI_','CREDENTIALS_')):
            os.environ.pop(k)
    if enabled:
        os.environ["NODE_USE_ENV_PROXY"]="1"
        old=os.getenv("no_proxy") or os.getenv("NO_PROXY","")
        for key in ("NO_PROXY","no_proxy"):
            os.environ[key]=",".join(dict.fromkeys(filter(None,[*old.split(","),"localhost","127.0.0.1","::1","[::1]"])))

def start(data,pw=None,sdk=None,action=None,network="inherit"):
    data=data.resolve()
    if data.is_relative_to(root):raise ValueError('Choose external storage')
    data.mkdir(parents=True,exist_ok=True,mode=0o700)
    configure_network(network)
    key=data/'internal'
    if not key.exists():
        with open(os.open(key,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600),'w') as f:f.write(secrets.token_hex(32))
    os.environ.update(ASSISTANT_CHAT_ENV='development',ASSISTANT_MEMORY_MODE='mock',ASSISTANT_CHAT_PROVIDER='mock',ASSISTANT_CHAT_PORT='13212',ASSISTANT_CHAT_DATA=str(data),ASSISTANT_INTERNAL_KEY_FILE=str(key),HOUSE_ORIGIN='http://127.0.0.1:18796')
    if sdk:
        if sys.platform!='win32':raise SystemExit('SIWC needs Windows DPAPI')
        import msvcrt
        global owner
        owner=open(data/'session.lock','a+b')
        owner.seek(0)
        try:msvcrt.locking(owner.fileno(),msvcrt.LK_NBLCK,1)
        except OSError:raise SystemExit('Close the other SIWC process first')
        os.environ.update(ASSISTANT_CHAT_PROVIDER='siwc',BREEZE_SDK=str(sdk.resolve()),BREEZE_PYTHON=sys.executable)
        if action:
            raise SystemExit(subprocess.run(['node',str(root/'chat/account.mjs'),action],cwd=data).returncode)
        os.environ['HOUSE_ORIGIN']='http://127.0.0.1:18797'
    import server
    if sdk:server.COOKIE='community_plan_session' 
    db=data/'home.sqlite'
    app=server.create_app(db)
    with server.connect(db) as c:
        if not c.execute('select 1 from account').fetchone():
            pw=pw or getpass.getpass('Set local password (12+): ')
            if not 12<=len(pw)<=256:raise ValueError('Password length')
            c.execute('insert into account values(1,?)',(server.HASHER.hash(pw),))
    with socket.socket() as probe:
        probe.bind(('127.0.0.1',13212))
    proc=subprocess.Popen(['node',str(root/'chat/internal-server.mjs')],cwd=data)
    try:
        for _ in range(350 if sdk else 80):
            time.sleep(.1)
            if proc.poll()!=None:raise RuntimeError('Chat unavailable')
            try:
                with socket.create_connection(('127.0.0.1',13212),timeout=.3):break
            except OSError:continue
        else:raise RuntimeError('Timeout')
        return app,proc
    except BaseException:
        proc.terminate();proc.wait();raise
if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument('--network',choices=['inherit','off','env'],default='inherit')
    parser.add_argument('--sdk',type=Path)
    parser.add_argument('--plan',choices=['login','status','reconsent','disconnect','chat'])
    args=parser.parse_args()
    if bool(args.sdk)!=bool(args.plan):parser.error('--sdk and --plan must be used together')
    if args.plan in ('login','reconsent','disconnect','chat'):
        if input('Official SIWC, local eligible use only. Confirm '+args.plan+' [yes]: ')!='yes':raise SystemExit(1)
    app,proc=start(Path.home()/('.breeze-community-plan' if args.sdk else '.breeze-local'),network=args.network,sdk=args.sdk,action=None if args.plan=='chat' else args.plan)
    try:app.run(host='127.0.0.1',port=18797 if args.sdk else 18796,use_reloader=False)
    finally:proc.terminate();proc.wait()
