from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
from urllib.parse import parse_qs, urlsplit

readme, fixture_root = map(Path, sys.argv[1:])
examples = dict(re.findall(r"(?ms)^```(\w+)\n(.*?)^```$", readme.read_text()))
fixtures = {
    ("forumdisplay", "2"): "forum_fid2.html",
    ("viewthread", "9199345"): "thread_plain.html",
}
observed = []
blocked = {}

class Guides(BaseHTTPRequestHandler):
    def do_GET(self):
        target = urlsplit(self.path)
        query = parse_qs(target.query)
        route = (query.get("mod", [None])[0], (query.get("fid") or query.get("tid") or [None])[0])
        name = fixtures.get(route)
        if target.path != "/forum.php" or not name or self.headers.get("Cookie") or self.headers.get("Authorization"):
            self.send_error(400)
            return
        observed.append(route)
        if route in blocked:
            status, headers = blocked[route]
            self.send_response(status)
            for key, value in headers.items():
                self.send_header(key, value)
            self.end_headers()
            self.wfile.write(b"<title>Unavailable</title>")
            return
        body = (fixture_root / "tsdmapp" / name).read_bytes()
        self.send_response(200)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(body)

with ThreadingHTTPServer(("127.0.0.1", 0), Guides) as server, tempfile.TemporaryDirectory() as directory:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}"
    env = {**os.environ, "FORUM_ORIGIN": origin, "BOARD_ID": "2", "NO_PROXY": "127.0.0.1"}
    try:
        python = subprocess.check_output([sys.executable, "-c", examples["python"]], env=env, text=True).strip()
        assert python == "2 9199345", python
        curl = re.findall(r"(?ms)^```sh\n(.*?)^```$", readme.read_text())[-1]
        curl = curl.replace("FORUM_ORIGIN=https://www.tsdm39.com\nBOARD_ID=17\n", "")
        first, second = curl.split("# Set THREAD_URL", 1)
        board_status = subprocess.check_output(["sh", "-ec", first], cwd=directory, env=env, text=True).strip()
        from bs4 import BeautifulSoup
        from urllib.parse import urljoin
        board = Path(directory, "board.html").read_bytes()
        thread = BeautifulSoup(board, "html.parser").select_one("#threadlisttableid a.kmtit")["href"]
        env["THREAD_URL"] = urljoin(origin, thread)
        thread_status = subprocess.check_output(["sh", "-ec", "# Set THREAD_URL" + second], cwd=directory, env=env, text=True).strip()
        assert [board_status, thread_status] == ["200", "200"]
        assert Path(directory, "thread.html").read_bytes() == (fixture_root / "tsdmapp/thread_plain.html").read_bytes()
        assert board == (fixture_root / "tsdmapp/forum_fid2.html").read_bytes()
        assert observed == list(fixtures) * 2
        success = observed.copy()
        diagnostics = []
        board_route, thread_route = fixtures
        for status, route, reason, ray in [
            (503, board_route, "site-challenge", "abcdef-HKG"),
            (429, thread_route, "limited", "fedcba-HKG"),
        ]:
            headers = {"CF-Ray": ray, "Retry-After": "17"}
            if status == 503:
                headers["cf-mitigated"] = "challenge"
            blocked[route] = (status, headers)
            observed.clear()
            stopped = subprocess.run([sys.executable, "-c", examples["python"]], env=env, text=True, capture_output=True)
            assert stopped.returncode == 1, stopped.stderr
            assert f"GET {reason} ({status})" in stopped.stderr, stopped.stderr
            assert all(value in stopped.stderr for value in (ray, "17")), stopped.stderr
            assert observed == ([board_route] if route == board_route else [board_route, thread_route]), observed
            python_requests = observed.copy()
            observed.clear()
            curl_step = first if route == board_route else "# Set THREAD_URL" + second
            stopped_curl = subprocess.run(["sh", "-ec", curl_step], cwd=directory, env=env, text=True, capture_output=True)
            assert stopped_curl.returncode == 22 and stopped_curl.stdout.strip() == str(status), stopped_curl
            dump = Path(directory, "board.headers" if route == board_route else "thread.headers").read_text()
            assert all(f"{key}: {value}" in dump for key, value in headers.items()), dump
            assert observed == [route], observed
            diagnostics.append({"status": status, "python": reason, "headers": headers, "pythonRequests": python_requests, "curlRequests": observed.copy()})
            blocked.clear()
        print(json.dumps({"python": python, "curl": [board_status, thread_status], "requests": success, "diagnostics": diagnostics}))
    finally:
        server.shutdown()
