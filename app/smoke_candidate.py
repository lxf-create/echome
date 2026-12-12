import os, socket, subprocess, tempfile, time
from pathlib import Path
import server

with tempfile.TemporaryDirectory(dir=Path(__file__).resolve().parents[2]) as work:
 root=Path(work)
 with socket.socket() as sock:
  sock.bind(('127.0.0.1',0))
  port=sock.getsockname()[1]
 key=root/'internal.key'
 key.write_text('synthetic-test-key-for-private-loopback-only')
 os.environ.update(GUYAN_CHAT_ENV='production',GUYAN_CHAT_PROVIDER='mock',GUYAN_MEMORY_MODE='off',
  GUYAN_CHAT_PORT=str(port),GUYAN_CHAT_DATA=work,GUYAN_INTERNAL_KEY_FILE=str(key),
  YANFI_DB=str(root/'home.sqlite'),YANFI_ORIGIN='http://127.0.0.1:8766')
 server.setup(server.db_path())
 with server.connect(server.db_path()) as db:
  db.execute('INSERT INTO account VALUES (1,?)',(server.HASHER.hash('disposable candidate password'),))
 node=subprocess.Popen(['node','internal-server.mjs'])
 try:
  for _ in range(50):
   try:
    with socket.create_connection(('127.0.0.1',port),.2): break
   except OSError:
    if node.poll() is not None: raise RuntimeError('Node exited')
    time.sleep(.1)
  app=server.create_app()
  app.config['SERVER_NAME']='127.0.0.1:8766'
  with app.test_client() as browser:
   assert browser.get('/').status_code==302
   origin={'Origin':'http://127.0.0.1:8766'}
   assert browser.post('/login',data={'password':'disposable candidate password'},headers=origin).status_code==303
   assert 'Echome'.encode() in browser.get('/').data
   for page in ('/chat.js','/chat-api.js','/chat.css'): assert browser.get(page).status_code==200,page
   home=browser.get('/api/home').get_json()
   assert home['dates']==home['entries']==[]
   assert browser.get('/api/chat/connections').get_json()['mode']=='mock'
   origin['X-CSRF-Token']=home['csrf']
   assert browser.post('/api/chat/conversations',json={},headers=origin).status_code==201
  print('fresh database, neutral page, login, node gateway and conversation creation PASS')
 finally:
  node.terminate()
  node.wait(timeout=10)
