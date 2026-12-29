import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { chatOf } from "./rows-snapshot.mjs";

const LOG = "/logs/s.jsonl";
const pic = (name, w = 100, h = 50) => ({ path: `data/patchbay/chat-pictures/${name}`, w, h });
const ok = (...pics) => ({ state: "ok", pics, at: Date.now(), looks: 1 });

function chatWith(items, known = {}) {
  const c = chatOf(items);
  Object.assign(c, { tail: { start: 0, path: LOG }, machine: null, files: [], shown: true, t: { foreground: { cwd: "/work" } } });
  c.pictures = new Map(Object.entries(known).map(([k, v]) => [`${LOG}|${k}`, v]));
  return c;
}
const user = (id, text, more = {}) => ({ kind: "user", id, text, images: 0, ...more });
const agent = (id, text) => ({ kind: "agent", id, text });
const tools = (id, ...steps) => ({ kind: "tools", id, steps: steps.map((s, i) => ({ id: `${id}s${i}`, kind: "read", count: 1, lines: [{ key: "tool.none" }], ...s })) });
const of = (c, ...kinds) => c.rows().filter((r) => kinds.includes(r.kind));

let asked;
beforeEach(() => {
  asked = [];
  state.overlays = [];
  state.exec = async (cmd, args) => {
    asked.push([cmd, ...args]);
    if (cmd !== "python3") return { code: 0, stdout: "ok 840 525\n" };
    const { jobs } = JSON.parse(args[3]);
    return { code: 0, stdout: JSON.stringify(jobs.map((j) => {
      if (j.kind === "there") return { state: "ok", found: {} };
      if (j.kind === "kept") return { state: "gone" };
      return j.kind === "page" ? { state: "ok", file: j.path, sha: "abc" } : { state: "ok", pics: [{ name: `${asked.length}.png`, w: 60, h: 40 }] };
    })) };
  };
});
const jobsAsked = () => asked.filter(([cmd]) => cmd === "python3").flatMap((a) => JSON.parse(a[4]).jobs);

async function draw(c) {
  const rows = c.rows(), spawned = [];
  const cx = { notify() { c.notified = true; }, spawn: (fn) => spawned.push(fn(cx)) };
  c.picturesSoon(cx, rows);
  await Promise.all(spawned);
  return spawned.length;
}

test("a picture in an answer stands where the answer put it, inside the answer's block", () => {
  const c = chatWith([agent("a5", "Look:\n\n![x](/p/a.png)\n\nDone")], { "a5|/p/a.png": ok(pic("1.png")) });
  const rows = c.rows().filter((r) => r.blk === "a5");
  assert.deepEqual(rows.map((r) => r.kind), ["agent", "pics", "agent", "band"]);
});

test("two pictures stand side by side, the same one is shown once, and a third goes to the next row", () => {
  const known = { "a5|/a.png": ok(pic("1.png")), "a5|/b.png": ok(pic("1.png")), "a5|/c.png": ok(pic("2.png")), "a5|/d.png": ok(pic("3.png")) };
  const rows = of(chatWith([agent("a5", "/a.png /b.png /c.png /d.png")], known), "pics");
  assert.deepEqual(rows.map((r) => r.pics.map((p) => p.path.slice(-5))), [["1.png", "2.png"], ["3.png"]]);
});

test("a lost, too large or broken picture is a quiet line; a file only mentioned by a short name and not found says nothing", () => {
  const known = { "a5|/a.png": { state: "gone" }, "a5|/b.png": { state: "big" }, "a5|c.png": { state: "gone" } };
  assert.deepEqual(of(chatWith([agent("a5", "/a.png /b.png c.png")], known), "picnote").map((r) => [r.note, r.name]), [["picture.gone", "a.png"], ["picture.big", "b.png"]]);
});

test("a page written in the turn is shown under its last answer once the turn is over, and once if the answer names it", () => {
  const made = { made: ["/w/out/index.html"] }, items = [user("u1", "go"), tools("t2", made), agent("a3", "Half"), tools("t4"), agent("a5", "Done")];
  const known = { "a5|/w/out/index.html": { state: "ok", file: "/w/out/index.html", shot: { path: "data/s.png" } }, "a5|out/index.html": { state: "ok", file: "/w/out/index.html", shot: { path: null } } };
  assert.deepEqual(of(chatWith(items, known), "page").map((r) => [r.blk, r.name, r.shot]), [["a5", "index.html", "data/s.png"]]);
  const named = [...items.slice(0, -1), agent("a5", "See `out/index.html`")];
  assert.equal(of(chatWith(named, known), "page").length, 1);
  const working = chatWith(items, known);
  working.busy = () => "working";
  assert.equal(of(working, "page").length, 0);
});

