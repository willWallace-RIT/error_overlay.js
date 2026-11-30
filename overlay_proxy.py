import argparse
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin
from urllib.request import Request, urlopen

DEFAULT_OVERLAY_URL = (
    "https://raw.githubusercontent.com/willWallace-RIT/error_overlay.js/main/error_overlay.js"
)
LOCAL_OVERLAY_ROUTE = "error_overlay.js"

HOP_BY_HOP_HEADERS = {
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailers",
    "transfer-encoding",
    "upgrade",
}


class ProxyState:
    def __init__(
        self,
        target_url: str,
        overlay_enabled: bool = True,
        overlay_url: str = DEFAULT_OVERLAY_URL,
        overlay_file: str | None = None,
        inline_script: bool = False,
    ):
        self.target_url = target_url.rstrip("/") + "/"
        self.overlay_enabled = overlay_enabled
        self.overlay_url = overlay_url
        self.overlay_file = Path(overlay_file) if overlay_file else None
        self.inline_script = inline_script
        self._cached_script_bytes: bytes | None = None
        self._lock = threading.Lock()

    def get_overlay_enabled(self) -> bool:
        with self._lock:
            return self.overlay_enabled

    def toggle_overlay(self) -> bool:
        with self._lock:
            self.overlay_enabled = not self.overlay_enabled
            return self.overlay_enabled

    def get_script_bytes(self) -> bytes:
        with self._lock:
            if self.overlay_file is not None:
                return self.overlay_file.read_bytes()

            if self._cached_script_bytes is not None:
                return self._cached_script_bytes

            req = Request(
                self.overlay_url,
                headers={"User-Agent": "mobile-console-proxy/1.0"},
            )
            with urlopen(req, timeout=15) as resp:
                data = resp.read()
            self._cached_script_bytes = data
            return data

    def build_script_tag(self) -> str:
        if self.inline_script:
            raw_js = self.get_script_bytes().decode("utf-8", errors="replace")
            # Prevent premature closing if the JS source contains "</script>"
            safe_js = raw_js.replace("</script>", "<\\/script>")
            return (
                '<script data-error-overlay-proxy="true" data-mode="inline">\n'
                f"{safe_js}\n"
                "</script>"
            )

        if self.overlay_file is not None:
            src = LOCAL_OVERLAY_ROUTE
        else:
            src = self.overlay_url

        return (
            '<script data-error-overlay-proxy="true" '
            f'src="{src}" defer></script>'
        )


def inject_html(html_bytes: bytes, snippet: str, encoding: str = "utf-8") -> bytes:
    try:
        text = html_bytes.decode(encoding, errors="replace")
    except LookupError:
        text = html_bytes.decode("utf-8", errors="replace")

    if "</body>" in text:
        idx = text.rfind("</body>")
        text = text[:idx] + "\n" + snippet + "\n" + text[idx:]
    elif "</html>" in text:
        idx = text.rfind("</html>")
        text = text[:idx] + "\n" + snippet + "\n" + text[idx:]
    else:
        text = text + "\n" + snippet

    try:
        return text.encode(encoding, errors="replace")
    except LookupError:
        return text.encode("utf-8", errors="replace")


