import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync, crc32 } from "node:zlib";
import { PICTURES } from "../pictures-script.js";

let dir, folder;
before(() => { dir = mkdtempSync(join(tmpdir(), "chat-pictures-")); folder = join(dir, "kept"); });
after(() => rmSync(dir, { recursive: true, force: true }));

function chunk(type, body) {
  const named = Buffer.concat([Buffer.from(type), body]), out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(body.length, 0);
  named.copy(out, 4);
  out.writeUInt32BE(crc32(named), body.length + 8);
  return out;
}
function png(w, h, shade = 90) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 0, 0, 0, 0], 8);
  const pixels = Buffer.alloc((w + 1) * h, shade);
  for (let y = 0; y < h; y++) pixels[y * (w + 1)] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(pixels)), chunk("IEND", Buffer.alloc(0))]);
}

function ask(jobs, { machine = null, env = {} } = {}) {
  const args = ["-I", "-c", PICTURES, JSON.stringify({ folder, machine, jobs }), ...(machine ? [PICTURES] : [])];
  const r = spawnSync("python3", args, { encoding: "utf8", env: { ...process.env, ...env } });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
const file = (name, body) => { const path = join(dir, name); writeFileSync(path, body); return path; };
const named = (path, more = {}) => ({ kind: "file", path, side: 1344, ...more });
const onMac = { skip: process.platform !== "darwin" && "sips is a macOS program" };

function logOf(records) {
  const offs = [], lines = records.map((r) => JSON.stringify(r));
  let at = 0;
  for (const l of lines) { offs.push(at); at += Buffer.byteLength(l) + 1; }
  return { path: file("log.jsonl", `${lines.join("\n")}\n`), offs };
}

test("a picture in a record of the log is found where each agent writes it, by the call's id", onMac, () => {
  const [a, b] = [png(40, 30, 10).toString("base64"), png(20, 10, 200).toString("base64")];
  const media = file("media.png", png(12, 8));
  const { path: log, offs } = logOf([
    { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "other", content: [{ type: "image", source: { data: b } }] },
      { type: "tool_result", tool_use_id: "tu", content: [{ type: "text", text: "x" }, { type: "image", source: { type: "base64", data: a } }] }] } },
    { type: "response_item", payload: { type: "custom_tool_call_output", call_id: "c", output: [{ type: "input_image", image_url: `data:image/png;base64,${a}` }] } },
    { type: "message", message: { role: "toolResult", toolCallId: "p", content: [{ type: "image", data: a, mimeType: "image/png" }] } },
    { step_index: 3, type: "GENERIC", content: "", media: [{ mime_type: "image/png", uri: media }] },
    { type: "user", message: { role: "user", content: [{ type: "text", text: "[Image #1] look" }, { type: "image", source: { data: b } }] } },
    { type: "attachment", attachment: { type: "queued_command", prompt: [{ type: "image", source: { data: b } }] } },
    { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_image", image_url: `data:image/png;base64,${b}` }] } },
  ]);
  const ids = ["tu", "c", "p", "s3", "", "", ""];
  const got = ask(offs.map((off, i) => ({ kind: "log", log, off, id: ids[i], side: 144 })));
  assert.deepEqual(got.map((g) => g.pics?.map(({ w, h }) => [w, h])), [[[40, 30]], [[40, 30]], [[40, 30]], [[12, 8]], [[20, 10]], [[20, 10]], [[20, 10]]]);
  assert.equal(got[0].pics[0].name, got[1].pics[0].name, "the same picture has the same name, so it is kept and shown once");
  assert.ok(existsSync(join(folder, got[0].pics[0].name)));
});

test("a large picture is kept small, a small one is never blown up, and the original is not touched", onMac, () => {
  const path = file("large.png", png(3000, 1500)), untouched = readFileSync(path);
  const [big, small] = ask([named(path), named(file("s.png", png(10, 5)))]);
  assert.deepEqual([big.pics[0].w, big.pics[0].h, small.pics[0].w, small.pics[0].h], [1344, 672, 10, 5]);
  assert.deepEqual(readFileSync(path), untouched);
});

test("missing, not a picture, a folder, a picture of too many points and a file over the limit each say why", () => {
  const bomb = png(1, 1);
  bomb.writeUInt32BE(60000, 16); bomb.writeUInt32BE(60000, 20);
  const heavy = Buffer.alloc((25 << 20) + 1);
  const got = ask([named(join(dir, "none.png")), named(file("words.png", "just words")), named(dir), named(file("bomb.png", bomb)), named(file("heavy.png", heavy))]);
  assert.deepEqual(got.map((g) => g.state), ["gone", "bad", "bad", "big", "big"]);
});

