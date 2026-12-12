"""Private home WSGI application and local maintenance commands."""
import argparse
import getpass
import hashlib
import hmac
import logging
import os
import secrets
import sqlite3
import time
from contextlib import closing, contextmanager
from datetime import date, datetime, time as midnight_time, timedelta
from pathlib import Path
from urllib.parse import urlsplit
from uuid import UUID
from zoneinfo import ZoneInfo

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from flask import Flask, abort, g, jsonify, redirect, render_template, request, send_from_directory
from chat_gateway import register_chat
from daily import ZONE, register_daily

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "dist"
COOKIE = "yanfi_session"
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
CREATE TABLE IF NOT EXISTS home_migrations (name TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS home_affection_daily (
    day TEXT PRIMARY KEY, kisses INTEGER NOT NULL, hugs INTEGER NOT NULL,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS home_affection_clicks (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('kiss', 'hug')));
"""


def db_path():
    path = Path(os.environ.get("YANFI_DB", ROOT / "private-data" / "home.sqlite3")).resolve()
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
    origin = origin or os.environ.get("YANFI_ORIGIN", "http://127.0.0.1:8766")
    secure = origin.startswith("https://")
    url = urlsplit(origin)
    if (url.scheme not in {"http", "https"} or not url.hostname or url.username
            or url.password or url.path or url.query or url.fragment
            or (not secure and url.hostname != "127.0.0.1")):
        raise ValueError("Use an HTTPS origin or a loopback HTTP origin.")
    setup(path)
    app_zone = ZoneInfo(os.environ.get("YANFI_TIMEZONE", ZONE.key))
    app = Flask(__name__, static_folder=None)
    app.config.update(MAX_CONTENT_LENGTH=128 * 1024)
    app.config["TRUSTED_HOSTS"] = [url.hostname]
    app.logger.setLevel(logging.INFO)
    register_chat(app)
    register_daily(app, path, PUBLIC, connect, digest, clock)

    @app.after_request
    def headers(response):
        response.headers.update({
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "same-origin",
            "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
        })
        return response

    @app.before_request
    def authorize():
        if request.endpoint == "phone_ingest":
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
        if request.endpoint in {"login", "door_css"}:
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

    @app.get("/")
    def home():
        return send_from_directory(PUBLIC, "index.html")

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
        if name not in {"home.js", "style.css", "window.png", "shell.js", "shell.css", "affection.js",
                        "chat.js", "chat.css", "chat-local.js", "chat-api.js"}:
            abort(404)
        return send_from_directory(PUBLIC, name)

    @app.post("/api/logout")
    def logout():
        with connect(path) as db:
            db.execute("DELETE FROM sessions WHERE token=?", (g.token,))
        response = jsonify(ok=True)
        response.delete_cookie(COOKIE, secure=secure, httponly=True, samesite="Strict")
        app.logger.info("logout")
        return response

    @app.get("/api/home")
    def home_data():
        with connect(path) as db:
            rows = db.execute("SELECT id,kind,name,day FROM records ORDER BY id").fetchall()
            greeting = db.execute("SELECT greeting FROM settings WHERE id=1").fetchone()[0]
        return jsonify(csrf=g.session["csrf"], greeting=greeting,
                       **{kind: [dict(row) for row in rows if row["kind"] == kind] for kind in SEEDS})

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
