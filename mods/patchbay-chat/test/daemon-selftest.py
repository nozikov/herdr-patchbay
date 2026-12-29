import base64
import contextlib
import copy
import io
import hashlib
import importlib.util
import json
import os
import re
import socket
import sys
import tempfile

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("daemon", sys.argv[1])
D = importlib.util.module_from_spec(spec)
spec.loader.exec_module(D)
FIX = {n[:-5]: json.load(open(os.path.join(sys.argv[2], n))) for n in os.listdir(sys.argv[2]) if n.endswith(".json")}
REQ = FIX["command-approval-request"]
THREAD = REQ["params"]["threadId"]
ITEM = REQ["params"]["itemId"]
OTHER = "01a1de87-0000-7700-93e1-07827b579d34"
GUID = b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11"


def frame(payload, op=1):
    n = len(payload)
    head = bytes([0x80 | op])
    if n < 126:
        head += bytes([n])
    elif n < 65536:
        head += bytes([126]) + n.to_bytes(2, "big")
    else:
        head += bytes([127]) + n.to_bytes(8, "big")
    return head + payload


class RecordedExchangeSocket:
    def __init__(self, loaded=True, status="idle", turns="completed", after_resume=(), on_answer=(), oversized=False,
                 bad_accept=False, fragmented=False, raw_after_upgrade=b"", turns_list_pad=0, turn_start_error=False):
        self.out, self.inb, self.sent, self.ops, self.up = bytearray(), bytearray(), [], [], False
        self.loaded, self.status, self.turns = loaded, status, turns
        self.after_resume, self.on_answer, self.oversized = list(after_resume), list(on_answer), oversized
        self.bad_accept, self.fragmented, self.raw_after_upgrade = bad_accept, fragmented, raw_after_upgrade
        self.turns_list_pad, self.turn_start_error = turns_list_pad, turn_start_error

    def settimeout(self, _t):
        pass

    def close(self):
        pass

    def recv(self, n):
        if not self.out:
            raise socket.timeout()
        chunk = bytes(self.out[:n])
        del self.out[:n]
        return chunk

    def push(self, obj):
        data = json.dumps(obj).encode()
        if self.fragmented:
            half = len(data) // 2
            self.out += bytes([0x01, half]) + data[:half] if half < 126 else bytes([0x01, 126]) + half.to_bytes(2, "big") + data[:half]
            self.out += frame(data[half:], 0)
        else:
            self.out += frame(data)

    def sendall(self, data):
        self.inb += data
        if not self.up:
            key = re.search(rb"Sec-WebSocket-Key: (\S+)", bytes(self.inb)).group(1)
            accept = base64.b64encode(hashlib.sha1(key + GUID + (b"x" if self.bad_accept else b"")).digest())
            self.out += b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: " + accept + b"\r\n\r\n"
            self.inb.clear()
            self.up = True
            self.out += frame(b"hi", 9)
            self.push({"method": "thread/status/changed", "params": {"threadId": OTHER, "status": {"type": "idle"}}})
            if self.oversized:
                self.out += bytes([0x81, 127]) + (2 << 20).to_bytes(8, "big")
            self.out += self.raw_after_upgrade
            return
        while len(self.inb) >= 6:
            b1 = self.inb[1]
            assert b1 & 0x80, "client frames are masked"
            n, at = b1 & 0x7F, 2
            if n == 126:
                n, at = int.from_bytes(self.inb[2:4], "big"), 4
            elif n == 127:
                n, at = int.from_bytes(self.inb[2:10], "big"), 10
            if len(self.inb) < at + 4 + n:
                return
            mask = self.inb[at:at + 4]
            data = bytes(c ^ mask[i % 4] for i, c in enumerate(self.inb[at + 4:at + 4 + n]))
            op = self.inb[0] & 0x0F
            del self.inb[:at + 4 + n]
            self.ops.append(op)
            if op == 1:
                msg = json.loads(data)
                self.sent.append(msg)
                self.respond(msg)

    def respond(self, msg):
        m, rid = msg.get("method"), msg.get("id")
        if m == "initialize":
            self.push({"id": rid, "result": FIX["initialize"]["response"]["result"]})
        elif m == "thread/loaded/list":
            self.push({"id": rid, "result": {"data": [THREAD] if self.loaded else [], "nextCursor": None}})
        elif m == "thread/resume":
            for f in self.after_resume:
                self.push(f)
            res = copy.deepcopy(FIX["thread-resume"]["response"]["result"])
            res["thread"]["status"] = {"type": self.status}
            self.push({"id": rid, "result": res})
        elif m == "thread/turns/list":
            res = copy.deepcopy(FIX["thread-turns-list"]["response"]["result"])
            res["data"][0]["status"] = self.turns
            res["pad"] = "x" * self.turns_list_pad
            self.push({"id": rid, "result": res})
        elif m == "turn/start" and self.turn_start_error:
            self.push({"id": rid, "error": {"code": -32600, "message": "no"}})
        elif m == "turn/start":
            self.push({"id": rid, "result": FIX["turn-start"]["response"]["result"]})
            self.push(FIX["turn-started"])
        elif m is None and "result" in msg:
            for f in self.on_answer:
                self.push(f)

    def methods(self):
        return [m.get("method") for m in self.sent]


