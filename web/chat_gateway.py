"""Same-origin gateway to the local chat service."""
import base64
import http.client
import io
import json
import os
from pathlib import Path
import re
import struct
import threading
import zlib
from urllib.parse import urlencode

from flask import Response, abort, jsonify, request
from werkzeug.exceptions import BadRequest, RequestEntityTooLarge
from werkzeug.formparser import parse_form_data


_UUID = r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}"
_IMAGE_ROUTE = re.compile(rf"conversations/{_UUID}/images/{_UUID}")
_MAX_IMAGE_BYTES = 4 * 1024 * 1024
_MAX_IMAGES = 4
_MEDIA_TYPES = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}
_decode_slots = threading.BoundedSemaphore(2)


class _ImageError(Exception):
    def __init__(self, reason, status=400):
        super().__init__(reason)
        self.status = status


def _encode_pixels(image, lossless):
    # Never forward the original file, even for small screenshots. Re-encoding
    # clean pixels drops EXIF (including GPS), XMP, PNG text, ICC and trailers.
    image.info.clear()
    if lossless:
        out = io.BytesIO()
        image.save(out, "PNG", compress_level=4)
        if out.tell() <= _MAX_IMAGE_BYTES:
            return out.getvalue(), "image/png"
    for quality, sampling in ((93, 0), (88, 0), (85, 2), (76, 2)):
        out = io.BytesIO()
        image.save(out, "JPEG", quality=quality, subsampling=sampling)
        if out.tell() <= _MAX_IMAGE_BYTES:
            return out.getvalue(), "image/jpeg"
    raise _ImageError("图片压缩后仍大于 4 MiB，请缩小后再试。", 413)


def _normalize(upload):
    try:
        from PIL import Image, ImageOps
    except ImportError:
        raise _ImageError("图片处理组件暂不可用，请稍后再试。", 503) from None
    raw = upload.stream.read(_MAX_IMAGE_BYTES + 1)
    if len(raw) > _MAX_IMAGE_BYTES:
        raise _ImageError("每张上传图片不能超过 4 MiB。", 413)
    if upload.mimetype not in _MEDIA_TYPES.values():
        raise _ImageError("请选择 JPEG、PNG 或 WebP 静态图片。", 415)
    try:
        with Image.open(io.BytesIO(raw), formats=tuple(_MEDIA_TYPES)) as source:
            if upload.mimetype != _MEDIA_TYPES.get(source.format):
                raise _ImageError("文件类型与图片实际格式不符。", 415)
            if max(source.size) > 8192 or source.width * source.height > 12_000_000:
                raise _ImageError("图片像素过大，请先缩小后再试。", 413)
            if getattr(source, "is_animated", False):
                raise _ImageError("暂不支持动图，请选择静态图片。", 415)
            # Decoding and EXIF rotation happen before any metadata is discarded.
            source.load()
            oriented = ImageOps.exif_transpose(source)
            oriented.thumbnail((2560, 2560), Image.Resampling.LANCZOS)
            if "A" in oriented.getbands() or "transparency" in oriented.info:
                rgba = oriented.convert("RGBA")
                pixels = Image.new("RGB", rgba.size, "white")
                pixels.paste(rgba, mask=rgba.getchannel("A"))
            else:
                pixels = oriented.convert("RGB")
            data, mime = _encode_pixels(pixels, source.format != "JPEG")
            return {"data": base64.b64encode(data).decode("ascii"), "mime": mime,
                    "width": pixels.width, "height": pixels.height}
    except Image.DecompressionBombError:
        raise _ImageError("图片像素过大，请先缩小后再试。", 413) from None
    except _ImageError:
        raise
    except (OSError, ValueError, SyntaxError, TypeError, OverflowError, IndexError, KeyError,
            struct.error, zlib.error):
        raise _ImageError("无法读取图片，文件可能已损坏或格式不受支持。", 415) from None


def _message_body():
    files = []
    if request.mimetype == "multipart/form-data":
        # Flask checks the login, Origin and CSRF header before parsing this
        # route. Keep the application's smaller default limit everywhere else.
        # A bounded memory stream avoids a second, plaintext tempfile for each
        # original photo. Neither the filename nor the original bytes are stored.
        _, fields, uploaded = parse_form_data(
            request.environ, stream_factory=lambda *args, **kwargs: io.BytesIO(),
            max_content_length=_MAX_IMAGES * _MAX_IMAGE_BYTES + 256 * 1024,
            max_form_parts=_MAX_IMAGES + 1, max_form_memory_size=256 * 1024)
        parts = fields.getlist("payload")
        files = uploaded.getlist("files")
        if (len(parts) != 1 or not files or set(fields) != {"payload"}
                or set(uploaded) != {"files"} or len(parts[0].encode()) > 65536):
            raise _ImageError("图片或消息表单不完整，请重新选图。")
        try:
            body = json.loads(parts[0])
        except (ValueError, RecursionError):
            raise _ImageError("无法读取消息内容。") from None
    else:
        body = request.get_json(silent=True)
    if not isinstance(body, dict):
        raise _ImageError("消息格式无效。")
    if not files and "images" not in body:
        return body
    images = body.get("images")
    action = body.get("action", "send")
    if not isinstance(images, list) or len(images) > _MAX_IMAGES:
        raise _ImageError("每条消息最多可带 4 张图片。")
    if action not in ("send", "edit"):
        raise _ImageError("重试或重新生成时请沿用原消息图片。")
    # A client may submit only an upload index or an ID. Node rechecks
    # ownership against the original edited message inside its transaction.
    used, existing = set(), set()
    for ref in images:
        if not isinstance(ref, dict) or len(ref) != 1:
            raise _ImageError("图片引用无效。")
        if "upload" in ref:
            i = ref["upload"]
            if type(i) is not int or not 0 <= i < len(files) or i in used:
                raise _ImageError("上传图片顺序无效。")
            used.add(i)
        elif ("id" in ref and action == "edit" and isinstance(ref["id"], str)
              and re.fullmatch(_UUID, ref["id"]) and ref["id"] not in existing):
            existing.add(ref["id"])
        else:
            raise _ImageError("请使用原消息中的图片或重新上传。")
    if len(used) != len(files):
        raise _ImageError("图片与消息不匹配，请重新选图。")
    if files:
        if not _decode_slots.acquire(blocking=False):
            raise _ImageError("图片正在处理中，请稍后再发。", 503)
        try:
            body["images"] = [_normalize(files[ref["upload"]]) if "upload" in ref else ref for ref in images]
        finally:
            _decode_slots.release()
    return body


