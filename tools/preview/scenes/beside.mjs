import { both, text, buildSidebar, sidebarHost } from "./kit.mjs";
import { CFG, S } from "./fixtures.mjs";

const TX = text("beside");
const prog = (key, name) => ({ key, name, icon: `icons/${key}.svg` });
const BESIDE = [
  { id: "t74", kind: "terminal", name: TX.review, state: "working", what: "Codex", beside: true, program: prog("codex", "Codex") },
  { id: "t75", kind: "terminal", name: "OpenCode", state: "idle", what: "OpenCode", beside: true, program: prog("opencode", "OpenCode") }];
const SESSION_WITH_AGENTS_BESIDE = 1;
const base = TX.sessions.map(([name, state, min, over], i) =>
  S(["os", "herdr-patchbay", name, state, min, i === SESSION_WITH_AGENTS_BESIDE ? { ...over, children: BESIDE } : over]));
const id = base[SESSION_WITH_AGENTS_BESIDE].id;
const draw = (tk, list, ui = {}) => sidebarHost(tk,
  { tab: "worlds", waiting: 0, pinned: [], worlds: buildSidebar(list, CFG, "herdr-patchbay", [], { collapsedWorlds: ["sh", "fw"] }) }, ui);
const size = { width: 288, height: 330, bg: (tk) => tk.color.side };
for (const density of ["normal", "compact"]) {
  const sfx = density === "compact" ? "_compact" : "";
  both(`sidebar-worlds_beside${sfx}`, { ...size, density }, (tk) => ({
    note: TX.notes.open,
    build: () => draw(tk, base, { openChildren: [id] }) }));
  both(`sidebar-worlds_beside-folded${sfx}`, { ...size, density }, (tk) => ({
    note: TX.notes.folded,
    build: () => draw(tk, base) }));
}