test("a path is an argument, never shell text, and a relative one starts from the session's folder", onMac, () => {
  mkdirSync(join(dir, "pro ject"), { recursive: true });
  writeFileSync(join(dir, "pro ject", "$(touch hacked);.png"), png(4, 4));
  const [got] = ask([named("$(touch hacked);.png", { cwd: join(dir, "pro ject") })]);
  assert.equal(got.state, "ok");
  assert.ok(!existsSync(join(dir, "hacked")) && !existsSync("hacked"));
});

test("an SVG loses scripts, handlers, pictures and everything that leads out, and keeps its drawing", () => {
  const path = file("a.svg", `<?xml version="1.0"?><!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 30 20" onload="x()">
    <script>fetch("http://a")</script><style>@import url(http://a/b.css);</style><image xlink:href="file:///etc/hosts"/><foreignObject><b/></foreignObject>
    <defs><linearGradient id="g"/></defs><use href="#g"/><use xlink:href="http://a/x.svg#y"/><rect width="5" height="5" fill="url(#g)"/><circle r="1" fill="url(http://a/c)"/></svg>`);
  const [got] = ask([named(path)]);
  assert.deepEqual([got.pics[0].w, got.pics[0].h], [30, 20]);
  const kept = readFileSync(join(folder, got.pics[0].name), "utf8");
  assert.doesNotMatch(kept, /script|onload|import|<image|foreignObject|http:\/\/a|file:|DOCTYPE/);
  assert.match(kept, /<rect[^>]*fill="url\(#g\)"/);
  assert.match(kept, /href="#g"/);
});

test("an SVG with entities or broken is refused", () => {
  const got = ask([named(file("e.svg", '<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg xmlns="http://www.w3.org/2000/svg" width="1" height="1">&a;</svg>')), named(file("b.svg", "<svg width='1'>"))]);
  assert.deepEqual(got.map((g) => g.state), ["bad", "bad"]);
});

test("a page answers with its real file and a name for its picture that changes with its text", () => {
  const path = file("p.html", "<h1>1</h1>"), job = { kind: "page", path };
  const [one] = ask([job]);
  writeFileSync(path, "<h1>2</h1>");
  const [two] = ask([job]);
  assert.ok(one.file.endsWith("/p.html"));
  assert.notEqual(one.sha, two.sha);
});

test("on another machine the script is run there through hc, the bytes come back unchanged, and a page is opened from a copy", onMac, () => {
  const bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "hc"), '#!/bin/sh\necho "$1 $2 $3" >> "$HC_SEEN"\nwhile [ "$1" != "--" ]; do shift; done\nshift\nexec "$@"\n');
  chmodSync(join(bin, "hc"), 0o755);
  const env = { PATH: `${bin}:${process.env.PATH}`, HC_SEEN: join(dir, "seen") };
  const [pic, page, gone] = ask([named(file("far.png", png(50, 20))), { kind: "page", path: file("far.html", "<p>far</p>") }, named("/none.png")], { machine: "vps", env });
  assert.deepEqual([pic.pics[0].w, pic.pics[0].h, gone.state], [50, 20, "gone"]);
  assert.ok(page.file.startsWith(folder));
  assert.equal(readFileSync(page.file, "utf8"), "<p>far</p>");
  assert.match(readFileSync(join(dir, "seen"), "utf8"), /^exec --on vps/);
});

test("pictures not looked at for a week are removed, those just used stay, and no unfinished file is left behind", () => {
  ask([named(file("k.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="7" height="7"/>'))]);
  const old = join(folder, "old.png"), monthAgo = Date.now() / 1000 - 30 * 86400;
  writeFileSync(old, "x");
  utimesSync(old, monthAgo, monthAgo);
  const [kept] = ask([named(join(dir, "k.svg"))]);
  assert.ok(!existsSync(old));
  assert.ok(existsSync(join(folder, kept.pics[0].name)));
  assert.deepEqual(readdirSync(folder).filter((n) => n.startsWith(".new-")), []);
});

test("the files an answer names are looked for all at once: a folder is told from a file, a missing one is said to be missing", () => {
  const path = file("named.txt", "x"), gone = join(dir, "no.txt");
  assert.deepEqual(ask([{ kind: "there", paths: [path, dir] }, { kind: "there", paths: [gone, path, "/a\u0000b"] }]),
    [{ state: "ok", found: { [path]: { dir: false }, [dir]: { dir: true } } }, { state: "part", found: { [gone]: null, [path]: { dir: false }, "/a\u0000b": null } }]);
});
