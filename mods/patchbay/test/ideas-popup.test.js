import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { state, H } from "./stubs/ui.mjs";
import { t } from "../lib/i18n.js";
import { registerFileHooks, Patchbay, data, inbox, NOW, IDEAS, mkcx, tick, settle, popup, key, rerender, FRESH, realExec } from "./ideas-window-kit.mjs";

registerFileHooks();

test("an idea in work: Enter on an empty input goes to its tab and closes; nothing reaches the keys copy", async () => {
  H.shared["patchbay.ideas.work"] = FRESH();
  const v = await popup({ boot: NOW });
  await tick(); rerender(v);
  key("down"); rerender(v);
  assert.equal(state.ids.filter((i) => i === "pb-idea-go").length, 1);
  v.iw.input.fire("submit", mkcx());
  assert.deepEqual(H.runs.filter(([n]) => n === "tab.select"), [["tab.select", { id: "t7" }]], "Enter on i2, the idea in work one row below the plain i1, goes to its tab t7");
  assert.deepEqual(H.closed, ["ovI"]);
  assert.equal(H.shared["patchbay.ideas.act"] ?? null, null);
});

test("a stale work map is none: no Go, Enter starts", async () => {
  H.shared["patchbay.ideas.work"] = { ...FRESH(), boot: NOW - 60000 };
  const v = await popup({ boot: NOW });
  await tick(); rerender(v);
  assert.ok(!state.ids.includes("pb-idea-go"));
  v.iw.input.fire("submit", mkcx());
  assert.equal(H.shared["patchbay.ideas.act"].action, "start");
  assert.deepEqual(H.runs.filter(([n]) => n === "tab.select"), []);
});

test("Start again on an idea in work sends the start act", async () => {
  H.shared["patchbay.ideas.work"] = FRESH();
  const v = await popup({ boot: NOW });
  await tick(); key("down"); rerender(v);
  state.clicks["pb-idea-again"]({}, mkcx());
  assert.deepEqual([H.shared["patchbay.ideas.act"].id, H.shared["patchbay.ideas.act"].action], ["i2", "start"]);
});

test("⌘Enter on an empty input with an idea in work selected sends nothing", async () => {
  H.shared["patchbay.ideas.work"] = FRESH();
  const v = await popup({ boot: NOW });
  await tick(); key("down"); rerender(v);
  key("enter", "cmd-enter");
  v.iw.input.fire("submit", mkcx(), { secondary: true });
  assert.equal(H.shared["patchbay.ideas.act"] ?? null, null);
  assert.deepEqual(H.closed, []);
});

test("editing a description: Save sends a describe act, shows it at once, stays open, leaves editing", async () => {
  const v = await popup();
  key("tab"); rerender(v);
  assert.ok(state.ids.includes("pb-idea-save") && !state.ids.includes("pb-idea-start"));
  assert.equal(v.iw.note.value(), "Keep the last\nsnapshot  in memory", "the field starts from the real text");
  v.iw.note.set_value(" note ");
  v.iw.input.fire("submit", mkcx());
  assert.equal(H.shared["patchbay.ideas.act"] ?? null, null, "while editing, the input's submit does nothing");
  v.iw.note.fire("submit", mkcx(), { shift: true });
  assert.equal(H.shared["patchbay.ideas.act"] ?? null, null, "Shift+Enter in the field is a new line, not a save");
  assert.deepEqual(v.iw.note.grow, [3, 16], "the field has a real height");
  v.iw.note.fire("submit", mkcx());
  const a = H.shared["patchbay.ideas.act"];
  assert.deepEqual([a.id, a.action, a.body], ["i2", "describe", " note "]);
  assert.deepEqual(H.closed, []);
  rerender(v);
  assert.ok(state.texts.includes("note") && !state.ids.includes("pb-idea-save") && state.ids.includes("pb-idea-start"));
});

test("Esc while editing cancels the edit; a second Esc closes", async () => {
  const v = await popup();
  key("tab"); rerender(v);
  key("escape"); rerender(v);
  assert.deepEqual(H.closed, []);
  assert.ok(!state.ids.includes("pb-idea-save") && state.ids.includes("pb-idea-start"));
  assert.equal(H.shared["patchbay.ideas.act"] ?? null, null);
  key("escape");
  assert.deepEqual(H.closed, ["ovI"]);
});

