import { landedIn } from "../lib/landed.js";
import { factArgs, hiddenArgs, mainNamesFor, mainOf, mainRepoOf, parsePorcelain } from "../lib/git-facts.js";
import { isCopyPlace, isIn } from "../lib/paths.js";
import { innerRepoArgs, innerRepoOf, valuableAmong, valuableArgs } from "../lib/valuable.js";

const QUERY = Object.freeze({ timeout: 30000 });
const UNKNOWN = Object.freeze({ why: "unknown" });

export const removeArgs = (found, path) => factArgs.remove(found.repo, path);

const linesOf = (text) => text.split("\n").filter((line) => line.trim());

function takenBy(path, places) {
  const inside = places.sessions.filter((session) => isIn(session.dir, path));
  if (inside.some((session) => !session.asleep)) return { why: "open" };
  if (inside.length) return { why: "asleep" };
  const program = places.processes.find((one) => isIn(one.dir, path));
  if (program) return { why: "process", name: program.name };
  return places.known ? null : UNKNOWN;
}

function askerOf(exec) {
  const run = async (command, args) => { try { return await exec(command, args, QUERY); } catch { return null; } };
  const git = (args) => run("git", args);
  const said = async (command, args) => {
    const answer = await run(command, args);
    if (answer?.code !== 0) throw new Error(`${command} did not answer`);
    return String(answer.stdout ?? "");
  };
  return { git, said, gitSaid: (args) => said("git", args) };
}

async function placeOf(path, { gitSaid }) {
  const top = (await gitSaid(factArgs.top(path))).trim();
  const repo = mainRepoOf(await gitSaid(factArgs.common(path)));
  if (top !== path || !repo) return UNKNOWN;
  const list = parsePorcelain(await gitSaid(factArgs.list(repo)));
  const entry = list.find((one) => one.path === path);
  if (!entry || entry === list[0] || list[0].path !== repo || entry.bare) return UNKNOWN;
  if (entry.locked) return { why: "locked" };
  const inner = list.find((one) => one !== entry && isIn(one.path, path));
  return inner ? { why: "valuable", name: inner.path.slice(path.length + 1) } : { repo, detached: entry.detached, branch: entry.branch };
}

async function unsavedIn(path, { said, gitSaid }) {
  const changed = linesOf(await gitSaid(factArgs.status(path))).length;
  if (changed) return { why: "unsaved", n: changed };
  const [files, hidden] = (await said("sh", hiddenArgs(path))).trim().split(" ").map(Number);
  return files > 0 && hidden === 0 ? null : UNKNOWN;
}

async function isHeldBy(ref, path, { detached, branch }, git) {
  const answer = await git(factArgs.isIn(path, ref));
  if (answer?.code === 0) return true;
  if (answer?.code !== 1) throw new Error("git did not compare");
  return !detached && landedIn(path, ref, git, branch);
}

async function workOutsideMain(path, place, { git, gitSaid }) {
  const names = mainNamesFor(String((await git(factArgs.originHead(path)))?.stdout ?? "").trim());
  const main = mainOf(names, linesOf(await gitSaid(factArgs.mains(path, names))));
  if (!main) return UNKNOWN;
  for (const ref of main.refs) if (await isHeldBy(ref, path, place, git)) return { base: main.name };
  return { why: "commits", n: Number(await gitSaid(factArgs.missing(path, main.refs))), base: main.name };
}

async function lostWithIt(path, { said, gitSaid }) {
  const name = valuableAmong(await gitSaid(valuableArgs(path))) ?? innerRepoOf(await said("find", innerRepoArgs(path)), path);
  return name ? { why: "valuable", name } : null;
}

async function verdictOf(path, ask) {
  const place = await placeOf(path, ask);
  if (place.why) return place;
  const unsaved = await unsavedIn(path, ask);
  if (unsaved) return unsaved;
  const work = await workOutsideMain(path, place, ask);
  if (work.why) return work;
  return (await lostWithIt(path, ask)) ?? { why: "ready", base: work.base, repo: place.repo };
}

export async function checkCopy(path, { exec, root, places }) {
  if (!isCopyPlace(path, root)) return UNKNOWN;
  const taken = takenBy(path, places);
  if (taken) return taken;
  try { return await verdictOf(path, askerOf(exec)); } catch { return UNKNOWN; }
}
