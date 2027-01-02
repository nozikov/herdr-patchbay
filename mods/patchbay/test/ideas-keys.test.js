import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { H } from "./stubs/ui.mjs";
import { registerFileHooks, Patchbay, data, NOW, CONFIG, IDEAS, mkcx, keys, ideasFile } from "./ideas-window-kit.mjs";

registerFileHooks();

test("⌘I opens the popup with the focused session's project and, as the conversation an idea comes from, a side branch's parent, not the fork; again closes it; after Esc it opens again; with no session, the project comes from the folder", () => {
  const k = keys();
  H.focused = { space: "sp", tab: "t1", pane: "p2", terminal: "fork1", cwd: "/w/patrons" };
  H.terminals = [{ address: "fork1", labels: { "patchbay.side": "parent-s" } }];
  H.shared["patchbay.sessions"] = { boot: NOW + 1, rows: [{ id: "parent-s", tab: "t1", address: "main1", projectId: "patrons" }] };
  k.openIdeas();
  const o = H.opened.at(-1);
  assert.deepEqual([o.kind, o.modal, o.frame, o.width, o.height], ["dialog", false, "none", 1132, 0.86], "the size and the frame of Tasks and History");
  assert.deepEqual(o.props, { role: "ideas", lang: "en", dark: true, density: CONFIG.density, projectId: "patrons", session: "parent-s", boot: NOW });
  k.openIdeas();
  assert.deepEqual(H.closed, ["ov1"]);
  assert.equal(H.opened.length, 1);
  k.openIdeas();
  assert.equal(H.opened.length, 2);
  H.shared["patchbay.ideas.closed"] = { id: "ov2" };
  k.openIdeas();
  assert.equal(H.opened.length, 3, "a popup closed by Esc (ideas.closed names it): ⌘I opens it again");
  H.focused = { space: "sp", tab: "t9", terminal: "zz", cwd: "/w/patrons/src" };
  H.shared["patchbay.sessions"] = { boot: NOW + 1, rows: [] };
  const k2 = keys();
  k2.openIdeas();
  assert.deepEqual([H.opened.at(-1).props.projectId, H.opened.at(-1).props.session], ["patrons", null], "no session: the project from the folder, no session");
});

test("acts: start and issue open New session filled from the idea; delete (two in one tick too) and IDEA_DONE remove it", async () => {
  const k = keys();
  H.shared["patchbay.ideas.act"] = { id: "i2", action: "issue", at: Date.now(), earlier: [] };
  await k.ideasActTick(mkcx());
  const o = H.opened.at(-1);
  assert.equal(o.props.role, "new");
  assert.equal(o.props.projectId, "patrons");
  assert.equal(o.props.prefill.dropIdea, "i2");
  assert.equal(ideasFile().length, 2, "issue: the idea stays until the session started");
  assert.equal(await k.ideasActTick(mkcx()), null, "taken once");

  H.shared["patchbay.ideas.act"] = { id: "i1", action: "start", at: Date.now() + 1, earlier: [] };
  await k.ideasActTick(mkcx());
  assert.equal(H.opened.at(-1).props.prefill.name, "Loose thought");
  assert.equal(H.opened.at(-1).props.prefill.dropIdea, undefined);

  const at = Date.now() + 2;
  H.shared["patchbay.ideas.act"] = { id: "i1", action: "delete", at: at + 1, earlier: [{ id: "i2", action: "delete", at }] };
  await k.ideasActTick(mkcx());
  assert.deepEqual(ideasFile(), [], "two deletes in one tick: both ideas gone");
  assert.equal(H.shared["patchbay.ideas"].count, 0);

  writeFileSync(join(data, "ideas.json"), JSON.stringify({ version: 1, ideas: IDEAS }));
  H.shared["patchbay.ideas.done"] = { id: "i2", at: Date.now() };
  await k.ideasActTick(mkcx());
  assert.deepEqual(ideasFile().map((i) => i.id), ["i1"]);
});