test("the bound Esc action while editing cancels the edit and keeps the popup open", async () => {
  const v = await popup();
  key("tab"); rerender(v);
  assert.ok(state.calls.some(([m, c]) => m === "key_context" && c === "pb_idea_edit"));
  state.actions["pb_idea_edit_cancel"]({}, mkcx()); rerender(v);
  assert.deepEqual(H.closed, []);
  assert.ok(!state.ids.includes("pb-idea-save") && state.ids.includes("pb-idea-start"));
  assert.ok(state.calls.some(([m, c]) => m === "key_context" && c === "pb_ideas"));
});

test("the field's keys are bound, since a text field keeps Esc and Enter before the popup sees them: Esc cancels, Enter saves; scoped to editing; Shift+Enter left to the field (a new line); bound once, only after a successful bind", async () => {
  H.props = { role: "ideas", lang: "en", dark: true, overlay: "ovI" };
  const firstInAHostWithoutBindKeys = new Patchbay(); firstInAHostWithoutBindKeys.init({}, mkcx()); await settle();
  const bound = [];
  const k = mkcx(); k.bind_keys = (b) => bound.push(...b);
  const v = new Patchbay(); v.init({}, k); await settle(); rerender(v);
  const inEdit = bound.filter((b) => b.context.startsWith("pb_idea_edit > ")), inList = bound.filter((b) => b.context.startsWith("pb_ideas > "));
  assert.equal(inEdit.length + inList.length, bound.length, "nothing is bound outside the window");
  assert.deepEqual(inEdit.filter((b) => b.context.endsWith("> Textarea")).map((b) => [b.keystroke, b.action]), [["escape", "pb_idea_edit_cancel"], ["enter", "pb_idea_edit_save"]]);
  assert.deepEqual(inList.filter((b) => b.context.endsWith("> Input")).map((b) => b.keystroke), ["escape", "cmd-f", "cmd-p", "cmd-backspace", "cmd-a", "shift-up", "shift-down", "cmd-up", "cmd-down"]);
  assert.ok(inList.every((b) => state.actions[b.action] || !b.action), "every bound action is heard by the window");
  const again = []; const k2 = mkcx(); k2.bind_keys = (b) => again.push(...b);
  new Patchbay().init({}, k2);
  assert.equal(again.length, 0, "installed once");
});

test("changing the selection while editing cancels the edit", async () => {
  const v = await popup();
  key("tab"); rerender(v);
  assert.ok(state.ids.includes("pb-idea-save"));
  state.clicks["pb-idea-i1"]({}, mkcx()); rerender(v);
  assert.ok(!state.ids.includes("pb-idea-save"));
});

test("a new idea is the selected, unfolded one once it is filed", async () => {
  const v = await popup();
  v.iw.input.set_value("Brand new");
  v.iw.input.fire("submit", mkcx()); await settle();
  const [file] = readdirSync(inbox);
  const id = file.replace(/\.json$/, "");
  assert.equal(v.iw.sel, id);
  writeFileSync(join(data, "ideas.json"), JSON.stringify({ version: 1, ideas: [{ id, title: "Brand new", body: "", projectId: null, session: null, at: NOW + 5 }, ...IDEAS] }));
  H.shared["patchbay.ideas"] = { count: 3, at: NOW + 1 };
  await tick(); rerender(v);
  assert.equal(state.ids.filter((i) => i === "pb-idea-start").length, 1);
  assert.ok(state.texts.includes("Brand new") && state.texts.includes(t("en", "ideas.describe")), "its card, not Cache the board's");
  assert.ok(!state.texts.includes("Keep the last\nsnapshot  in memory"));
});

test("a selection made after Enter is not taken over by the new idea", async () => {
  const v = await popup();
  v.iw.input.set_value("Brand new");
  v.iw.input.fire("submit", mkcx());
  key("down"); await settle();
  assert.equal(v.iw.sel, "i1");
});

test("writeIdeaRequest gives the new idea's id: the file's name without .json", async () => {
  const { writeIdeaRequest } = await import("../io.js");
  const id = await writeIdeaRequest({ title: "x" });
  assert.deepEqual(readdirSync(inbox), [`${id}.json`]);
});

test("the bound Enter action saves once; the field's submit after it sends nothing more", async () => {
  const v = await popup();
  key("tab"); rerender(v);
  const note = v.iw.note;
  note.set_value("new text");
  state.actions["pb_idea_edit_save"]({}, mkcx());
  const a = H.shared["patchbay.ideas.act"];
  assert.deepEqual([a.id, a.action, a.body], ["i2", "describe", "new text"]);
  const at = a.at;
  note.fire("submit", mkcx());
  assert.equal(H.shared["patchbay.ideas.act"].at, at, "no second act");
  assert.equal(H.shared["patchbay.ideas.act"].earlier.length, 0);
});

