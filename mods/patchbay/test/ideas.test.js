import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { MESSAGES } from "../lib/trackers.js";
import { cleanPrefill } from "../lib/tasks-start.js";
import { IDEA_LIMITS, parseIdeas, serializeIdeas, cleanRequest, addIdea, removeIdea, ideaPrefill,
  describeIdea, moveIdea, ideaRows, ideaGroups, ideaNote, ideaWork, newActs } from "../lib/ideas.js";

const HOME = "/Users/a";
const CFG = parseConfig(JSON.stringify({ version: 1, language: "en", defaultAgent: "claude", worlds: [
  { id: "fw", name: "Eastley", hue: 250, projects: [
    { id: "backend", name: "backend", type: "code-product", folder: "~/w/backend", worktreeRoots: ["~/w/backend-wt"] },
    { id: "notes", name: "notes", type: "code-work", folder: "~/w/notes" } ] } ] }), HOME);
const idea = (o) => ({ id: "i1", title: "T", body: "", projectId: null, session: null, at: 1, ...o });

test("limits", () => assert.deepEqual(IDEA_LIMITS, { title: 120, body: 4000, file: 65536 }));

test("parseIdeas: bad text or entries give an empty or shorter list", () => {
  assert.deepEqual(parseIdeas("nope"), { version: 1, ideas: [] });
  assert.deepEqual(parseIdeas('{"ideas":5}'), { version: 1, ideas: [] });
  const doc = parseIdeas(JSON.stringify({ version: 1, ideas: [idea({}), { id: "x" }, null, idea({ id: "", title: "t" }), idea({ id: "i2", title: " ", body: 3 }),
    { id: "i3", title: "ok", at: "x", projectId: 5, session: 7 }] }));
  assert.deepEqual(doc.ideas.map((i) => i.id), ["i1", "i3"]);
  assert.deepEqual(doc.ideas[1], { id: "i3", title: "ok", body: "", projectId: null, session: null, at: 0 });
});

test("serializeIdeas round-trips", () => {
  const doc = { version: 1, ideas: [idea({ body: "b" })] };
  const text = serializeIdeas(doc);
  assert.equal(text, `${JSON.stringify(doc, null, 1)}\n`);
  assert.deepEqual(parseIdeas(text), doc);
});

test("cleanRequest: trims, cuts to the limits, rejects an empty title", () => {
  const r = cleanRequest({ title: `  ${"x".repeat(200)} `, body: ` ${"b".repeat(5000)}`, cwd: " /w ", session: "s", terminal: "t", projectId: "p", at: 5 });
  assert.equal(r.title.length, 120); assert.equal(r.body.length, 4000);
  assert.deepEqual({ cwd: r.cwd, session: r.session, terminal: r.terminal, projectId: r.projectId, at: r.at }, { cwd: "/w", session: "s", terminal: "t", projectId: "p", at: 5 });
  assert.equal(cleanRequest({ title: "   " }), null);
  assert.equal(cleanRequest({ body: "x" }), null);
  assert.equal(cleanRequest(null), null);
  assert.equal(cleanRequest([]), null);
  const d = cleanRequest({ title: "t", at: "5" });
  assert.deepEqual(d, { title: "t", body: "", cwd: "", session: null, terminal: null, projectId: null, at: null });
  assert.equal(cleanRequest({ title: "t", at: Infinity }).at, null);
});

test("addIdea: new first; project from a known id, a cwd inside a project, a worktree root; parent (the conversation a side branch was forked from) wins over the session", () => {
  const empty = { version: 1, ideas: [] };
  const o = (extra) => ({ config: CFG, id: "n1", now: 9, ...extra });
  let d = addIdea(empty, cleanRequest({ title: "a", cwd: `${HOME}/w/backend/src`, session: "own" }), o());
  assert.deepEqual(d.ideas[0], { id: "n1", title: "a", body: "", projectId: "backend", session: "own", at: 9 });
  assert.equal(empty.ideas.length, 0, "input untouched");
  d = addIdea(d, cleanRequest({ title: "b", cwd: `${HOME}/w/backend-wt`, session: "own", at: 3 }), o({ id: "n2", parent: "par" }));
  assert.deepEqual(d.ideas.map((i) => i.id), ["n2", "n1"]);
  assert.equal(d.ideas[0].projectId, "backend"); assert.equal(d.ideas[0].session, "par"); assert.equal(d.ideas[0].at, 3);
  d = addIdea(d, cleanRequest({ title: "c", projectId: "notes", cwd: `${HOME}/w/backend` }), o({ id: "n3" }));
  assert.equal(d.ideas[0].projectId, "notes", "a known id beats the cwd");
  d = addIdea(d, cleanRequest({ title: "d", projectId: "nope", cwd: "/elsewhere" }), o({ id: "n4" }));
  assert.deepEqual([d.ideas[0].projectId, d.ideas[0].session], [null, null]);
});