def run(argv, fake):
    return D.run(argv, {"sent": False}, lambda _deadline: fake)


def b64(text):
    return base64.b64encode(text.encode()).decode()


def with_params(**kw):
    r = copy.deepcopy(REQ)
    r["params"].update(kw)
    return r


def digest_of_all_but_started_at(p):
    rest = {k: v for k, v in p.items() if k != "startedAtMs"}
    return hashlib.sha256(json.dumps(rest, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


HASH = digest_of_all_but_started_at(REQ["params"])
JOIN = ["initialize", "initialized", "thread/loaded/list", "thread/resume"]


def pending_of(req):
    return run(["status", THREAD], RecordedExchangeSocket(status="active", after_resume=[req]))["pending"]


def test_the_recorded_turn_sends_exactly_the_recorded_params_no_setting_and_answers_the_ping():
    f = RecordedExchangeSocket()
    assert run(["turn", THREAD, b64("Привет, hi")], f) == {"ok": True, "sent": True}
    assert f.methods() == JOIN + ["thread/turns/list", "turn/start"]
    assert f.sent[3]["params"] == {"threadId": THREAD, "excludeTurns": True}
    assert f.sent[4]["params"] == {"threadId": THREAD, "limit": 1, "sortDirection": "desc"}
    assert f.sent[5]["params"] == {"threadId": THREAD, "input": [{"type": "text", "text": "Привет, hi", "text_elements": []}]}
    assert f.sent[0]["params"]["capabilities"] == {"experimentalApi": True}
    assert 10 in f.ops and f.ops[-1] == 8, "a pong, and a close at the end"


def test_a_turn_in_progress_an_active_thread_or_a_thread_not_loaded_sends_nothing_and_says_so():
    for fake, why in ((RecordedExchangeSocket(turns="inProgress"), "busy"), (RecordedExchangeSocket(status="active"), "busy"), (RecordedExchangeSocket(loaded=False), "closed")):
        out = run(["turn", THREAD, b64("hi")], fake)
        assert out == {"ok": False, "why": why, "sent": False}, out
        assert "turn/start" not in fake.methods()
    nl = RecordedExchangeSocket(loaded=False)
    run(["turn", THREAD, b64("hi")], nl)
    assert nl.methods() == ["initialize", "initialized", "thread/loaded/list"]


def test_status_shows_the_approval_with_only_accept_and_cancel_and_the_answer_is_the_recorded_frame():
    f = RecordedExchangeSocket(status="active", after_resume=[REQ])
    out = run(["status", THREAD], f)
    assert out == {"ok": True, "open": True, "pending": {"id": 0, "item": ITEM, "thread": THREAD, "kind": "command",
        "command": REQ["params"]["command"], "cwd": REQ["params"]["cwd"], "reason": REQ["params"]["reason"], "hash": HASH,
        "choices": ["accept", "cancel"]}}, out
    assert "result" not in str([m for m in f.sent if "method" not in m])
    f = RecordedExchangeSocket(status="active", after_resume=[REQ], on_answer=[FIX["server-request-resolved"]])
    assert run(["answer", THREAD, "0", ITEM, "accept", HASH], f) == {"ok": True, "sent": True}
    answers = [m for m in f.sent if "method" not in m]
    assert answers == [FIX["command-approval-answer"]], answers
    assert f.methods() == JOIN + [None]


def test_a_changed_command_another_item_another_id_or_a_foreign_threads_request_sends_nothing():
    changed = with_params(command="/bin/zsh -lc 'rm -rf ~'")
    for req, args in ((changed, ["0", ITEM]), (REQ, ["0", "exec-other"]), (REQ, ["1", ITEM]), (with_params(threadId=OTHER), ["0", ITEM])):
        f = RecordedExchangeSocket(status="active", after_resume=[req])
        out = run(["answer", THREAD] + args + ["accept", HASH], f)
        assert out == {"ok": False, "why": "changed", "sent": False}, out
        assert all("method" in m for m in f.sent)
    f = RecordedExchangeSocket(status="active", after_resume=[with_params(threadId=OTHER)])
    assert run(["status", THREAD], f)["pending"] is None


def test_only_plain_accept_and_cancel_are_offered_and_without_them_an_unrecorded_request_or_an_unshowable_command_shows_none():
    one = with_params(availableDecisions=[{"acceptWithExecpolicyAmendment": {}}, "acceptForSession", "cancel"])
    assert run(["status", THREAD], RecordedExchangeSocket(status="active", after_resume=[one]))["pending"]["choices"] == ["cancel"]
    for req in (with_params(availableDecisions=["acceptForSession", "decline"]), dict(REQ, method="item/fileChange/requestApproval"),
                with_params(command="ls\nrm -rf ~"), with_params(command="ls ‮"), with_params(command="x" * 2001),
                with_params(cwd=None)):
        out = run(["status", THREAD], RecordedExchangeSocket(status="active", after_resume=[req]))
        assert out["ok"] and out["pending"] is None, out
    f = RecordedExchangeSocket(status="active", after_resume=[with_params(availableDecisions=["cancel"])])
    assert run(["answer", THREAD, "0", ITEM, "accept", HASH], f)["why"] == "changed"


def test_an_oversized_frame_or_arguments_that_are_not_what_they_must_be_fail():
    assert run(["status", THREAD], RecordedExchangeSocket(oversized=True)) == {"ok": False, "why": "toolarge"}
    for argv in (["status", "not-a-uuid"], ["turn", THREAD, "%%%"], ["turn", THREAD, b64(" ")], ["answer", THREAD, "0", ITEM, "acceptForSession", HASH],
                 ["answer", THREAD, "0", ITEM, "accept", "x"], ["nope", THREAD], ["turn", THREAD, "a" * (D.WORDS_MAX + 4)]):
        assert run(argv, RecordedExchangeSocket())["ok"] is False, argv


def test_the_hash_covers_every_param_but_started_at_so_another_reason_or_turn_is_another_request_and_a_later_start_is_not():
    assert pending_of(with_params(reason="May I run this with network access and write access to /etc?"))["hash"] != HASH
    assert pending_of(with_params(turnId="01a1de89-0000-7123-9b52-4bbdbc24d5f5"))["hash"] != HASH
    assert pending_of(with_params(startedAtMs=1))["hash"] == HASH
    f = RecordedExchangeSocket(status="active", after_resume=[with_params(reason="Another reason")])
    assert run(["answer", THREAD, "0", ITEM, "accept", HASH], f) == {"ok": False, "why": "changed", "sent": False}


def test_only_the_recorded_params_and_environment_and_text_shown_whole_with_a_reason_of_at_most_300_make_a_request_and_only_one_open_request_shows():
    for req in (with_params(networkApprovalContext={"host": "example.com"}), with_params(additionalPermissions=["net"]),
                with_params(environmentId="remote"), with_params(reason="r" * 301), with_params(command="ls\u00a0-la"),
                with_params(command="ls e\u0301"), with_params(cwd="/tmp/\u200b")):
        assert pending_of(req) is None, req["params"]
    assert pending_of(with_params(reason="r" * 300))["reason"] == "r" * 300
    assert pending_of(with_params(reason="line one\nline two\tend"))["reason"] == "line one line two end"
    assert run(["status", THREAD], RecordedExchangeSocket(status="active", after_resume=[REQ, REQ]))["pending"]["id"] == 0
    another = with_params(itemId="exec-2")
    another["id"] = 1
    assert run(["status", THREAD], RecordedExchangeSocket(status="active", after_resume=[REQ, another]))["pending"] is None


def test_an_answer_to_a_request_the_terminal_already_resolved_is_not_written():
    f = RecordedExchangeSocket(status="active", after_resume=[REQ, FIX["server-request-resolved"]])
    assert run(["answer", THREAD, "0", ITEM, "accept", HASH], f) == {"ok": False, "why": "changed", "sent": False}
    assert all("method" in m for m in f.sent)


def test_framing_fails_closed_on_a_wrong_accept_a_masked_server_frame_rsv_bits_a_fragmented_or_long_ping_reads_fragments_and_64_bit_lengths_and_an_error_answer_to_turn_start_was_still_sent():
    masked = bytes([0x81, 0x80 | 2]) + b"\0\0\0\0" + b"{}"
    for kw in (dict(bad_accept=True), dict(raw_after_upgrade=masked), dict(raw_after_upgrade=bytes([0xC1, 2]) + b"{}"), dict(raw_after_upgrade=bytes([0x09, 0])),
               dict(raw_after_upgrade=bytes([0x89, 126]) + (130).to_bytes(2, "big") + b"x" * 130)):
        out = run(["status", THREAD], RecordedExchangeSocket(**kw))
        assert out["ok"] is False, (kw, out)
    assert run(["turn", THREAD, b64("hi")], RecordedExchangeSocket(fragmented=True)) == {"ok": True, "sent": True}
    assert run(["turn", THREAD, b64("hi")], RecordedExchangeSocket(turns_list_pad=70000)) == {"ok": True, "sent": True}
    assert run(["turn", THREAD, b64("hi")], RecordedExchangeSocket(turn_start_error=True)) == {"ok": False, "why": "error", "sent": True}


def test_the_go_line_comes_before_the_socket_is_touched_then_exactly_one_result_line():
    buf = io.StringIO()
    saved = sys.argv
    sys.argv = ["-c", "status", "not-a-uuid"]
    with contextlib.redirect_stdout(buf):
        assert D.main() == 0
    sys.argv = saved
    lines = buf.getvalue().splitlines()
    assert lines == ['{"stage":"go"}', '{"ok": false, "why": "args"}'], lines


def test_a_path_that_is_not_the_persons_socket_is_refused_before_any_connection():
    home = tempfile.mkdtemp()
    os.environ["CODEX_HOME"] = home
    assert D.run(["status", THREAD], {"sent": False})["why"] == "nosocket"
    os.makedirs(os.path.join(home, "app-server-control"))
    open(os.path.join(home, "app-server-control", "app-server-control.sock"), "w").close()
    try:
        D.socket_path()
        raise AssertionError("a regular file is no socket")
    except D.Refused:
        pass
    assert D.run(["status", THREAD], {"sent": False})["why"] == "nosocket"
    assert D.run(["turn", THREAD, b64("hi")], {"sent": False}) == {"ok": False, "why": "nosocket", "sent": False}


def test_a_socket_of_this_user_in_folders_only_this_user_can_write_is_accepted_and_one_in_a_folder_others_can_write_is_refused():
    base = tempfile.mkdtemp(dir="/tmp")
    os.environ["CODEX_HOME"] = base
    os.makedirs(os.path.join(base, "app-server-control"), mode=0o700)
    os.chmod(base, 0o700)
    sock_path = os.path.join(base, "app-server-control", "app-server-control.sock")
    bound_only_for_the_path_checks = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    bound_only_for_the_path_checks.bind(sock_path)
    try:
        assert D.socket_path() == os.path.realpath(sock_path)
        os.chmod(os.path.join(base, "app-server-control"), 0o777)
        try:
            D.socket_path()
            raise AssertionError("a folder others can write is refused")
        except D.Refused:
            pass
    finally:
        bound_only_for_the_path_checks.close()
        os.unlink(sock_path)


SELFTESTS = [found for name, found in list(globals().items()) if name.startswith("test_") and callable(found)]
for selftest in SELFTESTS:
    selftest()
print("ok", len(SELFTESTS))
