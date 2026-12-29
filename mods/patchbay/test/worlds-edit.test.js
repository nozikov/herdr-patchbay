import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  slugId, uniqueId, rawWorlds, newWorldId, checkName, checkProjectId, checkFolder, checkNewProject,
  addWorld, setWorld, deleteWorld, tildePath, expandPath,
} from "../lib/worlds.js";
import { addProject, setProject, addProjectPath, removeProjectPath, removeProject } from "../lib/worlds-projects.js";
import { parseConfig } from "../lib/config.js";

const RAW = `{
  "version": 1,
  "mine": "kept",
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
          "folder": "~/IdeaProjects/Ashdown/patrons-OPC",
          "repos": ["~/IdeaProjects/Ashdown/patrons-SVC"]
        }
      ]
    },
    "junk",
    {
      "id": "own",
      "name": "Own",
      "hue": 335,
      "projects": []
    }
  ]
}
`;

test("ids: Unicode letters and digits kept, lowercased, the rest one dash; unique with -2, -3", () => {
  assert.equal(slugId("  Open Source! "), "open-source");
  assert.equal(slugId("Мой проект 2"), "мой-проект-2");
  assert.equal(slugId("—"), "");
  assert.equal(uniqueId("own", ["own", "own-2"]), "own-3");
  assert.equal(uniqueId("", []), "world");
  assert.equal(uniqueId("", ["project"], "project"), "project-2");
  assert.equal(newWorldId(RAW, "Own"), "own-2");
});

test("rawWorlds: the file's own values (~ paths, no defaults), objects only, with their indices in the file", () => {
  assert.deepEqual(rawWorlds(RAW)[0], { i: 0, id: "sh", name: "Ashdown", hue: 305, collapsed: false, count: 1, projects: [
    { j: 0, id: "patrons", name: "patrons", type: "code-work", folder: "~/IdeaProjects/Ashdown/patrons-OPC",
      repos: ["~/IdeaProjects/Ashdown/patrons-SVC"], worktreeRoots: [], baseBranch: "", grouping: null }] });
  assert.deepEqual(rawWorlds('{"worlds": [{"projects": ["x", {}]}]}'), [{ i: 0, id: "", name: "", hue: null, collapsed: false, count: 2, projects: [
    { j: 1, id: "", name: "", type: "code-product", folder: "", repos: [], worktreeRoots: [], baseBranch: "", grouping: null }] }]);
  const ws = rawWorlds(RAW);
  assert.deepEqual(ws.map((w) => [w.i, w.id]), [[0, "sh"], [2, "own"]]);
  assert.equal(ws[0].projects[0].folder, "~/IdeaProjects/Ashdown/patrons-OPC");
  assert.equal(ws[0].projects[0].baseBranch, "", "none set");
  assert.equal(rawWorlds(setProject(RAW, "sh", "patrons", "baseBranch", "develop"))[0].projects[0].baseBranch, "develop");
  assert.deepEqual(rawWorlds("{}"), []);
  assert.deepEqual(rawWorlds("not json"), []);
});

test("checks: empty name, bad or duplicate project id (in any world), missing folder", () => {
  assert.equal(checkName("  "), "settings.worlds.err.name");
  assert.equal(checkName("x"), null);
  assert.equal(checkProjectId("patrons", RAW), "settings.worlds.err.idTaken");
  assert.equal(checkProjectId("", RAW), "settings.worlds.err.id");
  assert.equal(checkProjectId("a b", RAW), "settings.worlds.err.id");
  assert.equal(checkProjectId("new-one", RAW), null);
  assert.equal(checkFolder("", true), "settings.worlds.err.folder");
  assert.equal(checkFolder("~/x", false), "settings.worlds.err.noFolder");
  assert.equal(checkFolder("~/x", true), null);
  assert.deepEqual(checkNewProject({ name: "", id: "patrons", folder: "~/x" }, RAW, false),
    { name: "settings.worlds.err.name", id: "settings.worlds.err.idTaken", folder: "settings.worlds.err.noFolder" });
  assert.deepEqual(checkNewProject({ name: "P", id: "p", folder: "~/x" }, RAW, true), {});
});

