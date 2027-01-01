import { ASK } from "./access.js";
import { ownMemoryFolder } from "./agent-memory.js";
import { NOTES_ARCHIVE } from "./notebook.js";

export const PERMITS_FILE = ".claude/settings.json";

const COMMANDS = ["state", "start", "wake", "close", "ask", "report", "beside", "idea"];
const HC_ALLOWED = ["read", "get", "send"];
const GIT_READS = ["status", "log", "show"];
const GIT_DIFFS = ["diff", "diff --stat", "diff HEAD", "diff HEAD --stat", "diff --cached", "diff --cached --stat"];
const ARCHIVE_NOTES = `mv -n notes/* ${NOTES_ARCHIVE}/`;
const MOVES_ELSEWHERE = ["mv *..*", "mv * /*", "mv *~*", "mv *$*"];
const ASKED_ALWAYS = [...MOVES_ELSEWHERE, "hc send *--force*", "git *--output*", "git *--ext-diff*", "git *--no-index*", "*.claude*"];
const ASKED = ["patchbay-secret", "patchbay-unblock", "hc keys", "hc kill", "hc server", "git push", "git -C * push", "rm"];

const bash = (command) => `Bash(${command})`;
const withArguments = (command) => [bash(command), bash(`${command} *`)];
const under = (folder) => `/${folder}/**`;

const worldFolders = (world) => [...new Set((world.projects ?? []).flatMap((p) => [p.folder, ...(p.repos ?? []), ...(p.worktreeRoots ?? [])])
  .filter((folder) => typeof folder === "string" && folder.startsWith("/")))];

export function coordinatorPermits(world, folder, home) {
  const folders = worldFolders(world), memory = ownMemoryFolder("claude", home, folder);
  return `${JSON.stringify({ permissions: {
    allow: [
      ...COMMANDS.flatMap((name) => withArguments(`patchbay-${name}`)),
      ...HC_ALLOWED.flatMap((verb) => withArguments(`hc ${verb}`)),
      bash(ARCHIVE_NOTES),
      ...folders.flatMap((f) => GIT_READS.flatMap((verb) => withArguments(`git -C ${f} ${verb}`))),
      ...folders.flatMap((f) => GIT_DIFFS.map((form) => bash(`git -C ${f} ${form}`))),
      ...folders.map((f) => `Read(${under(f)})`),
      `Read(${under(folder)})`,
      `Read(${under(memory)})`,
      `Edit(${under(folder)})`,
    ],
    ask: [...ASKED.flatMap(withArguments), ...ASKED_ALWAYS.map(bash)],
    deny: [`Edit(${under(`${folder}/.claude`)})`],
    additionalDirectories: folders,
  } }, null, 2)}\n`;
}

export const permitsFor = (access, world, folder, home) => (access === ASK ? coordinatorPermits(world, folder, home) : null);
