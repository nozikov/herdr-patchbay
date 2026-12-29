import { underRoots } from "./tree.js";
import { isAgentTerm } from "./live.js";
import { landing } from "./worktree-landed.js";

export const QUERY_TIMEOUT = 30000;
export const REMOVE_TIMEOUT = 600000;

const trim = (p) => (typeof p === "string" ? p.replace(/\/+$/, "") || "/" : null);
const base = (p) => String(p ?? "").replace(/\/+$/, "").split("/").pop() || String(p ?? "");
const dirname = (p) => { const s = trim(p); const i = s.lastIndexOf("/"); return i > 0 ? s.slice(0, i) : "/"; };

export function parsePorcelain(text) {
  const out = [];
  let cur = null;
  for (const line of String(text ?? "").split("\n")) {
    if (line.startsWith("worktree ")) {
      cur = { path: trim(line.slice(9)), head: null, branch: null, detached: false, bare: false, locked: false, prunable: false };
      out.push(cur);
    } else if (!cur) continue;
    else if (line.startsWith("HEAD ")) cur.head = line.slice(5).trim();
    else if (line.startsWith("branch ")) cur.branch = line.slice(7).trim().replace(/^refs\/heads\//, "");
    else if (line === "detached") cur.detached = true;
    else if (line === "bare") cur.bare = true;
    else if (line === "locked" || line.startsWith("locked ")) cur.locked = true;
    else if (line === "prunable" || line.startsWith("prunable ")) cur.prunable = true;
  }
  return out;
}

export function mainRepoOf(commonDir) {
  const d = trim(String(commonDir ?? "").trim());
  if (!d || !d.startsWith("/") || base(d) !== ".git") return null;
  return dirname(d);
}

export function baseOf(originHead, mainBranch) {
  const o = String(originHead ?? "").trim();
  if (o.startsWith("origin/") && o.length > 7) return { name: o.slice(7), ref: o };
  return mainBranch ? { name: mainBranch, ref: mainBranch } : null;
}

export const gitArgs = {
  top: (dir) => ["-C", dir, "rev-parse", "--show-toplevel"],
  common: (top) => ["-C", top, "rev-parse", "--path-format=absolute", "--git-common-dir"],
  list: (repo) => ["-C", repo, "worktree", "list", "--porcelain"],
  remotes: (repo) => ["-C", repo, "remote"],
  originHead: (repo) => ["-C", repo, "symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"],
  status: (top) => ["-C", top, "--no-optional-locks", "status", "--porcelain"],
  unpushed: (top) => ["-C", top, "rev-list", "--count", "HEAD", "--not", "--remotes"],
  merged: (top, ref) => ["-C", top, "merge-base", "--is-ancestor", "HEAD", ref],
  only: (top, ref) => ["-C", top, "rev-list", "--count", "HEAD", "--not", "--remotes", ref],
  age: (top) => ["-C", top, "log", "-1", "--format=%ct"],
  fetch: (repo, ref) => ["-C", repo, "fetch", "--quiet", "--no-tags", "origin", ref],
  remove: (repo, path, force) => ["-C", repo, "worktree", "remove", ...(force ? ["--force"] : []), path],
  dropBranch: (repo, name) => ["-C", repo, "branch", "-D", name],
};

const ok = (r) => r?.code === 0;
const count = (r) => { const n = ok(r) ? Number.parseInt(String(r.stdout).trim(), 10) : NaN; return Number.isFinite(n) && n >= 0 ? n : null; };
const lines = (r) => String(r?.stdout ?? "").split("\n").filter((l) => l.trim()).length;

function statusFact(status) {
  if (!ok(status)) return { kind: "unknown", check: "status" };
  const n = lines(status);
  return n ? { kind: "dirty", n } : { kind: "clean" };
}

function pushFact(n) {
  if (n == null) return { kind: "unknown", check: "push" };
  return n > 0 ? { kind: "unpushed", n } : { kind: "pushed" };
}

function mergeFact(merged, baseRef) {
  if (baseRef && merged?.code === 0) return { kind: "merged", into: baseRef.name };
  if (baseRef && merged?.code === 1) return { kind: "unmerged", into: baseRef.name };
  return { kind: "unknown", check: "merge" };
}

const landedOf = (raw, baseRef) => (baseRef && raw?.merged?.code === 1 && raw.landed ? raw.landed : null);

export function factsOf(raw, baseRef, busy = null) {
  const landed = landedOf(raw, baseRef);
  const out = [statusFact(raw?.status)];
  if (raw?.remotes !== false && !landed?.saved) out.push(pushFact(count(raw?.unpushed)));
  out.push(landed ? { kind: "landed", into: baseRef.name } : mergeFact(raw?.merged, baseRef));
  if (busy) out.push({ kind: "busy", name: busy });
  return out;
}

export const LOSS = new Set(["dirty", "unpushed", "unmerged", "unknown", "busy"]);
export const lossesOf = (facts) => (facts ?? []).filter((f) => LOSS.has(f.kind));
export const isBusy = (facts) => (facts ?? []).some((f) => f.kind === "busy");

export function protectedBranches(list, path, baseRef) {
  const out = new Set(baseRef?.name ? [baseRef.name] : []);
  for (const e of list ?? []) if (e.branch && e.path !== path) out.add(e.branch);
  return out;
}

export function branchState({ entry, facts, only, protect }, choice) {
  const name = entry?.branch ?? null;
  if (!name || entry.detached || isBusy(facts) || protect?.has?.(name)) return null;
  const locked = !(Number.isInteger(only) && only === 0);
  const on = !locked && (choice === undefined ? lossesOf(facts).length === 0 : Boolean(choice));
  return { name, on, locked };
}

export const nothingToRemove = (info) => info?.ok === false && info.reason === "notRepo" && info.answered === true;
export const staleEntry = (list, dir) => (list ?? []).slice(1).find((e) => e.prunable && e.path === trim(dir)) ?? null;

export const coreStateArgs = (address) => ["get", address, "--json"];

export function endedInCore(result) {
  let answer;
  try { answer = JSON.parse(String(result?.stdout ?? "")); } catch { return false; }
  if (result.code === 0) return typeof answer?.state === "string" && answer.state !== "live";
  return answer?.error?.kind === "not_found";
}

export const nameOf = (entry) => entry?.branch || base(entry?.path);

async function whereIs(dir, call) {
  const top = await call(gitArgs.top(dir));
  if (!ok(top) || !top.stdout.trim()) return { ok: false, reason: "notRepo", answered: Number.isInteger(top?.code) };
  const path = trim(top.stdout.trim());
  const common = await call(gitArgs.common(path));
  const repo = ok(common) ? mainRepoOf(common.stdout) : null;
  if (!repo) return { ok: false, reason: "noMain" };
  const listed = await call(gitArgs.list(repo));
  const list = ok(listed) ? parsePorcelain(listed.stdout) : [];
  if (!list.length || list[0].path !== repo) return { ok: false, reason: "noMain" };
  const entry = list.find((e) => e.path === path);
  if (!entry) return { ok: false, reason: "notListed" };
  if (entry === list[0]) return { ok: false, reason: "isMain" };
  return { path, repo, list, entry };
}

const onlyHere = async (path, b, call) => (b ? count(await call(gitArgs.only(path, b.ref))) : null);

async function mergeChecks({ path, b, remotes, branch }, call) {
  const unpushed = remotes ? await call(gitArgs.unpushed(path)) : null;
  const merged = b ? await call(gitArgs.merged(path, b.ref)) : null;
  const landed = b && merged?.code === 1 ? await landing(path, b, remotes, call, branch) : null;
  return { unpushed, merged, landed };
}

const provenNowhere = (checks) => checks.merged?.code === 1 && !checks.landed;
const isRemoteBase = (b) => Boolean(b) && b.ref !== b.name;

async function mergeChecksAfterFetch(place, call) {
  let checks = await mergeChecks(place, call);
  if (!place.remotes || !isRemoteBase(place.b)) return checks;
  for (const ref of [place.b.name, place.branch && `refs/heads/${place.branch}`].filter(Boolean)) {
    if (!provenNowhere(checks) || !ok(await call(gitArgs.fetch(place.repo, ref)))) return checks;
    checks = await mergeChecks(place, call);
  }
  return checks;
}

async function checksOf({ path, repo, b, branch, fresh }, call) {
  const remoteList = await call(gitArgs.remotes(repo));
  const remotes = !(ok(remoteList) && !String(remoteList.stdout).trim());
  const status = await call(gitArgs.status(path));
  const place = { path, repo, b, remotes, branch };
  const merge = await (fresh ? mergeChecksAfterFetch : mergeChecks)(place, call);
  const raw = { remotes, status, ...merge };
  const only = raw.landed ? 0 : await onlyHere(path, b, call);
  const ageOut = await call(gitArgs.age(path));
  const ct = ageOut && ok(ageOut) ? Number.parseInt(ageOut.stdout.trim(), 10) : NaN;
  return { raw, only, age: Number.isFinite(ct) ? ct : null };
}

export async function inspect(dir, git, busyOf = () => null, { fresh = false } = {}) {
  const call = async (args) => { try { return await git(args); } catch { return null; } };
  const where = await whereIs(dir, call);
  if (where.ok === false) return where;
  const { path, repo, list, entry } = where;
  const head = await call(gitArgs.originHead(repo));
  const b = baseOf(ok(head) ? head.stdout : null, list[0].branch);
  const { raw, only, age } = await checksOf({ path, repo, b, branch: entry.branch, fresh }, call);
  return { ok: true, path, repo, entry, list, base: b, facts: factsOf(raw, b, busyOf(path) ?? null), only,
    protect: protectedBranches(list, path, b), age };
}

export function removePlan(info, { roots = null, force = false, branch = null } = {}) {
  const reason = refusalOf(info, roots, force);
  if (reason !== null) return { ok: false, reason };
  const drop = branchStep(info, branch);
  return { ok: true, steps: [gitArgs.remove(info.repo, info.path, force), ...(drop ? [drop] : [])] };
}

function refusalOf(info, roots, force) {
  if (!info?.ok) return info?.reason ?? "notListed";
  const unplaced = placeRefusal(info);
  if (unplaced) return unplaced;
  if (info.entry.locked) return "lockedWt";
  if (roots && !underRoots(info.path, roots)) return "notUnderRoots";
  if (isBusy(info.facts)) return "busy";
  if (lossesOf(info.facts).length > 0 && !force) return "changed";
  return null;
}

function placeRefusal({ path, repo, list, entry }) {
  if (!list?.some((e) => e.path === path) || entry?.path !== path) return "notListed";
  if (list[0].path === path || path === repo) return "isMain";
  return null;
}

function branchStep(info, branch) {
  const name = info.entry.branch;
  if (!branch?.on || branch.locked || !name || branch.name !== name) return null;
  if (info.entry.detached || info.protect?.has(name) || info.only !== 0) return null;
  return gitArgs.dropBranch(info.repo, name);
}

export function metaOf(facts) {
  const by = (k) => (facts ?? []).find((f) => f.kind === k);
  if (by("unknown")) return [{ key: "wt.meta.unknown", params: {} }];
  const out = [];
  if (by("dirty")) out.push({ key: "wt.meta.dirty", params: { n: by("dirty").n } });
  if (by("unmerged")) out.push({ key: "wt.meta.unmerged", params: { into: by("unmerged").into } });
  if (by("unpushed")) out.push({ key: "wt.meta.unpushed", params: { n: by("unpushed").n } });
  const merged = by("merged") ?? by("landed");
  if (!out.length && merged) out.push({ key: "wt.meta.merged", params: { into: merged.into } });
  return out;
}

export function busyIn(path, sessions, except = null) {
  const p = trim(path);
  return (sessions ?? []).find((s) => s.id !== except && typeof s.dir === "string" && underRoots(trim(s.dir), [p])) ?? null;
}

export function agentIn(path, terms, known, except = null) {
  const p = trim(path);
  return (terms ?? []).find((t) => t?.address !== except && isAgentTerm(t, known)
    && underRoots(trim(t.foreground?.cwd ?? t.cwd ?? null), [p])) ?? null;
}

export const repoFolders = (project) => [...new Set([project?.folder, ...(project?.repos ?? [])].filter(Boolean).map(trim))];

export function groupRows(items) {
  const groups = { clean: [], risky: [], busy: [] };
  for (const it of items ?? []) {
    const { group, fields } = groupOf(it, it.info);
    groups[group].push({ ...rowOf(it), ...fields });
  }
  return ["clean", "risky", "busy"].map((id) => ({ id, rows: groups[id] }));
}

const rowOf = (it) => ({ id: it.id, name: it.name ?? nameOf(it.info?.entry), age: it.info?.age ?? null, path: it.path ?? it.info?.path ?? null });

function groupOf(it, info) {
  if (it.busy) {
    const program = it.busy.program ? { program: it.busy.program } : {};
    return { group: "busy", fields: { meta: null, busyName: it.busy.name, ...program, state: it.busy.state ?? null } };
  }
  if (!info?.ok) return { group: "risky", fields: { meta: [{ key: "wt.meta.unknown", params: {} }] } };
  if (info.entry?.locked) return { group: "risky", fields: { meta: [{ key: "wt.meta.locked", params: {} }] } };
  return { group: lossesOf(info.facts).length ? "risky" : "clean", fields: { meta: metaOf(info.facts) } };
}
