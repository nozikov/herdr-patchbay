import { historyAgentOf } from "./history-agents.js";
import { knownId } from "./session-id.js";
import { SLEEP_AFTER_MS } from "./sleep-after.js";
import { num } from "./record-base.js";
import { tabOfTerm } from "./term-place.js";
import { box as claudeBox } from "./claude-box.js";
import { box as antigravityBox } from "./antigravity-box.js";
import { codexBox, opencodeBox } from "./agent-box.js";

export const SLEEP_AT_ONCE = 3;

const RESTING = new Set(["idle", "seen"]);
const BUSY = new Set(["working", "waiting"]);
const SHELLS = new Set(["sh", "bash", "zsh", "fish"]);
const CLAUDE_COMMAND = "/shell-snapshots/";

export const isLocal = (address) => typeof address === "string" && address !== "" && !address.includes("/");

export const canSleep = (s) => Boolean(s && !s.asleep && s.coordinates == null && s.program?.coordinator !== true && !BUSY.has(s.state)
  && isLocal(s.address) && knownId(s.id) && historyAgentOf(s.agent));

export const sleepItem = (s) => {
  if (s?.asleep) return "wake";
  return canSleep(s) ? "sleep" : null;
};

export const lastTouched = (s, record) => Math.max(...[s.lastAt, s.turnAt, s.shownAt, record?.shownAt, record?.seenAt, record?.finishedAt, record?.firstSeenAt].map(num));

export function dueToSleep(sessions, store, { after, read, now }) {
  const quietMs = SLEEP_AFTER_MS[after];
  if (!quietMs) return [];
  const parents = new Set(sessions.map((s) => s.startedFrom).filter(Boolean));
  const due = (s) => canSleep(s) && RESTING.has(s.state) && !s.commands && !s.shown && num(s.pinnedAt) === 0 && !parents.has(s.id) && read(s.id)
    && now - lastTouched(s, store?.records?.[s.id]) >= quietMs;
  return sessions.filter(due).sort((a, b) => a.lastAt - b.lastAt);
}

export function hasCompany(terms, address) {
  const own = (terms ?? []).find((t) => t?.address === address);
  const tab = tabOfTerm(own);
  return (terms ?? []).some((t) => t && t.address !== address && (!t.state || t.state === "live")
    && (t.parent === address || (tab != null && tabOfTerm(t) === tab)));
}

const PROCESS_LINE = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/;

export function processes(text) {
  return String(text ?? "").split("\n").map((l) => PROCESS_LINE.exec(l)).filter(Boolean)
    .map(([, pid, parent, args]) => ({ pid: Number(pid), parent: Number(parent), args }));
}

export function descendants(all, root) {
  const out = [];
  const queue = [root];
  const seen = new Set(queue);
  while (queue.length) {
    const parent = queue.shift();
    for (const p of all) {
      if (p.parent !== parent || seen.has(p.pid)) continue;
      seen.add(p.pid);
      out.push(p);
      queue.push(p.pid);
    }
  }
  return out;
}

const isShell = (args) => SHELLS.has(args.split(/\s/)[0].split("/").pop().replace(/^-/, ""));
const COMMAND_OF = new Map([
  ["claude", (p) => p.args.includes(CLAUDE_COMMAND)],
  ["antigravity", () => true],
]);
const runsCommand = (agent) => COMMAND_OF.get(agent) ?? ((p) => isShell(p.args));

export function commandRuns(psText, pid, agent) {
  const all = processes(psText);
  if (!all.some((p) => p.pid === pid)) return null;
  return descendants(all, pid).some(runsCommand(agent));
}

const BOX_READERS = { claude: claudeBox, codex: codexBox, opencode: opencodeBox, antigravity: antigravityBox };

export const readsBox = (agent) => Object.hasOwn(BOX_READERS, agent ?? "");

export function boxWords(agent, screen) {
  const read = BOX_READERS[agent];
  return read && typeof screen === "string" ? read(screen) : null;
}

export function boxOf(agent, screen) {
  const text = boxWords(agent, screen);
  if (text === null) return "unreadable";
  return text === "" ? "empty" : "typed";
}

const logFolderName = (path) => String(path).split("/").at(-2);
const claudeFolderName = (cwd) => cwd.replace(/[^A-Za-z0-9]/g, "-");

const withParents = (folder) => folder.split("/").slice(1).map((_, i, parts) => `/${parts.slice(0, parts.length - i).join("/")}`);

export function resumeFolder(agent, logPath, folders) {
  const known = folders.filter((f) => typeof f === "string" && f.startsWith("/"));
  if (agent !== "claude") return known[0] ?? null;
  return known.flatMap(withParents).find((f) => claudeFolderName(f) === logFolderName(logPath)) ?? null;
}

const SURE_ONLY = new Set(["antigravity"]);
export const mustBeSure = (agent) => SURE_ONLY.has(agent);

export function refusal({ draft, box, commands, company, cwd, moved = false, sureOnly = false }, asked) {
  if (!cwd) return "folder";
  if (draft || box === "typed") return "typed";
  if (company) return "company";
  if (commands !== false) return "commands";
  if (moved) return "moved";
  return box === "unreadable" && (!asked || sureOnly) ? "unreadable" : null;
}

export const onlyBoxRefuses = (facts, asked) => facts.box === "typed" && refusal({ ...facts, box: "empty" }, asked) === null;
