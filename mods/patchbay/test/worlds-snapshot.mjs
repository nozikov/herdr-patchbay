import { pathToFileURL } from "node:url";
import { checkFolder } from "../lib/worlds.js";
import { setProject, addProject, addProjectPath } from "../lib/worlds-projects.js";

const RAW = `{
  "version": 1,
  "worlds": [
    { "id": "sh", "name": "Ashdown", "hue": 305, "projects": [
      { "id": "patrons", "name": "patrons", "type": "code-work", "folder": "~/w/opc", "repos": ["~/w/svc/"],
        "grouping": "always", "baseBranch": "develop", "mine": 1 },
      { "id": "web", "name": "web", "folder": "~/w/web" }
    ] },
    { "id": "fw", "name": "Eastley", "hue": 250 }
  ]
}
`;
const KEYS = ["name", "folder", "type", "baseBranch", "grouping", "bogus", "__proto__", "constructor", "repos"];
const VALUES = ["", " ", null, undefined, " y ", "no-git", "never", "--orphan", 5, {}];
const STALE = [["nope", "patrons"], ["sh", "nope"], ["fw", "patrons"]];

const out = (fn) => { try { return fn(); } catch (e) { return `throw ${e.message}`; } };

function projectEdits() {
  const list = [];
  for (const k of KEYS) for (const v of VALUES) list.push(out(() => setProject(RAW, "sh", "patrons", k, v)));
  for (const k of ["baseBranch", "grouping"]) for (const v of VALUES) list.push(out(() => setProject(RAW, "sh", "web", k, v)));
  for (const [w, p] of STALE) for (const k of ["name", "bogus"]) list.push(out(() => setProject(RAW, w, p, k, "x")));
  for (const w of ["sh", "fw", "nope"]) {
    for (const name of [" New ", " ", undefined]) {
      for (const id of ["New-X", "patrons", "Bad id", undefined]) {
        for (const folder of ["~/w/new ", " ", undefined]) {
          for (const type of [undefined, "no-git", "x"]) list.push(out(() => addProject(RAW, w, { id, name, folder, type })));
        }
      }
    }
  }
  for (const key of ["repos", "worktreeRoots", "folder"]) {
    for (const path of ["~/w/svc", "~/w/other ", " ", "", 5, undefined]) list.push(out(() => addProjectPath(RAW, "sh", "patrons", key, path)));
  }
  for (const folder of ["~/x", " ", "", 5, undefined]) for (const exists of [true, false]) list.push(out(() => checkFolder(folder, exists)));
  return list;
}

export const snapshot = () => ({ edits: projectEdits() });

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(`${JSON.stringify(snapshot(), null, 1)}\n`);
