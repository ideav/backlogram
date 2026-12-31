"""Векторизация одного запроса поиска по сайту (#1308). Python 3.9+."""

import json
import math
import threading
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MODEL = "Xenova/paraphrase-multilingual-MiniLM-L12-v2"
ORIGINS = {"https://ideav.ru", "https://www.ideav.ru"}
UPSTREAM = ("127.0.0.1", 8079)
TIMEOUT = 8
MAX_BODY = 4096
MAX_RESPONSE = 65536
SLOT = threading.Lock()


def embed(query):
    conn = HTTPConnection(*UPSTREAM, timeout=TIMEOUT)
    try:
        body = json.dumps({"model": MODEL, "input": [query]}).encode()
        conn.request("POST", "/v1/embeddings", body, {"Content-Type": "application/json"})
        response = conn.getresponse()
        if response.status != 200:
            raise ValueError
        raw = response.read(MAX_RESPONSE + 1)
        if len(raw) > MAX_RESPONSE:
            raise ValueError
        result = json.loads(raw.decode("utf-8"))
    finally:
        conn.close()

    if result["model"] != MODEL or len(result["data"]) != 1:
        raise ValueError
    vec = result["data"][0]["embedding"]
    if (not isinstance(vec, list) or len(vec) != 384
            or not all(type(x) in (int, float) and math.isfinite(x) for x in vec)
            or not any(vec)):
        raise ValueError
    return vec


class Handler(BaseHTTPRequestHandler):
    timeout = 5

    def log_message(self, *args):
        pass

    def allowed_origin(self):
        origins = self.headers.get_all("Origin", [])
        if len(origins) == 1 and origins[0] in ORIGINS:
            return origins[0]
        return None

    def reply(self, status, data=None):
        body = b"" if data is None else json.dumps(data, allow_nan=False).encode()
        self.send_response_only(status)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Vary", "Origin")
        if self.path == "/embed" and self.allowed_origin():
            self.send_header("Access-Control-Allow-Origin", self.allowed_origin())
            if status == 204:
                self.send_header("Access-Control-Allow-Methods", "POST")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
        if status != 204:
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self.reply(200, {"ok": True})
        else:
            self.reply(404)

    def do_OPTIONS(self):
        if self.path != "/embed":
            return self.reply(404)
        if not self.allowed_origin():
            return self.reply(403)
        if self.headers.get("Access-Control-Request-Method") != "POST":
            return self.reply(403)
        self.reply(204)

    def do_POST(self):
        if self.path != "/embed":
            return self.reply(404)
        if "Origin" in self.headers and not self.allowed_origin():
            return self.reply(403)
        if self.headers.get_content_type() != "text/plain" or "Content-Type" not in self.headers:
            return self.reply(415)
        lengths = self.headers.get_all("Content-Length", [])
        if "Transfer-Encoding" in self.headers or len(lengths) != 1:
            return self.reply(400)
        size = lengths[0]
        if not size.isascii() or not size.isdecimal():
            return self.reply(400)
        if len(size) > 4 or int(size) > MAX_BODY:
            return self.reply(413)

        try:
            raw = self.rfile.read(int(size))
            if len(raw) != int(size):
                return self.reply(400)
            data = json.loads(raw.decode("utf-8"))
            if not isinstance(data, dict) or set(data) != {"q"}:
                return self.reply(400)
            query = data["q"]
            if not isinstance(query, str) or len(query) > 300 or not query.strip():
                return self.reply(400)
            query.encode("utf-8")  # Исключить одиночные суррогаты из JSON.
        except (ValueError, RecursionError, OSError):
            return self.reply(400)

        if not SLOT.acquire(blocking=False):
            return self.reply(503)
        try:
            vec = embed(query.strip())
        except (OSError, HTTPException, ValueError, OverflowError, TypeError,
                KeyError, IndexError, RecursionError):
            return self.reply(502)
        finally:
            SLOT.release()
        self.reply(200, {"model": MODEL, "vec": vec})


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 8088), Handler) as server:
        server.serve_forever()