test("a describe act saves the trimmed body, opens no window and republishes; an unknown id writes nothing", async () => {
  const k = keys();
  H.shared["patchbay.ideas"] = { count: 2, at: 5 };
  H.shared["patchbay.ideas.act"] = { id: "i1", action: "describe", body: " text ", at: Date.now(), earlier: [] };
  await k.ideasActTick(mkcx());
  assert.equal(ideasFile().find((i) => i.id === "i1").body, "text");
  assert.equal(H.opened.length, 0);
  assert.ok(H.shared["patchbay.ideas"].at > 5, "the popup is told to re-read");
  const before = readFileSync(join(data, "ideas.json"), "utf8"), at = H.shared["patchbay.ideas"].at;
  H.shared["patchbay.ideas.act"] = { id: "nope", action: "describe", body: "x", at: Date.now() + 1, earlier: [] };
  await k.ideasActTick(mkcx());
  assert.equal(readFileSync(join(data, "ideas.json"), "utf8"), before);
  assert.equal(H.shared["patchbay.ideas"].at, at);
});

test("a project act moves the idea, opens no window and republishes; an unknown project writes nothing", async () => {
  const k = keys();
  H.shared["patchbay.ideas"] = { count: 2, at: 5 };
  H.shared["patchbay.ideas.act"] = { id: "i2", action: "project", projectId: "prints", at: Date.now(), earlier: [] };
  await k.ideasActTick(mkcx());
  assert.equal(ideasFile().find((i) => i.id === "i2").projectId, "prints");
  assert.equal(H.opened.length, 0);
  assert.ok(H.shared["patchbay.ideas"].at > 5);
  const before = readFileSync(join(data, "ideas.json"), "utf8");
  H.shared["patchbay.ideas.act"] = { id: "i2", action: "project", projectId: "nope", at: Date.now() + 1, earlier: [] };
  await k.ideasActTick(mkcx());
  assert.equal(readFileSync(join(data, "ideas.json"), "utf8"), before);
});

test("a project act then a start in one tick: New session is prefilled with the new project", async () => {
  const k = keys();
  const at = Date.now();
  H.shared["patchbay.ideas.act"] = { id: "i1", action: "start", at: at + 1, earlier: [{ id: "i1", action: "project", projectId: "prints", at }] };
  await k.ideasActTick(mkcx());
  assert.equal(H.opened.at(-1).props.prefill.projectId, "prints");
});

test("a Save then a Start in one tick: the writes go before the opens, so New session is prefilled from the new description", async () => {
  const k = keys();
  const at = Date.now();
  H.shared["patchbay.ideas.act"] = { id: "i2", action: "start", at: at + 1, earlier: [{ id: "i2", action: "describe", body: "Brand new words", at }] };
  await k.ideasActTick(mkcx());
  assert.ok(JSON.stringify(H.opened.at(-1).props.prefill).includes("Brand new words"));
});

test("a delete whose write fails is logged", async () => {
  const k = keys();
  H.shared["patchbay.ideas.act"] = { id: "i1", action: "delete", at: Date.now() + 1, earlier: [] };
  H.failWrites = 100;
  const logged = [];
  const orig = console.log;
  console.log = (...a) => logged.push(a.join(" "));
  try { await k.ideasActTick(mkcx()); } finally { console.log = orig; }
  assert.ok(logged.some((l) => l.startsWith("patchbay: ideas:")), logged.join("|"));
});

test("a start older than LATE is dropped; acts from before the keys copy started are old news", async () => {
  const k = keys();
  H.shared["patchbay.ideas.act"] = { id: "i1", action: "start", at: Date.now() - 5000, earlier: [] };
  await k.ideasActTick(mkcx());
  assert.equal(H.opened.length, 0);
  H.shared["patchbay.ideas.act"] = { id: "i1", action: "delete", at: 7, earlier: [] };
  H.shared["patchbay.ideas.done"] = { id: "i2", at: 8 };
  H.props = { role: "keys" };
  const v = new Patchbay();
  v.init({}, { ...mkcx(), spawn: () => {} });
  assert.equal(v.ideasActAt, 7);
  assert.equal(v.ideaDoneAt, 8);
});


