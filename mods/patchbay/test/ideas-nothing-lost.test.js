import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { state, H } from "./stubs/ui.mjs";
import { registerFileHooks, data, NOW, mkcx, tick, popup, key, rerender, keys, ideasFile, realExec } from "./ideas-window-kit.mjs";

registerFileHooks();
const realNow = Date.now;
afterEach(() => { Date.now = realNow; H.exec = realExec; });

const ACT = "patchbay.ideas.act", WORK = "patchbay.ideas.work";
const idea = (n, over = {}) => ({ id: `n${n}`, title: `Idea ${n}`, body: `text ${n}`, projectId: "patrons", session: null, at: NOW - n * 1000, ...over });
const many = (count) => Array.from({ length: count }, (_, i) => idea(i + 1));
const keep = (ideas) => writeFileSync(join(data, "ideas.json"), JSON.stringify({ version: 1, ideas }));
const removedPath = join(data, "ideas-removed.json");
const copies = () => JSON.parse(readFileSync(removedPath, "utf8")).removed.map((r) => r.idea.id);
const handlers = (v) => v.ideaHandlers();
const deletedLine = () => state.texts.filter((x) => x.startsWith("Deleted"));
let stamp = 0;
async function onDisk(ideas) {
  keep(ideas);
  H.shared["patchbay.ideas"] = { count: ideas.length, at: NOW + ++stamp };
  await tick();
}
async function editing(ideas, id, text) {
  keep(ideas);
  const v = await popup();
  v.ideaChoose(id); rerender(v);
  key("tab");
  if (text !== undefined) v.iw.note.set_value(text);
  rerender(v);
  return v;
}

async function deleteOneByOne(v, k, { count, every }) {
  let passed = 0;
  Date.now = () => realNow() + passed;
  for (let n = 0; n < count; n++) {
    rerender(v);
    key("backspace", "cmd-backspace");
    await k.ideasActTick(mkcx());
    await tick();
    passed += every;
  }
  rerender(v);
}

test("ten ideas deleted one by one for longer than a copy lives all come back", async () => {
  keep(many(20));
  const before = ideasFile(), v = await popup(), k = keys();
  await deleteOneByOne(v, k, { count: 10, every: 8000 });
  assert.match(deletedLine()[0], /^Deleted: 10/);
  assert.equal(copies().length, 10, "every copy still offered has its time begun anew");
  handlers(v).restore(mkcx());
  await k.ideasActTick(mkcx()); await tick();
  assert.deepEqual(ideasFile(), before);
});

test("closed after a long run of deletions and opened again, the window offers all of them, not only the last ones", async () => {
  keep(many(20));
  const v = await popup(), k = keys();
  await deleteOneByOne(v, k, { count: 10, every: 8000 });
  v.close();
  const again = await popup();
  rerender(again);
  assert.match(deletedLine()[0], /^Deleted: 10/);
});

test("the copies are gone from the disk: the return brings the ideas itself, whole", async () => {
  const whole = idea(1, { by: "coordinator", session: "s7" });
  keep([whole, idea(2)]);
  const v = await popup(), k = keys();
  rerender(v);
  key("backspace", "cmd-backspace");
  await k.ideasActTick(mkcx()); await tick();
  writeFileSync(removedPath, JSON.stringify({ version: 1, removed: [] }));
  handlers(v).restore(mkcx());
  await k.ideasActTick(mkcx());
  assert.deepEqual(ideasFile()[0], whole);
  assert.equal(H.shared[ACT].items, undefined, "the sent ideas do not stay in the memory the mods share");
});

test("a deletion stuck between its two files and let go after the return deletes nothing", async () => {
  keep(many(3));
  const k = keys(), at = Date.now();
  k.ideasReturned = new Map([["n1", at + 1]]);
  H.shared[ACT] = { id: "n1", ids: ["n1"], action: "delete", at, earlier: [] };
  await k.ideasActTick(mkcx());
  assert.equal(ideasFile().length, 3);
});

test("the idea being described stays in the list and current whatever filter is chosen", async () => {
  for (const filter of [(h) => h.by("me", mkcx()), (h) => h.place("p:prints", mkcx())]) {
    const v = await editing([idea(1, { by: "coordinator" }), idea(2)], "n1", "a long text");
    filter(handlers(v)); rerender(v);
    assert.equal(v.ideaCurrent().id, "n1");
    assert.ok(state.ids.includes("pb-idea-save") && state.ids.includes("pb-idea-n1"));
    assert.equal(v.iw.note.value(), "a long text");
    handlers(v).save(null, mkcx()); rerender(v);
    assert.deepEqual([H.shared[ACT].id, H.shared[ACT].body], ["n1", "a long text"]);
    assert.ok(!v.iw.shown.some((r) => r.id === "n1"), "saved, it leaves the list as the filter says");
  }
});