test("the coordinator's mark is kept, and nothing else can stand there", () => {
  const filed = addIdea({ version: 1, ideas: [] }, cleanRequest({ title: "a", by: "coordinator" }), { config: CFG, id: "n1", now: 9 });
  assert.equal("by" in filed.ideas[0], false);
  const marked = addIdea(filed, cleanRequest({ title: "b" }), { config: CFG, id: "n2", now: 9, by: "coordinator" });
  assert.deepEqual(parseIdeas(serializeIdeas(marked)), marked);
  assert.deepEqual(ideaRows(marked.ideas, CFG).map((r) => r.byCoordinator).sort(), [false, true]);
  assert.equal("by" in parseIdeas(JSON.stringify({ ideas: [idea({ by: "someone" })] })).ideas[0], false);
});

test("removeIdea: same object when absent", () => {
  const d = { version: 1, ideas: [idea({}), idea({ id: "i2" })] };
  assert.equal(removeIdea(d, "zz"), d);
  assert.deepEqual(removeIdea(d, "i1").ideas.map((i) => i.id), ["i2"]);
});

test("ideaPrefill start: title and body as the message; where by project type", () => {
  const p = ideaPrefill(idea({ title: "T", body: "B", projectId: "backend" }), "start", { config: CFG, lang: "en" });
  assert.deepEqual(p, { name: "T", projectId: "backend", where: "worktree", message: "T\n\nB", idea: "i1" });
  assert.equal(ideaPrefill(idea({}), "start", { config: CFG, lang: "en" }).message, "T");
  assert.equal(ideaPrefill(idea({}), "start", { config: CFG, lang: "en" }).where, "project");
  assert.equal(ideaPrefill(null, "start", { config: CFG }), null);
  assert.equal(ideaPrefill(idea({}), "zzz", { config: CFG }), null);
});

test("ideaPrefill issue: needs a known project; the template is filled; own template wins", () => {
  assert.equal(ideaPrefill(idea({}), "issue", { config: CFG, lang: "en" }), null);
  assert.equal(ideaPrefill(idea({ projectId: "gone" }), "issue", { config: CFG, lang: "en" }), null);
  const i = idea({ title: "Fix it", body: "because", projectId: "notes" });
  const ru = parseConfig(JSON.stringify({ version: 1, language: "ru", worlds: [{ id: "w", name: "w", hue: 1, projects: [{ id: "notes", name: "notes", type: "code-work", folder: "~/w/notes" }] }] }), HOME);
  const p = ideaPrefill(i, "issue", { config: ru, lang: "ru" });
  assert.deepEqual(p, { name: "Issue: Fix it", projectId: "notes", where: "project", dropIdea: "i1",
    message: MESSAGES.ru.ideaIssue.replace("{title}", "Fix it").replace("{body}", "because") });
  assert.ok(!p.message.includes("{"));
  const own = { ...CFG, trackers: { ...CFG.trackers, messages: { ...CFG.trackers.messages, ideaIssue: "File {title} / {body}" } } };
  assert.equal(ideaPrefill(i, "issue", { config: own, lang: "en" }).message, "File Fix it / because");
});

test("cleanPrefill keeps a good dropIdea and drops a bad one", () => {
  assert.equal(cleanPrefill({ dropIdea: "i1" }, CFG).dropIdea, "i1");
  assert.equal(cleanPrefill({ dropIdea: "x".repeat(65) }, CFG).dropIdea, null);
  assert.equal(cleanPrefill({ dropIdea: 5 }, CFG).dropIdea, null);
  assert.equal(cleanPrefill({}, CFG).dropIdea, null);
  assert.equal(cleanPrefill({ dropIdea: "" }, CFG).dropIdea, null);
});

test("describeIdea: sets, trims and cuts the body; the same doc when nothing changes", () => {
  const doc = { version: 1, ideas: [idea({ body: "old" })] };
  assert.equal(describeIdea(doc, "i1", "  new  ").ideas[0].body, "new");
  assert.equal(describeIdea(doc, "i1", "x".repeat(5000)).ideas[0].body.length, 4000);
  assert.equal(describeIdea(doc, "i1", "  ").ideas[0].body, "");
  assert.equal(describeIdea(doc, "nope", "z"), doc);
  assert.equal(describeIdea(doc, "i1", "old"), doc);
});

test("ideaPrefill: start carries the idea id, issue does not", () => {
  const i = idea({ projectId: "backend" });
  assert.equal(ideaPrefill(i, "start", { config: CFG }).idea, "i1");
  assert.equal("idea" in ideaPrefill(i, "issue", { config: CFG }), false);
});

