import { pathToFileURL } from "node:url";
import { parseConfig } from "../lib/config.js";
import { prefillFor, cleanPrefill } from "../lib/tasks-start.js";

const HOME = "/Users/a";
const WORLDS = [
  { id: "sh", name: "Ashdown", hue: 305, projects: [
    { id: "patrons", name: "patrons", type: "code-work", folder: "~/w/patrons-OPC", repos: ["~/w/patrons-SVC"] }] },
  { id: "fw", name: "Eastley", hue: 250, projects: [{ id: "backend", name: "backend", type: "code-product", folder: "~/w/backend" }] }];
const CFG = parseConfig(JSON.stringify({ version: 1, defaultAgent: "claude", worlds: WORLDS }), HOME);
const OWN = parseConfig(JSON.stringify({ version: 1, defaultAgent: "claude", worlds: WORLDS,
  trackers: { messages: { start: "S {key} {branch}", review: "R {key} {branch}", estimate: "" } } }), HOME);
const CONFIGS = [CFG, OWN, undefined];
const OPC = `${HOME}/w/patrons-OPC`, SVC = `${HOME}/w/patrons-SVC`, BACK = `${HOME}/w/backend`;
const LONG = "x".repeat(600);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const chooser = (rnd) => (list) => list[Math.floor(rnd() * list.length)];

const CARD = {
  kind: ["issue", "task-mrs", "mr", "other", undefined],
  key: ["AB-2046", "#553", "!12 SVC", "", 5, undefined],
  taskKey: [null, "AB-2046", "Eastley/backend#553", 7, ""],
  title: ["[Support] Loan limits", "Обращение читателя: каталог", "AB-2046: fix", "[x]", "", null],
  projectId: [null, "patrons", "backend", "nope", 3],
  repoFolder: [null, OPC, SVC, BACK, "/etc", 1],
  branch: [null, "feature/x", "-rf", "a".repeat(201), "", "AB-2038-reading-slot", 4],
  id: ["gitlab:p!12", "issue:AB-1", null, "github:x/y!7", "r".repeat(201), "", "mr!x"],
  url: ["https://jira.x/browse/AB-1", "javascript:alert(1)", null, "HTTP://x"],
  worldId: ["sh", "fw", null, "nope"],
};
const ACTIONS = ["start", "review", "estimate", "bogus"];
const LANGS = ["ru", "en", "xx", undefined];
const LAST = { sh: "patrons", fw: "nope", nope: "backend" };

const MR = { kind: "mr", key: "!12 SVC", taskKey: "AB-1", title: "AB-1: fix", projectId: "patrons", repoFolder: SVC, branch: "feature/x" };
const MR_CASES = {
  reviewMessageNamesTheMrBranch: { card: { ...MR, id: "gitlab:p!12" }, action: "review", o: { config: OWN } },
  ownMrsGoOnWithTheirBranch: { card: { ...MR, kind: "task-mrs" }, action: "start", o: { config: OWN } },
  startInAWorktreeProject: { card: { ...MR, kind: "issue", projectId: "backend", repoFolder: null }, action: "start", o: { config: CFG, lang: "en" } },
  estimateWhoseWorldsLastProjectIsGone: { card: { ...MR, projectId: null, worldId: "fw" }, action: "estimate",
    o: { config: OWN, lastProjectOfWorld: (w) => LAST[w] ?? null } },
};
const PROTOTYPE_MEMBER_IS_NO_ACTION = { card: { ...MR, id: "gitlab:p!12" }, action: "constructor", o: { config: OWN } };

function prefillCases() {
  const pick = chooser(mulberry32(8));
  const out = [null, "x", [], 5].map((card) => ({ card, action: "start", o: { config: CFG } }));
  const long = { kind: "issue", key: LONG, taskKey: LONG, title: `[x] ${LONG}`, id: `gitlab:p!${LONG}`, worldId: "sh" };
  for (const action of ["start", "review", "estimate"]) out.push({ card: long, action, o: { config: CFG } });
  out.push({ card: { ...long, title: "T", url: `https://x/${LONG.repeat(4)}` }, action: "estimate", o: { config: OWN } });
  out.push(...Object.values(MR_CASES));
  for (let i = 0; i < 40; i++) {
    const card = Object.fromEntries(Object.entries(CARD).map(([k, list]) => [k, pick(list)]));
    const o = { config: pick(CONFIGS), lang: pick(LANGS), lastProjectOfWorld: (w) => LAST[w] ?? null };
    out.push({ card, action: pick(ACTIONS), o: pick([o, o, o, undefined, { config: o.config }]) });
  }
  out.push(PROTOTYPE_MEMBER_IS_NO_ACTION);
  return out;
}

const PREFILL = {
  name: ["n", "x".repeat(300), 5, undefined],
  projectId: ["patrons", "backend", "nope", null, 2],
  where: ["worktree", "project", "elsewhere", undefined],
  task: ["AB-1", "t".repeat(64), "t".repeat(65), 5, "", undefined],
  branch: ["feature/AB-1", "-rf", "b".repeat(201), "", 3, undefined],
  message: ["a\nb", "m".repeat(9), 5, undefined],
  repo: [SVC, OPC, BACK, "/etc", 4, undefined],
  existing: [true, false, "yes", 1, undefined],
  review: ["gitlab:p!1", "r".repeat(200), "r".repeat(201), "", 7, undefined],
  idea: ["i1", "i".repeat(64), "i".repeat(65), "", 6, undefined],
  dropIdea: ["i1", "i".repeat(64), "i".repeat(65), "", 6, undefined],
};

function cleanCases() {
  const pick = chooser(mulberry32(9));
  const long = { message: "m".repeat(4001) };
  const out = [null, "x", [], 5, {}, long].map((p) => ({ p, config: CFG }));
  for (let i = 0; i < 40; i++) {
    const p = Object.fromEntries(Object.entries(PREFILL).map(([k, list]) => [k, pick(list)]).filter(([, v]) => v !== undefined || i % 2));
    out.push({ p, config: pick(CONFIGS) });
  }
  return out;
}

const json = (fn) => { try { return JSON.stringify(fn()); } catch (e) { return `throw ${e.message}`; } };

export const snapshot = () => ({
  prefillFor: prefillCases().map(({ card, action, o }) => json(() => prefillFor(card, action, o))),
  cleanPrefill: cleanCases().map(({ p, config }) => json(() => cleanPrefill(p, config))),
});

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(`${JSON.stringify(snapshot(), null, 1)}\n`);