test("the session of the idea being described ends by itself: in the place In progress the idea stays until the text is saved", async () => {
  const session = (id) => ({ id, tab: "t", state: "working" });
  H.shared[WORK] = { boot: NOW, work: { n1: session("s1"), n2: session("s2") } };
  keep([idea(1), idea(2)]);
  const v = await popup();
  handlers(v).place("work", mkcx()); v.ideaChoose("n1"); rerender(v);
  key("tab"); v.iw.note.set_value("a long text");
  H.shared[WORK] = { boot: NOW, work: { n2: session("s2") } };
  await tick(); rerender(v);
  assert.deepEqual([v.ideaCurrent().id, state.ids.includes("pb-idea-save")], ["n1", true]);
});

test("a typed description is left by Save or Cancel only: a press on another idea, a mark or a field gives the cursor back to it", async () => {
  const v = await editing(many(3), "n1", "a long text");
  const h = handlers(v);
  for (const press of [() => h.click("n2", {}, mkcx()), () => h.click("n2", { platform: true }, mkcx()), () => h.mark("n2", mkcx()), () => h.write(mkcx()),
    () => h.find(mkcx()), () => h.toggleProject({ id: "n1" }, mkcx()), () => v.iw.input.fire("focus", mkcx()), () => h.remove({ id: "n1" }, mkcx())]) {
    press();
    assert.deepEqual([v.iw.editing, v.iw.note.value(), v.iw.marks, v.ideaCurrent().id], [true, "a long text", [], "n1"]);
  }
  h.cancel(mkcx());
  assert.equal(v.iw.editing, false);
});

test("a description nobody changed is left by any press, as before", async () => {
  const v = await editing(many(3), "n1");
  handlers(v).click("n2", {}, mkcx()); rerender(v);
  assert.deepEqual([v.iw.editing, v.ideaCurrent().id], [false, "n2"]);
});

test("the idea being described is deleted elsewhere: the text stays, the window says so, and Save brings the idea back with it", async () => {
  const v = await editing(many(3), "n1", "a long text"), k = keys();
  await onDisk([idea(2), idea(3)]); rerender(v);
  assert.equal(v.iw.note.value(), "a long text");
  assert.ok(state.texts.some((x) => x.startsWith("This idea was deleted elsewhere")));
  handlers(v).save(null, mkcx());
  await k.ideasActTick(mkcx()); await tick();
  assert.deepEqual(ideasFile().find((i) => i.id === "n1"), idea(1, { body: "a long text" }));
  rerender(v);
  assert.ok(!state.texts.some((x) => x.startsWith("This idea was deleted elsewhere")));
});

test("deleted elsewhere and cancelled, the idea leaves the list", async () => {
  const v = await editing(many(3), "n1", "a long text");
  await onDisk([idea(2), idea(3)]);
  handlers(v).cancel(mkcx()); rerender(v);
  assert.deepEqual(v.iw.shown.map((r) => r.id), ["n2", "n3"]);
  assert.equal(H.shared[ACT], undefined);
});

test("⌘⌫ twice before the window is drawn again deletes one idea and counts it once", async () => {
  keep(many(3));
  const v = await popup();
  rerender(v);
  key("backspace", "cmd-backspace"); key("backspace", "cmd-backspace"); rerender(v);
  assert.match(deletedLine()[0], /^Deleted: 1/);
  assert.deepEqual(v.iw.shown.map((r) => r.id), ["n2", "n3"]);
});

test("a broken file of deleted ideas is begun anew, a broken file of ideas is never touched", async () => {
  keep(many(2));
  writeFileSync(removedPath, "{ bad");
  const k = keys(), ask = (id, at) => { H.shared[ACT] = { id, ids: [id], action: "delete", at, earlier: [] }; return k.ideasActTick(mkcx()); };
  await ask("n2", realNow());
  assert.deepEqual([ideasFile().map((i) => i.id), copies()], [["n1"], ["n2"]]);
  writeFileSync(join(data, "ideas.json"), "{ bad");
  await ask("n1", realNow() + 1);
  assert.equal(readFileSync(join(data, "ideas.json"), "utf8"), "{ bad");
});

test("spaces in a field are text: ⌘⌫ and ⌘A work on the field, Enter neither saves nor starts", async () => {
  for (const field of ["input", "find"]) {
    keep(many(3));
    const v = await popup();
    v.iw.finding = field === "find";
    v.iw[field].set_value("  "); rerender(v);
    state.actions.pb_ideas_mark_all({}, mkcx());
    assert.deepEqual([v.iw[field].selected, v.iw.marks], [{ start: 0, end: 2 }, []], field);
    if (field === "input") v.iw.input.fire("submit", mkcx());
    state.actions.pb_ideas_remove({}, mkcx());
    assert.deepEqual([v.iw[field].value(), H.shared[ACT] ?? null, H.closed], ["", null, []], field);
  }
});

test("⌘⌫ in a field with text erases to the beginning of the line, or what is selected, as any field does", async () => {
  const v = await popup(), { input } = v.iw;
  for (const [range, left] of [[{ start: 3, end: 3 }, "def"], [{ start: 1, end: 4 }, "aef"], [{ start: 6, end: 6 }, ""]]) {
    input.set_value("abcdef"); input.set_selected_range(range); rerender(v);
    state.actions.pb_ideas_remove({}, mkcx());
    assert.equal(input.value(), left);
  }
});
