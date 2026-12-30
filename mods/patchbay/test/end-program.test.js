import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "./stubs/hooks.mjs";

const { END } = await import("../io/end-program.js");

const run = (pid, polls) => new Promise((resolve) => {
  execFile("sh", ["-c", END, "patchbay-end", String(pid), String(polls)], (error) => resolve(error?.code ?? 0));
});

const line = (child, word) => new Promise((resolve) => {
  let text = "";
  child.stdout.on("data", (part) => { text += part; if (text.includes(word)) resolve(text); });
});

const PTY = `
import os, pty, sys, time, select
pid, fd = pty.fork()
if pid == 0:
    os.execvp("sh", ["sh", "-c", "stty raw -echo; printf 'UP'; exec sleep 30"])
out = b""
told = False
end = time.time() + 15
while time.time() < end:
    if select.select([fd], [], [], 0.1)[0]:
        try: out += os.read(fd, 4096)
        except OSError: break
    if b"UP" in out and not told:
        told = True
        print("PID", pid, flush=True)
    if os.waitpid(pid, os.WNOHANG)[0]:
        time.sleep(0.4)
        while select.select([fd], [], [], 0.1)[0]:
            try: part = os.read(fd, 4096)
            except OSError: break
            if not part: break
            out += part
        break
open(sys.argv[1], "wb").write(out)
print("END", flush=True)
`;

test("a program that ignores the signal stays, and the answer says so", async () => {
  const child = spawn("sh", ["-c", "trap '' TERM; echo UP; while :; do sleep 0.2; done"]);
  await line(child, "UP");
  assert.equal(await run(child.pid, 3), 1);
  assert.equal(child.exitCode, null);
  child.kill("SIGKILL");
});

test("a program that dies leaving the mouse reported does not leave it so: the terminal is told to stop", async (t) => {
  if (!existsSync("/usr/bin/python3")) { t.skip("no python3"); return; }
  const folder = mkdtempSync(join(tmpdir(), "patchbay-end-")), out = join(folder, "out");
  const host = spawn("/usr/bin/python3", ["-c", PTY, out]);
  const [, pid] = (await line(host, "PID")).match(/PID (\d+)/) ?? [];
  const ended = line(host, "END");
  assert.equal(await run(pid, 50), 0);
  await ended;
  const text = readFileSync(out, "latin1");
  rmSync(folder, { recursive: true, force: true });
  for (const mode of ["[?1000l", "[?1003l", "[?1006l", "[?1004l"]) assert.ok(text.includes(mode), mode);
});
