import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { chatOf } from "./rows-snapshot.mjs";
import { BROWSERS } from "../browser-list.js";

const { linkPanel } = await import("../ui/link-panel.js");
const { chipAt, CHIP_H, CHIP_PY } = await import("../ui/files.js");
const { LIST_PT } = await import("../ui/look.js");
const TASK = "https://jira.example.com/browse/BOOK-417", PULL = "https://git.example.com/pull/482";
const REFUSED = { code: 1, stdout: "" };
let runs, openWith;
beforeEach(() => {
  runs = []; openWith = { code: 0, stdout: "" };
  Object.assign(state, { runs: [], sets: [], shared: {}, exec: async (cmd, args) => {
    runs.push([cmd, ...args]);
    if (cmd === "/usr/bin/open") return openWith;
    return { code: 0, stdout: JSON.stringify(args.slice(5).map((id) => ({ id, icon: `${id}-1.png` }))) };
  } });
});
const opens = () => runs.filter(([cmd]) => cmd === "/usr/bin/open");

function chatWith(text) {
  const c = chatOf([{ kind: "agent", id: "a5", text }]);
  Object.assign(c, { tail: { start: 0, path: "/l.jsonl" }, machine: null, files: [], shown: true, t: {}, pictures: new Map(), said: [], listH: 600 });
  c.say = (words) => c.said.push(words);
  return c;
}

function hostOf() {
  const cx = { timers: [], jobs: [], opened: [], clip: null, notify() {}, spawn(fn) { cx.jobs.push(fn(cx)); }, open_url(url) { cx.opened.push(url); }, write_to_clipboard(t) { cx.clip = t; },
    timer: { after: (ms, fn) => cx.timers.push(fn) },
    async settle() { while (cx.timers.length || cx.jobs.length) { for (const fn of cx.timers.splice(0)) fn(cx); await Promise.all(cx.jobs.splice(0)); } } };
  return cx;
}

function placeOn(c, name) {
  const rows = c.rows(), i = rows.findIndex((r) => r.kind === "files" && r.chips.some((f) => f.name === name)), sizes = rows.map((r) => (r.kind === "files" ? CHIP_H + 2 * CHIP_PY : 40));
  c.listWas = { rows, sizes }; c.range = { start: 0, end: rows.length }; c.scroll = { offset: () => ({ y: 0 }) };
  const x = Array.from({ length: 672 }, (_, n) => n).find((n) => chipAt(c, rows[i], n)?.chip?.name === name) + 5;
  return { row: rows[i], x: c.edges().left + x, y: LIST_PT + sizes.slice(0, i).reduce((a, b) => a + b, 0) + 10 };
}
async function overChip(c, name, cx = hostOf()) {
  const at = placeOn(c, name);
  c.overFiles(at, cx);
  await cx.settle();
  return { cx, at };
}

test("the plates keep quiet until the pointer stays on one, then the panel gives the address, copying and the browsers", async () => {
  const c = chatWith(`Wrote [BOOK-417](${TASK}) and ${PULL}`), cx = hostOf(), at = placeOn(c, "BOOK-417");
  c.overFiles(at, cx);
  assert.equal(linkPanel(c, c.tk, c.rows()), null, "a pointer passing by opens nothing");
  await cx.settle();
  assert.equal(c.linkTip.shown, TASK);
  assert.deepEqual(c.linkBrowsers().map((b) => b.key), ["safari", "dia", "chrome"]);
  assert.ok(linkPanel(c, c.tk, c.rows()));
});

test("the panel stays while the pointer goes onto it and closes a little after it left", async () => {
  const c = chatWith(`Wrote [BOOK-417](${TASK})`), { cx, at } = await overChip(c, "BOOK-417");
  c.overFiles({ x: at.x, y: at.y + CHIP_H + 6 }, cx);
  await cx.settle();
  assert.ok(c.linkTip?.open);
  c.overLinkPanel(true, cx); c.leaveFiles(cx);
  await cx.settle();
  assert.ok(c.linkTip?.open, "the list says the pointer left when the panel covers it");
  c.overLinkPanel(false, cx);
  await cx.settle();
  assert.equal(c.linkTip, null);
});

test("a press on the plate opens the default browser at once; a browser's sign opens that one, by its id and with the address as one argument", async () => {
  const c = chatWith(`Wrote [BOOK-417](${TASK})`), { cx, at } = await overChip(c, "BOOK-417");
  c.openLinkIn(TASK, "dia", cx);
  await cx.settle();
  assert.deepEqual(opens(), [["/usr/bin/open", "-b", "company.thebrowser.dia", TASK]]);
  c.press = { x: at.x, at: Date.now() };
  c.clickRow(at.row.id, c.rows(), cx);
  assert.deepEqual(cx.opened, [TASK]);
});

