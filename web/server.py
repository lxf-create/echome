"""Private home WSGI application and local maintenance commands."""
import argparse
import base64
import binascii
import getpass
import hashlib
import hmac
import http.client
import json
import logging
import os
import re
import secrets
import sqlite3
import struct
import tempfile
import time
from contextlib import closing, contextmanager
from datetime import date, datetime, time as midnight_time, timedelta
from pathlib import Path
from urllib.parse import urlsplit
from uuid import UUID
from zoneinfo import ZoneInfo

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from flask import Flask, Response, abort, g, jsonify, redirect, render_template, request, send_from_directory
from chat_gateway import register_chat
from daily import ZONE, register_daily
from echome_notifications import register_notifications

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "dist"
COOKIE = "community_session"
HASHER = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=2)
IDLE = 8 * 3600
NORMAL = 24 * 3600
REMEMBER = 30 * 86400
WINDOW = 900
ATTEMPTS = 8
SEEDS = {"dates": [], "entries": []}
SCHEMA = """
CREATE TABLE IF NOT EXISTS account (id INTEGER PRIMARY KEY CHECK(id=1), hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, csrf TEXT NOT NULL,
    expires INTEGER NOT NULL, idle INTEGER NOT NULL, remembered INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS attempts (stamp INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL,
    name TEXT NOT NULL, day TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), greeting TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS home_fridge_note (
    id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL,
    author TEXT NOT NULL CHECK(author IN ('助手','用户')), revision INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS fridge_archive (revision INTEGER PRIMARY KEY,body TEXT NOT NULL,author TEXT NOT NULL,archived INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS life_signatures (post TEXT PRIMARY KEY,author TEXT NOT NULL CHECK(author IN ('助手','用户')));
CREATE TABLE IF NOT EXISTS journal_versions (post TEXT,revision INTEGER,title TEXT,body TEXT,day TEXT,mood TEXT,tags TEXT,edited INTEGER,PRIMARY KEY(post,revision));
CREATE TABLE IF NOT EXISTS home_migrations (name TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS life_posts (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('journal','notes')),
    title TEXT NOT NULL, body TEXT NOT NULL, day TEXT NOT NULL, created INTEGER NOT NULL,
    mood TEXT NOT NULL, tags TEXT NOT NULL, source TEXT NOT NULL CHECK(source IN ('manual','wake')));
CREATE INDEX IF NOT EXISTS life_posts_date ON life_posts(kind,day,created);
CREATE TABLE IF NOT EXISTS life_feedback (
    post TEXT PRIMARY KEY, favorite INTEGER NOT NULL DEFAULT 0, heart INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS life_replies (
    id TEXT PRIMARY KEY, post TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS reading_books (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, cover TEXT NOT NULL DEFAULT '',
    page INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0,
    theme TEXT NOT NULL DEFAULT 'warm', font INTEGER NOT NULL DEFAULT 19,
    spacing INTEGER NOT NULL DEFAULT 18);
CREATE TABLE IF NOT EXISTS reading_recent (
    slot INTEGER PRIMARY KEY CHECK(slot=1), book TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reading_pages (
    book TEXT NOT NULL, number INTEGER NOT NULL, heading TEXT NOT NULL,
    body TEXT NOT NULL, PRIMARY KEY(book,number));
CREATE TABLE IF NOT EXISTS reading_marks (
    id INTEGER PRIMARY KEY, book TEXT NOT NULL, page INTEGER NOT NULL,
    position INTEGER NOT NULL, quote TEXT NOT NULL, note TEXT NOT NULL,
    created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS reading_discussions (
    id INTEGER PRIMARY KEY, book TEXT NOT NULL, page INTEGER NOT NULL,
    start_offset INTEGER NOT NULL, quote TEXT NOT NULL, question TEXT NOT NULL,
    answer TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS reading_annotations (
    id INTEGER PRIMARY KEY, book TEXT NOT NULL, page INTEGER NOT NULL,
    start_offset INTEGER NOT NULL, quote TEXT NOT NULL, note TEXT NOT NULL,
    author TEXT NOT NULL CHECK(author IN ('self','peer')), created INTEGER NOT NULL,
    discussion INTEGER UNIQUE);
CREATE TABLE IF NOT EXISTS home_affection_daily (
    day TEXT PRIMARY KEY, kisses INTEGER NOT NULL, hugs INTEGER NOT NULL,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS home_affection_clicks (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('kiss', 'hug')));
"""


def db_path():
    path = Path(os.environ.get("HOUSE_DB", ROOT / "private-data" / "home.sqlite3")).resolve()
    if path.is_relative_to(PUBLIC):
        raise ValueError("Database must be outside dist.")
    return path


@contextmanager
def connect(path):
    with closing(sqlite3.connect(path, timeout=10)) as db, db:
        db.row_factory = sqlite3.Row
        yield db


def setup(path):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not path.exists():
        try:
            path.touch(mode=0o600, exist_ok=False)
        except FileExistsError:
            pass
    with connect(path) as db:
        db.execute("PRAGMA journal_mode=WAL")
        db.executescript(SCHEMA)
        inserted = db.execute("INSERT OR IGNORE INTO settings VALUES (1, '')").rowcount
        if inserted:
            for kind, records in SEEDS.items():
                db.executemany("INSERT INTO records(kind,name,day) VALUES (?,?,?)",
                               [(kind, name, day) for name, day in records])


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def record(value):
    if not isinstance(value, dict):
        abort(400)
    name, day = value.get("name"), value.get("day")
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 150:
        abort(400)
    try:
        if date.fromisoformat(day).isoformat() != day:
            abort(400)
    except (TypeError, ValueError):
        abort(400)
    return name.strip(), day


