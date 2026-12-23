#!/usr/bin/env python3
"""
NEXCHAT Low-End Device CDP Profiling & Regression Gate Harness
==============================================================
Serves dist/ over local loopback HTTP (127.0.0.1) and drives headless Edge/Chrome
via Chrome DevTools Protocol (CDP) under two constrained hardware profiles:
  - Profile A: Low-End Mobile WebView Sim (360x780, dpr=2, mobile=True, Android UA, 4x CPU throttle)
  - Profile B: Low-End Desktop App Sim (1280x820, dpr=1, mobile=False, 4x CPU throttle)

Usage:
  python scripts/profile_low_end_cdp.py --mode baseline
  python scripts/profile_low_end_cdp.py --mode post
"""

from __future__ import annotations

import argparse
import base64
import functools
import hashlib
import http.server
import json
import mimetypes
import os
import pathlib
import shutil
import socket
import socketserver
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

try:
    import websocket  # type: ignore
except ImportError:
    websocket = None


ROOT_DIR = pathlib.Path(__file__).resolve().parent.parent
DEFAULT_DIST_DIR = ROOT_DIR / "dist"
DEFAULT_BASELINE_PATH = ROOT_DIR / "docs" / "perf-baseline.json"
DEFAULT_POST_PATH = ROOT_DIR / "docs" / "perf-post.json"

TEST_UID = "hLbqt1sBP3aS5DZnwJaW1Hrpiko2"

ANDROID_WEBVIEW_UA = (
    "Mozilla/5.0 (Linux; Android 11; SM-A125F Build/RP1A.200720.012; wv) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 "
    "Chrome/114.0.5735.196 Mobile Safari/537.36"
)

CANDIDATE_BROWSERS = [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
]

PERF_OBSERVER_INIT_SCRIPT = r"""
(() => {
  if (window.__nexPerfHookInstalled) return;
  window.__nexPerfHookInstalled = true;
  window.__nexLongTasks = [];
  window.__nexPageErrors = [];
  try {
    if (typeof PerformanceObserver === 'function') {
      const obs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          window.__nexLongTasks.push({
            startTime: entry.startTime,
            duration: entry.duration,
            name: entry.name || 'self'
          });
        }
      });
      obs.observe({ type: 'longtask', buffered: true });
    }
  } catch (_) {}
  window.addEventListener('error', (ev) => {
    window.__nexPageErrors.push({
      type: 'error',
      message: String(ev.message || ev.error || 'Unknown error'),
      source: String(ev.filename || ''),
      line: ev.lineno || 0
    });
  });
  window.addEventListener('unhandledrejection', (ev) => {
    window.__nexPageErrors.push({
      type: 'unhandledrejection',
      message: String(ev.reason && ev.reason.message ? ev.reason.message : ev.reason || 'Unhandled rejection')
    });
  });
})();
"""


def find_browser(explicit_path: Optional[str] = None) -> str:
    if explicit_path:
        if os.path.isfile(explicit_path):
            return explicit_path
        raise FileNotFoundError(f"Browser not found at {explicit_path}")
    for path in CANDIDATE_BROWSERS:
        if os.path.isfile(path):
            return path
    raise FileNotFoundError("Could not locate msedge.exe or chrome.exe")


def get_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class _DistHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args: Any, directory: str, cache_mode: str, **kwargs: Any) -> None:
        self._cache_mode = cache_mode
        super().__init__(*args, directory=directory, **kwargs)

    def log_message(self, format: str, *args: Any) -> None:
        pass

    def guess_type(self, path: str) -> str:
        ext = os.path.splitext(path)[1].lower()
        overrides = {
            ".js": "application/javascript; charset=utf-8",
            ".mjs": "application/javascript; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".html": "text/html; charset=utf-8",
            ".json": "application/json; charset=utf-8",
            ".wasm": "application/wasm",
            ".glb": "model/gltf-binary",
            ".woff2": "font/woff2",
            ".svg": "image/svg+xml",
            ".webp": "image/webp",
        }
        return overrides.get(ext, super().guess_type(path))

    def end_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        if self._cache_mode == "no-store":
            self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        else:
            parsed = urllib.parse.urlparse(self.path).path.lower()
            name = os.path.basename(parsed)
            if name.startswith("chunk-") and parsed.endswith(".js"):
                self.send_header("Cache-Control", "public, max-age=31536000, immutable")
            elif parsed.endswith((".png", ".jpg", ".jpeg", ".webp", ".svg", ".ico", ".woff", ".woff2", ".ttf", ".wasm")):
                self.send_header("Cache-Control", "public, max-age=31536000, immutable")
            else:
                self.send_header("Cache-Control", "no-cache, must-revalidate")
        super().end_headers()

    def do_GET(self) -> None:
        if self._cache_mode == "etag":
            path = self.translate_path(self.path)
            if os.path.isfile(path):
                st = os.stat(path)
                etag = f'"{st.st_size}-{st.st_mtime_ns}"'
                if self.headers.get("If-None-Match") == etag:
                    self.send_response(304)
                    self.send_header("ETag", etag)
                    self.end_headers()
                    return
                self._pending_etag = etag
            else:
                self._pending_etag = None
        else:
            self._pending_etag = None
        super().do_GET()

    def send_head(self):
        f = super().send_head()
        if f is not None and getattr(self, "_pending_etag", None):
            # Headers already flushed by SimpleHTTPRequestHandler.send_head(), so we inject in end_headers
            pass
        return f


class _EtagDistHandler(_DistHandler):
    def send_response(self, code: int, message: Optional[str] = None) -> None:
        super().send_response(code, message)
        etag = getattr(self, "_pending_etag", None)
        if code == 200 and etag:
            self.send_header("ETag", etag)


class _ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def handle_error(self, request: Any, client_address: Any) -> None:
        exc = sys.exc_info()[1]
        if isinstance(exc, (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError)):
            return
        super().handle_error(request, client_address)


def start_dist_server(dist_dir: pathlib.Path, cache_mode: str) -> Tuple[_ThreadingHTTPServer, int]:
    port = get_free_port()
    handler_cls = functools.partial(_EtagDistHandler, directory=str(dist_dir), cache_mode=cache_mode)
    server = _ThreadingHTTPServer(("127.0.0.1", port), handler_cls)
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    return server, port


