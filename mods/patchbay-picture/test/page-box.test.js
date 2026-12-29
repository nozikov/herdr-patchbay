import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:net";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, readFileSync, readdirSync, existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PAGE_BOX, PAGE_DRAW, PAGE_RUN } from "../page-script.js";

const skip = process.platform !== "darwin" && "WebKit and sandbox-exec are on macOS only";
const root = realpathSync(mkdtempSync(join(tmpdir(), "patchbay-page-"))), site = join(root, "site"), pics = join(root, "pics");
mkdirSync(site);
const file = (name, text) => { writeFileSync(join(site, name), text); return join(site, name); };
const LIMITS = { dark: false, fresh: false, tallest: 4000, cpu: 8, seconds: 25, memory: 700 };

const python = (args) => new Promise((done) => { execFile("python3", args, { timeout: 60000 }, (_e, out, err) => done(out || err)); });
const view = async (page, more = {}) => JSON.parse(await python(["-I", "-c", PAGE_RUN, JSON.stringify({ page, folder: pics, box: PAGE_BOX, draw: PAGE_DRAW, ...LIMITS, ...more })]));
const boxed = (code) => new Promise((done) => {
  const out = join(root, "own");
  mkdirSync(out, { recursive: true });
  execFile("/usr/bin/sandbox-exec", ["-D", `OUT=${out}`, "-D", `BESIDE=${site}`, "-p", PAGE_BOX, "/usr/bin/osascript", "-l", "JavaScript", "-e",
    `ObjC.import("AppKit"); ObjC.bindFunction("system", ["int", ["char*"]]); (() => { ${code} })()`], { timeout: 30000, cwd: "/" }, (_e, said) => done(said.trim()));
});

let server, port, visits = 0;
before(async () => {
  server = createServer((socket) => { visits++; socket.end(); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  ({ port } = server.address());
});
after(() => server.close());

test("a page is drawn with its scripts and the files beside it, in parts, and is kept until it or a file beside it changes", { skip }, async () => {
  file("look.css", "body{background:#eef}");
  file("more.js", "document.body.append('from the script beside')");
  const page = file("long.html", "<!doctype html><link rel=stylesheet href=look.css><div style='height:1700px'>x</div><canvas id=c></canvas><script src=more.js></script>");
  const one = await view(page);
  assert.deepEqual([one.state, one.net, one.still, one.cut, one.parts.length], ["ok", false, false, false, 3]);
  assert.equal(readFileSync(join(pics, one.parts[0].name)).readUInt32BE(16), 2560);
  assert.deepEqual(await view(page), one);
  file("look.css", "body{background:#fee;color:#123}");
  assert.notEqual((await view(page)).parts[0].name, one.parts[0].name);
  assert.deepEqual(readdirSync(pics).filter((n) => n.startsWith(".page-")), []);
});

test("taken over whole, the box still reads no file of the person's, writes only its own folder, starts nothing and sees no window", { skip }, async () => {
  file("note.txt", "private");
  file("fine.css", "a{}");
  const outside = join(root, "secret.css");
  writeFileSync(outside, "private");
  symlinkSync(outside, join(site, "link.css"));
  const read = (path) => boxed(`return $.NSData.dataWithContentsOfFile(${JSON.stringify(path)}).isNil() ? "no" : "yes"`);
  assert.equal(await read(join(site, "fine.css")), "yes");
  assert.deepEqual(await Promise.all([outside, join(site, "note.txt"), join(site, "link.css")].map(read)), ["no", "no", "no"]);
  const write = (path) => boxed(`return String($.NSString.stringWithString("x").writeToFileAtomicallyEncodingError(${JSON.stringify(path)}, false, 4, $()))`);
  assert.deepEqual([await write(join(root, "own", "a.txt")), await write(join(site, "evil.txt"))], ["true", "false"]);
  assert.equal(existsSync(join(site, "evil.txt")), false);
  assert.notEqual(await boxed('return String($.system("/usr/bin/true"))'), "0");
  assert.equal(await boxed('return String($.NSWorkspace.sharedWorkspace.openURL($.NSURL.URLWithString("patchbay-test://x")))'), "false");
  assert.equal(await boxed('return $.NSPasteboard.generalPasteboard.types.js === undefined ? "no" : "yes"').catch(() => "no") === "yes", false);
});

test("neither the page nor the whole box reaches the network", { skip }, async () => {
  const at = `http://127.0.0.1:${port}/`;
  const said = await view(file("net.html", `<h1>net</h1><img src="${at}i"><script src="${at}s"></script><script>fetch("${at}f").catch(()=>{});location="${at}l"</script>`));
  assert.deepEqual([said.state, said.net], ["ok", true]);
  assert.equal(await boxed(`return $.NSData.dataWithContentsOfURL($.NSURL.URLWithString("${at}")).isNil() ? "no" : "yes"`), "no");
  assert.equal(visits, 0);
});

test("a page whose scripts never end or eat memory is stopped at its limit and shown without them", { skip }, async () => {
  const still = async (page, more) => { const v = await view(page, more); return [v.state, v.still]; };
  const eats = "<h1>here</h1><script>const kept=[];for(let i=0;i<20;i++){const b=new Uint8Array(2e7);b.fill(i+1);kept.push(b)}</script>";
  const endless = still(file("loop.html", "<h1>here</h1><script>for(;;){}</script>"), { cpu: 2 });
  assert.deepEqual(await Promise.all([endless, still(file("eats.html", eats), { memory: 200 })]), [["ok", true], ["ok", true]]);
});

test("what an animation brings in is seen at its end, with scripts and without, though nobody sees the window", { skip }, async () => {
  const grows = "<style>@keyframes g{from{opacity:0}}p{animation:g 5s both;background:#123;height:300px}</style><p></p>";
  const seen = async (page) => { const v = await view(page, { cpu: 2 }); return [v.state, v.still]; };
  const both = [seen(file("grows.html", grows)), seen(file("grows-still.html", `${grows}<script>for(;;){}</script>`))];
  assert.deepEqual(await Promise.all(both), [["ok", false], ["ok", true]]);
});

test("a lost, empty, flat or endless page is told apart", { skip }, async () => {
  assert.equal((await view(join(site, "none.html"))).state, "gone");
  assert.equal((await view(file("empty.html", " \n"))).state, "empty");
  const [flat, tall] = await Promise.all([view(file("flat.html", "<body style='background:#123'>")), view(file("tall.html", "<div style='height:90000px'>x</div>"))]);
  assert.deepEqual([flat.state, tall.cut, tall.parts.length], ["blank", true, 5]);
});
