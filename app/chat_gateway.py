"""Same-origin gateway to the local chat service."""
import http.client
import json
import os
from pathlib import Path
import re
from urllib.parse import urlencode

from flask import Response, abort, jsonify, request


def register_chat(app):
    key_file = os.environ.get("GUYAN_INTERNAL_KEY_FILE")
    key = Path(key_file).read_text(encoding="utf-8").strip() if key_file else os.environ.get("GUYAN_INTERNAL_KEY", "")
    port = int(os.environ.get("GUYAN_CHAT_PORT", "3212"))
    mode = os.environ.get("GUYAN_CHAT_ENV")
    enabled = mode in ("development", "production") and len(key) >= 32 and (mode != "production" or bool(key_file))

    @app.route("/api/chat/<path:route>", methods=["GET", "POST"])
    def chat_gateway(route):
        pattern = r"connections|memo-auth/(?:begin|complete|disconnect)|search|conversations(?:/[0-9a-f-]{36}(?:/(?:messages|stop|status|select-branch|locate))?)?"
        if not re.fullmatch(pattern, route):
            abort(404)
        write_only = route.startswith("memo-auth/") or route == "search" or route.endswith(("/stop", "/select-branch"))
        valid = route == "conversations" or route.endswith("/messages") or request.method == ("POST" if write_only else "GET")
        if not valid:
            abort(405)
        if not enabled:
            return jsonify(error="本地聊天服务尚未配置"), 503
        path = "/" + route
        if request.method == "GET" and route.startswith("conversations/"):
            allowed_query = ("requestId",) if route.endswith("/status") else ("branchId","limit","before","messageId")
            query = {k:request.args[k] for k in allowed_query if k in request.args}
            if query:
                path += "?" + urlencode(query)
        data = None
        if request.method == "POST":
            body = request.get_json()
            if not isinstance(body, dict):
                abort(400)
            allowed = ("text", "requestId", "branchId", "tailId", "quoteId",
                       "action", "targetId", "expectedBranchId", "query", "state", "decision")
            data = json.dumps({k: body[k] for k in allowed if k in body}).encode()
        upstream = http.client.HTTPConnection("127.0.0.1", port, timeout=60)
        try:
            upstream.request(request.method, path, body=data, headers={
                "Authorization": "Bearer " + key,
                "X-Guyan-Principal": "home-owner",
                "Content-Type": "application/json",
            })
            result = upstream.getresponse()
        except (OSError, http.client.HTTPException):
            upstream.close()
            return jsonify(error="本地聊天服务连接失败，请重连"), 502
        content_type = result.getheader("Content-Type", "application/json")
        if not content_type.startswith("text/event-stream"):
            try:
                reply = Response(result.read(), status=result.status, content_type=content_type)
                if result.getheader("Retry-After"):
                    reply.headers["Retry-After"] = result.getheader("Retry-After")
                return reply
            except (OSError, http.client.HTTPException):
                return jsonify(error="本地聊天服务响应中断"), 502
            finally:
                upstream.close()

        def stream():
            try:
                while chunk := result.read1(8192):
                    yield chunk
            finally:
                upstream.close()

        response = Response(stream(), status=result.status, content_type=content_type,
                            headers={"X-Accel-Buffering": "no"})
        response.call_on_close(upstream.close)
        return response