class _StdlibWebSocket:
    """Minimal RFC6455 text-frame client fallback when websocket-client is absent."""

    def __init__(self, url: str, timeout: float = 30.0) -> None:
        parsed = urllib.parse.urlparse(url)
        host = parsed.hostname or "127.0.0.1"
        port = parsed.port or 80
        path = parsed.path or "/"
        if parsed.query:
            path += "?" + parsed.query
        self._sock = socket.create_connection((host, port), timeout=timeout)
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self._sock.sendall(req.encode("ascii"))
        buf = b""
        while b"\r\n\r\n" not in buf:
            chunk = self._sock.recv(4096)
            if not chunk:
                raise ConnectionError("WebSocket handshake failed")
            buf += chunk
        header_end = buf.index(b"\r\n\r\n") + 4
        self._extra = buf[header_end:]

    def _recv_exact(self, n: int) -> bytes:
        chunks = []
        remaining = n
        if self._extra:
            take = min(len(self._extra), remaining)
            chunks.append(self._extra[:take])
            self._extra = self._extra[take:]
            remaining -= take
        while remaining > 0:
            data = self._sock.recv(remaining)
            if not data:
                raise ConnectionError("WebSocket closed")
            chunks.append(data)
            remaining -= len(data)
        return b"".join(chunks)

    def send(self, text: str) -> None:
        payload = text.encode("utf-8")
        header = bytearray([0x81])
        length = len(payload)
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(0x80 | 127)
            header.extend(struct.pack("!Q", length))
        mask = os.urandom(4)
        header.extend(mask)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        self._sock.sendall(bytes(header) + masked)

    def recv(self) -> str:
        fragments: List[bytes] = []
        while True:
            b1, b2 = self._recv_exact(2)
            fin = (b1 & 0x80) != 0
            opcode = b1 & 0x0F
            masked = (b2 & 0x80) != 0
            length = b2 & 0x7F
            if length == 126:
                length = struct.unpack("!H", self._recv_exact(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self._recv_exact(8))[0]
            mask = self._recv_exact(4) if masked else b""
            data = self._recv_exact(length)
            if masked:
                data = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
            if opcode == 0x8:
                raise ConnectionError("WebSocket close frame")
            if opcode == 0x9:
                # Ping -> Pong
                pong_hdr = bytearray([0x8A, 0x80 | len(data)])
                m = os.urandom(4)
                pong_hdr.extend(m)
                self._sock.sendall(bytes(pong_hdr) + bytes(b ^ m[i % 4] for i, b in enumerate(data)))
                continue
            if opcode == 0xA:
                continue
            fragments.append(data)
            if fin:
                return b"".join(fragments).decode("utf-8", errors="replace")

    def settimeout(self, timeout: Optional[float]) -> None:
        self._sock.settimeout(timeout)

    def close(self) -> None:
        try:
            self._sock.close()
        except Exception:
            pass


class CDPClient:
    def __init__(self, ws_url: str) -> None:
        if websocket is not None:
            self._ws = websocket.create_connection(ws_url, timeout=30)
        else:
            self._ws = _StdlibWebSocket(ws_url, timeout=30)
        self._next_id = 1
        self._events: List[Dict[str, Any]] = []
        self._responses: Dict[int, Dict[str, Any]] = {}

    def close(self) -> None:
        try:
            self._ws.close()
        except Exception:
            pass

    def call(
        self,
        method: str,
        params: Optional[Dict[str, Any]] = None,
        session_id: Optional[str] = None,
        timeout: float = 30.0,
    ) -> Dict[str, Any]:
        msg_id = self._next_id
        self._next_id += 1
        payload: Dict[str, Any] = {"id": msg_id, "method": method}
        if params is not None:
            payload["params"] = params
        if session_id is not None:
            payload["sessionId"] = session_id
        self._ws.send(json.dumps(payload))

        deadline = time.monotonic() + timeout
        while msg_id not in self._responses:
            remaining = max(0.1, deadline - time.monotonic())
            if remaining <= 0.1 and time.monotonic() > deadline:
                raise TimeoutError(f"CDP timeout waiting for {method}")
            self._ws.settimeout(remaining)
            raw = self._ws.recv()
            data = json.loads(raw)
            if "id" in data:
                self._responses[data["id"]] = data
            else:
                self._events.append(data)

        resp = self._responses.pop(msg_id)
        if "error" in resp:
            raise RuntimeError(f"CDP error for {method}: {resp['error']}")
        return resp.get("result", {})

    def drain_events(self, wait_seconds: float = 0.0) -> List[Dict[str, Any]]:
        if wait_seconds > 0:
            deadline = time.monotonic() + wait_seconds
            while True:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    break
                self._ws.settimeout(min(remaining, 0.25))
                try:
                    raw = self._ws.recv()
                    data = json.loads(raw)
                    if "id" in data:
                        self._responses[data["id"]] = data
                    else:
                        self._events.append(data)
                except Exception:
                    continue
        events = self._events
        self._events = []
        return events


def wait_for_cdp_ws(debug_port: int, timeout: float = 15.0) -> str:
    url = f"http://127.0.0.1:{debug_port}/json/version"
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2) as resp:
                info = json.loads(resp.read().decode("utf-8"))
                if info.get("webSocketDebuggerUrl"):
                    return info["webSocketDebuggerUrl"]
        except Exception:
            time.sleep(0.2)
    raise RuntimeError(f"Timed out waiting for CDP endpoint on port {debug_port}")


