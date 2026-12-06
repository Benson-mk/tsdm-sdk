"""Replay the packaged Python and curl snippets using a fictitious loopback forum."""

import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import parse_qsl, urlsplit

import requests


class Forum(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def exchange(self):
        url = urlsplit(self.path)
        query = dict(parse_qsl(url.query))
        body = dict(parse_qsl(self.rfile.read(int(self.headers.get("Content-Length", "0"))).decode()))
        self.server.received.append({
            "method": self.command, "path": url.path, "query": query, "body": body,
            "ajax": self.headers.get("X-Requested-With"),
            "session": self.headers.get("Cookie"),
        })
        answer = b""
        status = 200
        content_type = "application/json"
        if url.path == "/plugin.php" and query.get("id") == "tsdmapp:api":
            action = query.get("action")
            status, data = self.server.online_plan.get(action, (400, {}))
            if action == "status" and self.server.replace_cookie_jar:
                self.server.replace_cookie_jar()
            if isinstance(data, str):
                content_type = "text/html"
                answer = data.encode()
            else:
                answer = json.dumps(data).encode()
        elif url.path == "/misc.php":
            content_type = "text/xml"
            answer = b"<root><![CDATA[Fictional Birch]]></root>"
        elif query.get("op") == "redirect":
            status = 302
        elif self.command == "POST" and query.get("mod") == "spacecp":
            answer = b'{"type":"result","schema":13,"uid":101,"kind":"handle"}'
        elif query.get("mod") == "spacecp":
            content_type = "text/xml"
            answer = b"<root><![CDATA[<form method=post></form>]]></root>"
        elif query.get("id") == "atplus:search":
            answer = b'{"ok":1,"recent":[],"friends":[]}' if body.get("op") == "init" else b'{"ok":1,"list":[]}'
        else:
            answer = b'{"ok":1,"uid":101}'
        self.send_response(status)
        if status == 302:
            self.send_header("Location", "/unexpected")
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(answer)))
        self.end_headers()
        self.wfile.write(answer)

    do_GET = exchange
    do_POST = exchange


def snippets(archive):
    with tarfile.open(archive) as pack:
        guide = pack.extractfile("package/docs/members.md").read().decode()
    return tuple(re.findall(rf"^```{language}\n([\s\S]+?)^```$", guide, re.M)[0] for language in ("python", "sh"))


