import { isShell, agentBox, agentQuiet, readsBox, LATE } from "./restart.js";

export const SETTLE = 4000;

const noWords = (text) => !String(text ?? "").trim();

export function decide({ text, files, status, ready }) {
  if (!ready || status == null || (noWords(text) && !files?.length)) return "none";
  if (status === "blocked") return "hold";
  if (status === "working") return "queue";
  return "now";
}

const waitsItsTurn = (m) => !m.failed && !m.stopped && !m.removed;

export function nextToSend(queue, { status, ready, sentAt, now }) {
  if (!queue?.length || !ready) return null;
  if (status == null || status === "working" || status === "blocked") return null;
  if (now - (sentAt ?? 0) < SETTLE) return null;
  if (queue.some((m) => m.sending)) return null;
  return queue.find(waitsItsTurn) ?? null;
}

export function sendBusy(queue, sentAt, now) {
  return Boolean(queue?.some(waitsItsTurn)) || now - (sentAt ?? 0) < SETTLE;
}

export function sendArgs(addr, text, onlyIdle = false) {
  return ["send", ...(onlyIdle ? ["--if", "idle"] : []), addr, "--", text];
}

export const HOLD_MAX = 60000;

export function plainRow(msg) {
  const { sending: _s, busy: _b, failed: _f, raw: _r, doubt: _d, boxed: _x, sent: _t, stepAt: _a, drafted: _w, ...plain } = msg;
  return plain;
}

const refusedRow = (plain, r) => ({ ...plain, failed: r.refused, ...(r.doubt ? { doubt: true } : {}), ...(r.boxed ? { boxed: true } : {}), ...(r.sent ? { sent: r.sent } : {}) });

function heldRow({ heldSince, ...plain }, r) {
  if (r.slate) return plain;
  if (r.drafted) return { ...plain, drafted: r.drafted };
  const now = r.at ?? 0, since = heldSince ?? now;
  return now - since >= HOLD_MAX ? { ...plain, failed: r.why || "?" } : { ...plain, heldSince: since };
}

export function onResult(queue, msg, r) {
  const rest = (queue ?? []).filter((m) => m.id !== msg.id), row = plainRow(msg);
  if (r?.held) return [heldRow(row, r), ...rest];
  const { heldSince: _h, ...plain } = row;
  if (r?.refused) return [refusedRow(plain, r), ...rest];
  if (r?.code === 0) return rest;
  const why = refusal(r);
  if (why.kind === "blocked") return [plain, ...rest];
  return [{ ...plain, failed: why.message || "?", raw: true }, ...rest];
}

function screenLets({ kind, screen, steer, marked, silent }) {
  if (!readsBox(kind)) return !silent || agentQuiet(kind, screen);
  if (marked) return agentBox(kind, screen) === "";
  return steer || agentBox(kind, screen) !== null;
}

export function gate({ live, fgArgv, kind, screen, steer = false, marked = false, silent = false }) {
  if (!live || !fgArgv?.length || isShell(fgArgv[0])) return "refuse";
  return screenLets({ kind, screen, steer, marked, silent }) ? "send" : "hold";
}

export const GONE = 10000;
export function goneCheck(goneAt, live, now) {
  if (live) return { goneAt: null, drop: false };
  const at = goneAt ?? now;
  return { goneAt: at, drop: now - at > GONE };
}

export const ENTER_GAP = 120;
export const enterOk = (last, now) => now - (last ?? 0) >= ENTER_GAP;

const FILE_SCHEME = "file://";

export function fileLines(value) {
  const paths = [], keep = [];
  for (const line of String(value).split("\n")) {
    const t = line.trim();
    let p = null;
    if (/^file:\/\/\S+$/.test(t)) { try { p = decodeURIComponent(t.slice(FILE_SCHEME.length)); } catch { p = null; } }
    if (p && p.startsWith("/")) paths.push(p); else keep.push(line);
  }
  return { paths, rest: keep.join("\n") };
}

export const clean = (text) => String(text ?? "").replace(/\n+$/, "");

export function compose(text, paths) {
  return [String(text ?? ""), ...(paths ?? [])].filter((s) => s !== "").join("\n\n");
}

export function takeRequest(req, seen, addr, now) {
  if (!req || typeof req.at !== "number" || req.at <= seen) return { seen, act: false };
  if (req.addr !== addr) return { seen, act: false };
  const act = !req.taken && !noWords(req.text) && now - req.at <= LATE;
  return { seen: req.at, act };
}

export function sessionOfPath(path) {
  const name = String(path ?? "").split("/").pop() ?? "";
  if (!name) return null;
  const uuid = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i.exec(name);
  if (uuid) return uuid[1];
  const folder = /\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(?:[^/]+\/)*transcript(?:_full)?\.jsonl$/i.exec(path);
  if (folder) return folder[1];
  return name.replace(/\.jsonl$/, "") || null;
}

function errorIn(text) {
  try { return JSON.parse(text).error ?? null; } catch { return null; }
}

const SAYS_BLOCKED = /"kind":\s*"blocked"/;

export function refusal(answer) {
  const said = (answer?.stderr || answer?.stdout || "").trim(), error = errorIn(said);
  if (error?.message) return { kind: error.kind ?? null, message: error.message };
  return { kind: SAYS_BLOCKED.test(said) ? "blocked" : null, message: said };
}
