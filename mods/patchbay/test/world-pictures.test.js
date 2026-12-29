import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";

const io = await import("../io.js");
const home = mkdtempSync(join(tmpdir(), "pb-pictures-"));
const folder = join(home, "data/patchbay/world-pictures");
after(() => rmSync(home, { recursive: true }));

const latin = (text) => Buffer.from(text, "latin1");
const png = (side) => latin(`\x89PNG\r\n\x1a\n<${side}>IEND\xaeB\x60\x82`);
const ok = (body) => ({ status: 200, body });
const to = (location) => ({ status: 302, location, body: "moved" });
const HOUR = 3600000;
let dns, web, sipsBroken;

const flag = (args, name) => args[args.indexOf(name) + 1];

function curl(args) {
  const answer = web[flag(args, "--url")];
  if (!answer) return { code: 28, stdout: "" };
  if (answer.code) return { code: answer.code, stdout: "" };
  writeFileSync(flag(args, "--output"), answer.body ?? "");
  return { code: 0, stdout: `${answer.status}\n${answer.location ?? ""}\n` };
}

function sips(args) {
  const source = args[0] === "-g" ? args.at(-1) : args[args.indexOf("--out") - 1];
  const side = /<(\d+)>/.exec(readFileSync(source, "latin1"))?.[1];
  if (args[0] === "-g") return { code: 0, stdout: side ? `  pixelWidth: ${side}\n  pixelHeight: ${side}\n` : "  pixelWidth: <nil>\n" };
  if (sipsBroken) return { code: 13, stdout: "" };
  writeFileSync(flag(args, "--out"), latin(`${png(128).toString("latin1").slice(0, 8)}from ${side ?? "svg"} IEND\xaeB\x60\x82`));
  return { code: 0, stdout: "" };
}

const TOOLS = {
  dscacheutil: (args) => ({ code: 0, stdout: (dns[args.at(-1)] ?? []).map((ip) => `${ip.includes(":") ? "ipv6" : "ip"}_address: ${ip}\n`).join("") }),
  curl, sips,
  mv: ([a, b]) => { renameSync(a, b); return { code: 0, stdout: "" }; },
  rm: ([, path]) => { rmSync(path, { recursive: true, force: true }); return { code: 0, stdout: "" }; },
  sh: (args) => { copyFileSync(args[4], args[5]); return { code: 0, stdout: "" }; },
};

beforeEach(() => {
  rmSync(folder, { recursive: true, force: true });
  resetHost({ appHome: home, home: "/Users/me" });
  dns = { "example.com": ["93.184.216.34"], "www.example.com": ["93.184.216.34"], "router.example.com": ["192.168.1.1"], "evil.net": ["8.8.4.4"] };
  web = {};
  sipsBroken = false;
  H.exec = (cmd, args) => TOOLS[cmd](args);
});

const asked = () => H.execs.filter(([c]) => c === "curl").map(([, a]) => flag(a, "--url"));
const made = (r) => readFileSync(join(folder, r.name), "latin1").slice(8, -8);
const left = () => (existsSync(folder) ? readdirSync(folder) : []);

test("the sharpest icon of the site is stored under our own name, and nothing else is left", async () => {
  web = { "https://example.com/": ok('<link rel="icon" sizes="32x32" href="/32.png"><link rel="apple-touch-icon" href="/touch.png">'), "https://example.com/touch.png": ok(png(180)) };
  const r = await io.pictureFromSite("example.com", []);
  assert.match(r.name, /^w-[a-z0-9]+-[a-z0-9]+\.png$/);
  assert.equal(made(r), "from 180 ");
  assert.deepEqual(asked(), ["https://example.com/", "https://example.com/touch.png"]);
  assert.deepEqual(left(), [r.name]);
});

test("curl is pinned to the checked address, reads no settings, proxy or cookies, and says nothing about the owner", async () => {
  await io.pictureFromSite("example.com", []);
  const args = H.execs.find(([c]) => c === "curl")[1];
  assert.equal(args[0], "-q");
  assert.equal(flag(args, "--resolve"), "example.com:443:93.184.216.34");
  assert.equal(flag(args, "--noproxy"), "*");
  assert.equal(flag(args, "--user-agent"), "Mozilla/5.0");
  assert.ok(Number(flag(args, "--max-time")) <= 12 && Number(flag(args, "--max-filesize")) > 0);
  assert.ok(!args.some((a) => /cookie|referer|--location|^-L$|@|patchbay-|Users\/me/i.test(a)), args.join(" "));
});

