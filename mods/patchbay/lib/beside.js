export function launchArgv(shell, run) {
  return [shell, "-lic", "\"$@\"; exec \"$0\" -li", shell, ...run];
}

export function besideArgs(argv, parent, cwd) {
  return ["run", "--json", "--bg", "--parent", parent, "--outlive-parent", "--no-notify", ...(cwd ? ["--cwd", cwd] : []), "--", ...argv];
}

export function besideSteps(parent, terminal, tab) {
  return [...(typeof tab === "string" && tab ? [["tab.select", { id: tab }]] : []),
    ["pane.focus", { terminal: parent }], ["terminal.keep", { terminal, place: "right" }]];
}

export const KEEP_RETRY_MS = 250;
export const KEEP_RETRY_LIMIT_MS = 3000;
