import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { projectInWorld, noProjectError } from "../lib/state-summary.js";
import { freshPick } from "../lib/launch.js";
import { REPORT_TAIL, briefWithTail } from "../lib/coordinator-texts.js";
import { starter, busyStarts, limitError, startInput, terminalOfPid, startedText, START_CLAIM_MS } from "../lib/coordinator-start.js";

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", projects: [
    { id: "backend", name: "backend", folder: "/w/backend", type: "code-work" },
    { id: "product", name: "product", folder: "/w/product", type: "code-product" } ] },
  { id: "sh", name: "Ashdown", projects: [ { id: "patrons", name: "patrons", folder: "/w/patrons" } ] } ] }), "/h");

const NOW = 1e12;

const coordCard = { id: "c1", address: "t3", name: "Coordinator", worldId: "fw", coordinates: "fw", program: { coordinator: true }, state: "working", closed: false };
const sessionCard = { id: "s1", address: "t12", name: "API", worldId: "fw", projectId: "backend", state: "working", closed: false };

const working = (name) => ({ id: name, name, tab: `t-${name}`, worldId: "fw", startedBy: "fw", state: "working", closed: false });
const marked = (name, state, over = {}) => ({ id: name, name, tab: `t-${name}`, worldId: "fw", startedBy: "fw", state, closed: state === "closed", ...over });

test("any live Patchbay session may start a session", () => {
  assert.deepEqual(starter(CFG, [sessionCard], { terminal: "t12", cwd: "/w/backend" }),
    { world: CFG.worlds[0], card: sessionCard });
  assert.deepEqual(starter(CFG, [coordCard], { terminal: "t3", cwd: "/h/.herdr/coordinators/fw" }),
    { world: CFG.worlds[0], card: coordCard });
});

test("starting requires a live card even when the folder belongs to a world", () => {
  const refused = { error: "Only a Patchbay session can start sessions." };
  assert.deepEqual(starter(CFG, [], { terminal: null, cwd: "/h/.herdr/coordinators/fw" }),
    refused);
  assert.deepEqual(starter(CFG, [sessionCard], { cwd: "/w/backend" }), refused);
  assert.deepEqual(starter(CFG, [sessionCard], { terminal: "unknown", cwd: "/w/backend" }), refused);
  assert.deepEqual(starter(CFG, [{ ...sessionCard, closed: true }], { terminal: "t12", cwd: "/w/backend" }), refused);
  assert.deepEqual(starter(CFG, [{ ...sessionCard, worldId: "unknown" }], { terminal: "t12" }), refused);
  assert.deepEqual(starter(CFG, [{ ...coordCard, closed: true }], { terminal: "t3", cwd: "/h/.herdr/coordinators/fw" }),
    refused);
});

test("a project of another world cannot be started in", () => {
  const world = CFG.worlds[0];
  assert.equal(projectInWorld(world, "backend").id, "backend");
  assert.equal(projectInWorld(world, "Backend").id, "backend");
  assert.equal(projectInWorld(world, "patrons"), null);
  assert.equal(noProjectError(world, "patrons"), 'No project "patrons" in world "Eastley". Its projects: backend, product.');
});

test("four working sessions stop the fifth", () => {
  const busy = busyStarts({ cards: ["a", "b", "c", "d"].map(working), inFlight: [], worldId: "fw", now: NOW });
  assert.deepEqual(busy, ["a", "b", "c", "d"]);
  assert.equal(limitError(CFG.worlds[0], busy),
    '4 sessions started in "Eastley" are working: "a", "b", "c", "d". Start this one when one of them finishes.');
});

test("the limit text says how many sessions", () => {
  assert.equal(limitError(CFG.worlds[0], ["a", "b", "c", "d", "e"]),
    '5 sessions started in "Eastley" are working: "a", "b", "c", "d", "e". Start this one when one of them finishes.');
});

test("waiting, done, free and closed sessions do not count", () => {
  const cards = [marked("w", "waiting"), marked("d", "done"), marked("f", "seen"), marked("c", "closed")];
  assert.deepEqual(busyStarts({ cards, inFlight: [], worldId: "fw", now: NOW }), []);
});