def register_chat(app):
    key_file = os.environ.get("ASSISTANT_INTERNAL_KEY_FILE")
    key = Path(key_file).read_text(encoding="utf-8").strip() if key_file else os.environ.get("ASSISTANT_INTERNAL_KEY", "")
    port = int(os.environ.get("ASSISTANT_CHAT_PORT", "3212"))
    mode = os.environ.get("ASSISTANT_CHAT_ENV")
    enabled = mode in ("development", "production") and len(key) >= 32 and (mode != "production" or bool(key_file))

    @app.route("/api/chat/<path:route>", methods=["GET", "POST"])
    def chat_gateway(route):
        image = _IMAGE_ROUTE.fullmatch(route)
        pattern = r"sticker-render|connections|memo-auth/(?:begin|complete|disconnect)|search|conversations(?:/[0-9a-f-]{36}(?:/(?:messages|stop|status|select-branch|locate|model))?)?"
        if not image and not re.fullmatch(pattern, route):
            abort(404)
        if image:
            if request.method != "GET":
                abort(405)
            if request.headers.get("Sec-Fetch-Site") not in (None, "same-origin", "none"):
                abort(403)
            origin = os.environ.get("HOUSE_ORIGIN") or request.host_url.rstrip("/")
            if request.headers.get("Origin", origin) != origin:
                abort(403)
        write_only = route == "sticker-render" or route.startswith("memo-auth/") or route == "search" or route.endswith(("/stop", "/select-branch"))
        valid = route == "conversations" or route.endswith(("/messages", "/model")) or request.method == ("POST" if write_only else "GET")
        if not valid:
            abort(405)
        if not enabled:
            return jsonify(error="本地聊天服务尚未配置"), 503
        path = "/" + route
        if request.method == "GET" and route.startswith("conversations/") and not image:
            allowed_query = ("requestId",) if route.endswith("/status") else ("branchId","limit","before","messageId")
            query = {k:request.args[k] for k in allowed_query if k in request.args}
            if query:
                path += "?" + urlencode(query)
        data = None
        if request.method == "POST":
            messages = route.endswith("/messages")
            try:
                body = _message_body() if messages else request.get_json()
            except _ImageError as error:
                return jsonify(error=str(error)), error.status
            except RequestEntityTooLarge:
                if not messages:
                    raise
                return jsonify(error="消息过大，每次最多 4 张图片，每张不超过 4 MiB。"), 413
            except BadRequest:
                if not messages:
                    raise
                return jsonify(error="图片或消息上传不完整，请重试。"), 400
            if not isinstance(body, dict):
                abort(400)
            allowed = ("text", "requestId", "branchId", "tailId", "quoteId",
                       "action", "targetId", "expectedBranchId", "query", "state", "decision", "model")
            if messages or route == "sticker-render":
                allowed += ("images","stickerId")
            try:
                data = json.dumps({k: body[k] for k in allowed if k in body}, ensure_ascii=False, allow_nan=False).encode()
            except (ValueError, RecursionError):
                return jsonify(error="消息格式无效。"), 400
        upstream = http.client.HTTPConnection("127.0.0.1", port, timeout=60)
        try:
            upstream.request(request.method, path, body=data, headers={
                "Authorization": "Bearer " + key,
                "X-assistant-Principal": "home-owner",
                "Content-Type": "application/json",
            })
            result = upstream.getresponse()
        except (OSError, http.client.HTTPException):
            upstream.close()
            return jsonify(error="本地聊天服务连接失败，请重连"), 502
        content_type = result.getheader("Content-Type", "application/json")
        if image:
            try:
                mime = content_type.partition(";")[0].strip().lower()
                if result.status != 200 or mime not in ("image/jpeg", "image/png"):
                    return jsonify(error="图片不存在或暂时无法读取。"), 404 if result.status == 404 else 502
                raw = result.read(_MAX_IMAGE_BYTES + 1)
                if not raw or len(raw) > _MAX_IMAGE_BYTES:
                    return jsonify(error="图片暂时无法读取。"), 502
                return Response(raw, content_type=mime, headers={
                    "Cache-Control": "private, no-store",
                    "Cross-Origin-Resource-Policy": "same-origin",
                    "X-Content-Type-Options": "nosniff",
                })
            except (OSError, http.client.HTTPException):
                return jsonify(error="图片读取中断，请重试。"), 502
            finally:
                upstream.close()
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
