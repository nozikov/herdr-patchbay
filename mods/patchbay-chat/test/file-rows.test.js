import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { chatOf } from "./rows-snapshot.mjs";

const LOG = "/logs/s.jsonl";
let runs, answers;
beforeEach(() => {
  runs = []; answers = [];
  Object.assign(state, { runs: [], sets: [], shared: {}, exec: async (cmd, args) => {
    runs.push([cmd, ...args]);
    const asked = cmd === "python3" ? JSON.parse(args[3]) : {};
    if (asked.how) return { code: 0, stdout: JSON.stringify(answers.shift() ?? { state: "failed" }) };
    return { code: 0, stdout: JSON.stringify((asked.jobs ?? []).map((j) => (j.kind === "there"
      ? { state: "ok", found: Object.fromEntries(j.paths.map((p) => [p, { dir: p.endsWith("/") }])) } : { state: "gone" }))) };
  } });
});

function chatWith(text, over = {}) {
  const c = chatOf([{ kind: "agent", id: "a5", text }]);
  Object.assign(c, { tail: { start: 0, path: LOG }, machine: null, files: [], shown: true, t: { foreground: { cwd: "/work" } }, pictures: new Map(), said: [], ...over });
  c.say = (words) => c.said.push(words);
  return c;
}
const cxOf = (c) => { const cx = { jobs: [], notify() { c.redraws = (c.redraws ?? 0) + 1; }, spawn(fn) { cx.jobs.push(fn(cx)); }, write_to_clipboard(t) { c.clip = t; } }; return cx; };
async function looked(c) {
  const cx = cxOf(c);
  c.picturesSoon(cx, c.rows());
  await Promise.all(cx.jobs);
  return c;
}
const kinds = (c) => c.rows().filter((r) => r.blk === "a5").map((r) => r.kind);
const chips = (c) => c.rows().filter((r) => r.kind === "files").flatMap((r) => r.chips);

test("an answer stands word for word until its files are known to be there, then each path becomes a plate in its place", async () => {
  const c = chatWith("The table:\n`/w/a.xlsx`\n\nDone");
  assert.deepEqual(kinds(c), ["agent", "band"]);
  await looked(c);
  const rows = c.rows().filter((r) => r.blk === "a5");
  assert.deepEqual(rows.map((r) => r.text ?? r.chips?.map((f) => f.name) ?? r.kind), ["The table:", ["a.xlsx"], "Done", "band"]);
  assert.equal(rows.at(-1).bar.text, "The table:\n`/w/a.xlsx`\n\nDone", "what is copied keeps the whole path");
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
});

test("all paths of an answer are looked at by one question, asked once", async () => {
  const c = await looked(await looked(chatWith("/w/a.js /w/b.js\n\n/w/c.js")));
  assert.deepEqual(runs.map((r) => JSON.parse(r[4]).jobs.map((j) => j.paths)), [[["/w/a.js", "/w/b.js", "/w/c.js"]]]);
  assert.equal(chips(c).length, 3);
});

test("a wall of files is six plates and how many more; a press on that shows them all, and one over six is just shown", async () => {
  const c = await looked(chatWith(Array.from({ length: 15 }, (_, i) => `/w/${i}.js`).join("\n")));
  assert.equal(chips(c).length, 6);
  const last = c.rows().findLast((r) => r.kind === "files");
  assert.equal(last.more, 9);
  const { chipAt } = await import("../ui/files.js");
  const x = Array.from({ length: 672 }, (_, i) => i).find((i) => chipAt(c, last, i)?.more);
  c.press = { x: c.edges().left + x, at: Date.now() };
  c.clickRow(last.id, c.rows(), cxOf(c));
  assert.equal(chips(c).length, 15);
  assert.equal(chips(await looked(chatWith(Array.from({ length: 7 }, (_, i) => `/w/${i}.js`).join("\n")))).length, 7);
});

test("while the search is open the answer stands in its own words, as the marks count them", async () => {
  const c = await looked(chatWith("See /w/a.js"));
  c.find = { open: true };
  assert.deepEqual(kinds(c), ["agent", "band"]);
});

test("a folded answer stays folded and shows its files once opened", async () => {
  const c = await looked(chatWith(`Start /w/a.js\n\n${"line\n\n".repeat(60)}End /w/b.js`));
  assert.deepEqual(chips(c).map((f) => f.name), ["a.js"]);
  assert.equal(c.rows().filter((r) => r.kind === "fold").length, 1);
  c.unfolded.add("a5");
  assert.deepEqual(chips(c).map((f) => f.name), ["a.js", "b.js"]);
});

async function pressOn(c, dx, over = 0) {
  const row = c.rows().find((r) => r.kind === "files"), cx = cxOf(c);
  c.press = { x: c.edges().left + dx + over, at: Date.now() };
  c.clickRow(row.id, c.rows(), cx);
  await Promise.all(cx.jobs);
  return row;
}
const opened = () => runs.filter((r) => r[4].includes('"how"')).map((r) => JSON.parse(r[4]));

