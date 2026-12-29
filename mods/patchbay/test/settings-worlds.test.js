import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";
import { parseConfig } from "../lib/config.js";

const { worlds } = await import("../ui/settings-worlds.js");
const RAW = `{
  "worlds": [
    {
      "id": "sh",
      "name": "Ashdown",
      "hue": 305,
      "projects": [
        {
          "id": "patrons",
          "name": "patrons",
          "type": "code-work",
          "folder": "~/IdeaProjects/patrons",
          "repos": ["~/IdeaProjects/patrons-SVC"]
        }
      ]
    },
    {
      "id": "own",
      "name": "Own",
      "hue": 335,
      "projects": []
    }
  ]
}
`;
const HOME = "/Users/me";

function make(raw = RAW, { folders = ["~/IdeaProjects/patrons", "~/site", "/Users/me/picked"], picked = null, lang = "en" } = {}) {
  const writes = [];
  let tasks = [];
  const cx = { stop_propagation() {}, notify() {}, spawn(f) { const p = f(cx); tasks.push(p); return p; } };
  const ctx = {
    tk: tokens(true), t: (k, p) => t(lang, k, p), raw, config: parseConfig(raw, HOME), props: {}, state: {}, home: HOME, folders: {},
    save: (edit) => {
      try {
        const next = edit(ctx.raw);
        if (next !== ctx.raw) { writes.push(next); ctx.raw = next; ctx.config = parseConfig(next, HOME); }
        return Promise.resolve({ ok: true, changed: true, text: next });
      } catch (e) { return Promise.resolve({ ok: false, error: e.message }); }
    },
    isFolder: async (p) => folders.includes(p),
    pickFolder: async () => picked,
  };
  worlds.init(ctx);
  const settle = async () => { while (tasks.length) { const n = tasks; tasks = []; await Promise.all(n); } };
  const draw = () => { reset(); return worlds.render(ctx); };
  const click = async (id) => { draw(); assert.ok(state.clicks[id], `${id} takes a click`); state.clicks[id]({}, cx); await settle(); draw(); };
  const fire = async (input, ev) => { input.fire(ev, cx); await settle(); draw(); };
  return { ctx, writes, cx, settle, draw, click, fire, inputs: ctx.state.inputs };
}
const parsed = (text) => JSON.parse(text);
const en = (k) => t("en", k);

test("no worlds: the note and Add world; in both languages every text is a word, not a key", () => {
  for (const lang of ["en", "ru"]) {
    const m = make('{\n  "worlds": []\n}\n', { lang });
    const out = m.draw();
    assert.ok(Array.isArray(out));
    assert.equal(state.texts[0], t(lang, "settings.worlds.worlds"));
    assert.ok(state.texts.includes(t(lang, "settings.worlds.none")));
    assert.ok(state.ids.includes("pb-w-add"));
    const full = make(RAW, { lang });
    full.draw();
    assert.ok(!state.texts.some((x) => x.startsWith("settings.")), lang);
  }
});

test("Add world: an empty name is said under the field, nothing written; a name adds it, selected", async () => {
  const m = make();
  await m.click("pb-w-add");
  m.inputs.newWorld.set_value("  ");
  await m.fire(m.inputs.newWorld, "submit");
  assert.deepEqual(m.writes, []);
  assert.ok(state.texts.includes(en("settings.worlds.err.name")));
  m.inputs.newWorld.set_value("Open source");
  await m.click("pb-w-new-add");
  assert.equal(m.writes.length, 1);
  assert.deepEqual(parsed(m.writes[0]).worlds[2], { id: "open-source", name: "Open source", hue: 275, projects: [] });
  assert.equal(m.ctx.state.world, "open-source");
  assert.ok(!state.ids.includes("pb-w-new"), "the form is closed");
});

test("a world: rename (empty: error, nothing written), a color from all of HUES shown sorted by hue, collapsed", async () => {
  const m = make();
  m.draw();
  assert.equal(m.inputs.worldName.value(), "Ashdown");
  for (const h of [305, 275, 250, 210, 335]) assert.ok(state.ids.includes(`pb-w-hue-${h}`));
  assert.deepEqual(state.ids.filter((id) => /^pb-w-hue-\d+$/.test(id)), [5, 35, 65, 95, 125, 155, 185, 210, 250, 275, 305, 335].map((h) => `pb-w-hue-${h}`));
  m.inputs.worldName.set_value("");
  await m.fire(m.inputs.worldName, "blur");
  assert.deepEqual(m.writes, []);
  assert.ok(state.texts.includes(en("settings.worlds.err.name")));
  m.inputs.worldName.set_value("Avo");
  await m.fire(m.inputs.worldName, "submit");
  await m.click("pb-w-hue-250");
  await m.click("pb-w-collapsed");
  assert.deepEqual(m.writes.map((w) => { const x = parsed(w).worlds[0]; return [x.name, x.hue, x.collapsed]; }),
    [["Avo", 305, undefined], ["Avo", 250, undefined], ["Avo", 250, true]]);
  assert.equal(m.writes[0], RAW.replace('"Ashdown"', '"Avo"'), "only the name changed");
});

