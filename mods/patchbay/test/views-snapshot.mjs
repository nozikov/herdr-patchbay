import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { state, reset } from "./stubs/ui.mjs";
import { handlers, plain, callAll } from "./calls-kit.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";

const { finishView, worktreesView } = await import("../ui/worktrees.js");
const { ideasView } = await import("../ui/ideas.js");
const { newSessionView } = await import("../ui/new-session.js");
const { NEW_WIDTH } = await import("../roles/shared.js");
const tk = tokens(true);
const LANG = "en";

const W = { name: "feat/x", path: "~/wt/feat-x" };
const BR = { name: "feat/x", on: true, locked: false };
const FINE = [{ kind: "clean" }, { kind: "pushed" }, { kind: "merged", into: "develop" }];
const LOSSES = [{ kind: "dirty", n: 2 }, { kind: "unpushed", n: 1 }, { kind: "unknown", check: "push" }, { kind: "merged", into: "d" }];
const BUSY = [...LOSSES, { kind: "busy", name: "B" }];
const F = (over) => ({ session: "S", worktree: W, facts: [], branch: BR, ...over });
const FINISH = {
  "plain": F({ worktree: null }), "plain-error": F({ worktree: null, error: "fatal: plain", working: true }),
  "checking": F({ checking: true, facts: null }), "checking-nosession": F({ session: null, checking: true }),
  "fine": F({ facts: FINE }), "fine-nosession": F({ session: null, facts: FINE, branch: null }),
  "fine-working": F({ facts: FINE, working: true }), "fine-locked": F({ facts: FINE, branch: { ...BR, locked: true } }),
  "loss": F({ facts: LOSSES, branch: { ...BR, on: false } }), "loss-busy": F({ facts: BUSY }),
  "loss-nosession": F({ session: null, facts: LOSSES }), "loss-nosession-busy": F({ session: null, facts: BUSY }),
  "failed": F({ facts: FINE, error: "fatal: nope", failed: true }), "failed-only": F({ facts: [], error: "x", failed: true, canOnly: true }),
  "failed-only-working": F({ facts: LOSSES, error: "x", failed: true, canOnly: true, working: true }),
};

const ROW = (id, over) => ({ id, name: `wt-${id}`, meta: `m-${id}`, age: "1 d", ...over });
const GROUPS = [{ id: "clean", rows: [ROW("a"), ROW("b", { meta: null, age: null })] }, { id: "risky", rows: [ROW("c")] },
  { id: "busy", rows: [ROW("d", { state: "working", program: "claude" })] }, { id: "empty", rows: [] }];
const WORKTREES = {
  "list": { project: "p", groups: GROUPS }, "list-working": { project: "p", groups: GROUPS, working: true, error: "fatal: y" },
  "list-loading": { project: "p", groups: GROUPS, loading: true, error: "fatal: z" }, "list-empty": { project: "p", groups: [] },
  "list-none": { project: "p" },
};

const NOW = 1_700_000_000_000;
const IR = (id, over) => ({ id, title: `idea ${id}`, body: "", projectId: null, project: null, hue: null, at: NOW - 60000, work: null, ...over });
const WK = (st, line = null) => ({ id: `s-${st}`, tab: `t-${st}`, state: st, glyph: null, line });
const ROWS = [IR("p1", { body: "a body", projectId: "shop", project: "patrons", hue: 305 }), IR("p2"),
  IR("w1", { work: WK("waiting", "Commit?") }), IR("w2", { work: WK("working", "runs tests"), body: "b" }), IR("w3", { work: WK("done") }),
  IR("w4", { work: WK("lost") })];
