import "./stubs/hooks.mjs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { state, resetHost, tree, hoverStyle } from "./stubs/ui.mjs";

const NOW = 1_700_000_000_000;
const { default: Pane } = await import("../main.js");

const CLAUDE = { agent: true, key: "claude", name: "Claude", icon: "claude.svg", tint: true };
const CODEX = { agent: true, key: "codex", name: "Codex", icon: "codex.png" };
const SHELL = { shell: true, name: "zsh", icon: "zsh.svg", tint: true };
const P = (over) => ({ pane: "p1", terminal: "t1", cwd: "/home/me/code", title: "a title", status: "idle", ...over });
const ROWS = (over) => ({ "patchbay.sessions": { rows: [{ id: "r1", address: "t1", agent: "claude", state: "idle", ...over }] } });
const S = (pane, over = {}) => ({ panes: [pane, P({ pane: "p9", terminal: "t9" })], props: { pane: pane.pane }, ...over });
const SCENES = {
  "missing": { panes: [], props: { pane: "p1" } },
  "claude-working": S(P({ program: CLAUDE, app: "claude-code", status: "working" }), { shared: ROWS() }),
  "claude-blocked-tint": S(P({ program: CLAUDE, status: "blocked" }), { shared: { ...ROWS(), "patchbay.ui": { tint: { wait: "#ff000024" } } } }),
  "claude-done-bare": S(P({ program: CLAUDE, status: "done" }), { shared: ROWS({ bare: true }) }),
  "codex-row": S(P({ program: CODEX, app: "codex", status: "working" }), { shared: ROWS({ agent: "codex", state: "waiting" }) }),
  "codex-zoomed": S(P({ program: CODEX, app: "codex", zoomed: true, cwd: "/home/me" }), { hovered: true }),
  "shell-working": S(P({ program: SHELL, status: "working", cwd: "/elsewhere" })),
  "shell-blocked": S(P({ program: SHELL, status: "blocked", cwd: "/home/meow" })),
  "shell-done-hovered": S(P({ program: SHELL, status: "done", cwd: null, terminal: null }), { hovered: true }),
  "row-no-agent": S(P({ program: { name: "vim", icon: "vim.png" } }), { shared: ROWS() }),
  "title-only": S(P({ program: { name: "less" } })),
  "name-only": S(P({ title: "", program: { name: "less" } })),
  "nothing": S(P({ title: "", program: null, cwd: "" }), { shared: { "patchbay.ui": { text: { view: { shell: "Sh" } } } } }),
};

const sha = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
function builderCallsIn(t) {
  if (Array.isArray(t)) return t.reduce((n, x) => n + builderCallsIn(x), 0);
  if (!t || typeof t !== "object" || !t.c) return 0;
  return t.c.length + builderCallsIn(t.a) + builderCallsIn(t.c);
}
const EVENTS = [[{ x: 1 }], [true], [false]];

function calls(v) {
  const out = [];
  for (const [at, m, args, fn] of state.handlers) {
    if (m === "when") continue;
    if (m === "hover") { out.push([at, m, tree(fn(hoverStyle()), `${at}.style`)]); continue; }
    for (const [e] of EVENTS) {
      const before = JSON.stringify(state.shared);
      Object.assign(state, { runs: [] });
      const cx = { stopped: 0, notified: 0, stop_propagation() { cx.stopped++; }, notify() { cx.notified++; } };
      fn(e, cx);
      const after = JSON.stringify(state.shared);
      out.push([at, m, args, state.runs, after === before ? null : after, v.hovered, cx.stopped, cx.notified]);
      state.shared = JSON.parse(before);
    }
  }
  return out;
}

export function snapshot(partsUnhashed = false) {
  const real = Date.now;
  Date.now = () => NOW;
  try {
    const out = {};
    for (const [name, { hovered = false, ...scene }] of Object.entries(SCENES)) {
      resetHost(structuredClone(scene));
      const v = Object.assign(Object.create(Pane.prototype), { hovered });
      const drawn = tree(v.render());
      const handled = calls(v);
      out[name] = partsUnhashed ? { drawn, handled } : { calls: builderCallsIn(drawn), tree: sha(drawn), handlers: handled.length, handled: sha(handled) };
    }
    return out;
  } finally { Date.now = real; }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(`${JSON.stringify(snapshot(), null, 1)}\n`);
