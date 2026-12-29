import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset, H } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { parseConfig } from "../lib/config.js";
import { mergeSessions } from "../lib/session-merge.js";
import { glyphOf } from "../lib/glyph.js";
import { railModel } from "../lib/rail.js";
import { buildSidebar, buildStatus } from "../lib/tree.js";
import { tabsShare } from "../lib/tabs.js";
import { tr, UI, handlers, LANG } from "./sidebar-kit.mjs";

const { signal, tile } = await import("../ui/signal.js");
const { railView } = await import("../ui/rail.js");
const { sidebarView } = await import("../ui/sidebar.js");
const ICON = "mods/patchbay/icons/coordinator.svg";
const PIC = "data/patchbay/world-pictures/w-1-a.png";
const CFG = parseConfig(JSON.stringify({ worlds: [
  { id: "sh", name: "Ashdown", hue: 305, picture: "w-1-a.png", projects: [{ id: "p", name: "p", folder: "/w/p" }] },
  { id: "os", name: "Open", hue: 210, projects: [{ id: "q", name: "q", folder: "/w/q" }] }] }), "/Users/me");
const tk = tokens(true);
const has = (...call) => state.calls.some((x) => x.length === call.length && x.every((v, i) => v === call[i]));
const rings = () => state.calls.filter((x) => x[0] === "border_color").map((x) => x[1]);
const program = { key: "claude", icon: "icons/claude.svg", coordinator: true };
const coordinator = (world, pic) => ({ id: `c-${world}`, tab: `t-${world}`, name: "Lead", state: "waiting", lastAt: 1, worldId: world, projectId: null, coordinates: world,
  program: { ...program, ...(pic ? { pic } : {}) } });

test("a coordinator's program carries its world's picture; a world without one leaves the program as it was", () => {
  const env = { config: CFG, exists: () => true, now: 1 };
  const store = { records: { a: { coordinates: "sh" }, b: { coordinates: "os" }, c: { projectId: "p" } } };
  const live = Object.fromEntries(["a", "b", "c"].map((id) => [id, { status: "idle", program: { key: "claude" } }]));
  const by = Object.fromEntries(mergeSessions([], store, live, env).map((s) => [s.id, s.program]));
  assert.deepEqual(by, { a: { key: "claude", coordinator: true, pic: PIC }, b: { key: "claude", coordinator: true }, c: { key: "claude" } });
});

test("the picture is the coordinator's glyph wherever glyphs go; without a picture the coordinator icon stays", () => {
  assert.equal(glyphOf({ ...program, pic: PIC }), PIC);
  assert.equal(glyphOf(program), ICON);
  assert.equal(glyphOf({ key: "claude", icon: "icons/claude.svg", pic: PIC }), "icons/claude.svg");
  assert.equal(tabsShare([coordinator("sh", PIC)], CFG, tk.channel)["t-sh"].glyph, PIC);
});

for (const [what, draw] of [["light", signal], ["tile", tile]]) {
  test(`${what}: it hops on the pad while working, a red ring waits for the owner, a green one is not read yet, read or free has no ring`, () => {
    reset(); draw("working", tk, PIC, `${what}-w`);
    assert.ok(state.images.includes(PIC) && state.calls.some((x) => x[0] === "frames") && has("bg", tk.tint.pad));
    assert.deepEqual(rings(), []);
    reset(); draw("waiting", tk, PIC, `${what}-q`);
    assert.deepEqual(rings(), [tk.tint.ringWait]);
    assert.ok(state.calls.some((x) => x[0] === "loop"));
    reset(); draw("done", tk, PIC, `${what}-d`);
    assert.deepEqual(rings(), [tk.tint.ringDone]);
    assert.ok(!state.calls.some((x) => x[0] === "loop"));
    for (const rest of ["idle", "seen"]) {
      reset(); draw(rest, tk, PIC, `${what}-${rest}`);
      assert.ok(state.images.includes(PIC) && !state.calls.some((x) => x[0] === "frames" || x[0] === "loop"));
      assert.deepEqual(rings(), []);
    }
  });
}

test("Worlds keeps the coordinator icon on the head: the picture already stands before the world's name", () => {
  reset();
  sidebarView({ tab: "worlds", by: "state", waiting: 1, worlds: buildSidebar([coordinator("sh", PIC)], CFG, null, [], {}) }, UI, tk, LANG, handlers());
  assert.ok(state.svgs.includes(ICON));
  assert.deepEqual(state.images, [PIC]);
});

test("the rail does not repeat the picture in the corner of its coordinator's tile", () => {
  const draw = (s) => { reset(); railView(railModel(buildStatus([s], CFG, { t: tr })), tk, LANG, handlers()); return state.images; };
  assert.deepEqual(draw(coordinator("sh", PIC)), [PIC]);
  assert.deepEqual(draw({ ...coordinator("sh"), coordinates: undefined, projectId: "p", program: { key: "claude", icon: "icons/claude.svg" } }), [PIC]);
});

test("the pane header draws the picture from the sidebar row", async () => {
  const { default: Pane } = await import("../../patchbay-pane/main.js");
  H.props = { pane: "p" };
  H.panes = [{ pane: "p", terminal: "a", program: { key: "claude", name: "Claude", icon: "icons/claude.svg", agent: true }, status: "blocked" }];
  H.shared["patchbay.sessions"] = { rows: [{ id: "c", address: "a", agent: "claude", state: "waiting", program: { ...program, pic: PIC } }] };
  const pane = new Pane();
  pane.init(); reset(); pane.render({});
  assert.deepEqual(state.images, [PIC]);
  assert.ok(rings().includes(tk.color.wait), "nothing published yet: the ring falls back to the state colour");
});
