const names = Object.freeze(["model", "resume", "new", "compact", "name", "thinking", "session", "tree", "fork",
  "clone", "export", "share", "login", "logout", "help", "quit", "bug", "settings", "reload"]);
const menusWithoutArgs = new Set(["model", "resume", "login", "thinking"]);

export const slash = Object.freeze({ names, menus: menusWithoutArgs, scan: null });
