import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { projectsRoot, folderFor, newProjectError, projectType, addNewProject } from "../lib/new-project.js";

const HOME = "/Users/a";
const RAW = JSON.stringify({ version: 1, worlds: [
  { id: "own", name: "Own", hue: 155, projects: [
    { id: "tv", name: "tv", type: "no-git", folder: "~/IdeaProjects/TV" },
    { id: "vpn", name: "vpn", folder: "~/IdeaProjects/vpn/" }] },
  { id: "fw", name: "Eastley", hue: 250, projects: [
    { id: "fw", name: "Eastley", folder: "~/IdeaProjects/Eastley" },
    { id: "app", name: "app", folder: "~/IdeaProjects/Eastley/app", repos: ["~/x/app-2"] },
    { id: "web", name: "web", folder: "~/IdeaProjects/Eastley/web" }] },
  { id: "empty", name: "Empty", hue: 5, projects: [] }] }, null, 2);
const CFG = parseConfig(RAW, HOME);

test("projectsRoot: the parent most of the world's project folders share (a tie: the first met), else of every project, else home", () => {
  assert.equal(projectsRoot(CFG, HOME, "own"), `${HOME}/IdeaProjects`);
  assert.equal(projectsRoot(CFG, HOME, "fw"), `${HOME}/IdeaProjects/Eastley`);
  assert.equal(projectsRoot(CFG, HOME, "empty"), `${HOME}/IdeaProjects`, "a world without projects: every project's");
  assert.equal(projectsRoot(CFG, HOME, null), `${HOME}/IdeaProjects`);
  assert.equal(projectsRoot(parseConfig("{}", HOME), HOME, null), HOME);
  const tie = parseConfig(JSON.stringify({ worlds: [{ id: "t", projects: [{ id: "b", folder: "/b/x" }, { id: "a", folder: "/a/y" }] }] }), HOME);
  assert.equal(projectsRoot(tie, HOME, "t"), "/b");
});

test("folderFor: the root and the name's slug; a name with no letters is «project»", () => {
  assert.equal(folderFor("TV remote!", "/r"), "/r/tv-remote");
  assert.equal(folderFor("Пульт ТВ", "/r"), "/r/пульт-тв");
  assert.equal(folderFor("!!", "/r/"), "/r/project");
});

test("newProjectError: the first missing piece, as an i18n key; a folder that is not absolute would land wherever Herdr runs; null when Create can go", () => {
  const ok = { name: "tv remote", worldId: "own", worldNew: false, worldName: "", folder: `${HOME}/IdeaProjects/tv-remote` };
  assert.equal(newProjectError(ok, CFG), null);
  assert.equal(newProjectError({ ...ok, name: "  " }, CFG), "new.error.project-name");
  assert.equal(newProjectError({ ...ok, worldNew: true, worldName: " " }, CFG), "new.error.world-name");
  assert.equal(newProjectError({ ...ok, worldNew: true, worldName: "Дом", worldId: null }, CFG), null);
  assert.equal(newProjectError({ ...ok, worldId: "gone" }, CFG), "new.error.no-world");
  assert.equal(newProjectError({ ...ok, folder: " " }, CFG), "new.error.folder");
  assert.equal(newProjectError({ ...ok, folder: "tv-remote" }, CFG), "new.error.folder", "a relative path");
  assert.equal(newProjectError({ ...ok, folder: "/" }, CFG), "new.error.folder", "the root alone");
  assert.equal(newProjectError({ ...ok, folder: `${HOME}/IdeaProjects/vpn/` }, CFG), "new.error.folder-taken");
  assert.equal(newProjectError({ ...ok, folder: `${HOME}/x/app-2` }, CFG), "new.error.folder-taken", "a second repo too");
});

test("projectType: made here (a new folder with git init) or a repo with no branch: work in the folder; a repo with one: product; else no git", () => {
  assert.equal(projectType({ made: true, repo: true, branches: [] }), "code-work");
  assert.equal(projectType({ made: false, repo: true, branches: [] }), "code-work");
  assert.equal(projectType({ made: false, repo: true, branches: ["main"] }), "code-product");
  assert.equal(projectType({ made: false, repo: false, branches: [] }), "no-git");
});

test("addNewProject: one edit of the raw file: the project at the end of its world, its id unique, its folder as the file keeps it (~/); a new world first when asked; throws as the edits do", () => {
  const a = addNewProject(RAW, { worldId: "own", name: "tv", folder: "~/IdeaProjects/tv-2", type: "code-work" });
  assert.deepEqual([a.worldId, a.projectId], ["own", "tv-2"]);
  const own = JSON.parse(a.raw).worlds[0];
  assert.deepEqual(own.projects.at(-1), { id: "tv-2", name: "tv", type: "code-work", folder: "~/IdeaProjects/tv-2" });
  const b = addNewProject(RAW, { worldNew: true, worldName: " Дом ", name: "Пульт", folder: "~/IdeaProjects/пульт", type: "code-work" });
  assert.deepEqual([b.worldId, b.projectId], ["дом", "пульт"]);
  const w = JSON.parse(b.raw).worlds.at(-1);
  assert.equal(w.name, "Дом");
  assert.equal(w.projects[0].id, "пульт");
  assert.ok(![155, 250, 5].includes(w.hue), "a free channel colour");
  assert.throws(() => addNewProject(RAW, { worldId: "gone", name: "x", folder: "~/x", type: "code-work" }), /no world gone/);
});
