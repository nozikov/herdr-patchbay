import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";

const { default: Patchbay } = await import("../main.js");

export const SIDE = "patchbay.side", ACTS = "patchbay.side.acts";
export const dir = mkdtempSync(join(tmpdir(), "pb-side-main-"));
export const recordsPath = () => join(dir, "data", "patchbay", "side-branches.json");

const pending = { spawned: [], afters: [] };
const never = () => new Promise(() => {});
export const cx = { spawn: (f) => { const p = f(cx); pending.spawned.push(p); return p; },
  timer: { every() {}, after(ms, f) { pending.afters.push([ms, f]); } }, notify() {}, sleep: never };
export const afters = () => pending.afters;
export const settle = async () => {
  while (pending.spawned.length) { const now = pending.spawned; pending.spawned = []; await Promise.all(now); }
};
export const tick = () => new Promise((r) => setTimeout(r, 0));

export const row = (o = {}) => ({ id: "s1", tab: "t1", address: "a1", agent: "claude", cwd: "/work", name: "Plan the release", ...o });
export const ok = (address = "t51") => ({ code: 0, stdout: `{"address":"${address}","agent":"claude","cwd":"/work","state":"live","turn":0}\n`, stderr: "" });
export const forkTerm = (o = {}) => ({ address: "t51", argv: ["claude", "--resume", "s1", "--fork-session", "--append-system-prompt", "x"],
  labels: { "patchbay.side": "s1" }, foreground: { argv: ["claude", "--resume", "s1", "--fork-session", "--append-system-prompt", "x"] }, state: "live", ...o });
export const branches = () => H.shared[SIDE]?.branches ?? {};
export const kills = () => H.runs.filter(([n]) => n === "terminal.kill");
export const panelRuns = () => H.runs.filter(([n]) => n.startsWith("layout."));
export const tree = (active = "files", hidden = true) => ({ id: "root", children: [
  { id: "work-view", active: "main", children: [{ id: "main" }, { id: "chat" }] },
  { id: "panel", hidden, children: [{ id: "panel-body", active, children: [{ id: "files" }, { id: "changes" }, { id: "side" }] }] }] });
export const entry = (o = {}) => ({ id: "r0", addr: "t51", conv: "c0", parent: "s1", parentAddr: "a1", name: "Plan the release", agent: "claude",
  title: "", quote: "", startedAt: 1, saved: false, resumed: false, rows: [], ...o });
export const rec = (id, o = {}) => ({ id, conv: `c-${id}`, parent: "s1", agent: "claude", title: `T ${id}`, quote: "", createdAt: 1, cutAt: 5, usedAt: 10, ...o });
export const doc = (...list) => ({ version: 1, branches: list });

export function writeRecords(d) {
  mkdirSync(join(dir, "data", "patchbay"), { recursive: true });
  writeFileSync(recordsPath(), JSON.stringify(d));
}
export function readRecords() {
  try { return JSON.parse(readFileSync(recordsPath(), "utf8")); } catch { return null; }
}

let actAt = 0;
export function pushAct(o, at = Math.max(Date.now(), actAt + 1)) {
  actAt = at;
  H.shared[ACTS] = { acts: [...(H.shared[ACTS]?.acts ?? []), { at, ...o }] };
  return at;
}

export function keys(rows = [row()], records = doc()) {
  H.shared["patchbay.sessions"] = { boot: Date.now(), rows };
  const k = Object.create(Patchbay.prototype);
  Object.assign(k, { config: parseConfig("{}", "/h"), keysReady: true, keysStart: Date.now(), pids: {}, store: null,
    sideDoc: records, sideEdits: [], sideWriting: false, sideActsAt: 0 });
  return k;
}

export async function opened(k = keys()) {
  k.side(cx);
  await settle();
  H.terminals.push(forkTerm());
  H.tree = tree("side", false);
  H.runs.length = 0;
  return k;
}

export function freshHost() {
  pending.spawned = [];
  pending.afters = [];
  rmSync(join(dir, "data"), { recursive: true, force: true });
  resetHost({ appHome: dir, home: join(dir, "home"), focused: { tab: "t1", pane: "p1", terminal: "a1", cwd: "/work" }, tree: tree(),
    programs: [{ key: "claude", run: ["/bin/claude"], installed: true }], hcResult: ok(),
    spaces: [{ id: "sp1", tabs: [{ id: "t1" }, { id: "t2" }] }],
    terminals: [{ address: "a1", labels: { "herdr.tab": "t1" }, program: { key: "claude", agent: true }, foreground: { argv: ["claude"] }, state: "live" }] });
}

export const removeDir = () => rmSync(dir, { recursive: true, force: true });