def main():
    archive = Path(sys.argv[1])
    python, shell = snippets(archive)
    helpers = {}
    exec(compile(python, "members-guide.md", "exec"), helpers)
    forum = ThreadingHTTPServer(("127.0.0.1", 0), Forum)
    forum.received = []
    forum.online_plan = {}
    forum.replace_cookie_jar = None
    thread = Thread(target=forum.serve_forever, daemon=True)
    thread.start()
    root = f"http://127.0.0.1:{forum.server_port}"
    session = requests.Session()
    session.trust_env = False
    session.cookies.set("controlled", "fictional")
    cookies = TemporaryDirectory(prefix="member-guide-")
    jar = Path(cookies.name, "forum.cookies")

    def write_cookie(value):
        jar.write_text(f"# Netscape HTTP Cookie File\n127.0.0.1\tFALSE\t/\tFALSE\t0\tcontrolled\t{value}\n")
        jar.chmod(0o600)

    write_cookie("fictional")
    env = {**os.environ, "FORUM_ORIGIN": root, "FORUM_COOKIE_JAR": str(jar), "TMPDIR": cookies.name, "NO_PROXY": "127.0.0.1", "no_proxy": "127.0.0.1"}
    expected = []

    def shell_call(command, *args):
        return subprocess.check_output(["sh", "-c", shell + f'\n{command} "$@"', command, *args], env=env)

    def urlencoded(fields):
        return [part for key, value in fields.items() for part in ("--data-urlencode", f"{key}={value}")]

    def exchange(method, path, query, body=None):
        entry = {"method": method, "path": "/" + path, "query": query, "body": body or {}, "ajax": "XMLHttpRequest", "session": "controlled=fictional"}
        expected.extend([entry, entry])

    try:
        reads = [
            {"uid": "204"}, {"username": "Fictional Birch"},
            {"do": "friend", "uid": "101"}, {"do": "friend", "uid": "204"},
            {"do": "friend", "uid": "101", "group": "1"},
            {"do": "friend", "view": "visitor"},
            {"do": "friend", "view": "online", "type": "member"},
            {"do": "favorite", "type": "forum"}, {"do": "favorite", "type": "thread"},
        ]
        for read in reads:
            query = {"mod": "space", **read}
            wire = {**query, "tsdmapp": "json", "nodoc": "1"}
            assert helpers["page"](session, root, "home.php", query).json() == {"ok": 1, "uid": 101}
            assert json.loads(shell_call("get_page", "home.php", *urlencoded(wire))) == {"ok": 1, "uid": 101}
            exchange("GET", "home.php", wire)

        for text, body, field in [(None, {"op": "init"}, "recent"), ("Fictional Birch", {"op": "search", "q": "Fictional Birch"}, "list")]:
            assert helpers["atplus"](session, root, text).json()[field] == []
            assert json.loads(shell_call("atplus", *urlencoded(body)))[field] == []
            exchange("POST", "plugin.php", {"id": "atplus:search"}, body)
        stock = {"mod": "getatuser", "inajax": "1"}
        native = b"<root><![CDATA[Fictional Birch]]></root>"
        assert helpers["stock_mentions"](session, root).content == native
        assert shell_call("get_page", "misc.php", *urlencoded(stock)) == native
        exchange("GET", "misc.php", stock)

        friend = {"mod": "spacecp", "ac": "friend", "op": "add", "uid": "204"}
        forms = [
            (friend, {"handlekey": "addfriendhk_204"}, {"addsubmit": "true", "gid": "1", "note": "Hello"}, True),
            (friend, {"handlekey": "afr_204", "infloat": "yes", "from": "notice"}, {"add2submit": "true", "gid": "1", "from": "notice"}, True),
        ]
        for kind, record_id in [("forum", "502"), ("thread", "501")]:
            favorite = {"mod": "spacecp", "ac": "favorite", "type": kind}
            forms += [
                ({**favorite, "id": "44"}, {"infloat": "yes", "handlekey": "k_favorite"}, {"favoritesubmit": "true", "description": "Saved"}, True),
                ({**favorite, "op": "delete", "favid": record_id}, {"infloat": "yes", "handlekey": "favdelete"}, {"deletesubmit": "true"}, False),
            ]
        for route, fields, body, v4 in forms:
            dialog = {**route, **fields, "inajax": "1", "tsdmapp": "json"}
            if v4:
                dialog.update(tsdmform="1", tsdmv="4", nodoc="1")
            assert "<form" in helpers["page"](session, root, "home.php", dialog, structured=False).text
            assert b"<form" in shell_call("get_page", "home.php", *urlencoded(dialog))
            exchange("GET", "home.php", dialog)
            query = {**route, "inajax": "1", "tsdmapp": "json", **({"tsdmv": "4"} if v4 else {})}
            body = {"formhash": "fictional_token", "handlekey": fields["handlekey"], **body}
            action = "home.php?" + "&".join(f"{key}={value}" for key, value in query.items())
            assert helpers["submit"](session, root, action, body).json()["schema"] == 13
            assert json.loads(shell_call("submit_form", action, *urlencoded(body)))["schema"] == 13
            exchange("POST", "home.php", query, body)

        assert helpers["submit"](session, root, "home.php?op=redirect", {}).status_code == 302
        assert shell_call("submit_form", "home.php?op=redirect") == b""
        exchange("POST", "home.php", {"op": "redirect"})
        assert forum.received == expected

        status = {"ok": 1, "uid": 101, "api": 1, "version": "4.2.0", "actions": ["status", "online"], "online": 1}
        member = {"uid": 204, "username": "Fictional Birch", "invisible": 0}
        hidden = {"uid": 205, "username": "Fictional Ash", "invisible": 1}
        online = {"ok": 1, "type": "online", "schema": 79, "scope": "members", "uid": 101,
                  "page": 1, "perpage": 50, "has_more": 0, "members": []}
        forum.online_plan = {"status": (200, status), "online": (200, online)}
        forum.replace_cookie_jar = lambda: write_cookie("replacement")
        start = len(forum.received)
        assert json.loads(shell_call("online_members", "101"))["visibleMemberIds"] == []
        snapshot_trace = forum.received[start:]
        assert [row["query"]["action"] for row in snapshot_trace] == ["status", "online"]
        assert [row["session"] for row in snapshot_trace] == ["controlled=fictional"] * 2, snapshot_trace
        forum.replace_cookie_jar = None
        write_cookie("fictional")
        assert list(Path(cookies.name).iterdir()) == [jar]
        cases = [
            ("first page", 1, (200, status), (200, {**online, "has_more": 1, "members": [member]}),
             {"page": 1, "nextPage": 2, "visibleMemberIds": ["204"]}, True),
            ("privileged second page", 2, (200, status), (200, {**online, "page": 2,
              "see_invisible": 1, "total": 3, "members": [hidden]}), {"page": 2, "nextPage": None, "visibleMemberIds": ["205"]}, True),
            ("valid empty", 1, (200, status), (200, online),
             {"page": 1, "nextPage": None, "visibleMemberIds": []}, True),
            ("online flag without a status action array", 1,
             (200, {key: value for key, value in status.items() if key != "actions"}), (200, online), None, False),
            ("contradictory total and continuation", 1, (200, status),
             (200, {**online, "members": [member], "total": 1, "has_more": 1}), None, True),
            ("zero numeric UID", 1, (200, status), (200, {**online, "members": [{**member, "uid": 0}]}), None, True),
            ("missing capability", 1, (200, {**status, "online": 0}), (200, online), None, False),
            ("wrong capability viewer", 1, (200, {**status, "uid": 102}), (200, online), None, False),
            ("capability redirected", 1, (302, status), (200, online), None, False),
            ("wrong list viewer", 1, (200, status), (200, {**online, "uid": 102}), None, True),
            ("wrong list page", 2, (200, status), (200, online), None, True),
            ("unqualified invisible row", 1, (200, status), (200, {**online, "members": [hidden]}), None, True),
            ("malformed row", 1, (200, status), (200, {**online, "members": [{"uid": 204}]}), None, True),
            ("challenge HTML", 1, (200, status), (403, "<html><title>Just a moment</title></html>"), None, True),
        ]
        online_observed = {}
        for name, number, capability, listed, answer, expected_list in cases:
            forum.online_plan = {"status": capability, "online": listed}
            start = len(forum.received)
            query = {"id": "tsdmapp:api", "action": "online", "scope": "members"}
            if number > 1:
                query["page"] = str(number)
            wire = [{"id": "tsdmapp:api", "action": "status"}] + ([query] if expected_list else [])
            try:
                python_result = helpers["online_members"](session, root, "101", number)
            except ValueError:
                python_result = None
            shell_result = subprocess.run(["sh", "-c", shell + '\nonline_members "$@"', "online_members",
                                           "101", str(number)], env=env, capture_output=True, timeout=20)
            curl_result = json.loads(shell_result.stdout) if shell_result.returncode == 0 else None
            assert python_result == curl_result == answer, (name, python_result, shell_result)
            assert bool(shell_result.stdout) == (answer is not None), (name, shell_result)
            trace = forum.received[start:]
            for call, fields in zip(trace, wire * 2, strict=True):
                assert call == {"method": "GET", "path": "/plugin.php", "query": fields,
                                "body": {}, "ajax": "XMLHttpRequest", "session": "controlled=fictional"}, (name, call)
            online_observed[name] = {"result": python_result, "perLanguageTrace": trace[:len(wire)]}

        scoped_observed = {}
        batch = [str(200 + index) for index in range(100)]
        scoped_cases = [
            ("friends visible rows", "friends", None, status,
             {"see_invisible": 1, "members": [hidden]}, ["205"], True, True),
            ("friends qualified empty", "friends", None, status, {}, [], True, True),
            ("selected UID absent from visible results", "uids", ["204", "205"], status,
             {"members": [member]}, ["204"], True, True),
            ("selected UID qualified empty", "uids", ["204"], status, {}, [], True, True),
            ("100 IDs", "uids", batch, status, {"members": [member]}, ["204"], True, True),
            ("101 IDs", "uids", [*batch, "300"], status, {}, None, False, False),
            ("missing ID", "uids", [], status, {}, None, False, False),
            ("invalid ID", "uids", ["0"], status, {}, None, False, False),
            ("unsupported friends capability", "friends", None, {**status, "online": 0}, {}, None, True, False),
            ("wrong selected viewer", "uids", ["204"], status, {"uid": 102}, None, True, True),
            ("wrong response scope", "friends", None, status, {"scope": "uids"}, None, True, True),
            ("unqualified friends continuation", "friends", None, status, {"has_more": 1}, None, True, True),
            ("out-of-set row", "uids", ["204"], status, {"members": [member, hidden], "see_invisible": 1},
             None, True, True),
        ]
        for name, scope, uids, capability, fields, ids, expected_status, expected_list in scoped_cases:
            page = {**online, "scope": scope, **fields}
            if "has_more" not in fields:
                del page["has_more"]
            del page["page"], page["perpage"]
            forum.online_plan = {"status": (200, capability), "online": (200, page)}
            start = len(forum.received)
            wire = [{"id": "tsdmapp:api", "action": "status"}] if expected_status else []
            if expected_list:
                wire.append({"id": "tsdmapp:api", "action": "online", "scope": scope})
                if uids is not None:
                    wire[-1]["uids"] = ",".join(uids)
            try:
                python_result = helpers["online_members"](session, root, "101", scope=scope, uids=uids)
            except ValueError:
                python_result = None
            shell_result = subprocess.run(["sh", "-c", shell + '\nonline_members "$@"', "online_members",
                                           "101", scope, *(uids or [])], env=env, capture_output=True, timeout=20)
            curl_result = json.loads(shell_result.stdout) if shell_result.returncode == 0 else None
            answer = {"scope": scope, "visibleMemberIds": ids} if ids is not None else None
            assert python_result == curl_result == answer, (name, python_result, shell_result)
            assert bool(shell_result.stdout) == (answer is not None), (name, shell_result)
            trace = forum.received[start:]
            for call, fields in zip(trace, wire * 2, strict=True):
                assert call == {"method": "GET", "path": "/plugin.php", "query": fields,
                                "body": {}, "ajax": "XMLHttpRequest", "session": "controlled=fictional"}, (name, call)
            scoped_observed[name] = {"result": python_result, "perLanguageTrace": trace[:len(wire)]}

        assert list(Path(cookies.name).iterdir()) == [jar]
        print(json.dumps({
            "evidence": "packaged direct HTTP helpers against a controlled loopback forum",
            "archiveSHA256": hashlib.sha256(archive.read_bytes()).hexdigest(),
            "python": sys.version.split()[0], "requests": requests.__version__,
            "curl": subprocess.check_output(["curl", "--version"], text=True).splitlines()[0],
            "expected": "each exchange twice, once per language, with exact query, form body and fixture session",
            "observed": expected[::2],
            "online": online_observed,
            "shellSessionSnapshot": snapshot_trace,
            "onlineScopes": scoped_observed,
            "snippetSHA256": {"python": hashlib.sha256(python.encode()).hexdigest(),
                              "curl": hashlib.sha256(shell.encode()).hexdigest()},
            "requestCount": len(forum.received),
            "redirectsFollowed": 0,
        }, ensure_ascii=False, indent=2))
    finally:
        cookies.cleanup()
        forum.shutdown()
        forum.server_close()
        thread.join()


if __name__ == "__main__":
    main()