test("an act sent while config is still loading is taken once config is there, still subject to LATE", async () => {
  const k = keys();
  k.config = null;
  H.shared["patchbay.ideas.act"] = { id: "i2", action: "issue", at: Date.now(), earlier: [] };
  assert.equal(k.ideasActTick(mkcx()), null);
  assert.equal(k.ideasActAt, 0, "not taken yet");
  k.config = CONFIG;
  await k.ideasActTick(mkcx());
  assert.equal(H.opened.at(-1).props.role, "new");
  const slow = keys();
  slow.config = null;
  H.shared["patchbay.ideas.act"] = { id: "i1", action: "start", at: Date.now() - 5000, earlier: [] };
  assert.equal(slow.ideasActTick(mkcx()), null);
  slow.config = CONFIG;
  await slow.ideasActTick(mkcx());
  assert.equal(H.opened.length, 1);
});


test("an Ideas request (the panel column's Ideas button) makes the keys copy toggle the popup once per request", async () => {
  H.shared["patchbay.ideas.request"] = { at: Date.now() };
  const k = keys();
  k.ideasReqAt = 0;
  k.ideasRequestTick();
  assert.equal(H.opened.at(-1).props.role, "ideas");
  const n = H.opened.length;
  k.ideasRequestTick();
  assert.equal(H.opened.length, n, "the same request: nothing");
  H.shared["patchbay.ideas.request"] = { at: Date.now() - 60000 };
  k.ideasReqAt = 0; k.ideasId = null;
  k.ideasRequestTick();
  assert.equal(H.opened.length, n, "a request from long ago is not acted on");
});

test("the sidebar publishes the ideas in work: a live session's id, tab and state; the later claim wins; archived is gone", () => {
  const sess = (id, o) => ({ id, tab: `t-${id}`, state: "run", program: { name: "Claude" }, name: id, idea: null, ideaAt: 0, ...o });
  let list = [sess("a", { idea: "i1", ideaAt: 1 }), sess("b", { idea: "i1", ideaAt: 2 }), sess("c", { idea: "i2", tab: null })];
  const v = Object.create(Patchbay.prototype);
  Object.assign(v, { role: "sidebar", loaded: true, config: CONFIG, boot: 1, live: [], published: {}, knownKeys: new Set(), sessions: () => list });
  v.publish();
  const w = H.shared["patchbay.ideas.work"];
  assert.equal(w.boot, 1);
  assert.deepEqual(Object.keys(w.work), ["i1"], "a session without a tab is not in work");
  assert.deepEqual([w.work.i1.id, w.work.i1.tab, w.work.i1.state], ["b", "t-b", "run"]);
  list = [sess("a", { idea: "i1", ideaAt: 1, archived: true })];
  v.publish();
  assert.deepEqual(H.shared["patchbay.ideas.work"].work, {});
});

test("an Ideas request from Search everywhere carries an idea: the popup opens with it, and an open popup is opened again at it", () => {
  const k = keys();
  k.ideasReqAt = 0;
  H.shared["patchbay.ideas.request"] = { at: Date.now(), idea: "i1" };
  k.ideasRequestTick();
  assert.equal(H.opened.at(-1).props.idea, "i1");
  const n = H.opened.length;
  H.shared["patchbay.ideas.request"] = { at: Date.now() + 1, idea: "i2" };
  k.ideasRequestTick();
  assert.equal(H.closed.length, 1);
  assert.equal(H.opened.length, n + 1);
  assert.equal(H.opened.at(-1).props.idea, "i2");
});