test("the pictures of steps are asked for and shown only when the steps are open", async () => {
  const c = chatWith([tools("t2", { pics: true, out: 70 }, { seen: "/p/x.png", out: 90 }, {})]);
  assert.equal(await draw(c), 0);
  c.opened.add("t2");
  await draw(c);
  assert.deepEqual(jobsAsked().map((j) => [j.kind, j.off ?? j.path, j.side]), [["log", 70, 144], ["file", "/p/x.png", 144]]);
  assert.equal(of(c, "steppics")[0].pics.length, 1, "both answers are the same picture");
});

test("the person's own pictures come from the record of the message, with the sent paths to fall back on, and the words «1 image» go", async () => {
  const c = chatWith([user("u40", "look\n/tmp/pasted-1.png", { images: 1 })]);
  await draw(c);
  const [job] = jobsAsked();
  assert.deepEqual([job.kind, job.off, job.log, job.paths], ["log", 40, LOG, ["/tmp/pasted-1.png"]]);
  const rows = c.rows();
  assert.equal(rows.find((r) => r.kind === "pics").side, "user");
  assert.equal(rows.find((r) => r.id === "u40").pics, true);
  assert.equal(rows.find((r) => r.id === "u40").text, "look", "a path the picture stands for is not repeated in words");
});

test("a message with more pictures than are shown says how many more", () => {
  const seven = chatWith([user("u1", "look", { images: 7 })], { "u1|own": ok(...Array.from({ length: 7 }, (_, i) => pic(`${i}.png`))) });
  const rows = of(seven, "pics");
  assert.deepEqual([rows.flatMap((r) => r.pics).length, rows.at(-1).more], [6, 1]);
});

test("only what is near the window is looked at, one look at a time, and what is known is not looked at again", async () => {
  const c = chatWith(Array.from({ length: 60 }, (_, i) => agent(`a${i}`, `/p/${i}.png`)));
  c.range = { start: 0, end: 4 };
  const rows = c.rows(), cx = { notify() {}, spawn() { cx.n = (cx.n ?? 0) + 1; } };
  c.picturesSoon(cx, rows);
  c.picturesSoon(cx, rows);
  assert.equal(cx.n, 1);
  c.picturing = null;
  while (await draw(c));
  assert.ok(jobsAsked().length < 12, `${jobsAsked().length} looked at`);
});

test("tall pictures do not fold a short answer: what the agent shows is seen at once", () => {
  const known = { "a5|/a.png": ok(pic("1.png", 900, 900)), "a5|/b.png": ok(pic("2.png", 900, 900)), "a5|/c.png": ok(pic("3.png", 900, 900)) };
  const c = chatWith([agent("a5", "One\n\n![a](/a.png)\n\nTwo\n\n![b](/b.png)\n\nThree\n\n![c](/c.png)\n\nEnd")], known);
  assert.equal(of(c, "fold").length, 0);
  assert.equal(of(c, "pics").length, 3);
});

test("a short name waits until the session's folder is known, as the first rows are drawn before it is", async () => {
  const c = chatWith([agent("a5", "![x](shot.png)")]);
  c.t = null;
  assert.equal(await draw(c), 0);
  c.t = { cwd: "/work" };
  await draw(c);
  assert.equal(jobsAsked()[0].cwd, "/work");
  assert.equal(of(c, "pics").length, 1);
});

test("a failed look is not repeated at every redraw: a minute later, three times at most", async () => {
  state.exec = async (...a) => { asked.push(a); return { code: 1, stdout: "" }; };
  const c = chatWith([agent("a5", "/p/a.png")]), entry = () => c.pictures.get(`${LOG}|a5|/p/a.png`);
  await draw(c);
  assert.equal(await draw(c), 0);
  for (let i = 0; i < 5; i++) { entry().at -= 61000; await draw(c); }
  assert.equal(asked.length, 3);
});

const cutShort = (cx) => ({ ...cx, notify() { cx.n = (cx.n ?? 0) + 1; }, spawn() {} });

