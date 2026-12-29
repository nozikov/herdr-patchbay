import { ownCommands } from "../own-commands.js";

const names = Object.freeze(["add-dir", "agents", "clear", "compact", "config", "context", "cost", "doctor", "effort",
  "export", "fast", "help", "hooks", "init", "login", "logout", "mcp", "memory", "model", "permissions", "plugin",
  "resume", "review", "rewind", "status", "theme", "usage"]);
const menusWithoutArgs = new Set(["agents", "config", "doctor", "effort", "export", "hooks", "login", "mcp", "memory", "model",
  "permissions", "plugin", "resume", "rewind", "status", "theme", "usage"]);

const scan = ownCommands({ commands: ["$HOME/.claude/commands", "$cwd/.claude/commands"], skills: ["$HOME/.claude/skills", "$cwd/.claude/skills"] });

export const slash = Object.freeze({ names, menus: menusWithoutArgs, scan });
