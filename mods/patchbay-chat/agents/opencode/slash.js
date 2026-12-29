const names = Object.freeze(["new", "sessions", "models", "agents", "compact", "share", "unshare", "undo", "redo",
  "init", "help", "exit", "themes", "editor", "details", "export", "btw", "highlights", "mcps", "skills", "settings",
  "fork", "worktree", "terminal", "shell", "search", "view", "update", "docs", "command", "home"]);
const menusWithoutArgs = new Set(["models", "sessions", "agents", "themes", "settings", "mcps", "skills"]);

export const slash = Object.freeze({ names, menus: menusWithoutArgs, scan: null });