test("Delete world: off while it has projects; else an inline confirm, then gone", async () => {
  const m = make();
  m.draw();
  assert.equal(state.clicks["pb-w-delete"], undefined);
  await m.click("pb-w-own");
  await m.click("pb-w-delete");
  assert.deepEqual(m.writes, [], "asked first");
  assert.ok(state.texts.includes(t("en", "settings.worlds.deleteAsk", { name: "Own" })));
  await m.click("pb-w-delete-no");
  assert.ok(state.ids.includes("pb-w-delete"));
  await m.click("pb-w-delete");
  await m.click("pb-w-delete-yes");
  assert.deepEqual(parsed(m.writes[0]).worlds.map((w) => w.id), ["sh"]);
  assert.equal(m.ctx.state.world, "sh");
});

test("Add project: the id follows the name; empty name, taken id, no folder or a missing one: errors, nothing written", async () => {
  const m = make();
  await m.click("pb-p-add");
  m.inputs.newName.set_value("Reading hub");
  await m.fire(m.inputs.newName, "change");
  assert.equal(m.inputs.newId.value(), "reading-hub");
  m.inputs.newName.set_value("");
  m.inputs.newId.set_value("patrons");
  await m.click("pb-p-new-add");
  assert.deepEqual(m.writes, []);
  for (const k of ["settings.worlds.err.name", "settings.worlds.err.idTaken", "settings.worlds.err.folder"]) assert.ok(state.texts.includes(en(k)), k);
  m.ctx.state.newFolder = "~/gone";
  m.inputs.newName.set_value("Site");
  m.inputs.newId.set_value("site");
  await m.click("pb-p-new-add");
  assert.deepEqual(m.writes, []);
  assert.ok(state.texts.includes(en("settings.worlds.err.noFolder")));
  m.ctx.state.newFolder = "~/site";
  await m.click("pb-p-new-type-no-git");
  await m.click("pb-p-new-add");
  assert.deepEqual(parsed(m.writes[0]).worlds[0].projects[1], { id: "site", name: "Site", type: "no-git", folder: "~/site" });
  assert.equal(m.ctx.state.open, "site", "the new project is open");
});

test("Add project's Choose…: the picked folder under home is kept with ~", async () => {
  const m = make(RAW, { picked: "/Users/me/picked" });
  await m.click("pb-p-add");
  await m.click("pb-p-new-choose");
  assert.equal(m.ctx.state.newFolder, "~/picked");
  assert.deepEqual(m.writes, []);
});

test("a project: folder typed (missing: error, nothing written), chosen, type, paths, grouping", async () => {
  const m = make(RAW, { picked: "/Users/me/picked" });
  await m.click("pb-p-patrons");
  assert.equal(m.inputs.folder.value(), "~/IdeaProjects/patrons");
  assert.equal(m.inputs.projectName.value(), "patrons");
  m.inputs.folder.set_value("~/nope");
  await m.fire(m.inputs.folder, "submit");
  assert.deepEqual(m.writes, []);
  assert.ok(state.texts.includes(en("settings.worlds.err.noFolder")));
  await m.click("pb-p-choose");
  assert.equal(parsed(m.writes.at(-1)).worlds[0].projects[0].folder, "~/picked");
  assert.ok(!state.texts.includes(en("settings.worlds.err.noFolder")));
  await m.click("pb-p-type");
  await m.click("pb-p-type-no-git");
  await m.click("pb-p-worktreeRoots-add");
  await m.click("pb-p-repos-x-0");
  await m.click("pb-p-grouping-never");
  let p = parsed(m.writes.at(-1)).worlds[0].projects[0];
  assert.deepEqual([p.type, p.worktreeRoots, p.repos, p.grouping], ["no-git", ["~/picked"], [], "never"]);
  await m.click("pb-p-grouping-default");
  p = parsed(m.writes.at(-1)).worlds[0].projects[0];
  assert.equal("grouping" in p, false, "Default: the sidebar's");
  m.inputs.projectName.set_value(" ");
  const n = m.writes.length;
  await m.fire(m.inputs.projectName, "blur");
  assert.equal(m.writes.length, n);
  assert.ok(state.texts.includes(en("settings.worlds.err.name")));
});