class PageSession:
    def __init__(self, cdp: CDPClient, profile: Dict[str, Any]) -> None:
        self.cdp = cdp
        self.profile = profile
        ctx = cdp.call("Target.createBrowserContext", {"disposeOnDetach": True})
        self.browser_context_id = ctx["browserContextId"]
        target = cdp.call(
            "Target.createTarget",
            {"url": "about:blank", "browserContextId": self.browser_context_id},
        )
        self.target_id = target["targetId"]
        attached = cdp.call(
            "Target.attachToTarget",
            {"targetId": self.target_id, "flatten": True},
        )
        self.session_id = attached["sessionId"]

        self.events: List[Dict[str, Any]] = []
        self.uncaught_errors: List[Dict[str, Any]] = []
        self.requests: Dict[str, Dict[str, Any]] = {}
        self.failed_requests: List[Dict[str, Any]] = []
        self.total_transfer_bytes = 0
        self.same_origin_transfer_bytes = 0
        self.same_origin_request_count = 0
        self.network_request_count = 0
        self.load_event_fired = False
        self.dom_content_loaded_fired = False

        self.call("Page.enable")
        self.call("Runtime.enable")
        self.call("Network.enable")
        self.call("Performance.enable")
        self.call("DOM.enable")
        self.call(
            "Emulation.setDeviceMetricsOverride",
            {
                "width": profile["width"],
                "height": profile["height"],
                "deviceScaleFactor": profile["dpr"],
                "mobile": profile["mobile"],
            },
        )
        if profile.get("userAgent"):
            self.call("Emulation.setUserAgentOverride", {"userAgent": profile["userAgent"]})
        self.call("Emulation.setCPUThrottlingRate", {"rate": profile["cpuThrottle"]})
        self.call("Page.addScriptToEvaluateOnNewDocument", {"source": PERF_OBSERVER_INIT_SCRIPT})

    def call(self, method: str, params: Optional[Dict[str, Any]] = None, timeout: float = 30.0) -> Dict[str, Any]:
        return self.cdp.call(method, params=params, session_id=self.session_id, timeout=timeout)

    def eval_js(self, expr: str, await_promise: bool = True, timeout: float = 30.0) -> Any:
        res = self.call(
            "Runtime.evaluate",
            {
                "expression": expr,
                "returnByValue": True,
                "awaitPromise": await_promise,
            },
            timeout=timeout,
        )
        if "exceptionDetails" in res:
            details = res["exceptionDetails"]
            raise RuntimeError(f"JS eval exception: {details}")
        return res.get("result", {}).get("value")

    def process_events(self, wait_seconds: float = 0.0, base_origin: str = "") -> None:
        raw_events = self.cdp.drain_events(wait_seconds=wait_seconds)
        for ev in raw_events:
            if ev.get("sessionId") != self.session_id:
                continue
            method = ev.get("method", "")
            params = ev.get("params", {})
            self.events.append(ev)

            if method == "Runtime.exceptionThrown":
                det = params.get("exceptionDetails", {})
                exc = det.get("exception", {})
                text = det.get("text", "")
                desc = exc.get("description") or exc.get("value") or text
                url = det.get("url", "")
                self.uncaught_errors.append({
                    "source": "Runtime.exceptionThrown",
                    "message": str(desc)[:400],
                    "url": url,
                    "line": det.get("lineNumber", 0),
                })
            elif method == "Network.requestWillBeSent":
                req_id = params.get("requestId", "")
                req_url = params.get("request", {}).get("url", "")
                if req_id and not req_url.startswith("data:") and not req_url.startswith("blob:"):
                    self.requests[req_id] = {"url": req_url, "encoded": 0}
                    self.network_request_count += 1
                    if base_origin and req_url.startswith(base_origin):
                        self.same_origin_request_count += 1
            elif method == "Network.loadingFinished":
                req_id = params.get("requestId", "")
                encoded = int(params.get("encodedDataLength", 0) or 0)
                self.total_transfer_bytes += encoded
                req_info = self.requests.get(req_id)
                if req_info:
                    req_info["encoded"] = encoded
                    if base_origin and req_info["url"].startswith(base_origin):
                        self.same_origin_transfer_bytes += encoded
            elif method == "Network.loadingFailed":
                req_id = params.get("requestId", "")
                req_url = (self.requests.get(req_id) or {}).get("url", "")
                self.failed_requests.append({
                    "url": req_url,
                    "errorText": params.get("errorText", ""),
                    "canceled": bool(params.get("canceled", False)),
                    "type": params.get("type", ""),
                })
            elif method == "Page.loadEventFired":
                self.load_event_fired = True
            elif method == "Page.domContentLoadedEventFired":
                self.dom_content_loaded_fired = True

    def reset_counters(self) -> None:
        self.uncaught_errors.clear()
        self.requests.clear()
        self.failed_requests.clear()
        self.total_transfer_bytes = 0
        self.same_origin_transfer_bytes = 0
        self.same_origin_request_count = 0
        self.network_request_count = 0
        self.load_event_fired = False
        self.dom_content_loaded_fired = False

    def has_external_cdn_failure(self) -> bool:
        cdn_hosts = ("gstatic.com", "cdn.jsdelivr.net", "esm.sh")
        for f in self.failed_requests:
            url = (f.get("url") or "").lower()
            if any(h in url for h in cdn_hosts):
                return True
        return False

    def navigate_and_settle(self, url: str, base_origin: str, settle_seconds: float = 2.5, max_load_wait: float = 45.0) -> None:
        self.load_event_fired = False
        self.call("Page.navigate", {"url": url})
        deadline = time.monotonic() + max_load_wait
        while time.monotonic() < deadline:
            self.process_events(wait_seconds=0.15, base_origin=base_origin)
            if self.load_event_fired:
                break
        if settle_seconds > 0:
            self.process_events(wait_seconds=settle_seconds, base_origin=base_origin)

    def collect_perf_metrics(self) -> Dict[str, Any]:
        raw = self.call("Performance.getMetrics").get("metrics", [])
        m = {item["name"]: item["value"] for item in raw}
        dom_info = self.eval_js(
            """(() => {
                const nav = performance.getEntriesByType('navigation')[0];
                const lts = Array.isArray(window.__nexLongTasks) ? window.__nexLongTasks : [];
                let tbt = 0;
                let maxTask = 0;
                for (const t of lts) {
                    const d = Number(t.duration) || 0;
                    if (d > maxTask) maxTask = d;
                    if (d > 50) tbt += (d - 50);
                }
                const pageErrs = Array.isArray(window.__nexPageErrors) ? window.__nexPageErrors : [];
                return {
                    url: location.href,
                    domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
                    loadEventMs: nav ? Math.round(nav.loadEventEnd) : null,
                    totalBlockingTimeMs: Math.round(tbt * 10) / 10,
                    longTaskCount: lts.length,
                    maxTaskDurationMs: Math.round(maxTask * 10) / 10,
                    domNodeCountLive: document.getElementsByTagName('*').length,
                    pageErrors: pageErrs
                };
            })()"""
        )
        all_errors = list(self.uncaught_errors)
        for pe in (dom_info.get("pageErrors") or []):
            # Avoid duplicating if Runtime.exceptionThrown already captured it
            msg = str(pe.get("message", ""))
            if not any(msg and msg in e.get("message", "") for e in all_errors):
                all_errors.append(pe)

        return {
            "url": dom_info.get("url"),
            "domContentLoadedMs": dom_info.get("domContentLoadedMs"),
            "loadEventMs": dom_info.get("loadEventMs"),
            "totalBlockingTimeMs": dom_info.get("totalBlockingTimeMs"),
            "longTaskCount": dom_info.get("longTaskCount"),
            "maxTaskDurationMs": dom_info.get("maxTaskDurationMs"),
            "scriptDurationMs": round(m.get("ScriptDuration", 0.0) * 1000.0, 2),
            "layoutDurationMs": round(m.get("LayoutDuration", 0.0) * 1000.0, 2),
            "recalcStyleDurationMs": round(m.get("RecalcStyleDuration", 0.0) * 1000.0, 2),
            "taskDurationMs": round(m.get("TaskDuration", 0.0) * 1000.0, 2),
            "jsHeapUsedMB": round(m.get("JSHeapUsedSize", 0.0) / (1024 * 1024), 2),
            "domNodeCount": int(m.get("Nodes", dom_info.get("domNodeCountLive", 0))),
            "layoutCount": int(m.get("LayoutCount", 0)),
            "recalcStyleCount": int(m.get("RecalcStyleCount", 0)),
            "networkRequestCount": self.network_request_count,
            "totalTransferBytes": self.total_transfer_bytes,
            "sameOriginRequestCount": self.same_origin_request_count,
            "sameOriginTransferBytes": self.same_origin_transfer_bytes,
            "uncaughtErrors": len(all_errors),
            "uncaughtErrorSamples": all_errors[:10],
        }

    def close(self) -> None:
        try:
            self.cdp.call("Target.closeTarget", {"targetId": self.target_id})
        except Exception:
            pass
        try:
            self.cdp.call("Target.disposeBrowserContext", {"browserContextId": self.browser_context_id})
        except Exception:
            pass


def measure_scroll_frames(sess: PageSession, selector: str = "#contactList", frames: int = 45) -> Dict[str, Any]:
    return sess.eval_js(
        f"""new Promise((resolve) => {{
            const el = document.querySelector({json.dumps(selector)}) || document.scrollingElement || document.documentElement;
            const deltas = [];
            let last = performance.now();
            let count = 0;
            let pos = 0;
            const step = () => {{
                const now = performance.now();
                if (count > 0) deltas.push(now - last);
                last = now;
                count++;
                pos = (pos + 48) % Math.max(200, (el.scrollHeight || 600));
                try {{
                    if (el && typeof el.scrollTop === 'number') el.scrollTop = pos;
                    window.scrollBy(0, (count % 2 === 0 ? 12 : -12));
                }} catch (_) {{}}
                if (count <= {frames}) {{
                    requestAnimationFrame(step);
                }} else {{
                    const sorted = deltas.slice().sort((a, b) => a - b);
                    const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
                    const avg = deltas.length ? deltas.reduce((a, b) => a + b, 0) / deltas.length : 0;
                    resolve({{
                        sampleFrames: deltas.length,
                        avgFrameMs: Math.round(avg * 100) / 100,
                        p95FrameMs: Math.round(p95 * 100) / 100,
                        maxFrameMs: Math.round((sorted[sorted.length - 1] || 0) * 100) / 100,
                        dropped33ms: deltas.filter(d => d > 33.3).length,
                        dropped50ms: deltas.filter(d => d > 50.0).length
                    }});
                }}
            }};
            requestAnimationFrame(step);
        }})"""
    )


def build_25_seeded_contacts() -> List[Dict[str, Any]]:
    now = int(time.time() * 1000)
    contacts: List[Dict[str, Any]] = []
    for i in range(1, 26):
        uid = f"peer_{i:03d}"
        is_encrypted_row = i > 20
        latest_msg: Dict[str, Any] = {
            "from": uid if i % 2 == 0 else TEST_UID,
            "read": (i % 3 != 0),
        }
        if is_encrypted_row:
            latest_msg["isEncrypted"] = True
            latest_msg["text"] = "[Encrypted]"
            latest_msg["envelope"] = {
                "isEncrypted": True,
                "iv": base64.b64encode(f"iv_seed_{i:04d}_12".encode("ascii")[:12]).decode("ascii"),
                "ciphertext": base64.b64encode(f"cipher_payload_{i:04d}".encode("ascii")).decode("ascii"),
            }
        else:
            latest_msg["text"] = f"Low-end benchmark message preview #{i} from {uid}"

        contacts.append(
            {
                "uid": uid,
                "name": f"NEX Contact {i:02d}",
                "pic": "",
                "online": (i % 4 == 0),
                "lastSeen": now - i * 60000,
                "latestTime": now - i * 45000,
                "unreadCount": 1 if i % 5 == 0 else 0,
                "latestMsg": latest_msg,
            }
        )
    return contacts


