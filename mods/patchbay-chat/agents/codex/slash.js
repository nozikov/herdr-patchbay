const names = Object.freeze(["model", "approvals", "review", "new", "init", "compact", "diff", "mention", "status", "mcp",
  "resume", "fork", "logout", "quit"]);
const menus = new Set(["model", "approvals", "review", "mention", "resume", "fork", "status", "diff"]);

export const slash = Object.freeze({ names, menus, scan: null });