test("a start in flight counts toward the limit", () => {
  const three = ["a", "b", "c"].map(working);
  assert.deepEqual(busyStarts({ cards: three, inFlight: [{ worldId: "fw", tab: null, name: "X", at: NOW - 10000 }], worldId: "fw", now: NOW }),
    ["a", "b", "c", "X (starting)"]);
  const idle = marked("X", "idle");
  assert.deepEqual(busyStarts({ cards: [...three, idle], inFlight: [{ worldId: "fw", tab: "t-X", name: "X", at: NOW - 10000 }], worldId: "fw", now: NOW }),
    ["a", "b", "c", "X (starting)"]);
  const run = marked("X", "working");
  assert.deepEqual(busyStarts({ cards: [...three, run], inFlight: [{ worldId: "fw", tab: "t-X", name: "X", at: NOW - 10000 }], worldId: "fw", now: NOW }),
    ["a", "b", "c", "X"]);
  const done = marked("X", "done");
  assert.deepEqual(busyStarts({ cards: [...three, done], inFlight: [{ worldId: "fw", tab: "t-X", name: "X", at: NOW - 10000 }], worldId: "fw", now: NOW }),
    ["a", "b", "c"]);
  assert.deepEqual(busyStarts({ cards: three, inFlight: [{ worldId: "fw", tab: null, name: "X", at: NOW - START_CLAIM_MS - 1000 }], worldId: "fw", now: NOW }),
    ["a", "b", "c"]);
  assert.deepEqual(busyStarts({ cards: three, inFlight: [{ worldId: "sh", tab: null, name: "X", at: NOW - 10000 }], worldId: "fw", now: NOW }),
    ["a", "b", "c"]);
});

test("a reservation without a tab is matched by the session's name", () => {
  const three = ["a", "b", "c"].map(working);
  const run = working("X");
  assert.deepEqual(busyStarts({ cards: [...three, run], inFlight: [{ worldId: "fw", tab: null, name: "X", at: NOW - 10000 }], worldId: "fw", now: NOW }),
    ["a", "b", "c", "X"]);
  const idle = marked("X", "idle");
  assert.deepEqual(busyStarts({ cards: [...three, idle], inFlight: [{ worldId: "fw", tab: null, name: "X", at: NOW - 10000 }], worldId: "fw", now: NOW }),
    ["a", "b", "c", "X (starting)"]);
  const otherName = marked("Y", "working");
  assert.deepEqual(busyStarts({ cards: [...three, otherName], inFlight: [{ worldId: "fw", tab: null, name: "X", at: NOW - 10000 }], worldId: "fw", now: NOW }),
    ["a", "b", "c", "Y", "X (starting)"]);
  const closed = marked("X", "closed");
  assert.deepEqual(busyStarts({ cards: [...three, closed], inFlight: [{ worldId: "fw", tab: null, name: "X", at: NOW - 10000 }], worldId: "fw", now: NOW }),
    ["a", "b", "c", "X (starting)"]);
});

const ps = (pairs) => pairs.map(([pid, ppid]) => `${pid} ${ppid}`).join("\n");

test("a terminal is found from the asking process", () => {
  const text = ps([[10, 20], [20, 30], [30, 1]]);
  assert.equal(terminalOfPid(text, [{ address: "t5", foreground: { pid: 30 } }], 10), "t5");
  assert.equal(terminalOfPid(text, [{ address: "t6", pid: 20, foreground: { pid: 30 } }], 10), "t6");
  const long = [];
  for (let i = 1; i <= 40; i++) long.push([i, i + 1]);
  assert.equal(terminalOfPid(ps(long), [], 1), null);
  assert.equal(terminalOfPid(ps([[10, 20], [20, 10]]), [], 10), null);
});

test("the brief gets the report tail", () => {
  assert.equal(REPORT_TAIL, "\n\n---\nYou were started by the coordinator of the world \"{world}\". When you finish, or get stuck on something only the coordinator or the owner can decide, tell it: patchbay-report --done \"<text>\" when the work is finished, patchbay-report --stuck \"<text>\" when something blocks you. The first line of the text is for the owner: one plain sentence in the language the owner writes in, saying what works now or what is in the way, with no hashes, branches or paths. Details go below it, at most five short lines. Do not wait for an answer.");
  assert.equal(briefWithTail("  Do X. \n", "Eastley"), `Do X.${REPORT_TAIL.replace("{world}", "Eastley")}`);
  assert.equal(briefWithTail("Do X.", "Eastley", { name: "Coordinator", coordinator: true }),
    `Do X.${REPORT_TAIL.replace("{world}", "Eastley")}`);
});

