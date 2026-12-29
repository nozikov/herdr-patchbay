import { parseDaemon, baseActions } from "../daemon-parse.js";

export const file = "agents/opencode/daemon.py";

export const SWITCHES = Object.freeze({ turns: true, approvals: true });

const SES = /^ses_[A-Za-z0-9]+$/;
const HEX64 = /^[0-9a-f]{64}$/;
export const CHOICES = Object.freeze(["accept", "cancel"]);
const WORDS_MAX = 100 * 1024;
const SHOWN_MAX = 2000, REASON_MAX = 300;

export const threadOf = (path) => {
  const sid = (String(path ?? "").split("/").pop() ?? "").replace(/\.jsonl$/, "");
  return SES.test(sid) ? sid : null;
};

const ACTIONS = Object.freeze({
  ...baseActions(WORDS_MAX),
  model: (p) => typeof p.model === "string" && /^[^/\s]+\/\S+$/.test(p.model) && p.model.length <= SHOWN_MAX
    && (p.effort == null || /^[A-Za-z0-9_-]{1,64}$/.test(p.effort))
    ? ["model", p.thread, p.model, ...(p.effort == null ? [] : [p.effort])] : null,
  answer: (p) => {
    const item = String(p.item ?? "");
    return CHOICES.includes(p.choice) && HEX64.test(String(p.hash ?? "")) && item && item.length <= 64
      ? ["answer", p.thread, item, p.choice, p.hash] : null;
  },
});

export const args = (action, p) => (Object.hasOwn(ACTIONS, action) && SES.test(String(p?.thread ?? "")) ? ACTIONS[action](p) : null);

const text = (s, max) => typeof s === "string" && s.length > 0 && s.length <= max;

function request(p) {
  if (!p || !text(p.id, 64) || !text(p.item, 64) || !SES.test(String(p.thread)) || p.kind !== "command") return null;
  if (!text(p.command, SHOWN_MAX) || !text(p.cwd, SHOWN_MAX) || typeof p.reason !== "string" || p.reason.length > REASON_MAX) return null;
  if (!HEX64.test(String(p.hash)) || !Array.isArray(p.choices) || !p.choices.length
    || new Set(p.choices).size !== p.choices.length || !p.choices.every((c) => CHOICES.includes(c))) return null;
  return { id: p.id, item: p.item, thread: p.thread, kind: p.kind, command: p.command, cwd: p.cwd, reason: p.reason, hash: p.hash, choices: [...p.choices] };
}

export const parse = (stdout, code) => parseDaemon(stdout, code, request);
