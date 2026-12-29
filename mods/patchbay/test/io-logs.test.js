import "./stubs/hooks.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";

const io = await import("../io.js");
const dir = mkdtempSync(join(tmpdir(), "pb-io-logs-"));
after(() => rmSync(dir, { recursive: true }));
const ID = "0a1b2c3d-4e5f";
const out = (stdout) => ({ code: 0, stdout, stderr: "" });
const bsdStat = { skip: process.platform !== "darwin" && "BSD stat -f: Herdr runs on macOS" };
const realShell = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: "utf8" });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};

test("findLog looks for a Claude log in every project folder, never the one the cwd names: a session can move", async () => {
  resetHost({ home: "/Users/me", exec: (cmd) => (cmd === "find" ? out(`/Users/me/.claude/projects/-moved-to/${ID}.jsonl\n`) : out("")) });
  assert.equal(await io.findLog("claude", ID), `/Users/me/.claude/projects/-moved-to/${ID}.jsonl`);
  assert.deepEqual(H.execs, [["find", ["/Users/me/.claude/projects", "-maxdepth", "2", "-type", "f", "-name", `${ID}.jsonl`]]]);
});

test("findLog looks for a live Codex rollout as plain .jsonl: a live rollout is never .zst", async () => {
  resetHost({ home: "/Users/me", exec: (cmd) => (cmd === "find" ? out(`/Users/me/.codex/sessions/2026/11/16/rollout-2026-11-16T10-00-00-${ID}.jsonl\n`) : out("")) });
  assert.match(await io.findLog("codex", ID), /rollout-.*\.jsonl$/);
  assert.deepEqual(H.execs, [["find", ["/Users/me/.codex/sessions", "-type", "f", "-name", `rollout-*${ID}.jsonl`]]]);
});

test("findLog: several matches (a copy left behind) give the largest; a bad id asks nothing; a failure is null", async () => {
  const a = `/Users/me/.claude/projects/-a/${ID}.jsonl`;
  const b = `/Users/me/.claude/projects/-b/${ID}.jsonl`;
  resetHost({ home: "/Users/me", exec: (cmd) => (cmd === "find" ? out(`${a}\n${b}\n`) : out(`120 ${a}\n4096 ${b}\n`)) });
  assert.equal(await io.findLog("claude", ID), b);
  assert.deepEqual(H.execs[1], ["stat", ["-f", "%z %N", a, b]]);
  resetHost({ exec: () => out("") });
  assert.equal(await io.findLog("claude", "../etc"), null);
  assert.deepEqual(H.execs, []);
  resetHost({ exec: () => { throw new Error("no find"); } });
  assert.equal(await io.findLog("claude", ID), null);
});

test("readRange gives exactly the bytes up to the size stat saw, even when the log grew since; path and numbers go in as arguments, not script", bsdStat, async () => {
  const log = join(dir, "grows.jsonl");
  writeFileSync(log, "0123456789");
  resetHost({ exec: realShell });
  const size = await io.fileSize(log);
  appendFileSync(log, "abcdef");
  assert.equal(size, 10);
  assert.equal(await io.readRange(log, 2, size), "23456789");
  const [cmd, args] = H.execs.at(-1);
  assert.equal(cmd, "sh");
  assert.ok(!args[1].includes(log) && !/\b[0-9]+\b/.test(args[1].replaceAll(/\$[0-9]/g, "")), "the script names no path and no number");
  assert.deepEqual(args.slice(2), ["sh", "3", "8", log]);
  resetHost({ exec: () => ({ code: 1, stdout: "", stderr: "tail: no such file\n" }) });
  await assert.rejects(io.readRange(log, 0, 4), /read 1: tail: no such file/);
});

test("readFirstLine reads at most cap bytes; a file that cannot be read gives an empty line", async () => {
  const log = join(dir, "first.jsonl");
  writeFileSync(log, '{"a":1}\n{"b":2}\n');
  resetHost({ exec: realShell });
  assert.equal(await io.readFirstLine(log, 100), '{"a":1}');
  assert.equal(await io.readFirstLine(log, 4), '{"a"');
  assert.equal(await io.readFirstLine(join(dir, "none"), 100), "");
  resetHost({ exec: () => { throw new Error("no sh"); } });
  assert.equal(await io.readFirstLine(log, 100), "");
});

test("fileSize: a file that is gone is null", bsdStat, async () => {
  resetHost({ exec: realShell });
  assert.equal(await io.fileSize(join(dir, "gone")), null);
});

test("herdrPs gives the parent process's ps line, then ---, then every process's (etime, comm), for Herdr's age", async () => {
  resetHost({ exec: () => out(" 01:02 herdr\n---\n 01:02 herdr\n") });
  assert.equal(await io.herdrPs(), " 01:02 herdr\n---\n 01:02 herdr\n");
  assert.deepEqual(H.execs, [["/bin/sh", ["-c", "ps -o etime=,comm= -p $PPID; echo ---; ps -axo etime=,comm="]]]);
  resetHost({ exec: () => ({ code: 1, stdout: "", stderr: "" }) });
  assert.equal(await io.herdrPs(), null);
});