def run_scenario_1(cdp: CDPClient, profile: Dict[str, Any], base_origin: str) -> Dict[str, Any]:
    sess = PageSession(cdp, profile)
    try:
        sess.navigate_and_settle(f"{base_origin}/index.html", base_origin, settle_seconds=2.5)
        metrics = sess.collect_perf_metrics()
        extras = sess.eval_js(
            """(() => {
                const fusion = document.getElementById('nexshotFusionOverlay');
                const fusionCanvas = document.getElementById('fusionCanvas');
                const fusionStyle = fusion ? getComputedStyle(fusion) : null;
                const fusionActive = Boolean(
                    fusion &&
                    fusionStyle &&
                    fusionStyle.display !== 'none' &&
                    fusionStyle.visibility !== 'hidden' &&
                    fusionStyle.opacity !== '0'
                );
                const snowOverlay = document.querySelector('#nex-christmas-snow, .nex-christmas-snow, canvas[data-snow], #christmasSnowCanvas');
                const snowFlakes = document.querySelectorAll('.nex-snowflake, .snowflake').length;
                const snowPref = localStorage.getItem('nex_christmas_snow_enabled');
                const snowActive = Boolean(
                    (snowOverlay && getComputedStyle(snowOverlay).display !== 'none') ||
                    snowFlakes > 0 ||
                    (window.NexChristmasSnow && window.NexChristmasSnow.enabled === true)
                );
                return {
                    fusionOverlayActive: fusionActive,
                    fusionCanvasWidth: fusionCanvas ? fusionCanvas.width : 0,
                    snowActive,
                    snowFlakes,
                    snowPref
                };
            })()"""
        )
        metrics.update(extras)
        return metrics
    finally:
        sess.close()


def run_scenario_2(cdp: CDPClient, profile: Dict[str, Any], base_origin: str) -> Dict[str, Any]:
    sess = PageSession(cdp, profile)
    try:
        # Seed localStorage on same-origin static asset before navigating to index.html
        sess.navigate_and_settle(f"{base_origin}/manifest.json", base_origin, settle_seconds=0.1)
        sess.eval_js(
            f"""(() => {{
                localStorage.setItem('auth_uid', {json.dumps(TEST_UID)});
                localStorage.setItem('myUID', {json.dumps(TEST_UID)});
            }})()"""
        )
        sess.reset_counters()
        t0 = time.monotonic()
        sess.call("Page.navigate", {"url": f"{base_origin}/index.html"})
        redirected = False
        final_url = ""
        deadline = time.monotonic() + 30.0
        while time.monotonic() < deadline:
            sess.process_events(wait_seconds=0.15, base_origin=base_origin)
            try:
                cur_url = sess.eval_js("location.href")
                if cur_url and "chat.html" in cur_url:
                    final_url = cur_url
                    redirected = True
                    if sess.load_event_fired:
                        break
            except Exception:
                pass
        sess.process_events(wait_seconds=1.0, base_origin=base_origin)
        elapsed_ms = round((time.monotonic() - t0) * 1000.0, 1)
        metrics = sess.collect_perf_metrics()
        metrics["redirectedToChat"] = redirected
        metrics["finalUrl"] = final_url or metrics.get("url")
        metrics["redirectTotalMs"] = elapsed_ms
        return metrics
    finally:
        sess.close()


CHAT_READY_EXPR = (
    "typeof window.toggleCyberHubModal === 'function' && "
    "document.getElementById('chk120HzProMotion')?.dataset.bound === 'true'"
)


def _navigate_chat_and_wait_ready(
    sess: PageSession,
    url: str,
    base_origin: str,
    settle_seconds: float = 2.5,
    ready_timeout: float = 20.0,
) -> Tuple[bool, bool]:
    sess.navigate_and_settle(url, base_origin, settle_seconds=settle_seconds)
    ready = bool(_wait_js_truthy(sess, CHAT_READY_EXPR, base_origin, timeout=ready_timeout))
    retried = False
    if not ready and sess.has_external_cdn_failure():
        retried = True
        sess.reset_counters()
        sess.navigate_and_settle(url, base_origin, settle_seconds=settle_seconds)
        ready = bool(_wait_js_truthy(sess, CHAT_READY_EXPR, base_origin, timeout=ready_timeout))
    return ready, retried


def run_scenario_3a(cdp: CDPClient, profile: Dict[str, Any], base_origin: str) -> Dict[str, Any]:
    sess = PageSession(cdp, profile)
    try:
        chat_ready, retried_cdn = _navigate_chat_and_wait_ready(
            sess, f"{base_origin}/chat.html?test_auth=true", base_origin, settle_seconds=3.0, ready_timeout=20.0
        )
        metrics = sess.collect_perf_metrics()
        classes = sess.eval_js(
            """(() => {
                const html = document.documentElement;
                const body = document.body;
                const chkLow = document.getElementById('chkLowEndFastMode');
                const chkGlass = document.getElementById('chkLiquidGlassFx');
                const chk120 = document.getElementById('chk120HzProMotion');
                return {
                    hasNexLowEndClass: html.classList.contains('nex-low-end') || Boolean(body && body.classList.contains('nex-low-end')),
                    lowEndReason: html.dataset.lowEndReason || (body && body.dataset.lowEndReason) || null,
                    hasLiquidGlassClass: Boolean(body && body.classList.contains('nex-liquid-glass')),
                    hasMotion120HzClass: Boolean(body && body.classList.contains('motion-120hz')),
                    chkLowEndChecked: chkLow ? chkLow.checked : null,
                    chkLiquidGlassChecked: chkGlass ? chkGlass.checked : null,
                    chk120HzChecked: chk120 ? chk120.checked : null,
                    localNexLowEndMode: localStorage.getItem('nex_low_end_mode'),
                    localLiquidGlassFx: localStorage.getItem('nex_liquid_glass_fx'),
                    local120HzMotion: localStorage.getItem('nex_120hz_motion'),
                    globalDropEnginePresent: Boolean(window.globalDropEngine),
                    prepaintState: window.__NEX_PREPAINT_STATE__ || null
                };
            })()"""
        )
        global_drop_reqs = [
            r.get("url", "")
            for r in sess.requests.values()
            if "global-drop" in r.get("url", "").lower()
        ]
        scroll_stats = measure_scroll_frames(sess, "#contactList", frames=45)
        metrics.update(classes)
        metrics["chatJsReady"] = chat_ready
        metrics["retriedForExternalCdn"] = retried_cdn
        metrics["failedExternalRequests"] = [
            f for f in sess.failed_requests if any(h in (f.get("url") or "").lower() for h in ("gstatic.com", "cdn.jsdelivr.net", "esm.sh"))
        ]
        metrics["globalDropLoadedAtBoot"] = bool(global_drop_reqs) or bool(classes.get("globalDropEnginePresent"))
        metrics["globalDropBootRequests"] = global_drop_reqs
        metrics["scroll"] = scroll_stats
        return metrics
    finally:
        sess.close()