test("a press on the plate opens the file, on its folder sign shows it in Finder; two presses at once are one", async () => {
  const c = await looked(chatWith("/w/a.xlsx"));
  answers.push({ state: "ok", kind: "document", path: "/w/a.xlsx" }, { state: "ok", kind: "show", path: "/w/a.xlsx" });
  await Promise.all([pressOn(c, 10), pressOn(c, 10)]);
  assert.deepEqual(opened(), [{ path: "/w/a.xlsx", how: "open" }]);
  const { chipWidth } = await import("../ui/files.js");
  await pressOn(c, chipWidth(c, chips(c)[0]) - 6);
  assert.equal(opened()[1].how, "show");
  assert.deepEqual(c.said, []);
});

test("code opens as a Patchbay tab at its line, a page by the chat's own way, a picture large", async () => {
  const c = await looked(chatWith("/w/src/a.js:12")), went = [];
  c.openPageLarge = ({ file, name }) => went.push(["page", file, name]);
  c.openLarge = (pic) => went.push(["large", pic.want.job.path]);
  answers.push({ state: "ok", kind: "code", path: "/real/a.js", root: "/real" }, { state: "ok", kind: "page", path: "/w/p.html" }, { state: "ok", kind: "picture", path: "/w/p.png" });
  await pressOn(c, 10); await pressOn(c, 10); await pressOn(c, 10);
  const [, args] = state.runs.find(([name]) => name === "tab.new");
  assert.deepEqual([args.mod, args.props.path, args.props.root, args.props.line], ["patchbay-code", "/real/a.js", "/real", 12]);
  assert.deepEqual(went, [["page", "/w/p.html", "p.html"], ["large", "/w/p.png"]]);
});

test("a file that went away, or could not be opened, is said in plain words", async () => {
  const c = await looked(chatWith("/w/a.pdf"));
  answers.push({ state: "gone" });
  await pressOn(c, 10); await pressOn(c, 10);
  assert.deepEqual(c.said, [c.tk.text["file.gone"], c.tk.text["file.failed"]]);
});

test("a file of another machine is named, looked for there, and a press only says where it is", async () => {
  const c = await looked(chatWith("/w/a.pdf", { machine: "build" }));
  assert.equal(JSON.parse(runs[0][4]).machine, "build");
  assert.equal(chips(c)[0].away, "build");
  await pressOn(c, 10);
  assert.deepEqual(opened(), []);
  assert.match(c.said[0], /build/);
});

test("the pointer over a plate shows its whole path, a right press copies it, and leaving takes it away", async () => {
  const c = await looked(chatWith("/w/deep/a.pdf")), rows = c.rows(), cx = cxOf(c), at = rows.findIndex((r) => r.kind === "files");
  Object.assign(c, { listWas: { rows, sizes: rows.map(() => 36) }, range: { start: 0, end: rows.length }, scroll: { offset: () => ({ y: 10 }) }, listH: 500 });
  const y = 8 + at * 36 - 10 + 5, x = c.edges().left + 10;
  c.overFiles({ x, y }, cx);
  assert.equal(c.fileTip.path, "/w/deep/a.pdf");
  c.copyFilePath(rows[at].id, rows, { local_position: { x, y: 3 } }, cx);
  assert.deepEqual([c.clip, c.fileTip.copied], ["/w/deep/a.pdf", true]);
  c.overFiles({ x, y: y - 36 }, cx);
  assert.equal(c.fileTip, null);
});

test("the path under a plate goes when the plate is pressed, and is not drawn over another conversation", async () => {
  const { pathTip } = await import("../ui/files.js");
  const c = await looked(chatWith("/w/a.pdf")), rows = c.rows(), row = rows.find((r) => r.kind === "files");
  c.fileTip = { path: "/w/a.pdf", from: 0, row: row.id, top: 0, bottom: 36 };
  assert.ok(pathTip(c, c.tk, rows));
  assert.equal(pathTip(c, c.tk, rows.filter((r) => r !== row)), null);
  answers.push({ state: "ok", kind: "document" });
  await pressOn(c, 10);
  assert.equal(c.fileTip, null);
});

test("only the answers near the window are read for paths, so a long conversation is not slower to open", async () => {
  const c = chatWith("");
  c.conv = { items: Array.from({ length: 60 }, (_, i) => ({ kind: "agent", id: `a${i}`, text: `/w/${i}.js` })), turns: [] };
  c.range = { start: 0, end: 4 };
  await looked(c);
  assert.ok(c.answerPaths.size > 0 && c.answerPaths.size < 12, `${c.answerPaths.size} read`);
});

test("a file named in a card is a plate under it, and the card keeps the whole path, as it will be copied", async () => {
  const c = await looked(chatWith("Send:\n\n> The table is /w/a.xlsx"));
  const rows = c.rows().filter((r) => r.blk === "a5");
  assert.deepEqual(rows.map((r) => r.kind), ["agent", "quote", "files", "band"]);
  assert.equal(rows[1].text, "The table is /w/a.xlsx");
});
