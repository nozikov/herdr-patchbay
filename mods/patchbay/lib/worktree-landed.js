const HASH = /^[0-9a-f]{40,64}$/;
const SQUASH_MESSAGE = "squash";

const ok = (r) => r?.code === 0;
const firstLine = (r) => String(r?.stdout ?? "").trim().split("\n")[0].trim();
const hash = (r) => (ok(r) && HASH.test(firstLine(r)) ? firstLine(r) : null);
const none = (r) => ok(r) && String(r.stdout ?? "").trim() === "0";

export const landedArgs = {
  mergedTree: (top, ref, tip = "HEAD") => ["-C", top, "merge-tree", "--write-tree", ref, tip],
  treeOf: (top, ref) => ["-C", top, "rev-parse", "--verify", "--quiet", `${ref}^{tree}`],
  unpicked: (top, ref, tip) => ["-C", top, "rev-list", "--count", "--cherry-pick", "--right-only", `${ref}...${tip}`],
  fork: (top, ref, tip = "HEAD") => ["-C", top, "merge-base", tip, ref],
  squash: (top, fork, tip = "HEAD") => ["-C", top, "commit-tree", "--no-gpg-sign", "-p", fork, "-m", SQUASH_MESSAGE, `${tip}^{tree}`],
  holdsHead: (top, tip) => ["-C", top, "merge-base", "--is-ancestor", "HEAD", tip],
  baseAhead: (top, ref) => ["-C", top, "rev-list", "--count", ref, "--not", "--remotes"],
};

async function mergingChangesNothing(top, ref, call, tip) {
  const merged = hash(await call(landedArgs.mergedTree(top, ref, tip)));
  return merged !== null && merged === hash(await call(landedArgs.treeOf(top, ref)));
}

const everyCommitPicked = async (top, ref, call, tip) => none(await call(landedArgs.unpicked(top, ref, tip)));

async function squashPicked(top, ref, call, tip) {
  const fork = hash(await call(landedArgs.fork(top, ref, tip)));
  const squash = fork ? hash(await call(landedArgs.squash(top, fork, tip))) : null;
  return squash !== null && none(await call(landedArgs.unpicked(top, ref, squash)));
}

const PROOFS = [mergingChangesNothing, everyCommitPicked, squashPicked];

async function tipLandedIn(top, ref, call, tip) {
  for (const proof of PROOFS) if (await proof(top, ref, call, tip)) return true;
  return false;
}

const serverBranch = (branch) => `refs/remotes/origin/${branch}`;

async function changesSomething(top, ref, call, tip) {
  const fork = hash(await call(landedArgs.fork(top, ref, tip)));
  const before = fork ? hash(await call(landedArgs.treeOf(top, fork))) : null;
  const now = hash(await call(landedArgs.treeOf(top, tip)));
  return before !== null && now !== null && before !== now;
}

async function serverBranchLandedIn(top, ref, call, tip) {
  if ((await call(landedArgs.holdsHead(top, tip)))?.code !== 0) return false;
  return (await changesSomething(top, ref, call, tip)) && tipLandedIn(top, ref, call, tip);
}

export async function landedIn(top, ref, call, branch = null) {
  if (await tipLandedIn(top, ref, call, "HEAD")) return true;
  return branch !== null && serverBranchLandedIn(top, ref, call, serverBranch(branch));
}

export async function landing(top, base, remotes, call, branch = null) {
  if (!(await landedIn(top, base.ref, call, branch))) return null;
  const baseIsRemote = base.ref !== base.name;
  const saved = !remotes || baseIsRemote || none(await call(landedArgs.baseAhead(top, base.ref)));
  return { saved };
}