test("add a world: appended in the file's indent, the first hue in HUES order no world has, nothing else changes", () => {
  const out = addWorld(RAW, { id: "os", name: "Open source" });
  assert.ok(out.startsWith(RAW.slice(0, RAW.lastIndexOf("    }\n  ]"))), "the text before is the same");
  assert.ok(out.includes(`,\n    {\n      "id": "os",\n      "name": "Open source",\n      "hue": 275,\n      "projects": []\n    }\n  ]\n}\n`));
  assert.equal(JSON.parse(out).mine, "kept");
  assert.throws(() => addWorld(RAW, { id: "own", name: "Own" }), /idTaken/);
  assert.throws(() => addWorld(RAW, { id: "x", name: " " }), /err.name/);
  assert.deepEqual(JSON.parse(addWorld("{}\n", { id: "a", name: "A" })).worlds, [{ id: "a", name: "A", hue: 305, projects: [] }]);
});

test("a world's name (its id never changes: sessions.json and the sidebar keep it), hue (one of HUES), collapsed (off removes the key); found by id past junk", () => {
  let out = setWorld(RAW, "own", "name", "Mine");
  assert.equal(JSON.parse(out).worlds[2].name, "Mine");
  assert.equal(out.replace('"Mine"', '"Own"'), RAW, "only that value changed");
  assert.throws(() => setWorld(RAW, "own", "name", ""), /err.name/);
  assert.equal(JSON.parse(setWorld(RAW, "own", "hue", 210)).worlds[2].hue, 210);
  assert.throws(() => setWorld(RAW, "own", "hue", 0), /hue/);
  out = setWorld(RAW, "own", "collapsed", true);
  assert.equal(JSON.parse(out).worlds[2].collapsed, true);
  assert.equal(setWorld(out, "own", "collapsed", false), RAW);
  assert.throws(() => setWorld(RAW, "gone", "name", "x"), /gone/);
});

test("delete a world only when it has no projects, checked on the file as it is now", () => {
  const out = deleteWorld(RAW, "own");
  assert.deepEqual(JSON.parse(out).worlds.map((w) => w.id ?? w), ["sh", "junk"]);
  assert.throws(() => deleteWorld(RAW, "sh"), /hasProjects/);
});

test("add a project: checked again in the edit, appended; projects made when missing", () => {
  const p = { id: "site", name: "Site", folder: "~/site", type: "no-git" };
  const out = addProject(RAW, "own", p);
  assert.deepEqual(JSON.parse(out).worlds[2].projects, [p]);
  assert.throws(() => addProject(RAW, "own", { ...p, id: "patrons" }), /idTaken/);
  assert.throws(() => addProject(RAW, "own", { ...p, folder: "" }), /err.folder/);
  const bare = '{\n  "worlds": [\n    {\n      "id": "w",\n      "name": "W"\n    }\n  ]\n}\n';
  assert.deepEqual(JSON.parse(addProject(bare, "w", p)).worlds[0].projects, [p]);
});

test("a project's fields; grouping null removes it (the sidebar's applies), an empty baseBranch too (origin's default applies); paths added once (a trailing slash aside) and removed by value", () => {
  assert.equal(JSON.parse(setProject(RAW, "sh", "patrons", "type", "code-product")).worlds[0].projects[0].type, "code-product");
  assert.throws(() => setProject(RAW, "sh", "patrons", "type", "x"), /type/);
  assert.throws(() => setProject(RAW, "sh", "patrons", "name", " "), /err.name/);
  const g = setProject(RAW, "sh", "patrons", "grouping", "never");
  assert.equal(setProject(g, "sh", "patrons", "grouping", null), RAW);
  const b = setProject(RAW, "sh", "patrons", "baseBranch", " develop ");
  assert.equal(JSON.parse(b).worlds[0].projects[0].baseBranch, "develop");
  assert.equal(setProject(b, "sh", "patrons", "baseBranch", ""), RAW, "empty removes it");
  assert.throws(() => setProject(RAW, "sh", "patrons", "baseBranch", "--orphan"), /err.branch/);
  let out = addProjectPath(RAW, "sh", "patrons", "worktreeRoots", "~/wt/patrons");
  assert.deepEqual(JSON.parse(out).worlds[0].projects[0].worktreeRoots, ["~/wt/patrons"]);
  assert.equal(addProjectPath(out, "sh", "patrons", "worktreeRoots", "~/wt/patrons/"), out, "already there");
  out = addProjectPath(out, "sh", "patrons", "repos", "~/two");
  assert.deepEqual(JSON.parse(out).worlds[0].projects[0].repos, ["~/IdeaProjects/Ashdown/patrons-SVC", "~/two"]);
  out = removeProjectPath(out, "sh", "patrons", "repos", "~/IdeaProjects/Ashdown/patrons-SVC");
  assert.deepEqual(JSON.parse(out).worlds[0].projects[0].repos, ["~/two"]);
  assert.equal(removeProjectPath(out, "sh", "patrons", "repos", "~/nope"), out);
  assert.throws(() => addProjectPath(RAW, "sh", "patrons", "folder", "~/x"), /key/);
});

