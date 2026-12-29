import { findNode } from "./narrow.js";

export const SIDE_LABEL = "patchbay.side";
const FORK_FLAG = "--fork-session";

const has = (argv) => Array.isArray(argv) && argv.includes(FORK_FLAG);
const str = (v) => (typeof v === "string" && v ? v : null);
const top = (t) => Boolean(t) && !t.parent;

const isFork = (t) => has(t?.argv) || has(t?.foreground?.argv);

export const isSide = (t) => isFork(t) || str(t?.labels?.[SIDE_LABEL]) !== null;

const APPEND_PROMPT = "--append-system-prompt";
const CODEX_MARK = "patchbay_side=true";
const codexSide = (run, flags) => [...run, ...flags, "-c", CODEX_MARK];

export const newConvId = () =>
  "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const n = Math.floor(Math.random() * 16);
    return (c === "x" ? n : (n & 3) | 8).toString(16);
  });

export const SIDE_AGENTS = {
  claude: {
    presetConv: true,
    fork: (run, flags, parent, conv, prompt) =>
      [...run, ...flags, "--resume", parent, FORK_FLAG, "--session-id", conv, APPEND_PROMPT, prompt],
    resume: (run, flags, conv, prompt) => [...run, ...flags, "--resume", conv, APPEND_PROMPT, prompt],
    ours: (argv) => Array.isArray(argv) && argv.includes(APPEND_PROMPT),
  },
  codex: {
    presetConv: false,
    fork: (run, flags, parent) => [...codexSide(run, flags), "fork", parent],
    resume: (run, flags, conv) => [...codexSide(run, flags), "resume", conv],
    ours: (argv) => Array.isArray(argv) && argv.includes(CODEX_MARK),
  },
};

export const sideAgent = (key) => (typeof key === "string" && Object.hasOwn(SIDE_AGENTS, key) ? SIDE_AGENTS[key] : null);

const agentKeyOf = (t) => str(t?.program?.key) ?? "claude";

const SHELLS = new Set(["sh", "bash", "zsh", "fish", "dash", "ksh", "tcsh", "csh", "nu"]);
const base = (v) => String(v ?? "").replace(/^-/, "").split("/").pop();

const plainOfAgent = (t, argv) => base(argv[0]) === agentKeyOf(t) && sideAgent(agentKeyOf(t))?.ours(argv) === false;

const notOurs = (t, argv) => sideAgent(agentKeyOf(t))?.ours(argv) === false;

export const revived = (terms) =>
  (terms ?? []).filter((t) => {
    if (!top(t) || !str(t.labels?.[SIDE_LABEL])) return false;
    const argv = t.foreground?.argv;
    if (!Array.isArray(argv) || !argv.length) return false;
    return SHELLS.has(base(argv[0])) ? notOurs(t, argv) : plainOfAgent(t, argv);
  });

export const plainResume = (t) => {
  const argv = t?.foreground?.argv;
  return Array.isArray(argv) && argv.length > 0 && plainOfAgent(t, argv);
};

export const parentOf = (terms, address) =>
  str((terms ?? []).find((t) => t?.address === address)?.labels?.[SIDE_LABEL]);

export function sideAddress(stdout) {
  for (const line of String(stdout ?? "").split("\n").reverse()) {
    try { const a = str(JSON.parse(line)?.address); if (a) return a; } catch {}
  }
  return null;
}

export function panelOf(tree) {
  const panel = findNode(tree, "panel"), body = findNode(tree, "panel-body");
  if (!panel || !Array.isArray(body?.children)) return null;
  return { hidden: Boolean(panel.hidden), active: str(body.active) ?? body.children[0]?.id ?? null };
}

export const orphans = (terms, branches) => {
  const held = new Set(Object.values(branches ?? {}).map((b) => b?.addr));
  return (terms ?? []).filter((t) => top(t) && str(t.labels?.[SIDE_LABEL]) && !held.has(t.address));
};

const ENDED = new Set(["exited", "dead", "ended", "finished", "closed"]);
const live = (t) => Boolean(t) && !ENDED.has(t.state);

export function deadBranches(branches, terms, tabs) {
  if (!terms?.length) return [];
  const at = (a) => terms.find((t) => t?.address === a);
  const forkGone = (b) => Boolean(b.addr) && (!live(at(b.addr)) || at(b.addr).labels?.[SIDE_LABEL] !== b.parent);
  return Object.entries(branches ?? {}).filter(([, b]) => b).filter(([tab, b]) =>
    forkGone(b) || !live(at(b.parentAddr)) || (Boolean(tabs) && !tabs.has(tab))).map(([tab]) => tab);
}

export const SIDE_PROMPT = "This terminal is a side branch of the owner's conversation, opened to ask something aside; the main conversation does not see it. "
  + "It is shown as a small chat beside the main one: keep answers short. "
  + "When the owner asks to save an idea or a task, run `patchbay-idea \"<short title>\" \"<the gist, a few sentences>\"` and say it was saved. "
  + "Do not commit or change files unless asked.";

export const ACT_KEEP = 10000;

export function appendAct(queue, act, now) {
  const held = (Array.isArray(queue?.acts) ? queue.acts : []).filter((a) => Number.isFinite(a?.at));
  const at = held.reduce((most, a) => Math.max(most, a.at + 1), now);
  const fresh = held.filter((a) => now - a.at <= ACT_KEEP);
  return { acts: [...fresh, { ...act, at }] };
}