test("a look Herdr cut short without its finally gives its place back after a time, and the chat redraws by itself to look again", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const c = chatWith([agent("a5", "/p/a.png")]), cx = {};
  c.picturesSoon(cutShort(cx), c.rows());
  assert.equal(await draw(c), 0, "one look at a time while the first may still be going");
  c.picturesAlive(cutShort(cx));
  assert.equal(cx.n, undefined);
  t.mock.timers.tick(60001);
  c.picturesAlive(cutShort(cx));
  assert.equal(cx.n, 1);
  await draw(c);
  assert.equal(of(c, "pics").length, 1);
});

test("a late end of a look whose place was given back does not free the place of the look after it", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const c = chatWith([agent("a5", "/p/a.png")]), ends = [], runs = [];
  state.exec = () => new Promise((resolve) => ends.push(() => resolve({ code: 0, stdout: "[]" })));
  const cx = { notify() {}, spawn: (fn) => runs.push(fn(cx)) };
  c.picturesSoon(cx, c.rows());
  t.mock.timers.tick(60001);
  c.picturesAlive(cx);
  c.picturesSoon(cx, c.rows());
  const second = c.picturing;
  ends[0]();
  await runs[0];
  assert.equal(c.picturing, second);
  ends[1]();
  await runs[1];
  assert.equal(c.picturing, null);
});

test("a large view cut short does not keep the next press from opening one", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const c = chatWith([agent("a5", "/p/a.png")]), spawned = [], cx = { notify() {}, spawn: () => spawned.push(1) };
  const large = { ...pic("1.png"), want: { key: "k", job: { kind: "file", path: "/p/a.png" } } };
  c.openLarge(large, cx);
  c.openLarge(large, cx);
  assert.equal(spawned.length, 1);
  t.mock.timers.tick(60001);
  c.openLarge(large, cx);
  assert.equal(spawned.length, 2);
});

test("a page is pictured after it is found, and one that could not be pictured keeps its card", async () => {
  const c = chatWith([agent("a5", "/p/i.html")]);
  await draw(c);
  assert.equal(of(c, "page")[0].shot, null);
  await draw(c);
  assert.match(of(c, "page")[0].shot, /abc-840\.png$/);
  assert.ok(asked.some(([cmd]) => cmd === "/usr/bin/sandbox-exec"));
  const look = state.exec;
  state.exec = async (cmd, args) => (cmd === "python3" ? look(cmd, args) : { code: 0, stdout: "blank\n" });
  const blank = chatWith([agent("a5", "/p/i.html")], { "a5|/p/i.html": { state: "ok", file: "/p/i.html", sha: "x", at: Date.now(), looks: 1 } });
  await draw(blank);
  await draw(blank);
  assert.equal(of(blank, "page").length, 1);
  assert.equal(await draw(blank), 0, "it is not tried again and again");
});

test("on another machine the files are looked at there, while what waits in the box is always here", async () => {
  const c = chatWith([agent("a5", "/p/a.png")]);
  c.machine = "vps";
  c.files = [{ path: "/here/b.png", image: true }, { path: "/here/notes.txt" }];
  await draw(c);
  await draw(c);
  const looks = asked.map((a) => JSON.parse(a[4]));
  assert.deepEqual(looks.map((l) => [l.machine, l.jobs.filter((j) => j.kind !== "there").map((j) => j.path)]), [[null, ["/here/b.png"]], ["vps", ["/p/a.png"]]]);
  assert.ok(c.fileThumb("/here/b.png"));
});

test("a press on a picture opens that picture, one beside it opens nothing; a press on a page opens it whole in the large window", async () => {
  const c = chatWith([agent("a5", "/a.png /b.png /i.html")], { "a5|/a.png": ok(pic("1.png")), "a5|/b.png": ok(pic("2.png")), "a5|/i.html": { state: "ok", file: "/i.html", shot: { path: null } } });
  const rows = c.rows(), { left } = c.edges(), opened = [];
  c.openLarge = (p) => opened.push(p.path.slice(-5));
  const cx = { notify() {}, spawn: (fn) => fn(cx) }, press = (kind, x) => { c.press = { x: left + x, y: 0, at: Date.now() }; c.clickRow(rows.find((r) => r.kind === kind).id, rows, cx); };
  press("pics", 10); press("pics", 120); press("pics", 400);
  assert.deepEqual(opened, ["1.png", "2.png"]);
  press("page", 600);
  assert.equal(state.overlays.length, 0);
  press("page", 20);
  assert.equal(asked.length, 0, "the window draws the page itself");
  const { mod, props, width } = state.overlays.at(-1);
  assert.deepEqual([mod, props.page, props.name, props.w, props.text["page.gone"], props.dark], ["patchbay-picture", "/i.html", "i.html", width, "This page is no longer there", true]);
});