test("paths: under home shown with ~, back to absolute for a check", () => {
  assert.equal(tildePath("/Users/me/IdeaProjects/x", "/Users/me"), "~/IdeaProjects/x");
  assert.equal(tildePath("/Users/me", "/Users/me"), "~");
  assert.equal(tildePath("/opt/x", "/Users/me"), "/opt/x");
  assert.equal(expandPath("~/x/", "/Users/me"), "/Users/me/x");
  assert.equal(expandPath("/abs", "/Users/me"), "/abs");
});

test("on a copy of the owner's real config: a world added and deleted gives the same bytes back", () => {
  const own = readFileSync(new URL("./fixtures/owner-config.json", import.meta.url), "utf8");
  const added = addWorld(own, { id: newWorldId(own, "Test"), name: "Test" });
  assert.equal(deleteWorld(added, "test"), own);
  assert.equal(parseConfig(added, "/Users/me").worlds.length, parseConfig(own, "/Users/me").worlds.length + 1);
});

test("remove a project by id: only its element goes; one gone from the file meanwhile throws (changed elsewhere)", async () => {
  const { errorKey } = await import("../lib/worlds.js");
  const out = removeProject(RAW, "sh", "patrons");
  assert.deepEqual(JSON.parse(out).worlds[0].projects, []);
  assert.equal(JSON.parse(out).mine, "kept");
  assert.throws(() => removeProject(RAW, "sh", "gone"), (e) => errorKey(e.message) === "settings.worlds.err.stale");
  const own = readFileSync(new URL("./fixtures/owner-config.json", import.meta.url), "utf8");
  const w = rawWorlds(own)[0];
  const added = addProject(own, w.id, { id: "zz-test", name: "T", folder: "~/t" });
  assert.equal(removeProject(added, w.id, "zz-test"), own, "add then remove: the same bytes");
});

test("ids: NFC, combining marks kept; a typed project id is checked as NFC and taken in any case (ids made here are lowercase, a file may hold others); errorKey: a check's own key, a world or project gone from the file is changed elsewhere, else null (a write error, shown as it is)", async () => {
  const { errorKey } = await import("../lib/worlds.js");
  assert.equal(slugId("Йод"), "йод");
  assert.equal(slugId("Йод".normalize("NFD")), "йод", "NFD й -> NFC");
  assert.equal(slugId("क्षत्रिय"), "क्षत्रिय", "marks stay inside a word");
  assert.equal(checkProjectId("PatRons", RAW), "settings.worlds.err.idTaken");
  assert.equal(checkProjectId("क्ष", RAW), null);
  const held = '{"worlds": [{"id": "w", "projects": [{"id": "Йод"}]}]}';
  assert.equal(checkProjectId("йод".normalize("NFD"), held), "settings.worlds.err.idTaken");
  assert.equal(errorKey("no project p"), "settings.worlds.err.stale");
  assert.equal(errorKey("settings.worlds.err.name"), "settings.worlds.err.name");
  assert.equal(errorKey("no world sh"), "settings.worlds.err.stale");
  assert.equal(errorKey("changed"), null);
});

