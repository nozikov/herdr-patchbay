import base64, hashlib, json, os, re, socket, stat, sys, time, unicodedata

DEADLINE_S, REQUEST_WAIT_S = 5.0, 1.5
FRAME_MAX, READ_MAX = 1 << 20, 8 << 20
WORDS_MAX, SHOWN_MAX, REASON_MAX = 100 * 1024, 2000, 300
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
HEX64 = re.compile(r"^[0-9a-f]{64}$")
APPROVAL = "item/commandExecution/requestApproval"
RECORDED_PARAMS = frozenset(("kind", "threadId", "turnId", "itemId", "startedAtMs", "environmentId", "reason", "command", "cwd",
                             "commandActions", "proposedExecpolicyAmendment", "availableDecisions"))
RECORDED_ENVIRONMENT = "local"
CHOICES = ("accept", "cancel")
WEBSOCKET_ACCEPT_GUID = b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

class Refused(Exception):
    @property
    def why(self):
        return self.args[0]

UNSHOWABLE_CATEGORIES = ("Cc", "Cf", "Cn", "Co", "Cs", "Zl", "Zp", "Mn", "Mc", "Me")

def shown(s, most=SHOWN_MAX):
    return isinstance(s, str) and 0 < len(s) <= most and not any(
        unicodedata.category(c) in UNSHOWABLE_CATEGORIES or (unicodedata.category(c) == "Zs" and c != " ") for c in s)

def reason_of(p):
    r = p.get("reason")
    if r is None or r == "":
        return ""
    if not isinstance(r, str) or len(r) > REASON_MAX:
        return None
    flat = r.replace("\r", " ").replace("\n", " ").replace("\t", " ")
    return flat if shown(flat, REASON_MAX) else None

def time_left(deadline):
    t = deadline - time.monotonic()
    if t <= 0:
        raise Refused("timeout")
    return t

def xor(data, mask):
    return bytes(c ^ mask[i % 4] for i, c in enumerate(data))

