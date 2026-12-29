import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, resetHost, tree } from "./stubs/ui.mjs";

const { default: Pane } = await import("../main.js");

const CLAUDE = { agent: true, key: "claude", name: "Claude", icon: "claude.svg", tint: true };
const SHELL = { shell: true, name: "zsh", icon: "zsh.svg", tint: true };
const ROWS = { "patchbay.sessions": { rows: [{ id: "r1", address: "t1", agent: "claude", state: "idle" }] } };

function draw(pane, hovered = false) {
  resetHost({ panes: [{ pane: "p1", terminal: "t1", cwd: "/home/me", title: "", ...pane }], props: { pane: "p1" }, shared: structuredClone(ROWS) });
  const v = Object.assign(Object.create(Pane.prototype), { hovered });
  return { v, drawn: tree(v.render()) };
}

const idOf = (t) => t?.c?.find(([m]) => m === "id")?.[1];
const childIds = (drawn) => drawn.c.filter(([m]) => m === "child").map(([, x]) => idOf(x));
const times = (drawn, word) => JSON.stringify(drawn).split(`"${word}"`).length - 1;

test("the hover buttons come before Terminal | Chat, so the switch never moves when the pointer comes", () => {
  const still = childIds(draw({ program: CLAUDE, app: "claude-code" }).drawn);
  const hovered = childIds(draw({ program: CLAUDE, app: "claude-code" }, true).drawn);
  assert.equal(still.at(-1), "pph-view-p1");
  assert.equal(hovered.at(-1), "pph-view-p1");
  assert.deepEqual(hovered.slice(-5, -1), ["ph-r-p1", "ph-d-p1", "ph-z-p1", "ph-x-p1"]);
});

test("an agent's glyph is its status light, so a working or done agent gets no second light at the right", () => {
  const ARC = "mods/patchbay/icons/arc.svg";
  assert.equal(times(draw({ program: CLAUDE, status: "working" }).drawn, ARC), 0, "the glyph has no arc");
  assert.equal(times(draw({ program: SHELL, status: "working", terminal: "t9" }).drawn, ARC), 1, "a shell's light at the right");
  assert.equal(times(draw({ program: CLAUDE, status: "done" }).drawn, "border_2"), 0);
  assert.equal(times(draw({ program: SHELL, status: "done", terminal: "t9" }).drawn, "border_2"), 1);
});

function find(t, id, path = "root") {
  if (Array.isArray(t)) {
    for (let k = 0; k < t.length; k++) { const hit = find(t[k], id, `${path}.${k}`); if (hit) return hit; }
    return null;
  }
  if (!t || typeof t !== "object" || !t.c) return null;
  if (idOf(t) === id) return { node: t, path };
  for (let i = 0; i < t.a.length; i++) { const hit = find(t.a[i], id, `${path}.a${i}`); if (hit) return hit; }
  for (let i = 0; i < t.c.length; i++) {
    const args = t.c[i].slice(1);
    for (let j = 0; j < args.length; j++) { const hit = find(args[j], id, `${path}.${i}.${j}`); if (hit) return hit; }
  }
  return null;
}

function handlerOf(drawn, id, method) {
  const { node, path } = find(drawn, id);
  const i = node.c.findIndex(([m]) => m === method);
  return state.handlers.find(([at, m]) => m === method && at.startsWith(`${path}.${i}.`))[3];
}

test("Chat focuses its pane, as the chat follows the focused agent, and asks for the chat view of that pane's session", () => {
  const { drawn } = draw({ program: CLAUDE, app: "claude-code" });
  handlerOf(drawn, "pph-view-chat-p1", "on_click")({}, { stop_propagation() {} });
  assert.deepEqual(state.runs, [["pane.focus", { pane: "p1" }]]);
  const act = state.shared["patchbay.view.act"];
  assert.deepEqual({ ...act, at: 0 }, { id: "r1", addr: "t1", view: "chat", at: 0 });
});
