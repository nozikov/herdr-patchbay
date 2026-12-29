import { nameOf, isWord, walk, argvWith } from "../flags.js";

const SET_AGAIN_BY_RESTART = new Set(["--model", "--effort", "--session-id", "--resume", "-r"]);
const REPLACED_BY_RESUME = new Set(["--continue", "-c", "--fork-session"]);
const KNOWN_BARE = new Set(["--dangerously-skip-permissions", "--allow-dangerously-skip-permissions", "--verbose", "--ide",
  "--chrome", "--no-chrome", "--strict-mcp-config", "--brief", "--safe-mode", "--restricted", "--bare", "--disable-slash-commands"]);
const KNOWN_WITH_VALUE = new Set(["--add-dir", "--mcp-config", "--append-system-prompt", "--system-prompt",
  "--allowedTools", "--allowed-tools", "--disallowedTools", "--disallowed-tools", "--agent", "--agents", "--plugin-dir",
  "--fallback-model", "--name", "-n", "--setting-sources", "--betas", "--tools", "--autocompact",
  "--permission-mode", "--settings"]);
const VARIADIC = new Set(["--add-dir", "--mcp-config", "--betas", "--tools", "--allowedTools", "--allowed-tools",
  "--disallowedTools", "--disallowed-tools"]);

function valued(rest, i, out) {
  if (rest[i + 1] === undefined) return i + 1;
  const a = String(rest[i]);
  out.push(a, rest[i + 1]);
  let j = i + 2;
  if (VARIADIC.has(a)) while (isWord(rest, j)) out.push(rest[j++]);
  return j;
}

function step(rest, i, out) {
  const a = String(rest[i]);
  if (REPLACED_BY_RESUME.has(a)) return i + 1;
  if (SET_AGAIN_BY_RESTART.has(a)) return isWord(rest, i + 1) ? i + 2 : i + 1;
  if (SET_AGAIN_BY_RESTART.has(nameOf(a))) return i + 1;
  if (KNOWN_WITH_VALUE.has(a)) return valued(rest, i, out);
  if (KNOWN_WITH_VALUE.has(nameOf(a)) || KNOWN_BARE.has(a)) out.push(a);
  return i + 1;
}

export const keptFlags = (rest) => walk(rest, step);

export const argvOf = (program, sessionId, pick, kept) => argvWith(program, sessionId, pick, kept, { effort: "--effort", resume: "--resume" });