test("the edited idea stays the unfolded one when the list changes; Save describes it", async () => {
  const v = await popup();
  key("tab"); rerender(v);
  assert.equal(v.iw.sel, "i2");
  writeFileSync(join(data, "ideas.json"), JSON.stringify({ version: 1, ideas: [{ id: "n9", title: "Newer", body: "", projectId: null, session: null, at: NOW + 9 }, ...IDEAS] }));
  H.shared["patchbay.ideas"] = { count: 3, at: NOW + 1 };
  await tick(); rerender(v);
  assert.ok(state.ids.includes("pb-idea-save"), "still editing");
  assert.ok(state.ids.includes("pb-idea-i2") && state.ids.includes("pb-idea-n9") && state.ids.filter((i) => i === "pb-idea-save").length === 1);
  v.iw.sel = "n9";
  rerender(v);
  assert.equal(v.ideaCurrent().id, "i2", "the edited idea is the current one wherever the selection went");
  assert.ok(state.ids.includes("pb-idea-save"));
  v.iw.sel = "i2"; rerender(v);
  v.iw.note.set_value("mine");
  state.clicks["pb-idea-save"]({}, mkcx());
  const a = H.shared["patchbay.ideas.act"];
  assert.deepEqual([a.id, a.action, a.body], ["i2", "describe", "mine"]);
});

test("the idea under edit disappearing ends the edit", async () => {
  const v = await popup();
  key("tab"); rerender(v);
  assert.equal(v.iw.editing, true);
  writeFileSync(join(data, "ideas.json"), JSON.stringify({ version: 1, ideas: [IDEAS[1]] }));
  H.shared["patchbay.ideas"] = { count: 1, at: NOW + 1 };
  await tick(); rerender(v);
  assert.equal(v.iw.editing, false);
  assert.ok(!state.ids.includes("pb-idea-save"));
});

test("Go selects the session's tab and marks nothing: the session is read when it is left", async () => {
  H.shared["patchbay.ideas.work"] = FRESH();
  const v = await popup({ boot: NOW });
  await tick(); key("down"); rerender(v);
  state.clicks["pb-idea-go"]({}, mkcx());
  assert.equal(H.shared["patchbay.jump.pick"], undefined);
  assert.deepEqual(H.runs.filter(([n]) => n === "tab.select"), [["tab.select", { id: "t7" }]]);
});

test("focusing the top input ends an edit, so Enter on typed text files an idea", async () => {
  const v = await popup();
  key("tab"); rerender(v);
  assert.equal(v.iw.editing, true);
  v.iw.input.fire("focus", mkcx());
  assert.equal(v.iw.editing, false);
  assert.equal(v.iw.note, null);
});

test("closing the popup releases the description field", async () => {
  const v = await popup();
  key("tab");
  const note = v.iw.note;
  v.close();
  assert.equal(note.released, 1);
});


test("⌘Enter with text typed acts on nothing (the draft stays); on an empty line it asks for an issue", async () => {
  const v = await popup();
  v.iw.input.set_value("half a thought");
  state.keyDown.at(-1)({ key: "enter", keystroke: "cmd-enter" }, mkcx());
  v.iw.input.fire("submit", mkcx(), { secondary: true });
  assert.ok(!H.shared["patchbay.ideas.act"], "no act");
  assert.deepEqual(H.closed, []);
  assert.equal(v.iw.input.value(), "half a thought");
  await settle();
  assert.equal(readdirSync(inbox).length, 0, "and not saved as an idea either");
  v.iw.input.set_value("");
  v.iw.input.fire("submit", mkcx(), { secondary: true });
  assert.equal(H.shared["patchbay.ideas.act"].action, "issue");
});


test("Enter with text clears the line at once, and the text comes back when its request file could not be written", async () => {
  const v = await popup();
  const orig = console.log;
  console.log = () => {};
  try {
    H.failWrites = 1;
    v.iw.input.set_value("lost thought");
    v.iw.input.fire("submit", mkcx());
    assert.equal(v.iw.input.value(), "");
    await settle();
  } finally { console.log = orig; }
  assert.equal(v.iw.input.value(), "lost thought");
  assert.equal(readdirSync(inbox).length, 0);
});

test("while a description is edited, Enter in the top line files nothing; the description field grows from 3 to 16 rows (a textarea without a height is one row high)", async () => {
  const v = await popup();
  key("tab");
  assert.deepEqual(v.iw.note.grow, [3, 16]);
  v.iw.input.set_value("typed meanwhile");
  v.iw.input.fire("submit", mkcx());
  await settle();
  assert.equal(readdirSync(inbox).length, 0);
  assert.equal(v.iw.input.value(), "typed meanwhile");
});

