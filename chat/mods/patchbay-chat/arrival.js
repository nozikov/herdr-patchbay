import { agentBox, agentQuiet, readsBox } from "./restart.js";

const LOG_CLOCK_SLACK_MS = 1500;
const LONG_ENOUGH_TO_FIND_INSIDE = 24;
const LONG_ENOUGH_TO_KNOW_ON_SCREEN = 12;
const END_UNKNOWN_KINDS = new Set(["unavailable", "cancelled"]);
const KILLED_CODES = new Set([-15, -9, 137, 143]);
const NOT_THE_PERSONS = /"role":\s*"assistant"|"type":\s*"(?:assistant|tool_result|function_call_output|custom_tool_call_output|PLANNER_RESPONSE)"/;
const SHORTENED_IN_THE_BOX = /\[(?:Pasted text|Image) #\d+/;
const RUN_AS_COMMAND = /^\s*[/!]/;

export const squash = (text) => String(text ?? "").replace(/\s+/g, "");

export const cutShort = (error) => /took longer than .+ and was stopped/.test(String(error?.message ?? error ?? ""));

export function unsettled(r) {
  if (!r || r.code === 0) return false;
  if (r.code == null || KILLED_CODES.has(r.code)) return true;
  const kind = /"kind":\s*"(\w+)"/.exec(`${r.stdout ?? ""}\n${r.stderr ?? ""}`)?.[1];
  return END_UNKNOWN_KINDS.has(kind);
}

function sameWords(value, want) {
  const got = squash(value);
  if (got === want || got.includes(`<USER_REQUEST>${want}</USER_REQUEST>`)) return true;
  return want.length >= LONG_ENOUGH_TO_FIND_INSIDE && got.includes(want);
}

function saidIn(value, want) {
  if (typeof value === "string") return sameWords(value, want);
  return Boolean(value) && typeof value === "object" && Object.values(value).some((v) => saidIn(v, want));
}

function recordOf(line) {
  if (!line.startsWith("{") || NOT_THE_PERSONS.test(line)) return null;
  try { return JSON.parse(line); } catch { return null; }
}

export function traceIn(text, typed, since) {
  const want = squash(typed);
  if (!want) return false;
  return String(text ?? "").split("\n").some((line) => {
    const record = recordOf(line);
    const at = Date.parse(record?.timestamp ?? record?.created_at ?? "");
    return at >= since - LOG_CLOCK_SLACK_MS && saidIn(record, want);
  });
}

export function landed(conv, { typed, at }) {
  const want = squash(typed);
  return Boolean(want) && (conv?.items ?? []).some((x) => x.kind === "user" && x.at >= at - LOG_CLOCK_SLACK_MS && sameWords(x.text, want));
}

export function seenLines(screen, typed) {
  const first = squash(String(typed ?? "").split("\n").find((l) => l.trim())).slice(0, LONG_ENOUGH_TO_FIND_INSIDE);
  if (first.length < LONG_ENOUGH_TO_KNOW_ON_SCREEN) return 0;
  return String(screen ?? "").split("\n").filter((l) => squash(l).replace(/^[^\p{L}\p{N}/]+/u, "").startsWith(first.replace(/^[^\p{L}\p{N}/]+/u, ""))).length;
}

export const stateWord = (term) => (typeof term?.status === "string" ? term.status : term?.status?.state ?? null);

function boxVerdict(kind, typed, screen) {
  const box = agentBox(kind, screen), want = squash(typed), got = squash(box);
  if (!got) return null;
  if (got === want) return "stuck";
  const begun = want.startsWith(got) || got.startsWith(want.slice(0, LONG_ENOUGH_TO_FIND_INSIDE));
  return SHORTENED_IN_THE_BOX.test(box) || begun || (got.length >= LONG_ENOUGH_TO_KNOW_ON_SCREEN && want.includes(got)) ? "boxed" : null;
}

const free = (word) => word === "idle" || word === "done";
const stirred = (sent, term) => sent.statusMs == null || term.status_ms !== sent.statusMs || !free(stateWord(term));
const boxKnown = (kind, screen) => (readsBox(kind) ? agentBox(kind, screen) !== null : agentQuiet(kind, screen));

export function judge(kind, sent, { term, screen, trace }) {
  if (trace === "found") return "sent";
  if (!term || typeof screen !== "string") return "silent";
  const inBox = boxVerdict(kind, sent.typed, screen);
  if (inBox) return inBox;
  if (!boxKnown(kind, screen)) return "unsure";
  const shown = seenLines(screen, sent.typed) > (sent.seen ?? 0), took = stirred(sent, term);
  if (trace === "nolog" && took && shown) return "sent";
  return trace === "unread" || RUN_AS_COMMAND.test(sent.typed) || took || shown ? "unsure" : "absent";
}