def run_scenario_3b(cdp: CDPClient, profile: Dict[str, Any], base_origin: str) -> Dict[str, Any]:
    sess = PageSession(cdp, profile)
    try:
        contacts = build_25_seeded_contacts()
        chat_key = "|".join(sorted([TEST_UID, "peer_001"]))
        # Seed localStorage + IndexedDB on same origin before opening chat.html
        sess.navigate_and_settle(f"{base_origin}/manifest.json", base_origin, settle_seconds=0.1)
        sess.eval_js(
            f"""(async () => {{
                localStorage.setItem('auth_uid', {json.dumps(TEST_UID)});
                localStorage.setItem('nex_cached_contacts_' + {json.dumps(TEST_UID)}, {json.dumps(json.dumps(contacts))});
                await new Promise((resolve, reject) => {{
                    const req = indexedDB.open('NEXCHATOfflineDB', 2);
                    req.onupgradeneeded = (e) => {{
                        const db = e.target.result;
                        if (!db.objectStoreNames.contains('offlineMessages')) db.createObjectStore('offlineMessages', {{ keyPath: 'id', autoIncrement: true }});
                        if (!db.objectStoreNames.contains('statuses')) db.createObjectStore('statuses', {{ keyPath: 'id', autoIncrement: true }});
                        if (!db.objectStoreNames.contains('chatHistory')) db.createObjectStore('chatHistory', {{ keyPath: 'chatKey' }});
                    }};
                    req.onsuccess = () => {{
                        const db = req.result;
                        const tx = db.transaction(['chatHistory'], 'readwrite');
                        tx.objectStore('chatHistory').put({{
                            chatKey: {json.dumps(chat_key)},
                            updatedAt: Date.now(),
                            messages: [{{
                                id: 'msg_seed_001',
                                docId: 'msg_seed_001',
                                from: 'peer_001',
                                senderId: 'peer_001',
                                text: 'Hola mundo NEXCHAT E2EE benchmark message',
                                time: Date.now() - 30000,
                                read: true
                            }}]
                        }});
                        tx.oncomplete = () => {{ db.close(); resolve(true); }};
                        tx.onerror = () => resolve(false);
                    }};
                    req.onerror = () => resolve(false);
                }});
            }})()"""
        )

        sess.reset_counters()
        retried_cdn = False
        first_hydration_ms = None
        first_hydration_count = 0
        for attempt in range(2):
            nav_start = time.monotonic()
            sess.call("Page.navigate", {"url": f"{base_origin}/chat.html?test_auth=true"})
            first_hydration_ms = None
            first_hydration_count = 0
            deadline = time.monotonic() + 45.0
            while time.monotonic() < deadline:
                sess.process_events(wait_seconds=0.08, base_origin=base_origin)
                try:
                    cnt = sess.eval_js("document.querySelectorAll('#contactList li[data-bound-direct=\"true\"]').length")
                    if isinstance(cnt, int) and cnt >= 15 and first_hydration_ms is None:
                        first_hydration_ms = round((time.monotonic() - nav_start) * 1000.0, 1)
                        first_hydration_count = cnt
                except Exception:
                    pass
                if sess.load_event_fired:
                    break

            sess.process_events(wait_seconds=2.5, base_origin=base_origin)
            chat_ready = bool(_wait_js_truthy(sess, CHAT_READY_EXPR, base_origin, timeout=20.0))
            if chat_ready or attempt == 1 or not sess.has_external_cdn_failure():
                break
            retried_cdn = True
            sess.reset_counters()

        paginated_count = sess.eval_js("document.querySelectorAll('#contactList li[data-bound-direct=\"true\"]').length")

        scroll_stats = measure_scroll_frames(sess, "#contactList", frames=45)

        # Open first seeded chat and inspect .nex-msg-translate-btn + messageInput alias + E2EE skipReplayTrack
        sess.eval_js(
            """(() => {
                const li = document.querySelector('#contactList li[data-chat-id="peer_001"]');
                if (li) li.click();
            })()"""
        )
        sess.process_events(wait_seconds=0.8, base_origin=base_origin)

        functional = sess.eval_js(
            """(async () => {
                const bubbles = document.querySelectorAll('#messages-area .message-bubble').length;
                const tBtn = document.querySelector('#messages-area .nex-msg-translate-btn');
                const tIcon = tBtn ? tBtn.querySelector('i') : null;
                const tBtnRect = tBtn ? tBtn.getBoundingClientRect() : null;
                const tIconStyle = tIcon ? getComputedStyle(tIcon) : null;
                const aliasEl = document.getElementById('messageInput');
                const realEl = document.getElementById('message-input');
                const messageInputAliasOk = Boolean(aliasEl && realEl && aliasEl === realEl);

                let e2eeSkipReplayOk = false;
                try {
                    if (window.NexE2EEVault && typeof window.NexE2EEVault.encryptMessage === 'function') {
                        const env = await window.NexE2EEVault.encryptMessage('Secret R3 Preview', 'peer_test_r3');
                        const beforeSize = window.NexE2EEVault.consumedIVs ? window.NexE2EEVault.consumedIVs.size : -1;
                        const dec1 = await window.NexE2EEVault.decryptMessage(env, 'peer_test_r3', { skipReplayTrack: true });
                        const afterPeekSize = window.NexE2EEVault.consumedIVs ? window.NexE2EEVault.consumedIVs.size : -1;
                        const dec2 = await window.NexE2EEVault.decryptMessage(env, 'peer_test_r3');
                        const afterRealSize = window.NexE2EEVault.consumedIVs ? window.NexE2EEVault.consumedIVs.size : -1;
                        e2eeSkipReplayOk = (dec1 === 'Secret R3 Preview' && dec2 === 'Secret R3 Preview' && afterPeekSize === beforeSize && afterRealSize === beforeSize + 1);
                    }
                } catch (_) {}

                return {
                    openedChatBubbles: bubbles,
                    translateBtnFound: Boolean(tBtn),
                    translateIconFontSize: tIconStyle ? tIconStyle.fontSize : null,
                    translateIconColor: tIconStyle ? tIconStyle.color : null,
                    translateBtnHeightPx: tBtnRect ? Math.round(tBtnRect.height * 10) / 10 : null,
                    messageInputAliasOk,
                    e2eeSkipReplayOk
                };
            })()"""
        )

        metrics = sess.collect_perf_metrics()

        # Toggle #chkLowEndFastMode and verify persistence across reload
        toggle_before = sess.eval_js(
            """(() => {
                const chk = document.getElementById('chkLowEndFastMode');
                if (!chk) return null;
                const initial = chk.checked;
                chk.checked = !initial;
                chk.dispatchEvent(new Event('change', { bubbles: true }));
                return {
                    initial,
                    toggledTo: chk.checked,
                    storedAfterToggle: localStorage.getItem('nex_low_end_mode')
                };
            })()"""
        )
        _, reload_retried = _navigate_chat_and_wait_ready(
            sess, f"{base_origin}/chat.html?test_auth=true", base_origin, settle_seconds=1.5, ready_timeout=20.0
        )
        retried_cdn = retried_cdn or reload_retried
        toggle_after_reload = sess.eval_js(
            """(() => {
                const chk = document.getElementById('chkLowEndFastMode');
                return {
                    checkedAfterReload: chk ? chk.checked : null,
                    storedAfterReload: localStorage.getItem('nex_low_end_mode'),
                    hasNexLowEndAfterReload: document.documentElement.classList.contains('nex-low-end')
                };
            })()"""
        )
        reload_errors = [
            e for e in sess.uncaught_errors
            if e not in (metrics.get("uncaughtErrorSamples") or [])
        ]
        if reload_errors:
            metrics["uncaughtErrors"] = int(metrics.get("uncaughtErrors", 0)) + len(reload_errors)
            metrics["uncaughtErrorSamples"] = (metrics.get("uncaughtErrorSamples") or []) + reload_errors
        low_end_toggle_persist_ok = bool(
            toggle_before
            and toggle_after_reload
            and toggle_after_reload["checkedAfterReload"] == toggle_before["toggledTo"]
            and toggle_after_reload["storedAfterReload"] == toggle_before["storedAfterToggle"]
        )

        metrics["firstChatHydrationMs"] = first_hydration_ms
        metrics["firstHydrationCount"] = first_hydration_count
        metrics["paginatedRenderedCount"] = paginated_count
        metrics["retriedForExternalCdn"] = retried_cdn
        metrics["scroll"] = scroll_stats
        metrics.update(functional or {})
        metrics["lowEndToggleCheck"] = {
            "before": toggle_before,
            "afterReload": toggle_after_reload,
            "persistOk": low_end_toggle_persist_ok,
        }
        return metrics
    finally:
        sess.close()


