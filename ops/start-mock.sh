#!/usr/bin/env bash
set -euo pipefail
umask 077
release=$(cd "$(dirname "$0")/.." && pwd)
cd "$release/app"
while IFS= read -r variable; do
  case "$variable" in
    OPENAI_*|AWS_*|AZURE_*|GOOGLE_*|GCP_*|GITHUB_*|GH_*|SUPABASE_*|SIWC_*|GUYAN_SIWC_*|GUYAN_MEMO_*|GUYAN_MOCK_HTTP_PORT|CREDENTIALS_DIRECTORY|HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NO_PROXY|http_proxy|https_proxy|all_proxy|no_proxy) unset "$variable" ;;
  esac
done < <(compgen -e)
unset MOCK_NODE_PORT MOCK_WEB_PORT
node=${NODE_BIN:-node}
python=${PYTHON_BIN:-"$release/.venv/bin/python"}
waitress=$(dirname "$python")/waitress-serve
state=$(mktemp -d "${TMPDIR:-/tmp}/yanfi-mock-state.XXXXXXXX")
mkdir "$state/chat"
export GUYAN_CHAT_ENV=development GUYAN_CHAT_PROVIDER=mock GUYAN_MEMORY_MODE=mock
export GUYAN_CHAT_PORT=13226 GUYAN_CHAT_DATA="$state/chat"
export GUYAN_INTERNAL_KEY_FILE="$state/internal.key"
export YANFI_WEB_PORT=18771
export YANFI_DB="$state/home.sqlite" YANFI_ORIGIN="http://127.0.0.1:$YANFI_WEB_PORT"
unset GUYAN_CLOSEOUT_SYNTHETIC GUYAN_SYNTHETIC_CREDENTIAL_STATUS GUYAN_GATE7_TEST GUYAN_MOCK_GATE_TEST
"$python" -B - "$state" <<'PY'
import os,secrets,socket,sys
from pathlib import Path
import server
listeners=[]
try:
    for name in ('GUYAN_CHAT_PORT','YANFI_WEB_PORT'):
        sock=socket.socket();listeners.append(sock);sock.bind(('127.0.0.1',int(os.environ[name])))
finally:
    for sock in listeners:sock.close()
root=Path(sys.argv[1])
password=secrets.token_urlsafe(24)
(root/'internal.key').write_text(secrets.token_urlsafe(48))
(root/'login-code').write_text(password)
path=root/'home.sqlite'
server.setup(path)
with server.connect(path) as db:db.execute('INSERT INTO account VALUES (1,?)',(server.HASHER.hash(password),))
PY
node_pid= web_pid=
cleanup(){
  for pid in "$web_pid" "$node_pid"; do
    if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  done
}
trap cleanup EXIT
trap 'exit 0' INT TERM
"$node" internal-server.mjs >"$state/node.log" 2>&1 & node_pid=$!
"$python" -B - <<'PY'
import os,time,urllib.request
from pathlib import Path
key=Path(os.environ['GUYAN_INTERNAL_KEY_FILE']).read_text()
url='http://127.0.0.1:'+os.environ['GUYAN_CHAT_PORT']+'/conversations'
request=urllib.request.Request(url,headers={'Authorization':'Bearer '+key,'X-Guyan-Principal':'home-owner'})
for _ in range(75):
    try:
        with urllib.request.urlopen(request,timeout=.5) as reply:
            if reply.status==200: break
    except OSError: time.sleep(.1)
else: raise SystemExit('Mock Node readiness failed')
PY
"$waitress" --listen="127.0.0.1:$YANFI_WEB_PORT" --threads=8 --channel-request-lookahead=1 --call server:create_app & web_pid=$!
printf 'MOCK_URL=%s\nLOGIN_CODE_FILE=%s\n' "$YANFI_ORIGIN" "$state/login-code"
wait -n "$node_pid" "$web_pid"
