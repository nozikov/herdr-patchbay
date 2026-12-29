import base64, glob, hashlib, json, os, pathlib, re, shutil, subprocess, sys

WORDS_MAX = 100 * 1024
SHOWN_MAX = 2000
REASON_MAX = 300
CALL_TIMEOUT_S = 10


def binary():
    found = shutil.which("opencode")
    if found:
        return found
    for p in sorted(glob.glob(str(pathlib.Path.home() / ".nvm/versions/node/*/bin/opencode")), reverse=True):
        if os.access(p, os.X_OK):
            return p
    for p in ("/opt/homebrew/bin/opencode", "/usr/local/bin/opencode"):
        if os.access(p, os.X_OK):
            return p
    return None


OC = binary()


def api(method, path, body=None):
    if not OC:
        return None
    args = [OC, "api", method, path]
    if body is not None:
        args += ["--data", json.dumps(body, ensure_ascii=False)]
    try:
        r = subprocess.run(args, capture_output=True, text=True, timeout=CALL_TIMEOUT_S)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if r.returncode != 0:
        return None
    if not r.stdout.strip() and method != "get":
        return True
    try:
        out = json.loads(r.stdout)
    except ValueError:
        return None
    return out.get("data") if isinstance(out, dict) else None


def shown(s, most=SHOWN_MAX):
    return isinstance(s, str) and 0 < len(s) <= most


def digest(req):
    rest = {k: req.get(k) for k in ("id", "sessionID", "action", "resources", "message", "metadata")}
    return hashlib.sha256(json.dumps(rest, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def pending_of(req, sid, cwd):
    if not isinstance(req, dict) or not shown(req.get("id"), 64) or not shown(cwd):
        return None
    meta = req.get("metadata") if isinstance(req.get("metadata"), dict) else {}
    message = req.get("message") if shown(req.get("message")) else None
    command = meta.get("command") if shown(meta.get("command")) else None
    if command is None:
        action = req.get("action") if shown(req.get("action"), 200) else ""
        resources = req.get("resources") if isinstance(req.get("resources"), list) else []
        command = message or (action + (" " + ", ".join(str(r) for r in resources[:8]) if resources else ""))
    if not shown(command):
        return None
    reason = message if message and message != command else ""
    return {"id": req["id"], "item": req["id"], "thread": sid, "kind": "command", "command": command,
            "cwd": cwd, "reason": reason[:REASON_MAX], "hash": digest(req), "choices": ["accept", "cancel"]}


def status(sid):
    perms = api("get", "/api/session/" + sid + "/permission")
    if not isinstance(perms, list):
        return {"ok": False, "why": "api", "sent": None}
    sess = api("get", "/api/session/" + sid)
    cwd = sess.get("directory") if isinstance(sess, dict) else None
    pending = None
    for req in perms:
        pending = pending_of(req, sid, cwd if shown(cwd) else "")
        if pending:
            break
    return {"ok": True, "open": bool(perms), "pending": pending, "sent": None}


def turn(sid, words):
    if not isinstance(words, str) or len(words) > WORDS_MAX:
        return {"ok": False, "why": "words", "sent": False}
    try:
        text = base64.b64decode(words).decode("utf-8")
    except (ValueError, UnicodeDecodeError):
        return {"ok": False, "why": "words", "sent": False}
    if not text.strip():
        return {"ok": False, "why": "empty", "sent": False}
    data = api("post", "/api/session/" + sid + "/prompt", {"text": text})
    if data is None:
        return {"ok": False, "why": "api", "sent": None}
    return {"ok": True, "sent": True}


def answer(sid, item, choice, given):
    perms = api("get", "/api/session/" + sid + "/permission")
    req = next((r for r in perms if isinstance(r, dict) and r.get("id") == item), None) if isinstance(perms, list) else None
    if req is None or digest(req) != given:
        return {"ok": False, "why": "stale", "sent": False}
    decision = "once" if choice == "accept" else "reject"
    data = api("post", "/api/session/" + sid + "/permission/" + item + "/reply", {"decision": decision})
    if data is None:
        return {"ok": False, "why": "api", "sent": True}
    return {"ok": True, "sent": True}


def dispatch(argv):
    action, sid = argv[1], argv[2]
    if not re.fullmatch(r"ses_[A-Za-z0-9]+", sid):
        return {"ok": False, "why": "sid", "sent": False}
    if action == "status":
        return status(sid)
    if action == "turn" and len(argv) > 3:
        return turn(sid, argv[3])
    if action == "model" and len(argv) > 3:
        provider, sep, model = argv[3].partition("/")
        if not sep or not provider or not model:
            return {"ok": False, "why": "model", "sent": False}
        ref = {"id": model, "providerID": provider}
        if len(argv) > 4:
            if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", argv[4]):
                return {"ok": False, "why": "model", "sent": False}
            ref["variant"] = argv[4]
        data = api("post", "/api/session/" + sid + "/model", {"model": ref})
        return {"ok": data is not None, "why": "api" if data is None else None, "sent": None if data is None else True}
    if action == "answer" and len(argv) > 5:
        return answer(sid, argv[3], argv[4], argv[5])
    return {"ok": False, "why": "action", "sent": False}


print(json.dumps({"stage": "go"}), flush=True)
try:
    result = dispatch(sys.argv)
except Exception:
    result = {"ok": False, "why": "error", "sent": None}
print(json.dumps(result, ensure_ascii=False))
