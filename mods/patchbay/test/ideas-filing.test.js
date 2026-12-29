import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { state, H } from "./stubs/ui.mjs";
import { registerFileHooks, data, inbox, NOW, IDEAS, mkcx, tick, settle, popup, rerender, keys, ideasFile } from "./ideas-window-kit.mjs";

registerFileHooks();

const ABANDONED_RUN_MS = 30000;

test("Enter shows the new idea at once, selected, before the sidebar has filed it, and a reread of the old list keeps it", async () => {
  const v = await popup();
  v.iw.input.set_value("Brand new");
  v.iw.input.fire("submit", mkcx());
  rerender(v);
  assert.ok(state.texts.includes("Brand new"));
  assert.equal(v.iw.sel, v.iw.shown[0].id);
  await settle();
  const [file] = readdirSync(inbox);
  assert.equal(file, `${v.iw.sel}.json`, "the row shown is the request written");
  H.shared["patchbay.ideas"] = { count: 2, at: NOW + 1 };
  await tick(); rerender(v);
  assert.ok(state.texts.includes("Brand new"), "ideas.json without it yet: still shown");
  writeFileSync(join(data, "ideas.json"), JSON.stringify({ version: 1, ideas: [{ id: v.iw.sel, title: "Brand new", body: "", projectId: null, session: null, at: NOW + 5 }, ...IDEAS] }));
  H.shared["patchbay.ideas"] = { count: 3, at: NOW + 2 };
  await tick(); rerender(v);
  assert.equal(v.iw.shown.filter((r) => r.title === "Brand new").length, 1, "once filed, shown once");
  assert.deepEqual(v.iw.pending, []);
});

test("closing the popup right after Enter does not cancel the request's write: it is spawned with no owner", async () => {
  const v = await popup();
  const owners = [];
  const cx = { ...mkcx(), spawn: (f, opts) => { owners.push(opts?.owner); return f(mkcx()); } };
  v.iw.input.set_value("Quick one");
  v.iw.input.fire("submit", cx);
  assert.deepEqual(owners, [null]);
  await settle();
});

test("a request that could not be written takes its row back off the list", async () => {
  const v = await popup();
  const orig = console.log;
  console.log = () => {};
  try {
    H.failWrites = 1;
    v.iw.input.set_value("lost thought");
    v.iw.input.fire("submit", mkcx());
    await settle();
  } finally { console.log = orig; }
  rerender(v);
  assert.ok(!v.iw.shown.some((r) => r.title === "lost thought"));
});

test("a filing run that never ends is abandoned after 30 s and the next call files the inbox", async () => {
  writeFileSync(join(inbox, "1-1-aa.json"), JSON.stringify({ title: "stuck", at: 1 }));
  const k = keys();
  const real = k.fileIdeas;
  let calls = 0;
  k.fileIdeas = function fileIdeas() { calls++; return calls === 1 ? new Promise(() => {}) : real.call(this); };
  const hung = k.ingestIdeas();
  assert.equal(k.ingestIdeas(), hung, "while a run is young, a call waits for it");
  k.ideasRunAt = Date.now() - ABANDONED_RUN_MS - 1;
  const logged = [];
  const orig = console.log;
  console.log = (...a) => logged.push(a.join(" "));
  try { await k.ingestIdeas(); } finally { console.log = orig; }
  assert.deepEqual(logged, ["patchbay: ideas: filing run abandoned after 30 s"], "a recurrence shows in the log, not only as a recovery");
  assert.deepEqual(ideasFile().map((i) => i.title), ["stuck", ...IDEAS.map((i) => i.title)]);
  assert.deepEqual(readdirSync(inbox), []);
});

test("an act on an idea still in the inbox files it first: its description is kept", async () => {
  const id = `${NOW}-popup-0000abcd`;
  writeFileSync(join(inbox, `${id}.json`), JSON.stringify({ title: "fresh", at: NOW }));
  const k = keys();
  H.shared["patchbay.ideas.act"] = { id, action: "describe", body: "why it matters", at: Date.now(), earlier: [] };
  await k.ideasActTick(mkcx());
  assert.equal(ideasFile().find((i) => i.id === id)?.body, "why it matters");
});

test("while a young filing run hangs, a delete still lands: the acts wait for filing at most a second", async () => {
  const k = keys();
  k.fileIdeas = () => new Promise(() => {});
  k.ingestIdeas();
  H.shared["patchbay.ideas.act"] = { id: "i2", action: "delete", at: Date.now(), earlier: [] };
  const sleepy = { ...mkcx(), sleep: (ms) => new Promise((r) => { setTimeout(r, Math.min(ms, 20)); }) };
  await k.ideasActTick({ spawn: (f) => f(sleepy) });
  assert.deepEqual(ideasFile().map((i) => i.id), ["i1"]);
});

test("Start on a just-added idea whose request is still being written waits for the write, so New session opens filled from it", async () => {
  const v = await popup();
  const real = H.exec;
  H.exec = async (c, a) => {
    if (c === "mv") await new Promise((r) => { setTimeout(r, 30); });
    return real(c, a);
  };
  v.iw.input.set_value("Do it now");
  v.iw.input.fire("submit", mkcx());
  rerender(v);
  v.iw.input.fire("submit", mkcx());
  assert.equal(H.shared["patchbay.ideas.act"] ?? null, null, "not sent before the request file exists");
  await settle();
  assert.equal(H.shared["patchbay.ideas.act"].action, "start");
  assert.equal(readdirSync(inbox).length, 1);
  await keys().ideasActTick(mkcx());
  assert.equal(H.opened.at(-1).props.prefill.name, "Do it now");
});