test("a project whose folder is not there is marked in its header", () => {
  const m = make();
  m.ctx.folders["~/IdeaProjects/patrons"] = false;
  m.draw();
  assert.ok(state.texts.includes(en("settings.worlds.err.noFolder")));
});

test("Remove project: asked inline first, then only that project goes; Cancel keeps it", async () => {
  const m = make();
  await m.click("pb-p-patrons");
  await m.click("pb-p-remove");
  assert.deepEqual(m.writes, []);
  assert.ok(state.texts.includes(t("en", "settings.worlds.removeAsk", { name: "patrons" })));
  await m.click("pb-p-remove-no");
  assert.ok(state.ids.includes("pb-p-remove"));
  await m.click("pb-p-remove");
  await m.click("pb-p-remove-yes");
  assert.deepEqual(parsed(m.writes[0]).worlds[0].projects, []);
  assert.equal(m.ctx.state.open, null);
});

test("a typed id is stored lowercase; one taken in another case is refused", async () => {
  const m = make();
  await m.click("pb-p-add");
  m.inputs.newName.set_value("Site");
  m.inputs.newId.set_value("PatRons");
  m.ctx.state.newFolder = "~/site";
  await m.click("pb-p-new-add");
  assert.deepEqual(m.writes, []);
  assert.ok(state.texts.includes(en("settings.worlds.err.idTaken")));
  m.inputs.newId.set_value("Site-A");
  await m.click("pb-p-new-add");
  assert.equal(parsed(m.writes[0]).worlds[0].projects[1].id, "site-a");
});

test("the file changed elsewhere (the project is gone): said under the field in words, nothing written", async () => {
  const m = make();
  await m.click("pb-p-patrons");
  const writtenByAnotherWriterAfterTheDrawing = RAW.replace('"id": "patrons"', '"id": "other"');
  m.ctx.raw = writtenByAnotherWriterAfterTheDrawing;
  const before = m.ctx.raw;
  m.inputs.projectName.set_value("New");
  m.inputs.projectName.fire("submit", m.cx);
  await m.settle();
  assert.equal(m.ctx.state.err.projectName, "settings.worlds.err.stale");
  assert.equal(m.ctx.raw, before);
});

test("Add project: the id follows the name only until it is typed over", async () => {
  const m = make();
  await m.click("pb-p-add");
  m.inputs.newName.set_value("Reading hub");
  await m.fire(m.inputs.newName, "change");
  assert.equal(m.inputs.newId.value(), "reading-hub");
  m.inputs.newId.set_value("mine");
  m.inputs.newName.set_value("Other name");
  await m.fire(m.inputs.newName, "change");
  assert.equal(m.inputs.newId.value(), "mine");
});

test("a world's and a project's fields are saved on Enter or on leaving them; a new world only on Enter or Add, never on leaving its field", async () => {
  const m = make();
  await m.click("pb-w-add");
  m.inputs.newWorld.set_value("Open source");
  await m.fire(m.inputs.newWorld, "blur");
  assert.deepEqual(m.writes, []);
  await m.fire(m.inputs.newWorld, "submit");
  assert.equal(parsed(m.writes[0]).worlds.length, 3);
  await m.click("pb-w-sh");
  m.inputs.worldName.set_value("Avo");
  await m.fire(m.inputs.worldName, "blur");
  assert.equal(parsed(m.writes.at(-1)).worlds[0].name, "Avo");
});

test("a field shows the chosen world's value; another writer's change shows up unless the field is typed in or holds an error", async () => {
  const m = make();
  m.draw();
  assert.equal(m.inputs.worldName.value(), "Ashdown");
  m.ctx.raw = RAW.replace('"Ashdown"', '"Elsewhere"');
  m.draw();
  assert.equal(m.inputs.worldName.value(), "Elsewhere");
  m.inputs.worldName.fire("focus", m.cx);
  m.inputs.worldName.set_value("Typing");
  m.ctx.raw = RAW;
  m.draw();
  assert.equal(m.inputs.worldName.value(), "Typing");
  m.inputs.worldName.set_value("");
  await m.fire(m.inputs.worldName, "blur");
  m.draw();
  assert.equal(m.inputs.worldName.value(), "", "an error keeps what was typed");
  await m.click("pb-w-own");
  assert.equal(m.inputs.worldName.value(), "Own", "another world: its own value, the error gone");
});

test("the fields' handlers, bound once in init, act on the latest drawing's world (st.act is set at each drawing)", async () => {
  const m = make();
  m.draw();
  m.ctx.state.world = "own";
  m.draw();
  m.inputs.worldName.set_value("Own two");
  await m.fire(m.inputs.worldName, "submit");
  assert.deepEqual(parsed(m.writes[0]).worlds.map((w) => w.name), ["Ashdown", "Own two"]);
});