def make_handler(state: ProxyState):
    class ErrorOverlayProxyHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt, *args):
            print(f"[proxy] {self.address_string()} - {fmt % args}")

        def _send_bytes(self, status: int, content_type: str, body: bytes):
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _handle_control(self):
            path_only = self.path.split("?", 1)[0]

            if path_only == LOCAL_OVERLAY_ROUTE:
                try:
                    js_bytes = state.get_script_bytes()
                    self._send_bytes(200, "application/javascript; charset=utf-8", js_bytes)
                except Exception as exc:
                    msg = f"// Failed to load error_overlay.js: {exc}".encode("utf-8")
                    self._send_bytes(502, "application/javascript; charset=utf-8", msg)
                return

            if path_only == "/___proxy/toggle":
                enabled = state.toggle_overlay()
            else:
                enabled = state.get_overlay_enabled()

            source_label = (
                f"Local file: {state.overlay_file}"
                if state.overlay_file is not None
                else f"URL: {state.overlay_url}"
            )
            mode_label = "Inline" if state.inline_script else "Script tag"

            body = f"""<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Error Overlay Proxy</title>
  <style>
    body {{ font-family: system-ui, sans-serif; margin: 24px; background: #14161a; color: #f1f3f5; }}
    button {{ font-size: 16px; padding: 10px 18px; border-radius: 6px; border: 0; cursor: pointer; }}
    .on {{ background: #2b8a3e; color: white; }}
    .off {{ background: #495057; color: white; }}
    code {{ background: #212529; padding: 2px 6px; border-radius: 4px; word-break: break-all; }}
  </style>
</head>
<body>
  <h2>Local Error Overlay Proxy</h2>
  <p>Upstream target: <code>{state.target_url}</code></p>
  <p>Overlay source: <code>{source_label}</code></p>
  <p>Injection mode: <strong>{mode_label}</strong></p>
  <p>Injection status: <strong>{"ENABLED" if enabled else "DISABLED"}</strong></p>
  <form method="POST" action="/___proxy/toggle">
    <button class="{"on" if enabled else "off"}" type="submit">
      {"Disable Injection" if enabled else "Enable Injection"}
    </button>
  </form>
  <p style="margin-top:16px;"><a href="/" style="color:#74c0fc;">Open proxied app</a></p>
</body>
</html>""".encode("utf-8")

            self._send_bytes(200, "text/html; charset=utf-8", body)

        def _forward(self):
            if self.path.startswith("/___proxy"):
                self._handle_control()
                return

            rel_path = self.path.lstrip("/")
            upstream_url = urljoin(state.target_url, rel_path)

            content_length = int(self.headers.get("Content-Length", "0") or "0")
            req_body = self.rfile.read(content_length) if content_length > 0 else None

            forward_headers = {}
            for k, v in self.headers.items():
                lk = k.lower()
                if lk in HOP_BY_HOP_HEADERS or lk in ("host", "accept-encoding", "content-length"):
                    continue
                forward_headers[k] = v
            forward_headers["Accept-Encoding"] = "identity"

            req = Request(upstream_url, data=req_body, headers=forward_headers, method=self.command)

            try:
                with urlopen(req, timeout=15) as resp:
                    status = resp.status
                    resp_headers = list(resp.getheaders())
                    body = resp.read()
            except HTTPError as err:
                status = err.code
                resp_headers = list(err.headers.items()) if err.headers else []
                body = err.read() if err.fp else b""
            except URLError as err:
                msg = f"Upstream connection failed ({upstream_url}): {err.reason}".encode("utf-8")
                self._send_bytes(502, "text/plain; charset=utf-8", msg)
                return

            content_type = ""
            for k, v in resp_headers:
                if k.lower() == "content-type":
                    content_type = v
                    break

            if "text/html" in content_type.lower() and state.get_overlay_enabled():
                charset = "utf-8"
                if "charset=" in content_type.lower():
                    charset = content_type.lower().split("charset=", 1)[1].split(";", 1)[0].strip()
                try:
                    snippet = state.build_script_tag()
                    body = inject_html(body, snippet, encoding=charset)
                except Exception as exc:
                    print(f"[proxy] Warning: failed to build overlay snippet: {exc}")

            self.send_response(status)
            for k, v in resp_headers:
                lk = k.lower()
                if lk in HOP_BY_HOP_HEADERS or lk in ("content-length", "content-encoding"):
                    continue
                self.send_header(k, v)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            self._forward()

        def do_POST(self):
            self._forward()

        def do_PUT(self):
            self._forward()

        def do_DELETE(self):
            self._forward()

        def do_PATCH(self):
            self._forward()

        def do_HEAD(self):
            self._forward()

        def do_OPTIONS(self):
            self._forward()

    return ErrorOverlayProxyHandler


def main():
    parser = argparse.ArgumentParser(
        description="Local reverse proxy with toggleable error_overlay.js injection."
    )
    parser.add_argument("--target", default="http://127.0.0.1:8000", help="Local upstream URL")
    parser.add_argument("--host", default="0.0.0.0", help="Bind address")
    parser.add_argument("--port", type=int, default=8080, help="Proxy listen port")
    parser.add_argument(
        "--overlay-url",
        default=DEFAULT_OVERLAY_URL,
        help="Raw JS URL for error_overlay.js",
    )
    parser.add_argument(
        "--overlay-file",
        default=None,
        help="Path to a local error_overlay.js file (served via /___proxy/error_overlay.js or inlined)",
    )
    parser.add_argument(
        "--inline",
        action="store_true",
        help="Inline the JS source directly into HTML instead of emitting a src tag",
    )
    parser.add_argument(
        "--off",
        action="store_true",
        help="Start with overlay injection disabled",
    )
    args = parser.parse_args()

    state = ProxyState(
        target_url=args.target,
        overlay_enabled=not args.off,
        overlay_url=args.overlay_url,
        overlay_file=args.overlay_file,
        inline_script=args.inline,
    )
    server = ThreadingHTTPServer((args.host, args.port), make_handler(state))
    print(f"Proxying {state.target_url} on http://{args.host}:{args.port}")
    print(f"Toggle UI: http://<your-lan-ip>:{args.port}/___proxy")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