const input = (text) => ({ value: () => text });
const PLACES = [{ id: "all", kind: "all", count: 6 }, { id: "w:sh", kind: "world", name: "Ashdown", hue: 305, count: 1 }, { id: "p:shop", kind: "project", name: "patrons", hue: 305, count: 1 }];
const MODEL = { total: 6, places: PLACES, place: "all", by: "all", query: "", target: "patrons", oneProject: false, removed: 0 };
const UI = { find: input(""), finding: false, typed: () => false, width: 1132, placesOpen: false, marked: null, picking: null };
const I = (current, over = {}) => [{ ...MODEL, lang: LANG, now: NOW, rows: ROWS }, { ...UI, input: input(""), scroll: {}, current, editing: false, note: {}, ...over }];
const by = (id) => ROWS.find((r) => r.id === id);
const IDEAS = {
  "ideas-empty": [{ ...MODEL, lang: LANG, now: NOW, rows: [] }, { ...UI, input: input(""), scroll: {}, current: null, editing: false, note: null }],
  "ideas-none": I(null), "ideas-body": I(by("p1")), "ideas-plain": I(by("p2")), "ideas-typed": I(by("p2"), { input: input("x"), typed: () => true }),
  "ideas-marked": I(by("p1"), { marked: [by("p1"), by("w1")] }), "ideas-removed": [{ ...MODEL, lang: LANG, now: NOW, rows: ROWS, removed: 2 }, { ...UI, input: input(""), scroll: {}, current: by("p2"), editing: false, note: {} }], "ideas-narrow": I(by("p1"), { width: 700 }),
  "ideas-edit": I(by("p1"), { editing: true }), "ideas-edit-work": I(by("w2"), { editing: true }),
  "ideas-waiting": I(by("w1")), "ideas-working": I(by("w2")), "ideas-done": I(by("w3")), "ideas-lost": I(by("w4")),
  "ideas-rest": [{ ...MODEL, lang: LANG, now: NOW, rows: ROWS.slice(0, 2) }, { ...UI, input: input(""), scroll: {}, current: null, editing: false, note: {} }],
  "ideas-work": [{ ...MODEL, lang: LANG, now: NOW, rows: ROWS.slice(2) }, { ...UI, input: input(""), scroll: {}, current: by("w3"), editing: false, note: {} }],
};
const IDEA_KEYS = [["escape", "escape"], ["down", "down"], ["up", "up"], ["tab", "tab"], ["enter", "cmd-enter"], ["backspace", "cmd-backspace"],
  ["a", "a"], ["enter", "enter"]].map(([key, keystroke]) => [`key-${keystroke}`, { key, keystroke }]);

const INPUTS = { name: {}, task: {}, branch: {}, from: {}, first: {} };
const CHOICES = [{ world: "Ashdown", hue: 305, projects: [{ id: "shop", name: "patrons" }, { id: "be", name: "backend" }] },
  { world: "Eastley", hue: 250, projects: [{ id: "x", name: "x" }] }];
const N = (over) => ({ width: NEW_WIDTH, loading: false, choices: CHOICES, project: { id: "shop", name: "patrons", world: "Ashdown", hue: 305 }, where: "project",
  advanced: false, list: null, agents: [{ key: "claude", name: "Claude" }, { key: "codex", name: "Codex" }], agent: { key: "claude", name: "Claude" },
  inputs: INPUTS, focus: "name", noProject: null, fromDefault: null, hint: { text: "opens patrons", error: false }, warn: null, gitError: null,
  canCreate: true, ...over });
const NEW = {
  "new-loading": N({ loading: true }), "new-plain": N({}), "new-project-list": N({ list: "project", where: "worktree" }),
  "new-no-project": N({ project: null, noProject: "Pick a project", focus: "project", canCreate: false }),
  "new-no-project-text": N({ project: null, agent: null }),
  "new-advanced": N({ advanced: true, focus: "task" }), "new-advanced-from": N({ advanced: true, fromDefault: "origin/main", list: "agent" }),
  "new-warn": N({ warn: "the branch is taken", hint: { text: "bad", error: true } }), "new-git": N({ gitError: "fatal: git" }),
};

function scene(draw, keys, actions) {
  reset();
  const log = [];
  draw(handlers(log));
  const calls = JSON.stringify(state.calls.map((c) => c.map(plain)));
  return { calls: createHash("sha256").update(calls).digest("hex"), count: state.calls.length, ids: state.ids, texts: state.texts, svgs: state.svgs, handlers: callAll(log, keys, actions) };
}

export function snapshot() {
  const out = {};
  for (const [name, m] of Object.entries(FINISH)) out[`finish-${name}`] = scene((h) => finishView(m, tk, LANG, h));
  for (const [name, m] of Object.entries(WORKTREES)) out[name] = scene((h) => worktreesView(m, tk, LANG, h));
  for (const [name, [m, ui]] of Object.entries(IDEAS)) out[name] = scene((h) => ideasView(m, ui, tk, (k, p) => t(LANG, k, p), h), IDEA_KEYS, true);
  for (const [name, m] of Object.entries(NEW)) out[name] = scene((h) => newSessionView(m, tk, LANG, h));
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(`${JSON.stringify(snapshot(), null, 1)}\n`);
