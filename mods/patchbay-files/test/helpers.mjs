import "./stubs/hooks.mjs";
import { state, reset, fakeCx, settle, nodeOf } from "./stubs/ui.mjs";

export const { default: Files } = await import("../main.js");
export { state, reset, fakeCx, settle, nodeOf };

export function files(file, view, text) {
  const f = Object.create(Files.prototype);
  Object.assign(f, { saved: new Map(), entries: new Map([["", [{ name: "a.md", dir: false }, { name: "src", dir: true }]]]),
    folders: new Set(), pending: new Set(), marks: { "/r/a.md": "M" }, file, view, parts: null,
    gen: 1, copied: null, root: "/r", on: null, context: { key: "null" }, code: text == null ? null : { release() {} } });
  f.refresh = () => {};
  return f;
}

const neverAnswers = () => new Promise(() => {});
export function mount(cx = fakeCx()) {
  const f = Object.create(Files.prototype);
  state.nextCommand = neverAnswers;
  state.watchFolder = neverAnswers;
  Files.prototype.init.call(f, {}, cx);
  return { f, cx };
}

export const gate = () => { let open; const promise = new Promise((r) => { open = r; }); return { promise, open }; };

const NOT_A_REPO = null;
async function shListing(listingByFolder, folder) {
  const given = listingByFolder[folder];
  const entriesOrFailure = typeof given === "function" ? await given() : given;
  if (entriesOrFailure === undefined) return { code: 1, stderr: "no such folder" };
  if (entriesOrFailure instanceof Error) throw entriesOrFailure;
  if (entriesOrFailure.fail) return { code: 1, stderr: entriesOrFailure.fail };
  return { code: 0, stdout: entriesOrFailure.map((e) => `${e.dir ? "d" : "f"}\0${e.name}\0`).join("") };
}
export function fakeExec({ dirs = {}, gitTop = NOT_A_REPO, gitStatus = "", gitStatusCode = 0 } = {}) {
  state.exec = async (cmd, args) => {
    if (cmd === "sh") return shListing(dirs, args[3]);
    if (cmd === "git" && args[0] === "rev-parse") return gitTop === NOT_A_REPO ? { code: 128 } : { code: 0, stdout: `${gitTop}\n` };
    if (gitStatus instanceof Error) throw gitStatus;
    return { code: gitStatusCode, stdout: gitStatus };
  };
}

export const inSpace = (folder, extra = {}) => { state.spaces = [{ active: true, id: "s", folder, ...extra }]; };
export const shArgs = () => state.execs.filter((e) => e[0] === "sh").map((e) => e[1][3]);

export function installStorage() {
  const map = new Map();
  globalThis.localStorage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { map.set(k, String(v)); }, removeItem: (k) => { map.delete(k); } };
  return map;
}
export function throwingStorage() {
  const boom = () => { throw new Error("storage refused"); };
  globalThis.localStorage = { getItem: boom, setItem: boom, removeItem: boom };
}

export function paint(f, cx = fakeCx()) {
  state.record = true;
  const root = nodeOf(f.render(cx));
  state.record = false;
  return root;
}
const KIDS = ["child", "children"];
export const kids = (n) => n.calls.filter(([m]) => KIDS.includes(m)).flatMap(([, a]) => a.flat()).filter((x) => typeof x === "string" || x?.calls);
export function walk(n, fn) {
  fn(n);
  for (const k of kids(n)) if (typeof k !== "string") walk(k, fn);
}
export const byId = (n, id) => { let hit = null; walk(n, (x) => { if (x.id === id) hit = x; }); return hit; };
export const all = (n, pred) => { const out = []; walk(n, (x) => { if (pred(x)) out.push(x); }); return out; };
export const arg = (n, method) => n.calls.find(([m]) => m === method)?.[1][0];
export const text = (n) => (typeof n === "string" ? n : kids(n).map(text).join(""));