def create_app(path=None, origin=None, clock=time.time):
    path = Path(path or db_path()).resolve()
    if path.is_relative_to(PUBLIC):
        raise ValueError("Database must be outside dist.")
    origin = origin or os.environ.get("HOUSE_ORIGIN", "http://127.0.0.1:8766")
    secure = origin.startswith("https://")
    url = urlsplit(origin)
    if (url.scheme not in {"http", "https"} or not url.hostname or url.username
            or url.password or url.path or url.query or url.fragment
            or (not secure and url.hostname != "127.0.0.1")):
        raise ValueError("Use an HTTPS origin or a loopback HTTP origin.")
    setup(path)
    app_zone = ZoneInfo(os.environ.get("HOUSE_TIMEZONE", ZONE.key))
    app = Flask(__name__, static_folder=None)
    app.config.update(MAX_CONTENT_LENGTH=128 * 1024)
    app.config["TRUSTED_HOSTS"] = [url.hostname]
    app.logger.setLevel(logging.INFO)
    from album import mount
    mount(app,path)
    register_chat(app)
    register_daily(app, path, PUBLIC, connect, digest, clock)
    publish_notice = register_notifications(app, path, connect, clock)

    @app.after_request
    def headers(response):
        response.headers.update({
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "same-origin",
            "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
        })
        return response

    @app.before_request
    def authorize():
        if request.endpoint in ("phone_ingest","card_tool","sticker_tool","memo_flags"):
            return
        if request.method == "POST" and request.headers.get("Origin") != origin:
            abort(403)
        token = request.cookies.get(COOKIE, "")
        g.session = None
        if len(token) == 43:
            now = int(clock())
            g.token = digest(token)
            with connect(path) as db:
                row = db.execute("SELECT * FROM sessions WHERE token=? AND expires>? AND idle>?",
                                 (g.token, now, now)).fetchone()
                if row:
                    g.session = row
                    if not row["remembered"] and row["idle"] < now + IDLE - 300:
                        db.execute("UPDATE sessions SET idle=? WHERE token=?",
                                   (min(row["expires"], now + IDLE), g.token))
        if request.endpoint in {"login", "door_css", "pwa_asset"}:
            return
        if not g.session:
            if request.endpoint == "home":
                return redirect("/login")
            abort(401)
        if request.method == "POST":
            supplied = request.headers.get("X-CSRF-Token", "")
            if not hmac.compare_digest(supplied.encode(), g.session["csrf"].encode()):
                abort(403)

    @app.route("/login", methods=["GET", "POST"])
    def login():
        if request.method == "GET":
            return redirect("/") if g.session else render_template("login.html")
        now = int(clock())
        error = "这把钥匙还没打开门。确认一下，再试试看。"
        with connect(path) as db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("DELETE FROM attempts WHERE stamp<=?", (now - WINDOW,))
            if db.execute("SELECT COUNT(*) FROM attempts").fetchone()[0] >= ATTEMPTS:
                return render_template("login.html", error="小家先歇一会儿，稍后再试。"), 429
            db.execute("INSERT INTO attempts VALUES (?)", (now,))
            account = db.execute("SELECT hash FROM account WHERE id=1").fetchone()
        password = request.form.get("password", "")
        if not account or not password or len(password) > 256:
            return render_template("login.html", error=error), 401
        try:
            HASHER.verify(account["hash"], password)
        except VerificationError:
            app.logger.warning("login_failed")
            return render_template("login.html", error=error), 401
        remember = request.form.get("remember") == "yes"
        expires = now + (REMEMBER if remember else NORMAL)
        token = secrets.token_urlsafe(32)
        with connect(path) as db:
            db.execute("DELETE FROM attempts")
            db.execute("DELETE FROM sessions WHERE expires<=? OR idle<=?", (now, now))
            if g.session:
                db.execute("DELETE FROM sessions WHERE token=?", (g.token,))
            db.execute("INSERT INTO sessions VALUES (?,?,?,?,?)",
                       (digest(token), secrets.token_urlsafe(32), expires, expires if remember else now + IDLE, remember))
        response = redirect("/", code=303)
        response.set_cookie(COOKIE, token, max_age=REMEMBER if remember else None,
                            httponly=True, secure=secure, samesite="Strict", path="/")
        app.logger.info("login_success")
        return response

    @app.get("/door.css")
    def door_css():
        return send_from_directory(ROOT / "templates", "door.css")

    @app.get('/<any("manifest.webmanifest","sw.js","pwa.js","pwa.css","offline.html","placeholder.svg","placeholder.svg","placeholder.svg","placeholder.svg","favicon.ico"):name>')
    def pwa_asset(name):
        return send_from_directory(PUBLIC, name)

    @app.get("/")
    def home():
        return send_from_directory(PUBLIC, "index.html")

    import prefs
    prefs.mount(app,path,PUBLIC)

    @app.get("/touch")
    def touch_room():
        return send_from_directory(PUBLIC / "touch", "index.html")

    @app.get("/touch/<name>")
    def touch_asset(name):
        if name not in {"room.css", "room.js", "translate.js", "touch-surface.js",
                        "send-from-your-frontend.js", "LICENSE"}:
            abort(404)
        return send_from_directory(PUBLIC / "touch", name)

    @app.get("/<name>")
    def asset(name):
        if name in ("living.js","living.css"):return send_from_directory(PUBLIC,name)
        if name not in {"placeholder.svg","placeholder.svg","placeholder.svg","breeze.js","breeze.css","nest.css","nest.js","placeholder.svg","home.js", "style.css", "placeholder.svg", "shell.js", "shell.css", "affection.js", "living-room.css",
                        "tray.js","tray.css","chat.js", "air.js", "air.css", "mist.css", "mist.js", "palette.js", "scenes.css","rooms.css","rooms.js","ours.js","memo.js","memo.css","dawn.js","ours.css","finish.css","markdown-it.min.js","katex.min.js", "chat.css",  "chat-api.js", "reading.js", "reading.css", "life.js", "life.css", "notices.js", "notices.css"}:
            abort(404)
        return send_from_directory(PUBLIC, name)

    def life_fields(value, limits):
        if not isinstance(value,dict):
            abort(400)
        result = []
        for key, limit in limits.items():
            field = value.get(key,"")
            if not isinstance(field,str) or len(field)>limit:
                abort(400)
            result.append(field.strip())
        return result

    @app.route("/api/life/<kind>", methods=["GET","POST"])
    def life_posts(kind):
        if kind not in ("journal","notes"):
            abort(404)
        with connect(path) as db:
            if request.method == "POST":
                value = request.get_json(silent=True)
                identifier,title,body,day,mood,tags = life_fields(value,
                    dict(requestId=36,title=150,body=app.config["MAX_CONTENT_LENGTH"] if kind == "notes" else 24000,day=10,mood=40,tags=180))
                try:
                    if str(UUID(identifier)) != identifier or date.fromisoformat(day).isoformat() != day:
                        abort(400)
                except ValueError:
                    abort(400)
                if not body or (kind == "journal" and not title):
                    abort(400)
                author=value.get("author","助手") if kind=="notes" else "助手"
                if author not in ("用户","助手"):
                    abort(400)
                immutable = (kind,title,body,day,mood,tags,"manual")
                db.execute("BEGIN IMMEDIATE")
                old = db.execute("SELECT kind,title,body,day,mood,tags,source FROM life_posts WHERE id=?",(identifier,)).fetchone()
                if old:
                    signature=db.execute("SELECT author FROM life_signatures WHERE post=?",(identifier,)).fetchone()
                    if tuple(old) != immutable or author!=(signature[0] if signature else "助手"):
                        abort(409)
                    return jsonify(id=identifier),200
                db.execute("INSERT INTO life_posts VALUES (?,?,?,?,?,?,?,?,?)",
                           (identifier,kind,title,body,day,int(clock()),mood,tags,"manual"))
                db.execute("INSERT INTO life_signatures VALUES (?,?)",(identifier,author))
                publish_notice(db, identifier, kind, title or "新小纸条", body)
                return jsonify(id=identifier),201
            query = request.args.get("q","")[:150].strip()
            month = request.args.get("month","")
            day_filter = request.args.get("day","")[:10]
            if month and not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month):
                abort(400)
            offset = min(100000,max(0,request.args.get("offset",0,type=int)))
            rows = db.execute("""SELECT p.id,p.title,p.day,p.created,p.mood,p.tags,p.source,
                coalesce((SELECT author FROM life_signatures WHERE post=p.id),'助手') AS author,
                substr(p.body,1,280) AS preview,coalesce(f.favorite,0) AS favorite,coalesce(f.heart,0) AS heart
                FROM life_posts p LEFT JOIN life_feedback f ON f.post=p.id
                WHERE p.kind=? AND NOT EXISTS(SELECT 1 FROM daily_meta86 n WHERE n.post=p.id AND n.visible_from>unixepoch()) AND (?='' OR substr(p.day,1,7)=?)
                AND (?='' OR p.day=?)
                AND (?='' OR instr(p.title,?) OR instr(p.body,?) OR instr(p.tags,?))
                AND (?!='1' OR f.favorite=1)
                ORDER BY p.day DESC,p.created DESC,p.id LIMIT 41 OFFSET ?""",
                (kind,month,month,day_filter,day_filter,query,query,query,query,request.args.get("favorites","0"),offset)).fetchall()
            days = [r[0] for r in db.execute("SELECT DISTINCT day FROM life_posts WHERE NOT EXISTS(SELECT 1 FROM daily_meta86 n WHERE n.post=life_posts.id AND n.visible_from>unixepoch()) AND kind=? AND substr(day,1,7)=?",(kind,month))] if month else []
            return jsonify(posts=[dict(row) for row in rows[:40]],days=days,more=len(rows)>40)

    @app.route("/api/life/<kind>/<identifier>",methods=["GET","POST"])
    def life_post(kind,identifier):
        with connect(path) as db:
            if request.method=="POST" and (request.get_json(silent=True) or {}) and isinstance(request.json,dict) and request.json.get("action")=="edit":
                db.execute("BEGIN IMMEDIATE")
            post = db.execute("""SELECT p.*,(SELECT source FROM daily_meta86 WHERE post=p.id) channel,coalesce(s.author,'助手') author,
                (SELECT count(*) FROM journal_versions WHERE post=p.id) revision
                FROM life_posts p LEFT JOIN life_signatures s ON p.id=s.post WHERE p.kind=? AND p.id=? AND NOT EXISTS(SELECT 1 FROM daily_meta86 n WHERE n.post=p.id AND n.visible_from>unixepoch())""",(kind,identifier)).fetchone()
            if not post:
                abort(404)
            if request.method == "POST":
                value = request.get_json(silent=True)
                if not isinstance(value,dict):
                    abort(400)
                action = value.get("action")
                if action=="edit" and kind=="journal" and post["source"]=="manual":
                    if type(value.get("revision")) is not int or value["revision"]!=post["revision"]:
                        abort(409)
                    title,body,day,mood,tags=life_fields(value,dict(title=150,body=24000,day=10,mood=40,tags=180))
                    try:
                        if not title or not body or date.fromisoformat(day).isoformat()!=day:
                            abort(400)
                    except ValueError:
                        abort(400)
                    db.execute("""INSERT INTO journal_versions SELECT id,?,title,body,day,mood,tags,?
                        FROM life_posts WHERE id=?""",(post["revision"],int(clock()),identifier))
                    db.execute("UPDATE life_posts SET title=?,body=?,day=?,mood=?,tags=? WHERE id=?",(title,body,day,mood,tags,identifier))
                    return jsonify(id=identifier)
                if action in ("favorite","heart") and type(value.get("enabled")) is bool:
                    statement = {"favorite":"UPDATE life_feedback SET favorite=? WHERE post=?",
                                 "heart":"UPDATE life_feedback SET heart=? WHERE post=?"}[action]
                    db.execute("INSERT OR IGNORE INTO life_feedback(post) VALUES (?)",(identifier,))
                    db.execute(statement,(value["enabled"],identifier))
                elif action == "reply":
                    reply_id,body = life_fields(value,dict(requestId=36,body=3000))
                    try:
                        if str(UUID(reply_id)) != reply_id or not body:
                            abort(400)
                    except ValueError:
                        abort(400)
                    db.execute("BEGIN IMMEDIATE")
                    old = db.execute("SELECT post,body FROM life_replies WHERE id=?",(reply_id,)).fetchone()
                    if old and tuple(old)!=(identifier,body):
                        abort(409)
                    db.execute("INSERT OR IGNORE INTO life_replies VALUES (?,?,?,?)",(reply_id,identifier,body,int(clock())))
                else:
                    abort(400)
            status = db.execute("SELECT favorite,heart FROM life_feedback WHERE post=?",(identifier,)).fetchone()
            replies = db.execute("SELECT body,created FROM life_replies WHERE post=? ORDER BY created,id",(identifier,)).fetchall()
            return jsonify(post=dict(post),feedback=dict(status) if status else dict(favorite=0,heart=0),
                           replies=[dict(row) for row in replies])

    @app.route("/api/reading", methods=["GET", "POST"])
    def reading_shelf():
        with connect(path) as db:
            if request.method == "POST":
                request.max_content_length = 8 * 1024 * 1024 + 4096
                upload = request.files.get("book")
                name = upload.filename if upload else ""
                if not re.fullmatch(r"[^/\\:\x00-\x1f]{1,180}\.txt", name or "", re.I):
                    return jsonify(error="请选择 TXT 小说。"), 400
                raw = upload.stream.read(8 * 1024 * 1024 + 1)
                if len(raw) > 8 * 1024 * 1024:
                    return jsonify(error="TXT 文件上限为 8 MB。"), 413
                encodings = ("utf-16",) if raw.startswith((b"\xff\xfe", b"\xfe\xff")) else ("utf-8-sig", "gb18030", "big5")
                for encoding in encodings:
                    try:
                        story = raw.decode(encoding).replace("\r\n", "\n").replace("\r", "\n").strip()
                        break
                    except UnicodeError:
                        continue
                else:
                    return jsonify(error="无法识别编码，请另存为 UTF-8。"), 400
                if not story or re.search(r"[\x00-\x08\x0e-\x1f]", story):
                    return jsonify(error="文件为空或包含非文本数据。"), 400
                title = re.search(r"(?m)^\s*(?:书名[:：]\s*(.{1,100})|《([^》\n]{1,100})》)\s*$", story[:1000])
                book = secrets.token_hex(16)
                chunks = re.split(r"(?m)(?=^[ \t]*第[零〇一二三四五六七八九十百千万两0-9]+[章节回卷][^\n]{0,80}$)", story)
                pages = []
                for chunk in filter(str.strip, chunks):
                    heading = chunk.split("\n", 1)[0].strip()
                    if not re.match(r"第.{1,12}[章节回卷]", heading):
                        heading = "正文"
                    for offset in range(0, len(chunk), 6000):
                        pages.append((book, len(pages), heading + ("（续）" if offset else ""), chunk[offset:offset+6000]))
                db.execute("INSERT INTO reading_books(id,title) VALUES (?,?)", (book, next(filter(None,title.groups())).strip() if title else name[:-4].strip() or "未命名"))
                db.executemany("INSERT INTO reading_pages VALUES (?,?,?,?)", pages)
                return jsonify(id=book), 201
            if request.args.get("recent") == "1":
                recent = db.execute("""SELECT b.id,b.title,b.page,b.position,p.heading,
                    (SELECT count(*) FROM reading_pages WHERE book=b.id) AS total
                    FROM reading_recent r JOIN reading_books b ON b.id=r.book
                    JOIN reading_pages p ON p.book=b.id AND p.number=b.page WHERE r.slot=1""").fetchone()
                return jsonify(current=dict(recent) if recent else None)
            return jsonify([dict(row) for row in db.execute("""SELECT b.id,b.title,b.cover,b.page,b.position,p.heading,
                (SELECT COUNT(*) FROM reading_pages WHERE book=b.id) total,
                EXISTS(SELECT 1 FROM reading_recent WHERE book=b.id AND slot=1) recent
                FROM reading_books b JOIN reading_pages p ON p.book=b.id AND p.number=b.page ORDER BY b.rowid DESC""")])

    @app.route("/api/reading/<book>", methods=["GET", "POST"])
    def reading_book(book):
        with connect(path) as db:
            if request.method == "POST":
                db.execute("BEGIN IMMEDIATE")
            current = db.execute("SELECT * FROM reading_books WHERE id=?", (book,)).fetchone()
            if not current:
                abort(404)
            if request.method == "POST":
                value = request.get_json(silent=True)
                if not isinstance(value, dict):
                    abort(400)
                action = value.get("action")
                if action == "delete":
                    for statement in ("DELETE FROM grant89 WHERE book=?","DELETE FROM peer89 WHERE book=?", "DELETE FROM reading_recent WHERE book=?", "DELETE FROM reading_annotations WHERE book=?", "DELETE FROM reading_discussions WHERE book=?", "DELETE FROM reading_marks WHERE book=?", "DELETE FROM reading_pages WHERE book=?", "DELETE FROM reading_books WHERE id=?"):
                        db.execute(statement, (book,))
                elif action == "edit":
                    title, cover = value.get("title"), value.get("cover", "")
                    if not isinstance(title,str) or not 1 <= len(title.strip()) <= 180 or not isinstance(cover,str) or (cover and not re.fullmatch(r"data:image/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]{1,95000}",cover)):
                        abort(400)
                    db.execute("UPDATE reading_books SET title=?,cover=? WHERE id=?", (title.strip(),cover,book))
                elif action in ("remove-mark","remove-annotation"):
                    identifier = value.get("id")
                    if type(identifier) is not int or not 1 <= identifier < 2**63:
                        abort(400)
                    statement = {"remove-mark":"DELETE FROM reading_marks WHERE book=? AND id=?",
                                 "remove-annotation":"DELETE FROM reading_annotations WHERE book=? AND id=? AND author='self'"}[action]
                    if not db.execute(statement,(book,identifier)).rowcount:abort(404)
                elif action in ("progress","mark"):
                    page, position = value.get("page"), value.get("position")
                    if type(page) is not int or type(position) is not int or not 0 <= page <= 100000 or not 0 <= position <= 10000:
                        abort(400)
                    if not db.execute("SELECT 1 FROM reading_pages WHERE book=? AND number=?", (book,page)).fetchone():
                        abort(400)
                    if action == "progress":
                        theme, font, spacing = (value.get(key) for key in ("theme","font","spacing"))
                        if theme not in ("warm","blue","night") or type(font) is not int or not 14 <= font <= 30 or type(spacing) is not int or not 14 <= spacing <= 24:
                            abort(400)
                        db.execute("INSERT OR REPLACE INTO reading_recent(slot,book) VALUES (1,?)",(book,))
                        db.execute("UPDATE reading_books SET page=?,position=?,theme=?,font=?,spacing=? WHERE id=?", (page,position,theme,font,spacing,book))
                    else:
                        quote, note = value.get("quote",""), value.get("note","")
                        if not isinstance(quote,str) or not isinstance(note,str) or len(quote)>1200 or len(note)>1200:
                            abort(400)
                        db.execute("INSERT INTO reading_marks(book,page,position,quote,note,created) VALUES (?,?,?,?,?,?)", (book,page,position,quote,note,int(clock())))
                else:
                    abort(400)
                return jsonify(ok=True)
            number = request.args.get("page", current["page"], type=int)
            page = db.execute("SELECT * FROM reading_pages WHERE book=? AND number=?", (book,number)).fetchone()
            if not page:
                abort(404)
            return jsonify(book=dict(current), page=dict(page),
                           contents=[dict(row) for row in db.execute("SELECT number,heading FROM reading_pages WHERE book=? ORDER BY number",(book,))],
                           annotations=[dict(row) for row in db.execute("SELECT * FROM reading_annotations WHERE book=? AND page=? ORDER BY id",(book,number))],
                           marks=[dict(row) for row in db.execute("SELECT * FROM reading_marks WHERE book=? ORDER BY id DESC",(book,))])

    def reading_upstream(operation, payload=None):
        key_location = os.environ.get("ASSISTANT_INTERNAL_KEY_FILE")
        if not key_location:
            abort(503)
        key = Path(key_location).read_text(encoding="utf-8").strip()
        transport = http.client.HTTPConnection("127.0.0.1", int(os.environ.get("ASSISTANT_CHAT_PORT","3212")), timeout=190)
        try:
            transport.request("GET" if payload is None else "POST", "/reading/" + operation,
                              None if payload is None else json.dumps(payload,ensure_ascii=False).encode(),
                              {"Authorization":"Bearer " + key, "X-assistant-Principal":"home-owner", "Content-Type":"application/json"})
            return transport, transport.getresponse()
        except (OSError,http.client.HTTPException):
            transport.close()
            abort(502)

    def reading_selection(db, book, value):
        if not isinstance(value,dict):
            abort(400)
        number, start, quote = (value.get(key) for key in ("page","start","quote"))
        if type(number) is not int or type(start) is not int or not 0 <= number <= 100000 or not 0 <= start <= 6000 or not isinstance(quote,str) or not quote.strip() or len(quote)>1200:
            abort(400)
        row = db.execute("""SELECT p.body,b.page FROM reading_pages p JOIN reading_books b ON p.book=b.id
                          WHERE p.book=? AND p.number=?""",(book,number)).fetchone()
        if not row or number > row["page"] or row["body"][start:start+len(quote)] != quote:
            abort(409)
        return number,start,quote

    @app.get("/api/reading-models")
    def reading_models():
        if app.config.get('SIM89'):return jsonify(models=[dict(id='fixture',label='模拟共读')],current='fixture')
        connection, upstream = reading_upstream("models")
        try:
            return Response(upstream.read(),status=upstream.status,mimetype="application/json")
        finally:
            connection.close()

    @app.route("/api/reading/<book>/discussion",methods=["GET","POST"])
    def reading_discussion(book):
        with connect(path) as db:
            if not db.execute("SELECT 1 FROM reading_books WHERE id=?",(book,)).fetchone():
                abort(404)
            if request.method == "GET":
                rows = db.execute("SELECT * FROM reading_discussions WHERE book=? ORDER BY id DESC LIMIT 40",(book,)).fetchall()
                return jsonify([dict(row) for row in reversed(rows)])
            value = request.get_json(silent=True)
            page_number,start,quote = reading_selection(db,book,value)
            model,question = value.get("model"),value.get("question")
            if not isinstance(model,str) or not 1 <= len(model) <= 120 or not isinstance(question,str) or not 1 <= len(question.strip()) <= 1200:
                abort(400)
            import read89
            meta=read89.one(db,'select b.title,p.heading from reading_pages p join reading_books b on p.book=b.id where p.book=? and p.number=?',book,page_number)
            previous=None
            if 'annotationId' in value:
                aid=value['annotationId']
                if type(aid)!=int or not 0<aid<2**63:abort(400)
                previous=db.execute("SELECT note FROM reading_annotations WHERE id=? AND book=? AND page=? AND start_offset=? AND quote=? AND author='peer' AND note<>''",(aid,book,page_number,start,quote)).fetchone()
                if not previous:abort(409)
            if app.config.get('SIM89'):
                if model!='fixture':abort(400)
                db.execute('BEGIN IMMEDIATE')
                reading_selection(db,book,value)
                return read89.mock_discussion(db,book,page_number,start,quote,question,clock())
            rows = db.execute("""SELECT question,answer FROM reading_discussions
                WHERE book=? AND page=? AND start_offset=? AND quote=?
                ORDER BY id DESC LIMIT 4""",(book,page_number,start,quote)).fetchall()
        history = [dict(role=role,content=row[field][:1000]) for row in reversed(rows)
                   for role,field in (("user","question"),("assistant","answer"))]
        if previous:
            history=[dict(role="assistant",content="此前对本句的批注（仅供参考）："+previous["note"][:540])]+history[-6:]
        connection, upstream = reading_upstream("discuss",dict(model=model,passage=quote,title=meta['title'],heading=meta['heading'],question=question,history=history))
        if upstream.status != 200:
            try:
                return Response(upstream.read(),status=upstream.status,mimetype="application/json")
            finally:
                connection.close()
        def stream():
            answer = []
            size = 0
            try:
                for line in upstream:
                    if not line.startswith(b"data: "):
                        continue
                    event = json.loads(line[6:])
                    if event["type"] == "delta" and isinstance(event.get("text"),str):
                        size += len(event["text"])
                        if size > 24000:
                            raise ValueError("Reply too large")
                        answer.append(event["text"])
                    if event["type"] == "done":
                        if not "".join(answer).strip():
                            raise ValueError("Empty reply")
                        with connect(path) as db:
                            db.execute("BEGIN IMMEDIATE")
                            if not db.execute("SELECT 1 FROM reading_books WHERE id=?",(book,)).fetchone():
                                raise ValueError("Book deleted")
                            event["id"] = db.execute("""INSERT INTO reading_discussions
                                (book,page,start_offset,quote,question,answer,created) VALUES (?,?,?,?,?,?,?)""",
                                (book,page_number,start,quote,question,"".join(answer),int(clock()))).lastrowid
                    yield "data: " + json.dumps(event,ensure_ascii=False) + "\n\n"
                    if event["type"] in ("done","error"):
                        return
                raise ValueError("Stream ended")
            except (ValueError, OSError, http.client.HTTPException, sqlite3.Error):
                yield 'data: {"type":"error","error":"共读回复未完整保存。"}\n\n'
            finally:
                connection.close()
        return Response(stream(), mimetype="text/event-stream",headers={"X-Accel-Buffering":"no"})

    @app.post("/api/reading/<book>/annotation")
    def reading_annotation(book):
        value = request.get_json(silent=True)
        if not isinstance(value,dict):
            abort(400)
        with connect(path) as db:
            db.execute("BEGIN IMMEDIATE")
            discussion = value.get("discussion")
            if type(discussion) is int:
                row = db.execute("SELECT * FROM reading_discussions WHERE book=? AND id=?",(book,discussion)).fetchone()
                if not row:
                    abort(404)
                db.execute("""INSERT OR IGNORE INTO reading_annotations
                    (book,page,start_offset,quote,note,author,created,discussion) VALUES (?,?,?,?,?,'peer',?,?)""",
                    (book,row["page"],row["start_offset"],row["quote"],row["answer"],int(clock()),discussion))
            else:
                number,start,quote = reading_selection(db,book,value)
                note = value.get("note","")
                if not isinstance(note,str) or len(note)>1200:
                    abort(400)
                db.execute("""INSERT INTO reading_annotations
                    (book,page,start_offset,quote,note,author,created) VALUES (?,?,?,?,?,'self',?)""",
                    (book,number,start,quote,note,int(clock())))
        return jsonify(ok=True)

    @app.post("/api/logout")
    def logout():
        with connect(path) as db:
            db.execute("DELETE FROM sessions WHERE token=?", (g.token,))
        response = jsonify(ok=True)
        response.delete_cookie(COOKIE, secure=secure, httponly=True, samesite="Strict")
        app.logger.info("logout")
        return response

    @app.route("/api/chat-avatars/<role>", methods=["GET", "POST"])
    def chat_avatar(role):
        if role not in ("self", "peer"):
            abort(404)
        directory = path.parent / "private-avatars"
        avatar = directory / (role + ".png")
        if request.method == "GET":
            return send_from_directory(directory, avatar.name, mimetype="image/png")

        payload = request.get_json(silent=True)
        if not isinstance(payload, dict) or "image" not in payload:
            return jsonify(error="缺少头像数据。"), 400
        encoded = payload["image"]
        try:
            if encoded is None:
                avatar.unlink(missing_ok=True)
                return jsonify(saved=True)
            if not isinstance(encoded, str) or len(encoded) > 100_000:
                return jsonify(error="头像文件太大，请重新裁剪。"), 413
            image = base64.b64decode(encoded, validate=True)
            if (len(image) < 45 or image[:16] != b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR"
                    or struct.unpack(">II", image[16:24]) != (128, 128)
                    or image[-12:] != b"\x00\x00\x00\x00IEND\xaeB\x60\x82"):
                return jsonify(error="头像裁剪结果不是有效的 128 像素 PNG。"), 400
            directory.mkdir(mode=0o700, exist_ok=True)
            stream = tempfile.NamedTemporaryFile(dir=directory, delete=False)
            staged = Path(stream.name)
            try:
                with stream:
                    stream.write(image)
                    stream.flush()
                    os.fsync(stream.fileno())
                os.replace(staged, avatar)
            finally:
                staged.unlink(missing_ok=True)
            return jsonify(saved=True)
        except binascii.Error:
            return jsonify(error="头像编码无法读取，请重新选择图片。"), 400
        except OSError:
            return jsonify(error="服务器无法保存头像，请稍后再试。"), 503

    @app.get("/api/home")
    def home_data():
        with connect(path) as db:
            rows = db.execute("SELECT id,kind,name,day FROM records ORDER BY id").fetchall()
            greeting = db.execute("SELECT greeting FROM settings WHERE id=1").fetchone()[0]
        return jsonify(csrf=g.session["csrf"], greeting=greeting,
                       **{kind: [dict(row) for row in rows if row["kind"] == kind] for kind in SEEDS})

    @app.route("/api/fridge-note", methods=["GET", "POST"])
    def fridge_note():
        with connect(path) as db:
            if request.method == "POST":
                payload = request.get_json(silent=True)
                if not isinstance(payload, dict):
                    return jsonify(error="留言格式有误。"), 400
                body, author, revision = (payload.get(key) for key in ("body", "author", "revision"))
                if (not isinstance(body, str) or not 1 <= len(body.strip()) <= 240
                        or author not in ("助手", "用户") or type(revision) is not int
                        or not 0 <= revision < 2**63 - 1):
                    return jsonify(error="请填写 1 至 240 字的留言并选择署名。"), 400
                db.execute("BEGIN IMMEDIATE")
                current = db.execute("SELECT revision FROM home_fridge_note WHERE id=1").fetchone()
                if revision != (current["revision"] if current else 0):
                    return jsonify(error="纸条刚在另一台设备更新。请复制草稿，取消编辑后重新打开。"), 409
                if current:
                    db.execute("INSERT INTO fridge_archive SELECT revision,body,author,? FROM home_fridge_note WHERE id=1",(int(clock()),))
                db.execute("""INSERT INTO home_fridge_note VALUES (1,?,?,?)
                           ON CONFLICT(id) DO UPDATE SET body=excluded.body,
                           author=excluded.author, revision=excluded.revision""",
                           (body.strip(), author, revision + 1))
            note = db.execute("SELECT body,author,revision FROM home_fridge_note WHERE id=1").fetchone()
            archive=[dict(r) for r in db.execute("SELECT * FROM fridge_archive ORDER BY revision DESC")]
        response = jsonify(**(dict(note) if note else dict(body="今天也要开开心心的。", author="助手", revision=0)),archive=archive)
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.route("/api/affection", methods=["GET", "POST"])
    def affection():
        now = datetime.fromtimestamp(clock(), app_zone)
        day = now.date().isoformat()
        tomorrow = datetime.combine(now.date() + timedelta(days=1), midnight_time.min, app_zone)
        with connect(path) as db:
            if request.method == "POST":
                body = request.get_json()
                kind = body.get("kind") if isinstance(body, dict) else None
                click_id = body.get("id") if isinstance(body, dict) else None
                if kind not in ("kiss", "hug") or not isinstance(click_id, str) or len(click_id) != 36:
                    abort(400)
                try:
                    if str(UUID(click_id)) != click_id:
                        abort(400)
                except ValueError:
                    abort(400)
                inserted = db.execute(
                    "INSERT INTO home_affection_clicks VALUES (?,?) ON CONFLICT(id) DO NOTHING",
                    (click_id, kind),
                ).rowcount
                if inserted:
                    stamp = int(now.timestamp())
                    db.execute(
                        """INSERT INTO home_affection_daily VALUES (?,?,?,?,?)
                        ON CONFLICT(day) DO UPDATE SET
                            kisses=kisses+excluded.kisses, hugs=hugs+excluded.hugs,
                            updated_at=max(updated_at, excluded.updated_at)""",
                        (day, int(kind == "kiss"), int(kind == "hug"), stamp, stamp),
                    )
                elif db.execute("SELECT kind FROM home_affection_clicks WHERE id=?", (click_id,)).fetchone()[0] != kind:
                    abort(409)
            row = db.execute("SELECT kisses,hugs FROM home_affection_daily WHERE day=?", (day,)).fetchone()
        kisses, hugs = row if row else (0, 0)
        return jsonify(day=day, kisses=kisses, hugs=hugs, total=kisses + hugs,
                       roll_in_ms=int((tomorrow.timestamp() - now.timestamp()) * 1000),
                       csrf=g.session["csrf"])

    @app.post("/api/records/<kind>")
    def records(kind):
        if kind not in SEEDS:
            abort(404)
        body = request.get_json()
        if not isinstance(body, dict):
            abort(400)
        identifier = body.get("id")
        if identifier is not None and (type(identifier) is not int or not 1 <= identifier <= 2**63 - 1):
            abort(400)
        with connect(path) as db:
            if body.get("delete") is True and identifier is not None:
                changed = db.execute("DELETE FROM records WHERE kind=? AND id=?", (kind, identifier)).rowcount
            else:
                name, day = record(body)
                if identifier is None:
                    changed = db.execute("INSERT INTO records(kind,name,day) VALUES (?,?,?)", (kind, name, day)).rowcount
                else:
                    changed = db.execute("UPDATE records SET name=?,day=? WHERE kind=? AND id=?",
                                         (name, day, kind, identifier)).rowcount
            if not changed:
                abort(404)
        return jsonify(ok=True)

    @app.post("/api/settings")
    def settings():
        body = request.get_json()
        greeting = body.get("greeting") if isinstance(body, dict) else None
        if not isinstance(greeting, str) or len(greeting) > 150:
            abort(400)
        with connect(path) as db:
            db.execute("UPDATE settings SET greeting=? WHERE id=1", (greeting.strip(),))
        return jsonify(ok=True)

    @app.post("/api/import")
    def import_local():
        body = request.get_json()
        if not isinstance(body, dict):
            abort(400)
        pending = []
        for kind in SEEDS:
            items = body.get(kind)
            if not isinstance(items, list) or len(items) > 200:
                abort(400)
            pending.extend((kind, *record(item)) for item in items)
        with connect(path) as db:
            db.execute("BEGIN IMMEDIATE")
            db.executemany(
                "INSERT INTO records(kind,name,day) SELECT ?,?,? WHERE NOT EXISTS "
                "(SELECT 1 FROM records WHERE kind=? AND name=? AND day=?)",
                [row + row for row in pending],
            )
        return jsonify(ok=True)

    import cards
    cards.mount(app,path,PUBLIC)
    import memo
    import life86
    life86.mount(app,path)
    import read89
    app.config.update(SIM89=True,DUET892=False)
    read89.mount(app,path,clock,connect,reading_selection,reading_upstream)
    memo.mount(app,path,PUBLIC)
    import stickers
    stickers.mount(app,path)
    return app


