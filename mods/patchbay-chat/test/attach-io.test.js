import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state } from "./stubs/ui.mjs";

const HOME = mkdtempSync(join(tmpdir(), "pb-attach-"));
const ATTACH = `${HOME}/data/patchbay/chat-attach`;

let calls = [];
const hostCalls = () => calls.filter((c) => c.cmd !== "uname");
function host(os, answers = {}) {
  calls = [];
  state.appHome = HOME;
  state.exec = async (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    if (cmd === "uname") return { code: 0, stdout: `${os}\n` };
    const answer = answers[cmd];
    return typeof answer === "function" ? answer(args) : answer ?? { code: 1, stdout: "" };
  };
}
const fresh = (tag) => import(`../attach.js?${tag}`);

beforeEach(() => { state.hc = null; });
process.on("exit", () => rmSync(HOME, { recursive: true, force: true }));

test("paths: only absolute paths become attachments, each { path, name, image, temp: false }", async () => {
  const { paths } = await fresh("paths");
  assert.deepEqual(paths(["/a/x.png", "rel/y.txt", 5, "/b/z.txt"]), [
    { path: "/a/x.png", name: "x.png", image: true, temp: false },
    { path: "/b/z.txt", name: "z.txt", image: false, temp: false },
  ]);
});

test("fromClipboard on macOS: the pasteboard's files first, else its picture written as a PNG in chat-attach", async () => {
  host("Darwin", { osascript: { code: 0, stdout: "files\nfile:///a/b%20c.png\nfile:///c/App.app/\n" } });
  const a = await fresh("mac-clip");
  assert.deepEqual((await a.fromClipboard()).map((f) => f.path), ["/a/b c.png", "/c/App.app"]);
  const run = calls.find((c) => c.cmd === "osascript");
  assert.deepEqual(run.args.slice(0, 2), ["-l", "JavaScript"]);
  assert.equal(run.args[4], ATTACH);
  assert.match(run.args[5], /^pasted-\d{8}T\d{6}$/);
  host("Darwin", { osascript: { code: 0, stdout: `picture\n${ATTACH}/pasted-1.png\n` } });
  assert.deepEqual(await a.fromClipboard(), [{ path: `${ATTACH}/pasted-1.png`, name: "pasted-1.png", image: true, temp: true }]);
  host("Darwin", { osascript: { code: 0, stdout: "\n" } });
  assert.deepEqual(await a.fromClipboard(), []);
  host("Darwin", { osascript: () => { throw new Error("no answer"); } });
  assert.deepEqual(await a.fromClipboard(), []);
});

test("fromClipboard elsewhere: Wayland's wl-paste, copied files first, then a picture under its own kind, else nothing", async () => {
  const bin = join(HOME, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "wl-paste"), `#!/bin/sh
[ "$1" = --list-types ] && { cat "$CLIP/types"; exit; }
cat "$CLIP/$(echo "$3" | tr / _)"
`, { mode: 0o755 });
  const copied = (name, kinds) => {
    const clip = join(HOME, name);
    mkdirSync(clip, { recursive: true });
    writeFileSync(join(clip, "types"), `${Object.keys(kinds).join("\n")}\n`);
    for (const [kind, words] of Object.entries(kinds)) writeFileSync(join(clip, kind.replace("/", "_")), words);
    host("Linux", { sh: (args) => ({ code: 0, stdout: spawnSync("sh", args, { encoding: "utf8", env: { ...process.env, CLIP: clip, PATH: `${bin}:${process.env.PATH}` } }).stdout }) });
  };
  const a = await fresh("wl-clip");
  copied("files", { "text/plain": "x", "text/uri-list": "file:///a/b%20c.png\r\nhttp://x\r\n", "image/png": "P" });
  assert.deepEqual(await a.fromClipboard(), [{ path: "/a/b c.png", name: "b c.png", image: true, temp: false }]);
  assert.equal(calls.some((c) => c.cmd === "osascript"), false);
  copied("photo", { "text/html": "x", "image/jpeg": "JPEG" });
  const [photo] = await a.fromClipboard();
  assert.match(photo.path, new RegExp(`^${ATTACH}/pasted-\\d{8}T\\d{6}\\.jpg$`));
  assert.equal(photo.temp, true);
  assert.equal(readFileSync(photo.path, "utf8"), "JPEG");
  copied("words", { "text/plain": "x" });
  assert.deepEqual(await a.fromClipboard(), []);
});

test("deliver: on this machine each file goes by its own path; on another, by the path hc put landed it at", async () => {
  host("Linux");
  const { deliver } = await fresh("deliver");
  const f = { path: "/a/b.txt", name: "b.txt", image: false };
  assert.deepEqual(await deliver([f], "t1", null), ["/a/b.txt"]);
  const asked = [];
  state.hc = (args) => { asked.push(args); return { code: 0, stdout: JSON.stringify({ path: "/remote/b.txt" }) }; };
  assert.deepEqual(await deliver([f], "t1", "m1"), ["/remote/b.txt"]);
  assert.deepEqual(asked, [["put", "t1", "/a/b.txt", "--json"]]);
  state.hc = () => ({ code: 0, stdout: "/remote/plain.txt\n" });
  assert.deepEqual(await deliver([f], "t1", "m1"), ["/remote/plain.txt"]);
  state.hc = () => ({ code: 1, stdout: "", stderr: "no space\n" });
  await assert.rejects(deliver([f], "t1", "m1"), /^Error: b\.txt: no space$/);
});