test("nothing opens for a browser that is not shown or an address that is not of the web", async () => {
  const c = chatWith(`Wrote [BOOK-417](${TASK})`), { cx } = await overChip(c, "BOOK-417");
  c.openLinkIn(TASK, "arc", cx); c.openLinkIn("--args", "dia", cx); c.openLinkIn("file:///etc/passwd", "dia", cx); c.openLink("javascript:alert(1)", cx);
  await cx.settle();
  assert.deepEqual([opens(), cx.opened], [[], []]);
});

test("a browser that did not open the link is named", async () => {
  const c = chatWith(`Wrote [BOOK-417](${TASK})`), { cx } = await overChip(c, "BOOK-417");
  openWith = REFUSED;
  c.openLinkIn(TASK, "chrome", cx);
  await cx.settle();
  assert.match(c.said[0], /Chrome/);
});

test("copying gives the whole address, from the panel and by the right button on the plate", async () => {
  const c = chatWith(PULL), { cx, at } = await overChip(c, "git.example.com");
  c.copyLink(PULL, cx);
  assert.deepEqual([cx.clip, c.copied], [PULL, `link:${PULL}`]);
  const right = hostOf();
  c.copyFilePath(at.row.id, c.rows(), { local_position: { x: at.x } }, right);
  assert.equal(right.clip, PULL);
});

test("the installed browsers are asked for once, not at every look at a link and never while drawing", async () => {
  const c = chatWith(`Wrote [BOOK-417](${TASK})`);
  for (let i = 0; i < 5; i++) c.rows();
  await overChip(c, "BOOK-417");
  c.linkTip = null;
  await overChip(c, "BOOK-417");
  assert.ok(runs.filter(([cmd]) => cmd === "/usr/bin/osascript").length <= 1);
});

test("the owner's choice of browsers decides which signs stand in the panel", async () => {
  const c = chatWith(`Wrote [BOOK-417](${TASK})`);
  await overChip(c, "BOOK-417");
  c.tk = { ...c.tk, links: BROWSERS.map((b) => b.key) };
  assert.equal(c.linkBrowsers().length, BROWSERS.length);
  c.tk = { ...c.tk, links: [] };
  assert.deepEqual(c.linkBrowsers(), []);
});

test("a link of another machine's session is an ordinary link", () => {
  const c = chatWith(`Wrote [BOOK-417](${TASK})`);
  c.machine = "build";
  assert.equal(c.rows().find((r) => r.kind === "files").chips[0].away, undefined);
});

test("a long conversation reads the links of its newest answers at once and of an older one only when it is scrolled to", async () => {
  const text = (n) => `Wrote [BOOK-${n}](https://jira.example.com/browse/BOOK-${n})`;
  const c = chatOf(Array.from({ length: 40 }, (_, n) => ({ kind: "agent", id: `a${n}`, text: text(n) })));
  Object.assign(c, { tail: { start: 0, path: "/l.jsonl" }, machine: null, files: [], shown: true, t: {}, pictures: new Map() });
  const plates = () => c.rows().filter((r) => r.kind === "files").map((r) => r.chips[0].name);
  assert.deepEqual(plates(), ["BOOK-34", "BOOK-35", "BOOK-36", "BOOK-37", "BOOK-38", "BOOK-39"]);
  c.range = { start: 0, end: 1 };
  const cx = hostOf();
  let drawn = 0;
  cx.notify = () => { drawn++; };
  c.picturesSoon(cx, c.rows());
  await cx.settle();
  assert.equal(drawn, 1, "the plates that came are drawn");
  assert.equal(plates()[0], "BOOK-0");
  assert.ok(!plates().includes("BOOK-20"));
  drawn = 0;
  c.picturesSoon(cx, c.rows());
  await cx.settle();
  c.picturesSoon(cx, c.rows());
  await cx.settle();
  assert.ok(drawn <= 1, "it comes to rest");
});

test("while the panel is open a plate under it does not light up", async () => {
  const { filesRow } = await import("../ui/files.js");
  const c = chatWith(`Wrote [BOOK-417](${TASK}) and [BOOK-418](${TASK}8)`), row = c.rows().find((r) => r.kind === "files");
  const lit = () => { state.calls = []; filesRow({ chat: c, x: row, tk: c.tk, col: (el) => el, g: 0 }); return state.calls.filter(([name]) => name === "hover").length; };
  assert.equal(lit(), 2);
  await overChip(c, "BOOK-417");
  assert.equal(lit(), 0);
  state.calls = null;
});
