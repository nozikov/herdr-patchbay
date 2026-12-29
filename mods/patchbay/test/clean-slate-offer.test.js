import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { NEW_CONVERSATION, newConversationOf } from "../lib/models.js";
import { cleanSlateOffered } from "../lib/coordinator.js";
import { sessionRows } from "../lib/jump.js";

const { default: Patchbay } = await import("../main.js");

const CONFIG = parseConfig(JSON.stringify({
  version: 1,
  worlds: [{ id: "fw", name: "Eastley", hue: 250, projects: [{ id: "backend", name: "backend", folder: "/h/backend" }] }],
}), "/h");

beforeEach(() => resetHost({ home: "/h" }));

function sidebar(sessions) {
  return Object.assign(Object.create(Patchbay.prototype), {
    role: "sidebar", loaded: true, config: CONFIG, store: { version: 1, records: {} },
    live: [], knownKeys: new Set(), logs: new Map(), published: {}, dirty: false, saving: false,
    sessions: () => sessions,
  });
}

function menuItemsOf(session) {
  H.opened.length = 0;
  sidebar([session]).menu({ id: session.id, projectId: session.projectId });
  return H.opened[0].props.items;
}

const S = (id, over = {}) => ({
  id, agent: "claude", name: `n-${id}`, task: null, cwd: "/h/backend", branch: null, lastAt: 1,
  state: "idle", blocking: false, archived: false, question: null, shown: false, tab: `t-${id}`,
  worldId: "fw", projectId: "backend", ...over,
});

test("the clean slate is offered only to a coordinator whose agent can start a new conversation", () => {
  assert.deepEqual(NEW_CONVERSATION, { claude: "/clear", pi: "/new" });
  assert.equal(Object.isFrozen(NEW_CONVERSATION), true);
  assert.equal(newConversationOf("claude"), "/clear");
  assert.equal(newConversationOf("pi"), "/new");
  for (const agent of ["codex", "opencode", "unknown", "", null, undefined, "toString"]) {
    assert.equal(newConversationOf(agent), null, String(agent));
  }

  for (const agent of ["claude", "pi"]) {
    const coord = S(`c-${agent}`, { agent, projectId: null, coordinates: "fw" });
    assert.equal(cleanSlateOffered(coord), true, agent);
    const [row] = sessionRows([coord], [{ id: coord.id, address: "t1" }], CONFIG);
    assert.equal(row.cleanSlate, true, agent);
    const items = menuItemsOf(coord);
    assert.ok(items.includes("cleanSlate"), agent);
    assert.equal(items.includes("move"), false, agent);
  }

  const byProgram = S("c-prog", { agent: "claude", projectId: null, program: { key: "claude", coordinator: true } });
  assert.equal(cleanSlateOffered(byProgram), true);

  for (const agent of ["opencode", "unknown", null]) {
    const coord = S(`c-${agent}`, { agent, projectId: null, coordinates: "fw" });
    assert.equal(cleanSlateOffered(coord), false, String(agent));
    const [row] = sessionRows([coord], [{ id: coord.id, address: "t1" }], CONFIG);
    assert.equal(Object.hasOwn(row, "cleanSlate"), false, String(agent));
    assert.equal(menuItemsOf(coord).includes("cleanSlate"), false, String(agent));
  }

  const ordinary = S("plain", { agent: "claude" });
  assert.equal(cleanSlateOffered(ordinary), false);
  const [plainRow] = sessionRows([ordinary], [{ id: ordinary.id, address: "t1" }], CONFIG);
  assert.equal(Object.hasOwn(plainRow, "cleanSlate"), false);
  assert.equal(menuItemsOf(ordinary).includes("cleanSlate"), false);
  assert.ok(menuItemsOf(ordinary).includes("move"));

  const closed = S("c-closed", { agent: "claude", projectId: null, coordinates: "fw", closed: true });
  assert.equal(cleanSlateOffered(closed), false);
  assert.equal(cleanSlateOffered(null), false);
});

test("a Codex coordinator gets neither the item nor the hint", () => {
  const coord = S("c-codex", { agent: "codex", projectId: null, coordinates: "fw" });
  assert.equal(newConversationOf("codex"), null);
  assert.equal(cleanSlateOffered(coord), false);
  const [row] = sessionRows([coord], [{ id: coord.id, address: "t1" }], CONFIG);
  assert.equal(Object.hasOwn(row, "cleanSlate"), false);
  assert.equal(menuItemsOf(coord).includes("cleanSlate"), false);
});
