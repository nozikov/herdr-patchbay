import { focused, terminals, spaces, layout, run } from "./now.js";
import { sideAgent, revived, plainResume, orphans, panelOf, deadBranches } from "../lib/side.js";
import { TERMINAL_KILL } from "./shared.js";
import { takeActs, retrySaves } from "./side-acts.js";

const FORK_START_GRACE_MS = 30000;

const stillStarting = (view, b) => Date.now() - (view.sideLaunched?.get(b?.addr) ?? b?.startedAt ?? 0) <= FORK_START_GRACE_MS;

function noteSeen(view, terms) {
  view.sideSeen ??= new Set();
  for (const x of terms) if (x?.address) view.sideSeen.add(x.address);
}

function endDead(view, { terms, tabs, justRead }) {
  const all = justRead ?? view.sideBranches();
  const dead = new Set(deadBranches(all, terms, tabs).filter((tab) => view.sideSeen.has(all[tab]?.addr) || !stillStarting(view, all[tab])));
  const twiceDead = [...dead].filter((tab) => view.sideDying?.has(tab));
  for (const tab of twiceDead) { dead.delete(tab); view.hideSide(tab); }
  view.sideDying = dead;
  return twiceDead.length ? view.sideBranches() : all;
}

const ranAsSide = (b, argv) => sideAgent(b?.agent ?? "claude")?.ours(argv) === true;

function noteRan(view, branches, terms) {
  view.sideRan ??= new Set();
  for (const b of Object.values(branches)) {
    if (b?.addr && ranAsSide(b, terms.find((x) => x?.address === b.addr)?.foreground?.argv)) view.sideRan.add(b.addr);
  }
}

function killLeftovers(view, branches, terms) {
  const seen = new Set();
  for (const x of [...orphans(terms, branches), ...revived(terms)]) {
    if (seen.has(x.address)) continue;
    const tab = Object.keys(branches).find((k) => branches[k]?.addr === x.address);
    if (tab && !plainResume(x)) continue;
    seen.add(x.address);
    if (view.sideKilled.has(x.address) || !view.sideCandidates?.has(x.address)) continue;
    if (tab) {
      if (view.sideRan.has(x.address) || !stillStarting(view, branches[tab])) view.hideSide(tab);
      continue;
    }
    view.sideKilled.add(x.address);
    run(TERMINAL_KILL, { terminal: x.address });
  }
  return seen;
}

function followPanel(view) {
  const tab = focused()?.tab ?? null, space = focused()?.space;
  if (tab === view.sideTab) return;
  const left = view.sideTab;
  const moved = view.sideTab !== undefined && space !== view.sideSpace;
  view.sideTab = tab;
  view.sideSpace = space;
  if (tab && view.sideBranches()[tab]) {
    if (panelOf(layout())?.active !== "side" || panelOf(layout())?.hidden) view.showSide(tab, !moved);
  } else if (!moved) view.restorePanel(left);
}

export const sideTickMethods = {
  sideTick(cx) {
    takeActs(this, cx);
    const justRead = retrySaves(this, cx);
    const terms = terminals();
    const tabs = spaces().length ? new Set(spaces().flatMap((s) => (s.tabs ?? []).map((x) => x.id))) : null;
    noteSeen(this, terms);
    const branches = endDead(this, { terms, tabs, justRead });
    this.sideKilled ??= new Set();
    noteRan(this, branches, terms);
    for (const tab of this.sideOpening?.keys() ?? []) if (!this.sideStarting?.has(tab)) this.sideOpening.delete(tab);
    this.sideCandidates = this.sideStarting?.size ? new Set() : killLeftovers(this, branches, terms);
    followPanel(this);
  },
};
