"""HTTP-регрессии поиска #1308. Вся сеть ограничена loopback."""

import json
import socket
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

import proxy

ORIGIN = "https://ideav.ru"
VEC = [-0.01, 0.02] + [0] * 382


class FakeModel(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        self.server.requests.append((self.path, json.loads(raw)))
        self.server.started.set()
        self.server.resume.wait(5)
        self.send_response(self.server.status)
        self.end_headers()
        try:
            self.wfile.write(self.server.response)
        except OSError:
            pass  # Клиент уже закрыл соединение по таймауту.


class ProxyTest(unittest.TestCase):
    @classmethod
    def start(cls, handler):
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        thread = threading.Thread(target=server.serve_forever, args=(0.02,), daemon=True)
        thread.start()
        cls.addClassCleanup(server.server_close)
        cls.addClassCleanup(server.shutdown)
        return server

    @classmethod
    def setUpClass(cls):
        cls.model = cls.start(FakeModel)
        cls.service = cls.start(proxy.Handler)
        upstream = patch.object(proxy, "UPSTREAM", cls.model.server_address)
        upstream.start()
        cls.addClassCleanup(upstream.stop)

    def setUp(self):
        self.model.requests = []
        self.model.status = 200
        self.model.started = threading.Event()
        self.model.resume = threading.Event()
        self.model.resume.set()
        self.set_vector()

    def set_vector(self, vec=VEC, model=proxy.MODEL):
        self.model.response = json.dumps({
            "model": model, "data": [{"index": 0, "embedding": vec}]
        }).encode()

    def request(self, body=b'{"q":"test"}', origin=ORIGIN, method="POST", path="/embed",
                headers=None):
        conn = HTTPConnection(*self.service.server_address, timeout=3)
        try:
            fields = {"Content-Type": "text/plain;charset=UTF-8"}
            if origin is not None:
                fields["Origin"] = origin
            fields.update(headers or {})
            conn.request(method, path, body, fields)
            response = conn.getresponse()
            self.assertEqual(response.getheader("Cache-Control"), "no-store")
            allowed = origin if origin in proxy.ORIGINS and path == "/embed" else None
            self.assertEqual(response.getheader("Access-Control-Allow-Origin"), allowed)
            self.assertIsNone(response.getheader("Access-Control-Allow-Credentials"))
            if response.status == 204:
                self.assertEqual(response.getheader("Access-Control-Allow-Methods"), "POST")
                self.assertEqual(response.getheader("Access-Control-Allow-Headers"), "Content-Type")
            return response.status, response.read()
        finally:
            conn.close()

    def test_query(self):
        for origin, query in [(ORIGIN, "я"), ("https://www.ideav.ru", "я" * 300),
                              (None, "  где данные?  ")]:
            raw = json.dumps({"q": query}, ensure_ascii=False).encode()
            status, data = self.request(raw, origin)
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(data), {"model": proxy.MODEL, "vec": VEC})
            self.assertEqual(self.model.requests[-1], (
                "/v1/embeddings", {"model": proxy.MODEL, "input": [query.strip()]}))

    def test_origin_and_preflight(self):
        for bad in ["null", "https://ideav.ru.example", "http://ideav.ru", ""]:
            self.assertEqual(self.request(origin=bad)[0], 403)
        for origin, method, status in [(ORIGIN, "POST", 204), (ORIGIN, "PUT", 403),
                                       ("https://example.org", "POST", 403), (None, "POST", 403)]:
            self.assertEqual(self.request(b"", origin, "OPTIONS", headers={
                "Access-Control-Request-Method": method})[0], status)
        self.assertFalse(self.model.requests)

    def test_local_health_and_exact_path(self):
        status, data = self.request(b"", None, "GET", "/health")
        self.assertEqual((status, json.loads(data)), (200, {"ok": True}))
        for path in ["/health", "/embed?query=test", "/v1/embeddings"]:
            self.assertEqual(self.request(path=path)[0], 404)
        self.assertFalse(self.model.requests)

    def test_invalid_body(self):
        for raw in [b"", b"\xff", b"{", b"[]", b'{"q":"\xff"}', b'{"q":"\\ud800"}',
                    b'{"q":1}', b'{"q":null}', b'{"q":[]}', b'{"q":""}', b'{"q":"   "}',
                    b'{"q":"ok","model":"other"}', b"[" * 2000,
                    json.dumps({"q": "я" * 301}).encode()]:
            with self.subTest(raw=raw[:30]):
                self.assertEqual(self.request(raw)[0], 400)
        self.assertFalse(self.model.requests)

    def test_body_limits(self):
        for headers, status in [({"Content-Length": "-1"}, 400),
                                ({"Content-Length": "4097"}, 413),
                                ({"Transfer-Encoding": "chunked"}, 400),
                                ({"Content-Type": "application/json"}, 415)]:
            self.assertEqual(self.request(b"", headers=headers)[0], status)
        self.assertFalse(self.model.requests)
        self.assertEqual(self.request(b'{"q":"x"}'.ljust(4096))[0], 200)

    def test_wrong_model_and_vector(self):
        self.set_vector(model="different")
        self.assertEqual(self.request(), (502, b""))
        for vec in [VEC[:-1], VEC + [0], [0] * 384, None, "a" * 384] + [
            [bad] + VEC[1:] for bad in [True, "1", None, float("inf"), float("nan"), 10**500]
        ]:
            self.set_vector(vec)
            self.assertEqual(self.request(), (502, b""))

    def test_model_errors(self):
        for status, body in [(200, b"{}"), (200, b"broken"), (200, b"x" * 65537),
                             (500, b"internal details")]:
            self.model.status, self.model.response = status, body
            self.assertEqual(self.request(), (502, b""))

    def test_timeout_and_recovery(self):
        self.model.resume.clear()
        try:
            with patch.object(proxy, "TIMEOUT", 0.15):
                self.assertEqual(self.request(), (502, b""))
        finally:
            self.model.resume.set()
        self.assertEqual(self.request()[0], 200)

    def test_unreachable(self):
        with socket.socket() as unused:
            unused.bind(("127.0.0.1", 0))  # Порт занят, но listen() не вызван.
            with patch.object(proxy, "UPSTREAM", unused.getsockname()):
                self.assertEqual(self.request(), (502, b""))
        self.assertFalse(self.model.requests)

    def test_busy_without_queue(self):
        self.model.resume.clear()
        with ThreadPoolExecutor(1) as pool:
            first = pool.submit(self.request)
            try:
                self.assertTrue(self.model.started.wait(2))
                self.assertEqual(self.request(), (503, b""))
                self.assertEqual(len(self.model.requests), 1)
            finally:
                self.model.resume.set()
            self.assertEqual(first.result()[0], 200)
        self.assertEqual(self.request()[0], 200)


if __name__ == "__main__":
    unittest.main()