test("the manifest is asked when the page names no sharp icon; then /favicon.ico when all is small", async () => {
  web = { "https://example.com/": ok('<link rel="manifest" href="/app.json">'), "https://example.com/app.json": ok('{"icons":[{"src":"/192.png","sizes":"192x192"}]}'), "https://example.com/192.png": ok(png(192)) };
  assert.equal(made(await io.pictureFromSite("example.com", [])), "from 192 ");
  web = { "https://example.com/": ok('<link rel="icon" sizes="16x16" href="/16.png">'), "https://example.com/16.png": ok(png(16)), "https://example.com/favicon.ico": ok(png(48)) };
  assert.equal(made(await io.pictureFromSite("example.com", [])), "from 48 ");
});

test("a page that says an error still leaves /favicon.ico to try", async () => {
  web = { "https://example.com/": { status: 403, body: "no" }, "https://example.com/favicon.ico": ok(png(32)) };
  assert.equal(made(await io.pictureFromSite("example.com", [])), "from 32 ");
});

test("the size a page promises is not believed: the real one decides", async () => {
  web = { "https://example.com/": ok('<link rel="icon" sizes="512x512" href="/liar.png"><link rel="icon" sizes="96x96" href="/96.png">'), "https://example.com/liar.png": ok(png(16)), "https://example.com/96.png": ok(png(96)) };
  assert.equal(made(await io.pictureFromSite("example.com", [])), "from 96 ");
});

test("a site that moved is followed to its new host, and pictures are taken from there", async () => {
  web = { "https://example.com/": to("https://evil.net/"), "https://evil.net/": ok('<link rel="apple-touch-icon" href="/t.png">'), "https://evil.net/t.png": ok(png(180)) };
  assert.equal(made(await io.pictureFromSite("example.com", [])), "from 180 ");
});

test("a local address is refused before any request: typed, in any form, by name, or one of several answers", async () => {
  dns["mixed.example.com"] = ["93.184.216.34", "10.0.0.1"];
  for (const local of ["http://127.0.0.1", "http://2130706433/", "http://[::1]/", "192.168.1.1", "169.254.169.254", "router.example.com", "mixed.example.com"]) {
    assert.deepEqual(await io.pictureFromSite(local, []), { error: "closed" }, local);
  }
  assert.deepEqual(asked(), []);
});

test("a VPN that answers with a stand-in address: refused, and the words are about the VPN", async () => {
  dns["example.com"] = ["198.18.0.7"];
  assert.deepEqual(await io.pictureFromSite("example.com", []), { error: "vpn" });
  assert.deepEqual(await io.pictureFromSite("198.18.0.7", []), { error: "closed" });
  assert.deepEqual(asked(), []);
});

test("a redirect into the local network, or from https to http, is refused", async () => {
  for (const next of ["https://router.example.com/", "https://127.0.0.1/", "http://example.com/", "file:///etc/passwd"]) {
    web = { "https://example.com/": to(next) };
    H.execs.length = 0;
    assert.deepEqual(await io.pictureFromSite("example.com", []), { error: "closed" }, next);
    assert.deepEqual(asked(), ["https://example.com/"], next);
  }
});

test("an icon that leads to a local or foreign address is skipped, not fetched", async () => {
  web = { "https://example.com/": ok('<link rel="icon" href="https://evil.net/a.png"><link rel="icon" href="https://router.example.com/a.png"><link rel="icon" href="/b.png">'), "https://example.com/b.png": to("https://evil.net/b.png") };
  assert.deepEqual(await io.pictureFromSite("example.com", []), { error: "none" });
  assert.ok(asked().every((u) => u.startsWith("https://example.com/")), asked().join());
});

test("endless redirects stop", async () => {
  web = { "https://example.com/": to("https://example.com/") };
  assert.deepEqual(await io.pictureFromSite("example.com", []), { error: "none" });
  assert.equal(asked().length, 6);
});