test("a plain parent's brief names the session to report to", () => {
  const input = startInput({ project: "backend", name: "Child", brief: "Do X." }, CFG, "Eastley",
    { name: "Cash$'Flow", coordinator: false });
  assert.match(input.firstMessage, /You were started by the session "Cash\$'Flow" in the world "Eastley"\./);
  assert.match(input.firstMessage, /patchbay-report/);
  assert.doesNotMatch(input.firstMessage, /coordinator/);
});

test("a world name with $ does not garble the tail", () => {
  assert.equal(briefWithTail("Do X.", "Cash$'Flow"),
    'Do X.\n\n---\nYou were started by the coordinator of the world "Cash$\'Flow". When you finish, or get stuck on something only the coordinator or the owner can decide, tell it: patchbay-report --done "<text>" when the work is finished, patchbay-report --stuck "<text>" when something blocks you. The first line of the text is for the owner: one plain sentence in the language the owner writes in, saying what works now or what is in the way, with no hashes, branches or paths. Details go below it, at most five short lines. Do not wait for an answer.');
});

test("defaults follow the New session window", () => {
  assert.deepEqual(startInput({ project: "product", name: "P", where: null, task: null, branch: null, agent: null, brief: "Do X." }, CFG, "Eastley"), {
    name: "P", projectId: "product", where: "worktree", task: null, branch: null, agent: null,
    firstMessage: briefWithTail("Do X.", "Eastley"), launch: freshPick(),
  });
  assert.equal(startInput({ project: "backend", name: "P", where: null, task: null, branch: null, agent: null, brief: "" }, CFG, "Eastley").where, "project");
  assert.equal(startInput({ project: "product", name: "P", where: "folder", task: null, branch: null, agent: null, brief: "" }, CFG, "Eastley").where, "project");
  assert.equal(startInput({ project: "product", name: "P", where: "worktree", task: null, branch: null, agent: null, brief: "" }, CFG, "Eastley").where, "worktree");
});

test("start: the agent is --agent, else the sessions' agent from the settings, else the default agent", () => {
  const args = (agent) => ({ project: "backend", name: "P", where: null, task: null, branch: null, agent, brief: "Do X." });
  assert.equal(startInput(args("codex"), CFG, "Eastley").agent, "codex");
  const piCfg = { ...CFG, sessionStarts: { ...CFG.sessionStarts, agent: "pi" } };
  assert.equal(startInput(args(null), piCfg, "Eastley").agent, "pi");
  const ownCfg = { ...CFG, sessionStarts: { ...CFG.sessionStarts, agent: "default" } };
  assert.equal(startInput(args(null), ownCfg, "Eastley").agent, null);
});

test("start: the sessions' access level comes from the settings", () => {
  const args = { project: "backend", name: "P", where: null, task: null, branch: null, agent: null, brief: "Do X." };
  assert.equal(startInput(args, CFG, "Eastley").launch.perm, "ask");
  const reviewCfg = { ...CFG, sessionStarts: { ...CFG.sessionStarts, perm: "review" } };
  assert.equal(startInput(args, reviewCfg, "Eastley").launch.perm, "review");
});

test("the answer says where the session is", () => {
  const worktree = { cwd: "/h/.herdr/worktrees/backend/feat", createWorktree: { repo: "/w/backend", path: "/h/.herdr/worktrees/backend/feat", branch: "feat/x", from: "main" } };
  const folder = { cwd: "/w/backend", createWorktree: null };
  assert.equal(startedText({ name: "API", projectId: "backend", plan: worktree, address: "t12" }),
    'Started "API" in project backend, worktree /h/.herdr/worktrees/backend/feat on branch feat/x. Terminal t12; it gets your brief as its first message.');
  assert.equal(startedText({ name: "API", projectId: "backend", plan: worktree, address: null }),
    'Started "API" in project backend, worktree /h/.herdr/worktrees/backend/feat on branch feat/x. Its terminal is not known yet; patchbay-state will show it.');
  assert.equal(startedText({ name: "API", projectId: "backend", plan: folder, address: "t12" }),
    'Started "API" in project backend, folder /w/backend. Terminal t12; it gets your brief as its first message.');
  assert.equal(startedText({ name: "API", projectId: "backend", plan: folder, address: null }),
    'Started "API" in project backend, folder /w/backend. Its terminal is not known yet; patchbay-state will show it.');
});