def run_static_gate2_checks(dist_dir: pathlib.Path) -> Dict[str, Any]:
    vercel_path = ROOT_DIR / "vercel.json"
    sw_after_generic_js = False
    sw_cache_control = None
    chunk_immutable_after_generic_js = False
    if vercel_path.is_file():
        vdata = json.loads(vercel_path.read_text(encoding="utf-8"))
        headers_rules = vdata.get("headers") or []
        idx_generic_js = None
        idx_sw = None
        idx_chunk = None
        chunk_cc = None
        for idx, rule in enumerate(headers_rules):
            src = rule.get("source")
            if src == r"/(.*)\.js":
                idx_generic_js = idx
            elif src == "/sw.js":
                idx_sw = idx
                for h in rule.get("headers") or []:
                    if str(h.get("key", "")).lower() == "cache-control":
                        sw_cache_control = h.get("value")
            elif src == r"/chunk-(.*)\.js":
                idx_chunk = idx
                for h in rule.get("headers") or []:
                    if str(h.get("key", "")).lower() == "cache-control":
                        chunk_cc = h.get("value")
        sw_after_generic_js = (
            idx_generic_js is not None
            and idx_sw is not None
            and idx_sw > idx_generic_js
            and sw_cache_control == "no-cache, no-store, must-revalidate, max-age=0"
        )
        chunk_immutable_after_generic_js = (
            idx_generic_js is not None
            and idx_chunk is not None
            and idx_chunk > idx_generic_js
            and isinstance(chunk_cc, str)
            and "immutable" in chunk_cc
        )

    dist_chat_path = dist_dir / "chat.html"
    global_drop_preloaded = True
    matched_preloads: List[str] = []
    if dist_chat_path.is_file():
        html_text = dist_chat_path.read_text(encoding="utf-8", errors="replace")
        import re
        preloads = re.findall(r'<link\b[^>]*rel=["\']modulepreload["\'][^>]*>', html_text, flags=re.IGNORECASE)
        matched_preloads = [p for p in preloads if "global-drop" in p.lower() or "chunk-chunk-global-drop" in p.lower()]
        global_drop_preloaded = len(matched_preloads) > 0

    return {
        "vercelSwAfterGenericJs": sw_after_generic_js,
        "vercelSwCacheControl": sw_cache_control,
        "vercelChunkImmutableAfterGenericJs": chunk_immutable_after_generic_js,
        "distChatGlobalDropModulepreload": global_drop_preloaded,
        "distChatGlobalDropPreloadMatches": matched_preloads,
    }


def _wait_js_truthy(sess: PageSession, expr: str, base_origin: str, timeout: float = 5.0) -> Any:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        sess.process_events(wait_seconds=0.15, base_origin=base_origin)
        try:
            val = sess.eval_js(expr)
            if val:
                return val
        except Exception:
            pass
    return False


def run_scenario_3c_gate2_regressions(cdp: CDPClient, profile: Dict[str, Any], base_origin: str) -> Dict[str, Any]:
    all_errors: List[Dict[str, Any]] = []
    retried_cdn = False

    # 1. Cyber Hub open/close + On-demand triggers (#hubAction* + #mobileMoreSheet + new triggers + NexTranslator check)
    sess = PageSession(cdp, profile)
    try:
        _, r1 = _navigate_chat_and_wait_ready(
            sess, f"{base_origin}/chat.html?test_auth=true", base_origin, settle_seconds=2.5, ready_timeout=20.0
        )
        retried_cdn = retried_cdn or r1

        translator_boot = sess.eval_js(
            """(() => {
                const fastOk = typeof window.fastTranslateAsync === 'function';
                const t = window.NexTranslator;
                const noCollision = !t || (typeof t.translate === 'function' && t.translate !== window.fastTranslateAsync && !('translateBatch' in t));
                return { fastTranslateAsyncOk: fastOk, noNexTranslatorBootCollision: noCollision };
            })()"""
        )

        sess.eval_js("document.getElementById('headerCyberHubBtn')?.click()")
        opened = _wait_js_truthy(
            sess,
            "(() => { const m = document.getElementById('nexCyberHubModal'); return m && getComputedStyle(m).display === 'flex'; })()",
            base_origin,
            timeout=3.0,
        )
        hub_open_display = sess.eval_js(
            "(() => { const m = document.getElementById('nexCyberHubModal'); return m ? getComputedStyle(m).display : null; })()"
        )
        sess.eval_js("window.toggleCyberHubModal && window.toggleCyberHubModal(false)")
        sess.process_events(wait_seconds=0.35, base_origin=base_origin)
        hub_close_display = sess.eval_js(
            "(() => { const m = document.getElementById('nexCyberHubModal'); return m ? getComputedStyle(m).display : null; })()"
        )

        # Sampled #mobileMoreSheet Daily Streak & Ambassador triggers
        sess.eval_js("document.querySelector('#mobileMoreSheet [onclick*=\"NexDailyStreakEngine\"]')?.click()")
        streak_ok = bool(
            _wait_js_truthy(
                sess,
                "Boolean(window.NexDailyStreakEngine && typeof window.NexDailyStreakEngine.openStreakModal === 'function')",
                base_origin,
                timeout=5.0,
            )
        )
        sess.eval_js("document.querySelector('#mobileMoreSheet [onclick*=\"NexReferralEngine\"]')?.click()")
        ambassador_ok = bool(
            _wait_js_truthy(
                sess,
                "Boolean(window.NexReferralEngine && typeof window.NexReferralEngine.openReferralModal === 'function')",
                base_origin,
                timeout=5.0,
            )
        )

        # Sampled #attachmentPopupHub on-demand triggers
        sess.eval_js("document.getElementById('hubActionPoll')?.click()")
        poll_ok = bool(
            _wait_js_truthy(
                sess,
                "Boolean(window.predictionPollEngine && typeof window.predictionPollEngine.openModal === 'function')",
                base_origin,
                timeout=5.0,
            )
        )
        sess.eval_js("document.getElementById('hubActionArcade')?.click()")
        arcade_ok = bool(
            _wait_js_truthy(
                sess,
                "Boolean(window.ChatArcade && typeof window.ChatArcade.openModal === 'function')",
                base_origin,
                timeout=5.0,
            )
        )
        sess.eval_js("document.getElementById('hubActionKanban')?.click()")
        kanban_ok = bool(
            _wait_js_truthy(
                sess,
                "Boolean(window.kanbanBoardEngine && typeof window.kanbanBoardEngine.openModal === 'function')",
                base_origin,
                timeout=5.0,
            )
        )
        sess.eval_js("document.getElementById('hubActionMoodRipple')?.click()")
        mood_ripple_ok = bool(
            _wait_js_truthy(
                sess,
                "Boolean(window.NexMoodRipple && typeof window.NexMoodRipple.openComposer === 'function')",
                base_origin,
                timeout=5.0,
            )
        )
        sess.eval_js("document.getElementById('btnVaultBackup')?.click()")
        vault_backup_ok = bool(
            _wait_js_truthy(
                sess,
                "Boolean(window.NexVaultBackup && typeof window.NexVaultBackup.openBackupModal === 'function')",
                base_origin,
                timeout=5.0,
            )
        )
        sess.eval_js("document.getElementById('btnOpenUserActivityLog')?.click()")
        activity_log_ok = bool(
            _wait_js_truthy(
                sess,
                "Boolean(window.NexActivityMonitor && typeof window.NexActivityMonitor.openActivityAuditModal === 'function')",
                base_origin,
                timeout=5.0,
            )
        )

        m1 = sess.collect_perf_metrics()
        all_errors.extend(m1.get("uncaughtErrorSamples") or [])
    finally:
        sess.close()

    # 2. #chk120HzProMotion toggle consistency across reload (isolated fresh context)
    sess2 = PageSession(cdp, profile)
    try:
        _, r2 = _navigate_chat_and_wait_ready(
            sess2, f"{base_origin}/chat.html?test_auth=true", base_origin, settle_seconds=2.5, ready_timeout=20.0
        )
        retried_cdn = retried_cdn or r2
        after_toggle = sess2.eval_js(
            """(() => {
                const chk120 = document.getElementById('chk120HzProMotion');
                const chkLow = document.getElementById('chkLowEndFastMode');
                if (!chk120 || !chkLow) return null;
                chk120.checked = true;
                chk120.dispatchEvent(new Event('change', { bubbles: true }));
                return {
                    localLowEnd: localStorage.getItem('nex_low_end_mode'),
                    local120Hz: localStorage.getItem('nex_120hz_motion'),
                    chkLowChecked: chkLow.checked,
                    chk120Checked: chk120.checked,
                    htmlHasLowEnd: document.documentElement.classList.contains('nex-low-end'),
                    bodyHasLowEnd: document.body.classList.contains('nex-low-end'),
                    bodyHas120Hz: document.body.classList.contains('motion-120hz')
                };
            })()"""
        )
        _, r3 = _navigate_chat_and_wait_ready(
            sess2, f"{base_origin}/chat.html?test_auth=true", base_origin, settle_seconds=2.0, ready_timeout=20.0
        )
        retried_cdn = retried_cdn or r3
        after_reload = sess2.eval_js(
            """(() => {
                const chk120 = document.getElementById('chk120HzProMotion');
                const chkLow = document.getElementById('chkLowEndFastMode');
                return {
                    localLowEnd: localStorage.getItem('nex_low_end_mode'),
                    local120Hz: localStorage.getItem('nex_120hz_motion'),
                    chkLowChecked: chkLow ? chkLow.checked : null,
                    chk120Checked: chk120 ? chk120.checked : null,
                    htmlHasLowEnd: document.documentElement.classList.contains('nex-low-end'),
                    bodyHasLowEnd: Boolean(document.body && document.body.classList.contains('nex-low-end')),
                    bodyHas120Hz: Boolean(document.body && document.body.classList.contains('motion-120hz'))
                };
            })()"""
        )
        m2 = sess2.collect_perf_metrics()
        all_errors.extend(m2.get("uncaughtErrorSamples") or [])
    finally:
        sess2.close()

    pro_motion_consistent = bool(
        after_toggle
        and after_reload
        and after_toggle["localLowEnd"] == "false"
        and after_toggle["chkLowChecked"] is False
        and after_toggle["chk120Checked"] is True
        and after_toggle["htmlHasLowEnd"] is False
        and after_toggle["bodyHasLowEnd"] is False
        and after_toggle["bodyHas120Hz"] is True
        and after_reload["localLowEnd"] == "false"
        and after_reload["chkLowChecked"] is False
        and after_reload["chk120Checked"] is True
        and after_reload["htmlHasLowEnd"] is False
        and after_reload["bodyHasLowEnd"] is False
        and after_reload["bodyHas120Hz"] is True
    )

    return {
        "retriedForExternalCdn": retried_cdn,
        "fastTranslateAsyncOk": bool((translator_boot or {}).get("fastTranslateAsyncOk")),
        "noNexTranslatorBootCollision": bool((translator_boot or {}).get("noNexTranslatorBootCollision")),
        "cyberHubOpenOk": bool(opened and hub_open_display == "flex"),
        "cyberHubOpenDisplay": hub_open_display,
        "cyberHubCloseDisplay": hub_close_display,
        "cyberHubCloseOk": hub_close_display == "none",
        "onDemandTriggers": {
            "hubActionPoll": poll_ok,
            "hubActionArcade": arcade_ok,
            "hubActionKanban": kanban_ok,
            "hubActionMoodRipple": mood_ripple_ok,
            "sheetDailyStreak": streak_ok,
            "sheetAmbassador": ambassador_ok,
            "btnVaultBackup": vault_backup_ok,
            "btnOpenUserActivityLog": activity_log_ok,
        },
        "proMotion120HzCheck": {
            "afterToggle": after_toggle,
            "afterReload": after_reload,
            "consistentOk": pro_motion_consistent,
        },
        "uncaughtErrors": len(all_errors),
        "uncaughtErrorSamples": all_errors[:10],
    }