const PAGE = "https://example.com/", TOUCH = "https://example.com/touch.png";
const SITE = { [PAGE]: ok('<link rel="apple-touch-icon" href="/touch.png">'), [TOUCH]: ok(png(180)) };
const LOST = { timedOut: 28, refused: 7, handshakeCut: 35, noReply: 52, reset: 56, cutShort: 18 };
const curls = () => H.execs.filter(([c]) => c === "curl").map(([, a]) => a);

function failFirst(url, code, times) {
  let failures = times;
  H.exec = (cmd, args) => (cmd === "curl" && flag(args, "--url") === url && failures-- > 0 ? { code, stdout: "" } : TOOLS[cmd](args));
}

function onClock(t, spend) {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  t.after(() => mock.timers.reset());
  H.exec = (cmd, args, options) => {
    mock.timers.tick(spend(cmd, args, options) * 1000);
    return TOOLS[cmd](args);
  };
}

test("a connection that did not open or broke is tried again, for the page and for the icon", async () => {
  web = SITE;
  for (const [name, code] of Object.entries(LOST)) {
    for (const url of [PAGE, TOUCH]) {
      failFirst(url, code, 2);
      assert.equal(made(await io.pictureFromSite("example.com", [])), "from 180 ", `${name} ${url}`);
    }
  }
});

test("every attempt checks the address again and is pinned to what that check found", async () => {
  web = SITE;
  const answers = [["93.184.216.34"], ["8.8.8.8"], ["192.168.1.1"]];
  H.exec = (cmd, args) => {
    if (cmd === "dscacheutil") dns["example.com"] = answers.shift();
    return cmd === "curl" ? { code: 28, stdout: "" } : TOOLS[cmd](args);
  };
  assert.deepEqual(await io.pictureFromSite("example.com", []), { error: "closed" });
  assert.deepEqual(curls().map((a) => flag(a, "--resolve")), ["example.com:443:93.184.216.34", "example.com:443:8.8.8.8"]);
});

test("what another attempt cannot mend is asked once: an error answer, a bad certificate, too big a page", async () => {
  const seen = async (answer) => {
    web = { [PAGE]: answer, "https://example.com/favicon.ico": { status: 404 } };
    H.execs.length = 0;
    assert.deepEqual(await io.pictureFromSite("example.com", []), { error: "none" });
    return asked().filter((u) => u === PAGE).length;
  };
  for (const answer of [{ status: 404 }, { status: 503 }, { code: 60 }, { code: 63 }]) assert.equal(await seen(answer), 1, JSON.stringify(answer));
});

test("a site that never answers is given up after three attempts and 10 seconds", async (t) => {
  onClock(t, (cmd, args) => (cmd === "curl" ? Number(flag(args, "--connect-timeout")) : 0));
  const start = Date.now();
  assert.deepEqual(await io.pictureFromSite("example.com", []), { error: "silent" });
  assert.equal(asked().length, 3);
  assert.equal(Date.now() - start, 10000);
});

test("all attempts of one request share its 12 seconds: a site that opens and stays quiet is not asked again", async (t) => {
  onClock(t, (cmd, args) => (cmd === "curl" ? Number(flag(args, "--max-time")) : 0));
  const start = Date.now();
  assert.deepEqual(await io.pictureFromSite("example.com", []), { error: "silent" });
  assert.equal(asked().length, 1);
  assert.equal(Date.now() - start, 12000);
});

test("the whole search ends in 40 seconds, attempts and slow name answers included", async (t) => {
  web = { [PAGE]: ok([1, 2, 3, 4, 5, 6].map((n) => `<link rel="icon" href="/${n}.png">`).join("")) };
  onClock(t, (cmd, args, options) => {
    if (cmd === "dscacheutil") return Math.min(4, options.timeout / 1000);
    return cmd === "curl" && flag(args, "--url") !== PAGE ? Math.min(Number(flag(args, "--connect-timeout")), Number(flag(args, "--max-time"))) : 0;
  });
  const start = Date.now();
  assert.deepEqual(await io.pictureFromSite("example.com", []), { error: "none" });
  assert.equal(Date.now() - start, 40000);
});

