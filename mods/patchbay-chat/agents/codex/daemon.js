import { parseDaemon, baseActions } from "../daemon-parse.js";

export const file = "agents/codex/daemon.py";

export const SWITCHES = Object.freeze({ turns: true, approvals: true });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ROLLOUT = /(?:^|\/)rollout-[^/]+-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;
const HEX64 = /^[0-9a-f]{64}$/;
export const CHOICES = Object.freeze(["accept", "cancel"]);
export const WORDS_MAX = 100 * 1024;
const SHOWN_MAX = 2000, REASON_MAX = 300;

export const threadOf = (path) => ROLLOUT.exec(String(path ?? ""))?.[1] ?? null;

const ACTIONS = Object.freeze({
  ...baseActions(WORDS_MAX),
  answer: (p) => {
    const item = String(p.item ?? "");
    if (!CHOICES.includes(p.choice) || !HEX64.test(String(p.hash ?? "")) || !item || item.length > 200) return null;
    return ["answer", p.thread, JSON.stringify(p.request), item, p.choice, p.hash];
  },
});
export const args = (action, p) => (Object.hasOwn(ACTIONS, action) && UUID.test(String(p?.thread ?? "")) ? ACTIONS[action](p) : null);

const text = (s, max) => typeof s === "string" && s.length > 0 && s.length <= max;
const requestId = (id) => (Number.isInteger(id) && id >= 0) || text(id, 64);

const isCommandRequest = (p) => Boolean(p) && typeof p === "object" && p.kind === "command" && requestId(p.id) && text(p.item, 200) && UUID.test(String(p.thread));
const fitsTheForm = (p) => text(p.command, SHOWN_MAX) && text(p.cwd, SHOWN_MAX) && typeof p.reason === "string" && p.reason.length <= REASON_MAX
  && HEX64.test(String(p.hash));
const offered = (c) => Array.isArray(c) && c.length > 0 && new Set(c).size === c.length && c.every((x) => CHOICES.includes(x));
function request(p) {
  if (!isCommandRequest(p) || !fitsTheForm(p) || !offered(p.choices)) return null;
  const { id, item, thread, kind, command, cwd, reason, hash, choices } = p;
  return { id, item, thread, kind, command, cwd, reason, hash, choices: [...choices] };
}

export const parse = (stdout, code) => parseDaemon(stdout, code, request);