test("a request file that could not be written is logged", async () => {
  const { writeIdeaRequest } = await import("../io.js");
  const logged = [];
  const orig = console.log;
  console.log = (...a) => logged.push(a.join(" "));
  H.failWrites = 1;
  try { assert.equal(await writeIdeaRequest({ title: "x" }), null); } finally { console.log = orig; }
  assert.ok(logged.some((l) => l.startsWith("patchbay: ideas:")), logged.join("|"));
});

test("a request is written as .tmp and renamed with mv inside the inbox; a failed rename removes the tmp and logs", async () => {
  const { writeIdeaRequest } = await import("../io.js");
  assert.match(await writeIdeaRequest({ title: "x" }), /^\d+-popup-[0-9a-f]+$/);
  const mv = H.execs.find(([c]) => c === "mv");
  assert.ok(mv, "mv used");
  assert.ok(mv[1][0].endsWith(".json.tmp") && mv[1][1] === mv[1][0].replace(/\.tmp$/, ""));
  assert.ok(mv[1].every((p) => p.startsWith(`${inbox}/`)));
  assert.deepEqual(readdirSync(inbox).filter((f) => !f.endsWith(".json")), []);
  rmSync(inbox, { recursive: true }); mkdirSync(inbox);
  H.exec = async (c, a) => (c === "mv" ? { code: 1, stdout: "", stderr: "" } : realExec(c, a));
  const logged = [];
  const orig = console.log;
  console.log = (...a) => logged.push(a.join(" "));
  try { assert.equal(await writeIdeaRequest({ title: "y" }), null); } finally { console.log = orig; }
  assert.deepEqual(readdirSync(inbox), []);
  assert.ok(logged.some((l) => l.startsWith("patchbay: ideas:")), logged.join("|"));
});


const lastAct = () => H.shared["patchbay.ideas.act"] ?? null;

test("a click on the project opens the list with the search focused; a click on prints moves the idea, shows it at once, closes the list, stays open", async () => {
  const v = await popup();
  rerender(v);
  state.clicks["pb-idea-project"]({}, mkcx()); rerender(v);
  assert.ok(state.itemClicks["pb-new-plist"], "the project list is open");
  assert.ok(!state.ids.includes("pb-idea-start"), "the card's buttons hide while picking");
  assert.ok(v.iw.picking.find.focusAsked > 0);
  state.itemClicks["pb-new-plist"]("prints", mkcx()); rerender(v);
  assert.deepEqual([lastAct().id, lastAct().action, lastAct().projectId], ["i2", "project", "prints"]);
  assert.equal(v.iw.picking, null);
  assert.deepEqual(H.closed, []);
  assert.ok(state.texts.includes("prints") && state.ids.includes("pb-idea-start"));
});

test("⌘P toggles the list; Esc closes the list first, then the window", async () => {
  const v = await popup();
  rerender(v);
  key("p", "cmd-p"); rerender(v);
  assert.ok(v.iw.picking);
  key("p", "cmd-p"); rerender(v);
  assert.equal(v.iw.picking, null);
  key("p", "cmd-p"); rerender(v);
  key("escape"); rerender(v);
  assert.equal(v.iw.picking, null);
  assert.deepEqual(H.closed, []);
  key("escape");
  assert.deepEqual(H.closed, ["ovI"]);
});

test("Enter in the search moves to the first found project; the idea's own project sends nothing", async () => {
  const v = await popup();
  rerender(v);
  key("p", "cmd-p"); rerender(v);
  v.iw.picking.find.set_value("patrons");
  v.iw.picking.find.fire("submit", mkcx());
  assert.equal(lastAct(), null);
  assert.equal(v.iw.picking, null);
  rerender(v);
  key("p", "cmd-p"); rerender(v);
  v.iw.picking.find.set_value("prints");
  v.iw.picking.find.fire("submit", mkcx());
  assert.deepEqual([lastAct().id, lastAct().projectId], ["i2", "prints"]);
});

test("while picking, arrows and ⌘⌫ do nothing; picking another idea closes the list", async () => {
  const v = await popup();
  rerender(v);
  key("p", "cmd-p"); rerender(v);
  key("down"); rerender(v);
  key("backspace", "cmd-backspace"); rerender(v);
  assert.equal(v.iw.sel, "i2");
  assert.ok(v.iw.picking);
  assert.equal(lastAct(), null);
  state.clicks["pb-idea-i1"]({}, mkcx()); rerender(v);
  assert.equal(v.iw.picking, null);
  key("p", "cmd-p"); rerender(v);
  assert.equal(state.texts.includes("No project"), true, "the idea without a project says so");
});