def digest(params):
    rest = {k: v for k, v in params.items() if k != "startedAtMs"}
    return hashlib.sha256(json.dumps(rest, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()

class Link:
    def __init__(self, sock, deadline):
        self.sock, self.buf, self.total, self.n = sock, bytearray(), 0, 0
        self.deadline = deadline
        self.until = self.deadline
        self.thread, self.requests, self.resolved, self.up = None, [], [], False

    def need(self, n):
        while len(self.buf) < n:
            self.sock.settimeout(time_left(min(self.until, self.deadline)))
            try:
                chunk = self.sock.recv(65536)
            except socket.timeout:
                raise Refused("timeout")
            if not chunk:
                raise Refused("closed")
            self.total += len(chunk)
            if self.total > READ_MAX:
                raise Refused("toolarge")
            self.buf += chunk

    def write(self, op, data):
        n, mask = len(data), os.urandom(4)
        head = bytes([0x80 | op])
        if n < 126:
            head += bytes([0x80 | n])
        elif n < 65536:
            head += bytes([0x80 | 126]) + n.to_bytes(2, "big")
        else:
            head += bytes([0x80 | 127]) + n.to_bytes(8, "big")
        self.sock.settimeout(time_left(self.deadline))
        self.sock.sendall(head + mask + xor(data, mask))

    def send(self, obj):
        self.write(1, json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode())

    def handshake(self):
        key = base64.b64encode(os.urandom(16))
        self.sock.settimeout(time_left(self.deadline))
        self.sock.sendall(b"GET / HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                          b"Sec-WebSocket-Key: " + key + b"\r\nSec-WebSocket-Version: 13\r\n\r\n")
        while b"\r\n\r\n" not in self.buf:
            if len(self.buf) > 16384:
                raise Refused("handshake")
            self.need(len(self.buf) + 1)
        end = self.buf.index(b"\r\n\r\n") + 4
        head, self.buf = bytes(self.buf[:end]), self.buf[end:]
        accept = base64.b64encode(hashlib.sha1(key + WEBSOCKET_ACCEPT_GUID).digest())
        lines = head.split(b"\r\n")
        heads = {k.strip().lower(): v.strip() for k, _, v in (h.partition(b":") for h in lines[1:])}
        if not lines[0].startswith(b"HTTP/1.1 101") or heads.get(b"sec-websocket-accept") != accept:
            raise Refused("handshake")
        self.up = True

    def frame(self):
        self.need(2)
        b0, b1 = self.buf[0], self.buf[1]
        n, at = b1 & 0x7F, 2
        if b1 & 0x80 or b0 & 0x70 or (b0 & 0x08 and (not b0 & 0x80 or n > 125)):
            raise Refused("frame")
        if n >= 126:
            at = 4 if n == 126 else 10
            self.need(at)
            n = int.from_bytes(self.buf[2:at], "big")
        if n > FRAME_MAX:
            raise Refused("toolarge")
        self.need(at + n)
        data = bytes(self.buf[at:at + n])
        del self.buf[:at + n]
        return b0 & 0x80, b0 & 0x0F, data

    def message(self):
        parts, kind = bytearray(), None
        while True:
            fin, op, data = self.frame()
            if op == 9:
                self.write(10, data)
                continue
            if op == 8:
                raise Refused("closed")
            if op in (1, 2):
                parts, kind = bytearray(), op
            elif op != 0:
                continue
            parts += data
            if len(parts) > FRAME_MAX:
                raise Refused("toolarge")
            if fin and kind == 1:
                try:
                    obj = json.loads(parts.decode("utf-8"))
                except ValueError:
                    obj = None
                if isinstance(obj, dict):
                    self.note(obj)
                    return obj

    def note(self, obj):
        p = obj.get("params")
        if not isinstance(p, dict) or p.get("threadId") != self.thread:
            return
        if "method" in obj and "id" in obj:
            self.requests.append(obj)
        elif obj.get("method") == "serverRequest/resolved":
            self.resolved.append(p.get("requestId"))

    def call(self, method, params):
        self.n += 1
        rid = "herdr-chat-%d" % self.n
        self.send({"jsonrpc": "2.0", "id": rid, "method": method, "params": params})
        while True:
            obj = self.message()
            if obj.get("id") == rid and "method" not in obj:
                if not isinstance(obj.get("result"), dict):
                    raise Refused("error")
                return obj["result"]

    def pump(self, seconds, done):
        self.until = time.monotonic() + seconds
        try:
            while not done():
                self.message()
        except Refused as r:
            if r.why != "timeout" or time.monotonic() >= self.deadline:
                raise
        finally:
            self.until = self.deadline
        return done()

    def close(self):
        try:
            if self.up:
                self.write(8, (1000).to_bytes(2, "big"))
        except Exception:
            pass

def join(link, thread):
    link.thread = thread
    link.call("initialize", {"clientInfo": {"name": "patchbay-chat", "title": "Patchbay chat", "version": "1"},
                             "capabilities": {"experimentalApi": True}})
    link.send({"jsonrpc": "2.0", "method": "initialized"})
    loaded = link.call("thread/loaded/list", {}).get("data")
    if not isinstance(loaded, list) or thread not in loaded:
        raise Refused("closed")
    status = link.call("thread/resume", {"threadId": thread, "excludeTurns": True}).get("thread", {}).get("status")
    return status.get("type") if isinstance(status, dict) else None

def request_of(obj):
    p, rid = obj.get("params"), obj.get("id")
    if obj.get("method") != APPROVAL or isinstance(rid, bool) or not isinstance(rid, (int, str)) or len(json.dumps(rid)) > 64:
        return None
    if not set(p) <= RECORDED_PARAMS or p.get("kind") != "command" or p.get("environmentId") != RECORDED_ENVIRONMENT:
        return None
    item, command, cwd, decisions, reason = p.get("itemId"), p.get("command"), p.get("cwd"), p.get("availableDecisions"), reason_of(p)
    if reason is None or not (shown(item, 200) and shown(command) and shown(cwd)):
        return None
    choices = [c for c in CHOICES if isinstance(decisions, list) and c in decisions]
    if not choices:
        return None
    return {"id": rid, "item": item, "thread": p["threadId"], "kind": "command", "command": command, "cwd": cwd,
            "reason": reason, "hash": digest(p), "choices": choices}

def status(link, thread):
    try:
        st = join(link, thread)
    except Refused as r:
        if r.why == "closed":
            return {"ok": True, "open": False, "pending": None}
        raise
    if st != "idle":
        link.pump(REQUEST_WAIT_S, lambda: link.requests)
    ids = {json.dumps(r.get("id")) for r in link.requests}
    pending = request_of(link.requests[0]) if len(ids) == 1 else None
    return {"ok": True, "open": True, "pending": pending}

def turn(link, thread, words, state):
    if join(link, thread) != "idle":
        raise Refused("busy")
    data = link.call("thread/turns/list", {"threadId": thread, "limit": 1, "sortDirection": "desc"}).get("data")
    if not isinstance(data, list) or (data and not isinstance(data[0], dict)):
        raise Refused("unknown")
    if data and data[0].get("status") == "inProgress":
        raise Refused("busy")
    state["sent"] = True
    res = link.call("turn/start", {"threadId": thread, "input": [{"type": "text", "text": words, "text_elements": []}]})
    if not isinstance(res.get("turn"), dict):
        raise Refused("unknown")
    return {"ok": True}

def answer(link, thread, rid_text, item, choice, hash_hex, state):
    join(link, thread)

    def same():
        for r in link.requests:
            q = request_of(r)
            if (q and json.dumps(q["id"]) == rid_text and q["item"] == item and q["hash"] == hash_hex and choice in q["choices"]
                    and q["id"] not in link.resolved):
                return r
        return None
    if not link.pump(REQUEST_WAIT_S, same):
        raise Refused("changed")
    rid = same()["id"]
    state["sent"] = True
    link.send({"jsonrpc": "2.0", "id": rid, "result": {"decision": choice}})
    if not link.pump(REQUEST_WAIT_S, lambda: rid in link.resolved):
        raise Refused("unconfirmed")
    return {"ok": True}

def socket_path():
    home = os.environ.get("CODEX_HOME") or os.path.join(os.path.expanduser("~"), ".codex")
    path = os.path.join(home, "app-server-control", "app-server-control.sock")
    uid = os.getuid()
    try:
        real = os.path.realpath(path)
        st, ln = os.stat(real), os.lstat(path)
        dirs = [os.stat(os.path.dirname(x)) for x in (path, real)]
    except OSError:
        raise Refused("nosocket")
    if not stat.S_ISSOCK(st.st_mode) or st.st_uid != uid or ln.st_uid != uid:
        raise Refused("nosocket")
    if any(d.st_uid != uid or d.st_mode & 0o022 for d in dirs):
        raise Refused("nosocket")
    return real

def connect(deadline):
    real = socket_path()
    sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    sock.settimeout(time_left(deadline))
    try:
        sock.connect(real)
    except OSError:
        sock.close()
        raise Refused("nosocket")
    return sock

def words_of(b64):
    try:
        words = base64.b64decode(b64.encode("ascii"), validate=True).decode("utf-8") if len(b64) <= WORDS_MAX else ""
    except (ValueError, UnicodeError):
        words = ""
    if not words.strip():
        raise Refused("args")
    return words

def checked(argv):
    n = {"status": 2, "turn": 3, "answer": 6}.get(argv[0] if argv else None)
    if n is None or len(argv) != n or not UUID.match(argv[1]):
        raise Refused("args")
    if argv[0] == "turn":
        words = words_of(argv[2])
        return lambda link, state: turn(link, argv[1], words, state)
    if argv[0] == "answer":
        rid, item, choice, hash_hex = argv[2:]
        if len(rid) > 64 or not 0 < len(item) <= 200 or choice not in CHOICES or not HEX64.match(hash_hex):
            raise Refused("args")
        return lambda link, state: answer(link, argv[1], rid, item, choice, hash_hex, state)
    return lambda link, _state: status(link, argv[1])

def run(argv, state, open_socket=connect):
    sock, deadline = None, time.monotonic() + DEADLINE_S
    try:
        act = checked(argv)
        sock = open_socket(deadline)
        link = Link(sock, deadline)
        try:
            link.handshake()
            out = act(link, state)
        finally:
            link.close()
    except Refused as r:
        out = {"ok": False, "why": r.why}
    except Exception as e:
        out = {"ok": False, "why": "error:" + type(e).__name__}
    finally:
        if sock is not None:
            sock.close()
    if argv[:1] in (["turn"], ["answer"]):
        out["sent"] = state["sent"]
    return out

def main():
    sys.stdout.write('{"stage":"go"}\n')
    sys.stdout.flush()
    state = {"sent": False}
    try:
        out = run(sys.argv[1:], state)
    except BaseException as e:
        out = {"ok": False, "why": "error:" + type(e).__name__, "sent": state["sent"]}
    sys.stdout.write(json.dumps(out) + "\n")
    return 0

if __name__ == "__main__":
    sys.exit(main())
