import { hc } from "herdr";

const READ_STYLED = `
import json, os, select, struct, subprocess, sys, time

CONTROL, PAINT = 0, 1
HEADER = struct.Struct("<BII")
deadline = time.monotonic() + 8
link = subprocess.Popen(["hc", "connect", "--json"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
pipe = link.stdout.fileno()
got = b""

def more():
    global got
    ready = select.select([pipe], [], [], max(0, deadline - time.monotonic()))[0]
    part = os.read(pipe, 65536) if ready else b""
    if not part:
        sys.exit(1)
    got += part

def take(size):
    global got
    while len(got) < size:
        more()
    part, got = got[:size], got[size:]
    return part

def request(number, method, params):
    return json.dumps({"jsonrpc": "2.0", "id": number, "method": method, "params": params}).encode()

def send(words):
    link.stdin.write(words)
    link.stdin.flush()

try:
    send(request(1, "hello", {"framed": True, "generation": 1}) + b"\\n")
    while take(1) != b"\\n":
        pass
    look = request(2, "terminal.attach", {"terminal": sys.argv[1], "cols": 200, "rows": 50, "observe": True})
    send(HEADER.pack(CONTROL, 0, len(look)) + look)
    kind = CONTROL
    while kind != PAINT:
        kind, _, size = HEADER.unpack(take(HEADER.size))
        body = take(size)
        if kind == CONTROL and "error" in json.loads(body):
            sys.exit(1)
    sys.stdout.buffer.write(body)
finally:
    link.kill()
`;

export async function styledScreenOf(address) {
  const r = await hc(["exec", "--", "python3", "-I", "-c", READ_STYLED, address]).catch(() => null);
  return r?.code === 0 && typeof r.stdout === "string" ? r.stdout : null;
}