def copy_database(source, target):
    source, target = Path(source).resolve(), Path(target).resolve()
    if source == target or target.is_relative_to(PUBLIC) or not source.is_file():
        raise ValueError("Invalid source or destination.")
    target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with connect(source) as original:
        if original.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise ValueError("Database integrity check failed.")
        original.execute("SELECT id,hash FROM account LIMIT 1")
        target.touch(mode=0o600, exist_ok=False)
        try:
            with connect(target) as copy:
                original.backup(copy)
                copy.execute("DELETE FROM sessions")
                copy.execute("DELETE FROM attempts")
                if copy.execute("SELECT 1 FROM sqlite_master WHERE name='phone_device' AND type='table'").fetchone():
                    copy.execute("DELETE FROM phone_device")
        except Exception:
            target.unlink(missing_ok=True)
            raise


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["init", "serve", "backup", "restore"])
    parser.add_argument("file", nargs="?")
    args = parser.parse_args()
    path = db_path()
    if args.action == "init":
        setup(path)
        password = getpass.getpass("New home password (at least 12 characters): ")
        if not 12 <= len(password) <= 256 or password != getpass.getpass("Repeat password: "):
            parser.error("Password length or confirmation is invalid.")
        with connect(path) as db:
            db.execute("INSERT INTO account VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET hash=excluded.hash",
                       (HASHER.hash(password),))
            db.execute("DELETE FROM sessions")
            db.execute("DELETE FROM attempts")
        print("Password saved. Previous sessions revoked.")
    elif args.action == "serve":
        create_app().run(host="127.0.0.1", port=8766, debug=False)
    elif not args.file:
        parser.error("Specify a backup file.")
    elif args.action == "backup":
        copy_database(path, args.file)
    else:
        copy_database(args.file, path)


if __name__ == "__main__":
    main()
