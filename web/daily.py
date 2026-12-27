"""Phone usage ingest and private dashboard. No cloud or health integration."""
import json
import re
import secrets
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from flask import abort, g, jsonify, request, send_from_directory

ZONE = ZoneInfo("Asia/Shanghai")
DAY_MS = 86_400_000
CLOCK_SKEW_MS = 60_000
RETENTION = 30
SCHEMA = """
CREATE TABLE IF NOT EXISTS phone_device (
    id INTEGER PRIMARY KEY CHECK(id=1), token_hash TEXT NOT NULL,
    synced INTEGER, minute INTEGER DEFAULT 0, hits INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS phone_usage (
    day TEXT PRIMARY KEY, digest TEXT NOT NULL, payload TEXT NOT NULL
);
"""
PACKAGE = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.]{0,179}\Z")


def usage_payload(value, today, latest_ms):
    if not isinstance(value, dict):
        abort(400)
    version = value.get("version")
    fields = {"version", "day", "apps", "screen", "unlocks", "observed"}
    if type(version) is not int or version not in (1, 2):
        abort(400)
    if set(value) != (fields | {"coverageStart", "labels"} if version == 2 else fields):
        abort(400)
    try:
        day = date.fromisoformat(value["day"])
    except (TypeError, ValueError):
        abort(400)
    if day.isoformat() != value["day"] or not today - timedelta(days=RETENTION - 1) <= day <= today:
        abort(400)
    observed = value["observed"]
    ceiling = min(DAY_MS, latest_ms + CLOCK_SKEW_MS) if day == today else DAY_MS
    if type(observed) is not int or not 0 <= observed <= ceiling:
        abort(400)
    start_of_coverage = value.get("coverageStart", 0)
    if type(start_of_coverage) is not int or not 0 <= start_of_coverage <= observed:
        abort(400)
    for key, length in (("apps", 3), ("screen", 2)):
        rows = value[key]
        if rows is None and key == "screen":
            continue
        if not isinstance(rows, list) or len(rows) > 1500:
            abort(400)
        previous_end = start_of_coverage
        for item in rows:
            if not isinstance(item, list) or len(item) != length:
                abort(400)
            start, end = item[:2]
            if type(start) is not int or type(end) is not int or not previous_end <= start < end <= observed:
                abort(400)
            if key == "apps" and (not isinstance(item[2], str) or not PACKAGE.fullmatch(item[2])):
                abort(400)
            previous_end = end
    unlocks = value["unlocks"]
    if unlocks is not None and (not isinstance(unlocks, list) or len(unlocks) > 1500
            or any(type(x) is not int or not start_of_coverage <= x <= observed for x in unlocks)
            or unlocks != sorted(set(unlocks))):
        abort(400)
    if version == 2:
        labels = value["labels"]
        if not isinstance(labels, dict) or len(labels) > 300:
            abort(400)
        packages = {row[2] for row in value["apps"]}
        if any(package not in packages or not isinstance(label, str) or not 1 <= len(label) <= 100
               or re.search(r"[\x00-\x1f\x7f-\x9f]", label) for package, label in labels.items()):
            abort(400)
    return value


def register_daily(app, path, public, connect, digest, clock):
    def now():
        return datetime.fromtimestamp(clock(), ZONE)

    def purge(db, today):
        db.execute("DELETE FROM phone_usage WHERE day < ?", ((today - timedelta(days=RETENTION - 1)).isoformat(),))

    with connect(path) as db:
        db.executescript(SCHEMA)
        purge(db, now().date())

    @app.get("/daily")
    def daily_room():
        return send_from_directory(public / "daily", "index.html")

    @app.get("/daily/<name>")
    def daily_asset(name):
        if name not in {"daily.css", "daily.js"}:
            abort(404)
        return send_from_directory(public / "daily", name)

    @app.get("/api/daily")
    def daily_data():
        current = now()
        today = current.date()
        yesterday = today - timedelta(days=1)
        with connect(path) as db:
            purge(db, today)
            device = db.execute("SELECT synced FROM phone_device WHERE id=1").fetchone()
            rows = db.execute("SELECT day,payload FROM phone_usage WHERE day IN (?,?)",
                              (today.isoformat(), yesterday.isoformat())).fetchall()
        data = {row["day"]: json.loads(row["payload"]) for row in rows}
        return jsonify(today=data.get(today.isoformat()), previous=data.get(yesterday.isoformat()),
                       paired=device is not None, synced=device["synced"] if device else None,
                       date=today.isoformat(), previousDate=yesterday.isoformat())

    @app.post("/api/daily/device")
    def daily_device():
        payload = request.get_json(silent=True)
        action = payload.get("action") if isinstance(payload, dict) else None
        if not isinstance(action, str) or action not in {"pair", "revoke", "erase"}:
            abort(400)
        with connect(path) as db:
            db.execute("BEGIN IMMEDIATE")
            if action == "pair":
                key = secrets.token_urlsafe(32)
                db.execute("DELETE FROM phone_device")
                db.execute("INSERT INTO phone_device(id,token_hash) VALUES(1,?)", (digest(key),))
                return jsonify(key=key)
            db.execute("DELETE FROM phone_device")
            if action == "erase":
                db.execute("DELETE FROM phone_usage")
        return jsonify(ok=True)

    @app.post("/api/device/v1/usage")
    def phone_ingest():
        # Device endpoint is exempt from browser cookies only. It uses its own bearer credential.
        bearer = request.headers.get("Authorization", "")
        if not re.fullmatch(r"Bearer [A-Za-z0-9_-]{43}", bearer):
            abort(401)
        stamp = int(clock())
        current = now()
        minute = stamp // 60
        key_hash = digest(bearer[7:])
        with connect(path) as db:
            updated = db.execute(
                "UPDATE phone_device SET hits=CASE WHEN minute=? THEN hits+1 ELSE 1 END, minute=? "
                "WHERE token_hash=? AND (minute<>? OR hits<20)", (minute, minute, key_hash, minute)).rowcount
            if not updated:
                known = db.execute("SELECT 1 FROM phone_device WHERE token_hash=?", (key_hash,)).fetchone()
                abort(429 if known else 401)
        elapsed = ((current.hour * 60 + current.minute) * 60 + current.second) * 1000 + current.microsecond // 1000
        usage = usage_payload(request.get_json(silent=True), current.date(), elapsed)
        payload = json.dumps(usage, sort_keys=True, separators=(",", ":"))
        fingerprint = digest(payload)
        with connect(path) as db:
            db.execute("BEGIN IMMEDIATE")
            if not db.execute("SELECT 1 FROM phone_device WHERE token_hash=?", (key_hash,)).fetchone():
                abort(401)
            purge(db, current.date())
            old = db.execute("SELECT digest,payload FROM phone_usage WHERE day=?", (usage["day"],)).fetchone()
            if old and old["digest"] == fingerprint:
                return jsonify(duplicate=True)
            if old and json.loads(old["payload"])["observed"] >= usage["observed"]:
                abort(409)
            db.execute("INSERT INTO phone_usage VALUES(?,?,?) ON CONFLICT(day) DO UPDATE SET "
                       "digest=excluded.digest,payload=excluded.payload", (usage["day"], fingerprint, payload))
            db.execute("UPDATE phone_device SET synced=? WHERE id=1", (stamp,))
        return jsonify(duplicate=False)