test("http stays http only when the owner typed it", async () => {
  web = { "http://example.com/": ok('<link rel="icon" href="/a.png">'), "http://example.com/a.png": ok(png(128)) };
  assert.ok((await io.pictureFromSite("http://example.com", [])).name);
  assert.deepEqual(await io.pictureFromSite("example.com", []), { error: "silent" });
});

test("no answer, an unknown name, a program that cannot start: the site is silent", async () => {
  assert.deepEqual(await io.pictureFromSite("example.com", []), { error: "silent" });
  assert.deepEqual(await io.pictureFromSite("nowhere.example", []), { error: "silent" });
  H.exec = (cmd, args) => { if (cmd === "dscacheutil") throw new Error("no program"); return TOOLS[cmd](args); };
  assert.deepEqual(await io.pictureFromSite("example.com", []), { error: "silent" });
  assert.deepEqual(await io.pictureFromSite("not an address", []), { error: "address" });
  assert.deepEqual(left(), []);
});

test("what is not a picture is not stored: html under .png, too many pixels, too big a file, a dangerous svg, a failed conversion", async () => {
  const page = ok('<link rel="icon" href="/a.png">');
  for (const a of [ok("<html>"), ok(png(90000)), { code: 63 }, ok("<svg><script/></svg>"), ok("")]) {
    web = { "https://example.com/": page, "https://example.com/a.png": a };
    assert.deepEqual(await io.pictureFromSite("example.com", []), { error: "none" });
  }
  web["https://example.com/a.png"] = ok(png(128));
  sipsBroken = true;
  assert.deepEqual(await io.pictureFromSite("example.com", []), { error: "none" });
  assert.deepEqual(left(), []);
});

test("a file of the owner: a picture is stored, junk and a file over 10 MB are refused, the file itself stays", async () => {
  const own = join(home, "my logo; $(x).svg");
  writeFileSync(own, '<svg viewBox="0 0 1 1"/>');
  assert.equal(made(await io.pictureFromFile(own, [])), "from svg ");
  assert.ok(existsSync(own));
  writeFileSync(own, "junk");
  assert.deepEqual(await io.pictureFromFile(own, []), { error: "file" });
  writeFileSync(own, Buffer.concat([png(64), Buffer.alloc(10 * 1024 * 1024)]));
  assert.deepEqual(await io.pictureFromFile(own, []), { error: "big" });
});

test("a new search sweeps what a closed window left, but nothing in use, fresh or not ours", async () => {
  const at = (ago) => (Date.now() - ago).toString(36);
  const [old, used, fresh] = [`w-${at(2 * HOUR)}-a.png`, `w-${at(2 * HOUR)}-b.png`, `w-${at(60000)}-c.png`];
  mkdirSync(folder, { recursive: true });
  for (const f of [old, used, fresh, "notes.txt"]) writeFileSync(join(folder, f), "x");
  await io.pictureFromSite("example.com", [used]);
  assert.deepEqual(left().sort(), [fresh, used, "notes.txt"].sort());
});

test("only a picture of ours can be dropped", async () => {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "w-1-a.png"), "x");
  writeFileSync(join(home, "data/patchbay/config.json"), "{}");
  for (const name of ["../config.json", null, undefined, "w-1-a.png"]) await io.dropPicture(name);
  assert.deepEqual(left(), []);
  assert.ok(existsSync(join(home, "data/patchbay/config.json")));
});

test("the config gives a world its picture only while the file is there and whole; an old config reads as before", async () => {
  const world = (id, picture) => ({ id, name: id, hue: 5, projects: [], ...(picture ? { picture } : {}) });
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "w-1-a.png"), png(128));
  writeFileSync(join(folder, "w-1-b.png"), png(128).subarray(0, 12));
  writeFileSync(io.configFile(), JSON.stringify({ worlds: [world("a", "w-1-a.png"), world("b", "w-1-b.png"), world("c", "w-1-c.png"), world("d", "../../x.png"), world("e")] }));
  const pics = (await io.loadConfig()).worlds.map((w) => w.pic);
  assert.deepEqual(pics, ["data/patchbay/world-pictures/w-1-a.png", undefined, undefined, undefined, undefined]);
  assert.ok(!Object.hasOwn((await io.loadConfigRaw()).config.worlds[4], "pic"));
});
