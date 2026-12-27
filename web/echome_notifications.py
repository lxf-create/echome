"""Private inbox and opt-in Web Push delivery."""
import base64
import hashlib
import json
import re
import socket
import sys
from datetime import datetime
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4
from zoneinfo import ZoneInfo

from flask import abort, jsonify, request

TYPES = ("notes", "journal", "chat")
PUSH_HOSTS = {"fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"}
SCHEMA = """
CREATE TABLE IF NOT EXISTS inbox_events (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
    created INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS push_devices (
    id TEXT PRIMARY KEY, subscription TEXT NOT NULL, types TEXT NOT NULL,
    preview INTEGER NOT NULL, quiet_start TEXT NOT NULL, quiet_end TEXT NOT NULL,
    last_test INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS push_deliveries (
    event TEXT NOT NULL, device TEXT NOT NULL, PRIMARY KEY(event,device));
"""


def valid_subscription(value):
    if not isinstance(value, dict):
        return None
    endpoint, keys = value.get("endpoint"), value.get("keys")
    if not isinstance(endpoint, str) or len(endpoint) > 1600 or not isinstance(keys, dict):
        return None
    parsed = urlsplit(endpoint)
    host = parsed.netloc
    if (parsed.scheme != "https" or parsed.username or parsed.fragment or
            not (host in PUSH_HOSTS or re.fullmatch(r"[a-z0-9-]+\.notify\.windows\.com", host)
                 or re.fullmatch(r"[a-z0-9-]+\.push\.apple\.com", host))):
        return None
    if not re.fullmatch(r"/[A-Za-z0-9._~/%=:+-]{1,1400}", parsed.path):
        return None
    for name, length in (("auth",16),("p256dh",65)):
        key = keys.get(name)
        if not isinstance(key,str) or not re.fullmatch(r"[A-Za-z0-9_-]{20,100}",key):
            return None
        if len(base64.urlsafe_b64decode(key+"="*((-len(key))%4))) != length:
            return None
    return dict(endpoint=endpoint,keys={key:keys[key] for key in ("auth","p256dh")})


def relay_request(subscription,payload):return 503

def register_notifications(app, path, connect, clock):
    with connect(path) as db:
        db.executescript(SCHEMA)
    def push_key():return None
    def deliver(device, payload):
        status = relay_request(json.loads(device["subscription"]),payload)
        if status == 410:
            with connect(path) as db:
                db.execute("DELETE FROM push_devices WHERE id=?", (device["id"],))
        return status

    def publish(db, identifier, kind, title, body):
        if kind not in TYPES:
            raise ValueError("Unsupported inbox event")
        inserted = db.execute("INSERT OR IGNORE INTO inbox_events(id,kind,title,created) VALUES (?,?,?,?)",
                              (identifier,kind,title,int(clock()))).rowcount
        if not inserted or not push_key():
            return
        minute = datetime.fromtimestamp(clock(),ZoneInfo("Asia/Shanghai")).strftime("%H:%M")
        devices = db.execute("SELECT * FROM push_devices ORDER BY id LIMIT 5").fetchall()
        deliveries = []
        for device in devices:
            if kind not in json.loads(device["types"]):
                continue
            start,end = device["quiet_start"],device["quiet_end"]
            if start and end and (start <= minute < end if start <= end else minute >= start or minute < end):
                continue
            if db.execute("INSERT OR IGNORE INTO push_deliveries VALUES (?,?)",(identifier,device["id"])).rowcount:
                deliveries.append(device)
        db.commit()
        for device in deliveries:
            deliver(device, {
                "id":identifier,"body":(title+" · "+body)[:160] if device["preview"] else "小家有一条新消息。",
                "url":"/#"+kind+"/"+identifier if kind in ("notes","journal") else "/#chat",
            })

    @app.route("/api/inbox",methods=["GET","POST"])
    def inbox():
        with connect(path) as db:
            if request.method == "POST":
                value = request.get_json(silent=True)
                if not isinstance(value,dict) or type(value.get("read")) is not bool:
                    abort(400)
                identifier = value.get("id")
                if identifier == "all" and value["read"]:
                    db.execute("UPDATE inbox_events SET read=1 WHERE read=0")
                elif isinstance(identifier,str) and len(identifier) <= 64:
                    db.execute("UPDATE inbox_events SET read=? WHERE id=?",(value["read"],identifier))
                else:
                    abort(400)
            kind = request.args.get("kind","")
            unread = request.args.get("state") == "unread"
            items = db.execute("""SELECT * FROM inbox_events WHERE (?='' OR kind=?)
                AND (?=0 OR read=0) ORDER BY created DESC,id LIMIT 100""",(kind,kind,unread)).fetchall()
            count = db.execute("SELECT count(*) FROM inbox_events WHERE read=0").fetchone()[0]
        return jsonify(items=[dict(row) for row in items],unread=count)

    @app.route("/api/push",methods=["GET","POST"])
    def push():
        key = push_key()
        if request.method == "GET":
            return jsonify(publicKey=key)
        value = request.get_json(silent=True)
        if not isinstance(value,dict):
            abort(400)
        try:
            subscription = valid_subscription(value.get("subscription"))
        except ValueError:
            subscription = None
        if not subscription:
            return jsonify(error="此设备的推送地址或密钥格式不受支持。"),400
        identifier = hashlib.sha256(subscription["endpoint"].encode()).hexdigest()
        action = value.get("action")
        with connect(path) as db:
            current = db.execute("SELECT * FROM push_devices WHERE id=?",(identifier,)).fetchone()
            if action == "status":
                return jsonify(enabled=bool(current),types=json.loads(current["types"]) if current else list(TYPES),
                               preview=bool(current and current["preview"]),start=current["quiet_start"] if current else "",
                               end=current["quiet_end"] if current else "")
            if action == "remove":
                db.execute("DELETE FROM push_devices WHERE id=?",(identifier,))
                return jsonify(enabled=False)
            if not key:
                return jsonify(error="服务器推送尚未启用。"),503
            db.execute("BEGIN IMMEDIATE")
            if action == "save":
                types,preview,start,end = (value.get(name) for name in ("types","preview","start","end"))
                if (not isinstance(types,list) or any(item not in TYPES for item in types) or type(preview) is not bool
                        or any(not isinstance(item,str) or item and not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d",item) for item in (start,end))
                        or bool(start)!=bool(end)):
                    abort(400)
                if not current and db.execute("SELECT count(*) FROM push_devices").fetchone()[0] >= 5:
                    return jsonify(error="设备订阅已满，请先取消一台设备。"),409
                db.execute("""INSERT INTO push_devices VALUES (?,?,?,?,?,?,0)
                    ON CONFLICT(id) DO UPDATE SET subscription=excluded.subscription,
                    types=excluded.types,preview=excluded.preview,quiet_start=excluded.quiet_start,quiet_end=excluded.quiet_end""",
                           (identifier,json.dumps(subscription),json.dumps(types),preview,start,end))
                return jsonify(enabled=True)
            if action != "test" or not current:
                abort(400)
            now = int(clock())
            if not db.execute("UPDATE push_devices SET last_test=? WHERE id=? AND last_test<=?",(now,identifier,now-60)).rowcount:
                return jsonify(error="请间隔一分钟再发送测试通知。"),429
        status = deliver(current,{"id":str(uuid4()),"body":"这是一条 Echome 测试通知。","url":"/#settings"})
        return jsonify(ok=status==200,error=None if status==200 else "推送未送达，请检查设备订阅。"),status

    return publish
