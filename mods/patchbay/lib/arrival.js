const LOG_CLOCK_SLACK_MS = 1500;
const LONG_ENOUGH_TO_FIND_INSIDE = 24;
const END_UNKNOWN_KINDS = new Set(["unavailable", "cancelled"]);
const KILLED_CODES = new Set([-15, -9, 137, 143]);
const NOT_THE_PERSONS = /"role":\s*"assistant"|"type":\s*"(?:assistant|tool_result|function_call_output|custom_tool_call_output|PLANNER_RESPONSE)"/;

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
