const COMMAND_CODE_POINTS = 80;
const PATTERN_CODE_POINTS = 60;
const HOST_FALLBACK_CODE_POINTS = 40;

export function oneLine(text, n) {
  const cps = [...String(text ?? "").replace(/\s+/g, " ").trim()];
  return cps.length > n ? `${cps.slice(0, n - 1).join("")}…` : cps.join("");
}

export const cmdLine = (c) => oneLine(c, COMMAND_CODE_POINTS);
export const patternLine = (p) => oneLine(p, PATTERN_CODE_POINTS);

export const baseName = (p) => String(p ?? "").split("/").filter(Boolean).pop() ?? "";

export function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return oneLine(url, HOST_FALLBACK_CODE_POINTS); }
}

export const act = (key, params) => (params ? { key, params } : { key });

const MCP_PREFIX = "mcp__";
const MCP_SEPARATOR = "__";

export function toolAct(name) {
  const mcpToolName = name.startsWith(MCP_PREFIX) ? name.slice(name.lastIndexOf(MCP_SEPARATOR) + MCP_SEPARATOR.length) : "";
  return act("tool", { name: mcpToolName || name });
}

export const onFile = (key, path) => (baseName(path) ? act(key, { name: baseName(path) }) : act("working"));

export function currentActivity(open, lastKind, settle) {
  let newestOpenCall = null;
  for (const x of open.values()) newestOpenCall = x;
  return settle(newestOpenCall ?? (lastKind === "user" || lastKind === "thinking" ? act("thinking") : null));
}

export function steady() {
  let prev = null;
  return (next) => {
    if (JSON.stringify(next) !== JSON.stringify(prev)) prev = next;
    return prev;
  };
}