test("drop: a pasted file removed before sending is deleted, and only ever inside chat-attach", async () => {
  host("Linux");
  const { drop } = await fresh("drop");
  drop({ temp: true, path: `${ATTACH}/pasted-1.png` });
  drop({ temp: false, path: `${ATTACH}/mine.png` });
  drop({ temp: true, path: "/elsewhere/pasted-2.png" });
  drop({ temp: true, path: `${ATTACH}/../../secret` });
  assert.deepEqual(calls.map((c) => [c.cmd, ...c.args]), [["rm", "-f", `${ATTACH}/pasted-1.png`]]);
});

test("textFile: a big paste is kept as a text file in chat-attach, named after its first line, its chip that line", async () => {
  const { textFile } = await fresh("text-file");
  state.appHome = HOME;
  const f = await textFile("\n  Hello, world: a/b\nmore");
  assert.match(f.path, new RegExp(`^${ATTACH}/pasted-[a-z0-9]+-Hello-world-a-b\\.txt$`));
  assert.deepEqual({ ...f, path: null }, { path: null, name: "Hello, world: a/b", image: false, text: true, temp: true });
  assert.equal(readFileSync(f.path, "utf8"), "\n  Hello, world: a/b\nmore");
  assert.match((await textFile("\n\n")).name, /^pasted text$/);
});

test("fileIo: every file call is an argv with the path after --, cut at 3 s so a dead mount cannot hang it", async () => {
  host("Linux", { stat: { code: 0, stdout: "regular file|5\n" }, od: { code: 0, stdout: "" } });
  const io = await (await fresh("argv")).fileIo();
  calls = [];
  await io.stat("/p");
  await io.head("/p", 4);
  assert.deepEqual(hostCalls().map((c) => [c.cmd, c.args.slice(-2), c.opts]), [
    ["stat", ["--", "/p"], { timeout: 3000 }], ["od", ["--", "/p"], { timeout: 3000 }]]);
  host("Linux", { stat: () => { throw new Error("hung"); } });
  assert.equal(await io.stat("/p"), null);
});

test("fileIo: a file's kind and size are read with the system's own stat, on macOS and elsewhere", async () => {
  host("Darwin", { "/usr/bin/stat": { code: 0, stdout: "Regular File|123\n" } });
  assert.deepEqual(await (await (await fresh("stat-mac")).fileIo()).stat("/p"), { file: true, size: 123 });
  assert.deepEqual(hostCalls().at(-1).args, ["-L", "-f", "%HT|%z", "--", "/p"]);
  host("Linux", { stat: { code: 0, stdout: "directory|4096\n" } });
  assert.deepEqual(await (await (await fresh("stat-other")).fileIo()).stat("/q"), { file: false, size: 4096 });
  assert.deepEqual(hostCalls().at(-1).args, ["-L", "-c", "%F|%s", "--", "/q"]);
});

test("fileIo: bytes are read through od as hex text, as the host hands back only text", async () => {
  host("Linux", { od: (args) => ({ code: 0, stdout: args.includes("0") ? " 89 50 4e\n 47\n" : " ff d9\n" }) });
  const io = await (await fresh("od")).fileIo();
  assert.deepEqual(await io.head("/p", 4), [0x89, 0x50, 0x4e, 0x47]);
  calls = [];
  assert.deepEqual(await io.tail("/p", 100, 2), [0xff, 0xd9]);
  assert.deepEqual(calls[0].args.slice(0, 6), ["-An", "-tx1", "-j", "98", "-N", "2"]);
});

test("fileIo: a shrunk picture is named pasted-* in chat-attach, so prune takes it with the other pasted files", async () => {
  host("Linux");
  const a = await fresh("shrunk");
  const name = await (await a.fileIo()).dest();
  assert.match(name, new RegExp(`^${ATTACH}/pasted-\\d{8}T\\d{6}-[a-z0-9]{1,6}-small\\.jpg$`));
  calls = [];
  a.prune();
  const [script, , pastedDir] = calls[0].args.slice(1);
  assert.match(script, /^find "\$1" -maxdepth 1 -name "pasted-\*" -mmin \+20160 -delete/);
  assert.equal(pastedDir, ATTACH);
});

test("fileIo: the shrink tool is found once per session", async () => {
  host("Linux");
  const a = await fresh("once");
  const first = await a.fileIo(), second = await a.fileIo();
  assert.equal(await first.tool(), await second.tool());
  const asked = calls.length;
  await second.tool();
  assert.equal(calls.length, asked);
});

test("a chat that closed while it asked for the system or the shrink tool leaves no one waiting, as Herdr never answers a closed view: the next chat asks for itself", async () => {
  const a = await fresh("closed");
  const inTime = (promise) => Promise.race([promise, new Promise((resolve) => setTimeout(resolve, 200, "still waiting"))]);
  const answers = { magick: { code: 0, stdout: "" }, stat: { code: 0, stdout: "regular file|5\n" } };
  host("Linux", answers);
  const answered = state.exec;
  const dead = () => new Promise(() => {});
  state.exec = dead;
  a.fileIo();
  a.fromClipboard();
  state.exec = answered;
  const io = await inTime(a.fileIo());
  assert.equal((await inTime(io.stat("/x")))?.size, 5);
  state.exec = dead;
  io.exists = async () => false;
  io.tool();
  state.exec = answered;
  assert.notEqual(await inTime(io.tool()), "still waiting");
});