def evaluate_post_gates(results: Dict[str, Any], baseline: Optional[Dict[str, Any]]) -> List[str]:
    failures: List[str] = []

    static_checks = results.get("staticGate2Checks") or {}
    if not static_checks.get("vercelSwAfterGenericJs"):
        failures.append(
            f"static.vercelSwAfterGenericJs=false (cacheControl={static_checks.get('vercelSwCacheControl')})"
        )
    if not static_checks.get("vercelChunkImmutableAfterGenericJs"):
        failures.append("static.vercelChunkImmutableAfterGenericJs=false")
    if static_checks.get("distChatGlobalDropModulepreload"):
        failures.append(
            f"static.distChatGlobalDropModulepreload=true ({static_checks.get('distChatGlobalDropPreloadMatches')})"
        )

    for prof_key in ("profile_a_mobile_webview", "profile_b_desktop_app"):
        pdata = results["profiles"][prof_key]
        for scen_key, sdata in pdata["scenarios"].items():
            if sdata.get("uncaughtErrors", 0) != 0:
                failures.append(f"{prof_key}.{scen_key}: uncaughtErrors={sdata.get('uncaughtErrors')} ({sdata.get('uncaughtErrorSamples')})")

        s1 = pdata["scenarios"]["scenario_1_cold_index"]
        if s1.get("fusionOverlayActive"):
            failures.append(f"{prof_key}.scenario_1: #nexshotFusionOverlay active on default cold boot")
        if s1.get("snowActive"):
            failures.append(f"{prof_key}.scenario_1: Christmas snow active on default cold boot")

        s2 = pdata["scenarios"]["scenario_2_fast_splash_redirect"]
        if not s2.get("redirectedToChat"):
            failures.append(f"{prof_key}.scenario_2: fast-splash failed to redirect to chat.html")

        s3a = pdata["scenarios"]["scenario_3a_chat_clean_default"]
        if not s3a.get("hasNexLowEndClass"):
            failures.append(f"{prof_key}.scenario_3a: nex-low-end class NOT active by default on clean localStorage")
        if s3a.get("hasLiquidGlassClass"):
            failures.append(f"{prof_key}.scenario_3a: nex-liquid-glass active by default on clean localStorage")
        if s3a.get("hasMotion120HzClass"):
            failures.append(f"{prof_key}.scenario_3a: motion-120hz active by default on clean localStorage")
        if s3a.get("globalDropLoadedAtBoot"):
            failures.append(f"{prof_key}.scenario_3a: global-drop loaded at boot ({s3a.get('globalDropBootRequests')})")

        s3c = pdata["scenarios"].get("scenario_3c_gate2_regressions") or {}
        if not s3c.get("fastTranslateAsyncOk"):
            failures.append(f"{prof_key}.scenario_3c: window.fastTranslateAsync missing at boot")
        if not s3c.get("noNexTranslatorBootCollision"):
            failures.append(f"{prof_key}.scenario_3c: window.NexTranslator collided with fast-translator-core stub at boot")
        if not s3c.get("cyberHubOpenOk"):
            failures.append(f"{prof_key}.scenario_3c: #nexCyberHubModal failed to open (display={s3c.get('cyberHubOpenDisplay')})")
        if not s3c.get("cyberHubCloseOk"):
            failures.append(f"{prof_key}.scenario_3c: window.toggleCyberHubModal(false) failed to close (display={s3c.get('cyberHubCloseDisplay')})")
        triggers = s3c.get("onDemandTriggers") or {}
        for tname, tok in triggers.items():
            if not tok:
                failures.append(f"{prof_key}.scenario_3c: on-demand trigger {tname} failed to load target module/global")
        if not s3c.get("proMotion120HzCheck", {}).get("consistentOk"):
            failures.append(f"{prof_key}.scenario_3c: #chk120HzProMotion consistency failed ({s3c.get('proMotion120HzCheck')})")

        s3b = pdata["scenarios"]["scenario_3b_chat_seeded_25"]
        if (s3b.get("firstHydrationCount") or 0) < 15:
            failures.append(f"{prof_key}.scenario_3b: firstHydrationCount={s3b.get('firstHydrationCount')} < 15")
        if (s3b.get("paginatedRenderedCount") or 0) < 25:
            failures.append(f"{prof_key}.scenario_3b: paginatedRenderedCount={s3b.get('paginatedRenderedCount')} < 25")
        if not s3b.get("translateBtnFound"):
            failures.append(f"{prof_key}.scenario_3b: .nex-msg-translate-btn not found after opening seeded chat")
        else:
            if s3b.get("translateIconFontSize") != "8px":
                failures.append(f"{prof_key}.scenario_3b: translate icon fontSize={s3b.get('translateIconFontSize')} != 8px")
            if s3b.get("translateIconColor") != "rgb(0, 255, 198)":
                failures.append(f"{prof_key}.scenario_3b: translate icon color={s3b.get('translateIconColor')} != rgb(0, 255, 198)")
            if (s3b.get("translateBtnHeightPx") or 99) >= 24:
                failures.append(f"{prof_key}.scenario_3b: translate btn height={s3b.get('translateBtnHeightPx')}px >= 24px")
        if not s3b.get("messageInputAliasOk"):
            failures.append(f"{prof_key}.scenario_3b: document.getElementById('messageInput') alias failed")
        if not s3b.get("e2eeSkipReplayOk"):
            failures.append(f"{prof_key}.scenario_3b: E2EE skipReplayTrack invariant failed")
        if not s3b.get("lowEndToggleCheck", {}).get("persistOk"):
            failures.append(f"{prof_key}.scenario_3b: #chkLowEndFastMode persistence failed")

        if baseline and prof_key in baseline.get("profiles", {}):
            b_s3a = baseline["profiles"][prof_key]["scenarios"]["scenario_3a_chat_clean_default"]
            if (s3a.get("sameOriginRequestCount") or 0) >= (b_s3a.get("sameOriginRequestCount") or 0):
                failures.append(
                    f"{prof_key}.scenario_3a: sameOriginRequestCount did not decrease "
                    f"({s3a.get('sameOriginRequestCount')} vs baseline {b_s3a.get('sameOriginRequestCount')})"
                )
            if (s3a.get("totalBlockingTimeMs") or 0) > (b_s3a.get("totalBlockingTimeMs") or 0):
                failures.append(
                    f"{prof_key}.scenario_3a: TBT regressed ({s3a.get('totalBlockingTimeMs')}ms vs baseline {b_s3a.get('totalBlockingTimeMs')}ms)"
                )

    return failures