test("ideaRows: work comes from the third argument", () => {
  const ideas = [idea({ id: "i1", at: 2 }), idea({ id: "i2", at: 1 })];
  const w = { id: "s1", tab: "t1", state: "working", glyph: null, line: "x" };
  const rows = ideaRows(ideas, CFG, { i2: w });
  assert.equal(rows.find((r) => r.id === "i2").work, w);
  assert.equal(rows.find((r) => r.id === "i1").work, null);
  assert.ok(ideaRows(ideas, CFG).every((r) => r.work === null));
});

test("ideaGroups: rest keeps order, work goes waiting, working, done, others", () => {
  const w = (state) => ({ state });
  const rows = [{ id: "a", work: w("seen") }, { id: "b", work: null }, { id: "c", work: w("done") }, { id: "d", work: w("waiting") },
    { id: "e", work: null }, { id: "f", work: w("working") }, { id: "g", work: w("waiting") }];
  const g = ideaGroups(rows);
  assert.deepEqual(g.rest.map((r) => r.id), ["b", "e"]);
  assert.deepEqual(g.work.map((r) => r.id), ["d", "g", "f", "c", "a"]);
  assert.deepEqual(g.order.map((r) => r.id), ["b", "e", "d", "g", "f", "c", "a"]);
});

test("ideaNote: three states, everything else is free", () => {
  for (const s of ["waiting", "working", "done"]) assert.equal(ideaNote(s), s);
  for (const s of ["seen", "idle", "sleeping", undefined]) assert.equal(ideaNote(s), "free");
});

test("ideaWork: live sessions with a tab; the latest ideaAt wins; the line is worded like Status", () => {
  const tt = (k, p) => (p ? `${k}:${p.cmd}` : k);
  const s = (o) => ({ id: "s", tab: "t", idea: "i1", ideaAt: 1, state: "working", ...o });
  assert.deepEqual(ideaWork([s({ tab: null }), s({ archived: true }), s({ idea: 5 })], tt), {});
  const two = ideaWork([s({ id: "old", ideaAt: 1 }), s({ id: "new", ideaAt: 9 })], tt);
  assert.equal(two.i1.id, "new");
  assert.equal(two.i1.tab, "t");
  assert.equal(two.i1.state, "working");
  assert.equal(two.i1.line, null);
  assert.equal(ideaWork([s({ state: "waiting", question: "Which?" })], tt).i1.line, "Which?");
  assert.equal(ideaWork([s({ state: "waiting", waitingFor: "permission" })], tt).i1.line, "queue.permission");
  assert.equal(ideaWork([s({ state: "waiting", waitingFor: "subagent" })], tt).i1.line, "queue.subagent");
  assert.equal(ideaWork([s({ state: "waiting", waitingFor: "permission", command: "ls" })], tt).i1.line, "queue.allow:ls");
});

test("newActs: a describe act carries its body", () => {
  assert.deepEqual(newActs({ id: "i1", action: "describe", at: 5, body: "hi" }, 0), [{ id: "i1", ids: ["i1"], action: "describe", at: 5, body: "hi" }]);
  assert.deepEqual(newActs({ id: "i1", action: "describe", at: 5 }, 0), [{ id: "i1", ids: ["i1"], action: "describe", at: 5, body: "" }]);
  assert.equal(newActs({ id: "i1", action: "describe", at: 5, body: "x".repeat(5000) }, 0)[0].body.length, 4000);
  assert.deepEqual(newActs({ id: "i1", action: "start", at: 5, body: "no" }, 0), [{ id: "i1", ids: ["i1"], action: "start", at: 5 }]);
});

test("moveIdea: a known project replaces the idea's; the same doc for an unknown project, an unknown id or no change", () => {
  const config = { worlds: [{ id: "w", projects: [{ id: "a" }, { id: "b" }] }] };
  const doc = { version: 1, ideas: [{ id: "i1", title: "t", body: "", projectId: "a", session: null, at: 1 }] };
  assert.equal(moveIdea(doc, "i1", "b", config).ideas[0].projectId, "b");
  assert.equal(moveIdea(doc, "i1", "zz", config), doc);
  assert.equal(moveIdea(doc, "nope", "b", config), doc);
  assert.equal(moveIdea(doc, "i1", "a", config), doc);
});

test("newActs: a project act carries its project id", () => {
  assert.deepEqual(newActs({ id: "i1", action: "project", at: 5, projectId: "b" }, 0), [{ id: "i1", ids: ["i1"], action: "project", at: 5, projectId: "b" }]);
  assert.deepEqual(newActs({ id: "i1", action: "project", at: 5, projectId: 7 }, 0), [{ id: "i1", ids: ["i1"], action: "project", at: 5, projectId: null }]);
});