test("moveWorld / moveProject: order changes, everything else stays (the owner's own keys; a moved project keeps its id, so its sessions follow); the same place writes nothing", async () => {
  const { moveWorld, moveProject } = await import("../lib/worlds.js");
  const raw = JSON.stringify({ language: "ru", worlds: [
    { id: "a", name: "A", hue: 305, mine: 1, projects: [{ id: "p1", name: "P1", folder: "~/1", own: true }, { id: "p2", name: "P2", folder: "~/2" }] },
    { id: "b", name: "B", hue: 250, projects: [] },
    { id: "c", name: "C", hue: 210, projects: [{ id: "p3", name: "P3", folder: "~/3" }] }] }, null, 2);
  const ids = (r) => JSON.parse(r).worlds.map((w) => `${w.id}:${(w.projects ?? []).map((p) => p.id).join(",")}`).join(" ");
  assert.equal(ids(moveWorld(raw, "c", "a")), "c:p3 a:p1,p2 b:");
  assert.equal(ids(moveWorld(raw, "a", null)), "b: c:p3 a:p1,p2");
  assert.equal(ids(moveWorld(raw, "a", "c")), "b: a:p1,p2 c:p3");
  assert.equal(moveWorld(raw, "a", "b"), raw, "already before b");
  assert.equal(moveWorld(raw, "a", "a"), raw);
  assert.equal(moveWorld(raw, "c", null), raw);
  assert.equal(JSON.parse(moveWorld(raw, "c", "a")).worlds[1].mine, 1, "the owner's own keys stay");
  assert.throws(() => moveWorld(raw, "zz", null));
  assert.throws(() => moveWorld(raw, "a", "zz"));
  assert.equal(ids(moveProject(raw, "a", "p2", "a", "p1")), "a:p2,p1 b: c:p3");
  assert.equal(ids(moveProject(raw, "a", "p1", "a", null)), "a:p2,p1 b: c:p3");
  assert.equal(moveProject(raw, "a", "p1", "a", "p2"), raw);
  assert.equal(moveProject(raw, "a", "p2", "a", null), raw);
  assert.equal(ids(moveProject(raw, "a", "p1", "b", null)), "a:p2 b:p1 c:p3");
  assert.equal(ids(moveProject(raw, "a", "p1", "c", "p3")), "a:p2 b: c:p1,p3");
  assert.equal(JSON.parse(moveProject(raw, "a", "p1", "c", "p3")).worlds[2].projects[0].own, true);
  assert.equal(JSON.parse(moveProject(raw, "a", "p1", "c", null)).language, "ru");
  assert.throws(() => moveProject(raw, "a", "zz", "b", null));
  assert.throws(() => moveProject(raw, "a", "p1", "c", "zz"));
});

test("setProject, addProject, addProjectPath and checkFolder is byte-equal to the base over its seeded inputs", async () => {
  const { snapshot } = await import("./worlds-snapshot.mjs");
  const base = JSON.parse(readFileSync(new URL("./fixtures/worlds-edits.json", import.meta.url), "utf8"));
  const now = snapshot();
  for (const k of Object.keys(base)) {
    assert.equal(now[k].length, base[k].length, k);
    now[k].forEach((v, i) => assert.equal(v, base[k][i], `${k} case ${i}`));
  }
});

test("a new world takes the first hue in HUES order that no world has; with all twelve taken, the first; an off-list hue is refused, one already in the file is read as it is", async () => {
  const { HUES } = await import("../lib/config.js");
  assert.deepEqual(HUES, [305, 275, 250, 210, 335, 185, 155, 65, 35, 125, 95, 5]);
  let raw = "{}\n";
  for (const h of HUES) {
    raw = addWorld(raw, { id: `w${h}`, name: "W" });
    assert.equal(JSON.parse(raw).worlds.at(-1).hue, h);
  }
  assert.equal(JSON.parse(addWorld(raw, { id: "more", name: "W" })).worlds.at(-1).hue, HUES[0]);
  assert.throws(() => addWorld("{}\n", { id: "x", name: "X", hue: 123 }), /hue/);
  assert.throws(() => setWorld(RAW, "own", "hue", 123), /hue/);
  assert.equal(rawWorlds('{"worlds": [{"id": "w", "hue": 123}]}')[0].hue, 123);
});