def main() -> int:
    parser = argparse.ArgumentParser(description="NEXCHAT Low-End CDP Profiler")
    parser.add_argument("--mode", choices=("baseline", "post"), required=True)
    parser.add_argument("--dist", default=str(DEFAULT_DIST_DIR))
    parser.add_argument("--browser", default=None)
    parser.add_argument("--baseline", default=str(DEFAULT_BASELINE_PATH))
    parser.add_argument("--out", default=None)
    args = parser.parse_args()

    dist_dir = pathlib.Path(args.dist).resolve()
    if not dist_dir.is_dir() or not (dist_dir / "chat.html").is_file():
        print(f"[ERROR] Invalid dist directory: {dist_dir}", file=sys.stderr)
        return 2

    out_path = pathlib.Path(args.out) if args.out else (
        DEFAULT_BASELINE_PATH if args.mode == "baseline" else DEFAULT_POST_PATH
    )
    out_path.parent.mkdir(parents=True, exist_ok=True)

    browser_exe = find_browser(args.browser)
    cache_mode = "no-store" if args.mode == "baseline" else "etag"
    server, http_port = start_dist_server(dist_dir, cache_mode=cache_mode)
    base_origin = f"http://127.0.0.1:{http_port}"
    debug_port = get_free_port()
    user_data_dir = tempfile.mkdtemp(prefix="nexchat_cdp_")

    proc: Optional[subprocess.Popen[bytes]] = None
    cdp: Optional[CDPClient] = None
    try:
        cmd = [
            browser_exe,
            "--headless=new",
            f"--remote-debugging-port={debug_port}",
            f"--user-data-dir={user_data_dir}",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-background-mode",
            "--disable-background-timer-throttling",
            "--disable-renderer-backgrounding",
            "--autoplay-policy=no-user-gesture-required",
            "about:blank",
        ]
        proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        ws_url = wait_for_cdp_ws(debug_port, timeout=15.0)
        cdp = CDPClient(ws_url)

        profiles = [
            {
                "key": "profile_a_mobile_webview",
                "label": "Low-End Mobile WebView Sim (360x780, dpr=2, Android UA, 4x CPU)",
                "width": 360,
                "height": 780,
                "dpr": 2,
                "mobile": True,
                "userAgent": ANDROID_WEBVIEW_UA,
                "cpuThrottle": 4,
            },
            {
                "key": "profile_b_desktop_app",
                "label": "Low-End Desktop App Sim (1280x820, dpr=1, 4x CPU)",
                "width": 1280,
                "height": 820,
                "dpr": 1,
                "mobile": False,
                "userAgent": None,
                "cpuThrottle": 4,
            },
        ]

        report: Dict[str, Any] = {
            "mode": args.mode,
            "timestampUtc": datetime.now(timezone.utc).isoformat(),
            "browser": browser_exe,
            "distDir": str(dist_dir),
            "cacheMode": cache_mode,
            "staticGate2Checks": run_static_gate2_checks(dist_dir),
            "profiles": {},
        }

        for prof in profiles:
            print(f"[CDP] Running {prof['label']} ...", flush=True)
            s1 = run_scenario_1(cdp, prof, base_origin)
            print(f"  Scenario 1 (cold index.html): DCL={s1['domContentLoadedMs']}ms Load={s1['loadEventMs']}ms TBT={s1['totalBlockingTimeMs']}ms LT={s1['longTaskCount']} Reqs={s1['sameOriginRequestCount']} Errs={s1['uncaughtErrors']}", flush=True)
            s2 = run_scenario_2(cdp, prof, base_origin)
            print(f"  Scenario 2 (fast-splash): redirected={s2['redirectedToChat']} total={s2['redirectTotalMs']}ms Errs={s2['uncaughtErrors']}", flush=True)
            s3a = run_scenario_3a(cdp, prof, base_origin)
            print(f"  Scenario 3a (clean chat.html): lowEnd={s3a['hasNexLowEndClass']}({s3a['lowEndReason']}) glass={s3a['hasLiquidGlassClass']} globalDropBoot={s3a['globalDropLoadedAtBoot']} DCL={s3a['domContentLoadedMs']}ms Load={s3a['loadEventMs']}ms TBT={s3a['totalBlockingTimeMs']}ms LT={s3a['longTaskCount']} Script={s3a['scriptDurationMs']}ms Reqs={s3a['sameOriginRequestCount']} Bytes={s3a['sameOriginTransferBytes']} ScrollP95={s3a['scroll']['p95FrameMs']}ms Errs={s3a['uncaughtErrors']}", flush=True)
            s3b = run_scenario_3b(cdp, prof, base_origin)
            print(f"  Scenario 3b (seeded 25): hydrate={s3b['firstChatHydrationMs']}ms({s3b['firstHydrationCount']}/{s3b['paginatedRenderedCount']}) tBtn={s3b.get('translateBtnFound')}({s3b.get('translateIconFontSize')}) alias={s3b.get('messageInputAliasOk')} e2ee={s3b.get('e2eeSkipReplayOk')} toggle={s3b.get('lowEndToggleCheck',{}).get('persistOk')} Errs={s3b['uncaughtErrors']}", flush=True)
            s3c = run_scenario_3c_gate2_regressions(cdp, prof, base_origin)
            print(f"  Scenario 3c (Gate 2 regressions): cyberHub=({s3c['cyberHubOpenOk']}/{s3c['cyberHubCloseOk']}) triggers={s3c['onDemandTriggers']} proMotion120Hz={s3c['proMotion120HzCheck']['consistentOk']} Errs={s3c['uncaughtErrors']}", flush=True)

            report["profiles"][prof["key"]] = {
                "label": prof["label"],
                "scenarios": {
                    "scenario_1_cold_index": s1,
                    "scenario_2_fast_splash_redirect": s2,
                    "scenario_3a_chat_clean_default": s3a,
                    "scenario_3b_chat_seeded_25": s3b,
                    "scenario_3c_gate2_regressions": s3c,
                },
            }

        out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(f"[CDP] Saved report -> {out_path}")

        if args.mode == "post":
            baseline_data = None
            bpath = pathlib.Path(args.baseline)
            if bpath.is_file():
                baseline_data = json.loads(bpath.read_text(encoding="utf-8"))
            failures = evaluate_post_gates(report, baseline_data)
            if failures:
                print("[GATE FAIL] Post-optimization assertions failed:", file=sys.stderr)
                for f in failures:
                    print(f"  - {f}", file=sys.stderr)
                return 1
            print("[GATE PASS] All post-optimization performance and R2/R3 functional assertions passed!")

        return 0
    finally:
        if cdp is not None:
            cdp.close()
        if proc is not None:
            try:
                proc.terminate()
                proc.wait(timeout=5)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass
        try:
            server.shutdown()
            server.server_close()
        except Exception:
            pass
        shutil.rmtree(user_data_dir, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
