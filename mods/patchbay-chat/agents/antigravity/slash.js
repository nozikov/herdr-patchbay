import { ownCommands } from "../own-commands.js";

const names = Object.freeze(["add-dir", "agents", "clear", "compact", "config", "context", "diff", "effort", "fork", "help",
  "hooks", "mcp", "model", "permissions", "plugin", "resume", "rewind", "theme", "usage"]);
const menusWithoutArgs = new Set(["agents", "config", "diff", "effort", "hooks", "mcp", "model", "permissions", "plugin", "resume",
  "rewind", "theme", "usage"]);

export const slash = Object.freeze({ names, menus: menusWithoutArgs,
  scan: ownCommands({ skills: ["$HOME/.gemini/config/skills", "$HOME/.agents/skills", "$cwd/.agents/skills"] }) });
