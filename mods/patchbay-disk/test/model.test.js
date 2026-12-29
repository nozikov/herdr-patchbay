import { test } from "node:test";
import assert from "node:assert/strict";
import { diskModel, readyOf } from "../lib/model.js";
import { itemsOf } from "../lib/items.js";
import { coordinatorRows, parseMeasured } from "../lib/measured.js";

const GB = 1024 * 1024;
const copy = (name, kb, why = "asleep", over = {}) => ({ id: `/w/app/${name}`, kind: "copy", group: "app", title: "APP", name, kb, verdict: { why, base: "main" }, ...over });
const files = (name, kb) => ({ id: `/c/fw/notes/${name}`, kind: "files", group: "c:fw", title: "Eastley", name, kb });
const model = (items, over = {}) => diskModel({ items, listed: true, space: { totalKb: 460 * GB, freeKb: 103 * GB }, ...over });
const names = (m) => m.groups.map((g) => [g.title, g.rows.map((r) => r.name)]);

test("groups and rows go from the largest, the small ones are folded, and a group's size counts them too", () => {
  const items = [copy("b", GB), copy("a", 2 * GB), copy("tiny", 1024), files("video", 5 * GB)];
  const m = model(items);
  assert.deepEqual(names(m), [["Eastley", ["video"]], ["APP", ["a", "b"]]]);
  assert.equal(m.groups[1].kb, 3 * GB + 1024);
  assert.equal(m.small, 1);
  assert.equal(m.herdrKb, 8 * GB + 1024);
  assert.deepEqual(names(model(items, { open: true }))[1], ["APP", ["a", "b", "tiny"]]);
});

test("what is not measured yet waits in the fold and is counted as such; a found size shows at once", () => {
  const m = model([copy("a", 2 * GB), copy("later", null)]);
  assert.deepEqual([names(m), m.left, m.small], [[["APP", ["a"]]], 1, 1]);
});

test("Remove all counts every ready copy, folded ones too, and no copy being removed", () => {
  const items = [copy("a", 2 * GB, "ready"), copy("s", 1024, "ready"), copy("x", GB, "unsaved"), copy("gone", GB, "ready", { removing: true })];
  assert.deepEqual(readyOf(items), { ids: ["/w/app/a", "/w/app/s"], n: 2, kb: 2 * GB + 1024, measured: true });
  assert.equal(readyOf([copy("u", null, "ready")]).measured, false);
});

test("a copy asked about, small or not, stands alone in the window, so its question is never below the edge; it steps back when it is ready no more", () => {
  const small = copy("s", 1024, "ready"), items = [copy("a", GB), files("video", GB), small];
  assert.deepEqual(names(model(items, { asked: small.id })), [["APP", ["s"]]]);
  assert.equal(names(model([copy("a", GB), files("video", GB), copy("s", 1024, "unsaved")], { asked: small.id })).length, 2);
});

test("a row that failed stays in sight though it is small", () => {
  const small = copy("s", 1024, "ready");
  assert.deepEqual(names(model([{ ...small, error: { text: "no" } }]))[0][1], ["s"]);
});

const LISTED = `${["/h/worktrees/app/one", "/h/worktrees/app/dev/two", "/h/worktrees/lone/x"].join("\n")}
--
${["/h/worktrees/app/one", "/h/worktrees/app/dev", "/h/worktrees/app/rest", "/h/worktrees/lone/x"].join("\n")}
--
/h/coordinators/fw
--
${["/h/worktrees", "/h/coordinators", "/h/artifacts"].join("\n")}
`;

test("copies are found at any depth and named by their project; what is no copy is shown but is not one", () => {
  const worlds = [{ id: "fw", projects: [{ name: "APP", worktreeRoots: ["/other", "/h/worktrees/app/"] }] }];
  const items = itemsOf(LISTED, { root: "/h", worlds, worldNames: { fw: "Eastley" } });
  assert.deepEqual(items.map((i) => [i.kind, i.title, i.name]), [["world", "Eastley", "fw"], ["copy", "APP", "one"], ["copy", "APP", "two"], ["copy", "lone", "x"], ["folder", "APP", "rest"], ["rest", null, "artifacts"]]);
});

test("a list that could not be read is an empty one", () => {
  assert.deepEqual(itemsOf("", { root: "/h", worlds: [], worldNames: {} }), []);
});

test("a coordinator's folder is told by its deepest measured folders, each with the day of its newest file", () => {
  const out = "10\t/c/fw/notes/design/video\n5\t/c/fw/notes/design\n4\t/c/fw/notes/briefs\n30\t/c/fw/notes\n31\t/c/fw\n@1700000000 /c/fw/notes/design/video\n@1600000000 /c/fw/notes/briefs\n";
  const measured = parseMeasured(out);
  assert.equal(measured.kb.get("/c/fw"), 31);
  const rows = coordinatorRows({ id: "/c/fw", group: "c:/c/fw", title: "ER" }, measured);
  assert.deepEqual(rows.map((r) => [r.name, r.kb, r.at]), [["video", 10, 1700000000000], ["briefs", 4, 1600000000000], [null, 17, null]]);
});
