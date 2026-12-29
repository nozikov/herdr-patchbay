import { setShared, shared, notify, knownAgents, hc } from "herdr";
import { focused, terminals, spaces, layout, run } from "./now.js";
import { HeldSet } from "../lib/hold.js";
import { currentRow } from "../lib/jump.js";
import { isBareId } from "../lib/live.js";
import { t } from "../lib/i18n.js";
import { agentFlags } from "../lib/models.js";
import { SIDE_LABEL, SIDE_PROMPT, newConvId, sideAgent, panelOf, sideAddress } from "../lib/side.js";
import { quoteCut, rowsFor, lastFree } from "../lib/side-records.js";
import { takeActs } from "./side-acts.js";
import { CMD_TICK, SIDE_STATE, LAYOUT_SELECT, LAYOUT_SHOW, LAYOUT_HIDE, TERMINAL_KILL } from "./shared.js";

const PANEL_BODY = "panel-body";
const SIDE_FOCUS = "patchbay-chat.side-focus";
const RECORD_HEX = 8;
const LAUNCH_HELD_MS = 90000;

async function forkAddress(job, argv) {
  try {
    const r = await hc(["run", "--json", "--bg", "--no-parent", "--no-notify", "--label", `${SIDE_LABEL}=${job.row.id}`,
      ...(job.cwd ? ["--cwd", job.cwd] : []), "--", ...argv]);
    const addr = r?.code === 0 ? sideAddress(r.stdout) : null;
    if (!addr) console.log(`patchbay: side: hc run gave no address (code ${r?.code}): ${String(r?.stderr ?? "").trim()}`);
    return addr;
  } catch (e) {
    console.log(`patchbay: side: hc run failed: ${e?.message ?? e}`);
    return null;
  }
}

async function agentRun(key) {
  let programs = [];
  try { programs = await knownAgents(); } catch (e) {
    console.log(`patchbay: side: knownAgents failed: ${e?.message ?? e}`);
  }
  const found = programs.find((p) => p?.key === key && p.installed !== false)?.run;
  return found?.length ? found : [key];
}

function lineOf(view, job, program) {
  const agent = sideAgent(job.row.agent), flags = agentFlags(job.row.agent, view.config?.chat);
  if (job.record) return agent.resume(program, flags, job.record.conv, SIDE_PROMPT);
  return agent.fork(program, flags, job.row.id, job.conv, SIDE_PROMPT);
}

const parentOf = (row) => ({ parent: row.id, parentAddr: row.address, name: row.name || row.task || "", agent: row.agent });
const rowOfEntry = (e) => ({ id: e.parent, address: e.parentAddr, name: e.name, agent: e.agent });

export const listOnly = (row) => ({ id: null, addr: null, conv: null, ...parentOf(row), title: "", quote: "", startedAt: 0,
  saved: false, resumed: false, rows: [] });

function entryOf(job, addr, startedAt) {
  const r = job.record;
  if (r) {
    return { id: r.id, addr, conv: r.conv, ...parentOf(job.row), title: r.title, quote: r.quote, startedAt: r.cutAt,
      saved: true, resumed: true, rows: [] };
  }
  return { id: `${startedAt}-${newConvId().slice(0, RECORD_HEX)}`, addr, conv: job.conv, ...parentOf(job.row), title: "",
    quote: job.quote, startedAt, saved: false, resumed: false, rows: [] };
}

const failed = (view) => notify({ title: t(view.config?.language, "side.failed"), level: "error" });

function convKnown(view, row) {
  if (!isBareId(row.id)) return true;
  failed(view);
  return false;
}

function startFailed(view, job) {
  failed(view);
  const kept = view.sideDoc && rowsFor(view.sideDoc, job.row.id, new Set()).length > 0;
  if (!kept) { view.dropSide(job.tab); return; }
  view.setBranches({ ...view.sideBranches(), [job.tab]: listOnly(job.row) });
  if (focused()?.tab === job.tab) view.showSide(job.tab);
}

async function launch(view, job, cx) {
  const { tab } = job;
  try {
    const program = await agentRun(job.row.agent);
    const startedAt = Date.now();
    const addr = await forkAddress(job, lineOf(view, job, program));
    if (view.sideCancelled?.has(tab)) { if (addr) killFork(view, { addr, parent: job.row.id }); return; }
    if (!addr) { startFailed(view, job); return; }
    (view.sideLaunched ??= new Map()).set(addr, Date.now());
    view.setBranches({ ...view.sideBranches(), [tab]: entryOf(job, addr, startedAt) });
    if (focused()?.tab !== tab) return;
    view.showSide(tab);
    cx.timer.after(CMD_TICK, () => run(SIDE_FOCUS));
  } finally {
    view.sideStarting.delete(tab);
    view.sideOpening.delete(tab);
    view.sideCancelled?.delete(tab);
  }
}

function forkable(view, f) {
  const row = currentRow(view.keysRows().rows, f);
  return sideAgent(row?.agent) && row.id && row.address ? row : null;
}

function busyIn(branches, opening, tab) {
  const shown = Object.entries(branches).filter(([k, e]) => k !== tab && e?.id).map(([, e]) => e.id);
  const coming = [...(opening ?? new Map())].filter(([k]) => k !== tab).map(([, id]) => id);
  return new Set([...shown, ...coming]);
}

function withRows(doc, branches, opening) {
  if (!doc) return branches;
  return Object.fromEntries(Object.entries(branches).map(([tab, e]) =>
    [tab, { ...e, rows: rowsFor(doc, e?.parent, busyIn(branches, opening, tab)) }]));
}

function killFork(view, e) {
  if (!e?.addr) return;
  const fork = terminals().find((x) => x?.address === e.addr);
  if (!fork || fork.parent || fork.labels?.[SIDE_LABEL] !== e.parent) return;
  (view.sideKilled ??= new Set()).add(e.addr);
  run(TERMINAL_KILL, { terminal: e.addr });
}

export const sideMethods = {
  side(cx) {
    const f = focused();
    takeActs(this, cx);
    if (!f?.tab || this.sideStarting?.has(f.tab)) return;
    if (this.sideBranches()[f.tab]) { this.toggleShown(f.tab, cx); return; }
    const row = this.sideRowHere(f);
    if (!row) return;
    const record = lastFree(this.sideDoc, row.id, this.sideBusy(f.tab));
    if (record) this.openBranch(f.tab, record, cx);
    else this.startBranch(f.tab, { quote: "" }, cx);
  },

  sideNew(cx) {
    const f = focused();
    takeActs(this, cx);
    if (!f?.tab || this.sideStarting?.has(f.tab)) return;
    const row = this.sideRowHere(f);
    if (row) this.startBranch(f.tab, { quote: "", row }, cx);
  },

  toggleShown(tab, cx) {
    const now = panelOf(layout());
    if (now && !now.hidden && now.active === "side") { this.hideSide(tab); return; }
    this.showSide(tab);
    cx.timer.after(CMD_TICK, () => run(SIDE_FOCUS));
  },

  focusedRow(tab) {
    const f = focused();
    const row = f?.tab === tab ? forkable(this, f) : null;
    return row && !isBareId(row.id) ? row : null;
  },

  sideRowHere(f) {
    if (!this.sideDoc || !panelOf(layout())) return null;
    const row = forkable(this, f);
    if (!row) return null;
    if (spaces().find((s) => s.id === f.space)?.machine) { notify({ title: t(this.config?.language, "side.remote") }); return null; }
    return convKnown(this, row) ? row : null;
  },

  replyRow(a) {
    if (!this.sideDoc || !panelOf(layout()) || typeof a.addr !== "string") return null;
    const row = (this.keysRows().rows ?? []).find((r) => r?.address === a.addr && r.tab === a.tab);
    if (!row?.id || !sideAgent(row.agent)) return null;
    if (spaces().find((s) => s.tabs?.some((x) => x?.id === a.tab))?.machine) { notify({ title: t(this.config?.language, "side.remote") }); return null; }
    return convKnown(this, row) ? row : null;
  },

  sideJob(tab, given = null) {
    const e = this.sideBranches()[tab], f = focused();
    const here = f?.tab === tab;
    const row = given ?? (e ? (this.keysRows().rows ?? []).find((r) => r?.id === e.parent) ?? rowOfEntry(e) : here && forkable(this, f));
    if (!row || !sideAgent(row.agent) || isBareId(row.id)) return null;
    return { tab, row, cwd: row.cwd ?? (here ? f.cwd : null) };
  },

  openBranch(tab, record, cx) {
    const job = this.sideJob(tab);
    if (job) this.launchSide({ ...job, record }, cx);
  },

  startBranch(tab, start, cx) {
    const job = this.sideJob(tab, start?.row);
    if (!job) return;
    const conv = sideAgent(job.row.agent).presetConv ? newConvId() : null;
    this.launchSide({ ...job, conv, quote: quoteCut(start?.quote) }, cx);
  },

  launchSide(job, cx) {
    if (this.sideStarting?.has(job.tab)) return;
    (this.sideStarting ??= new HeldSet(LAUNCH_HELD_MS)).add(job.tab);
    this.sideCancelled?.delete(job.tab);
    this.sideOpening ??= new Map();
    if (job.record) this.sideOpening.set(job.tab, job.record.id);
    this.holdSide(job.tab);
    cx.spawn(() => launch(this, job, cx));
  },

  holdSide(tab) {
    const branches = this.sideBranches(), e = branches[tab];
    if (!e?.addr) return;
    killFork(this, e);
    this.sideLaunched?.delete(e.addr);
    this.setBranches({ ...branches, [tab]: listOnly(rowOfEntry(e)) });
  },

  sideBusy(tab) { return busyIn(this.sideBranches(), this.sideOpening, tab); },
  sideBranches() { return shared(SIDE_STATE)?.branches ?? {}; },
  setBranches(branches) { setShared(SIDE_STATE, { at: Date.now(), branches: withRows(this.sideDoc, branches, this.sideOpening) }); },

  showSide(tab, remember = true) {
    const now = panelOf(layout());
    if (!now) return;
    this.sidePanels ??= new Map();
    if (remember && now.active !== "side") this.sidePanels.set(tab, now);
    run(LAYOUT_SELECT, { stack: PANEL_BODY, child: "side" });
    run(LAYOUT_SHOW, { id: "panel" });
  },

  restorePanel(tab) {
    const now = panelOf(layout());
    if (now?.active !== "side") return;
    const was = this.sidePanels?.get(tab) ?? { hidden: true, active: "files" };
    run(LAYOUT_SELECT, { stack: PANEL_BODY, child: was.active && was.active !== "side" ? was.active : "files" });
    if (was.hidden) run(LAYOUT_HIDE, { id: "panel" });
  },

  hideSide(tab) {
    if (this.sideStarting?.has(tab)) (this.sideCancelled ??= new Set()).add(tab);
    const e = this.sideBranches()[tab];
    if (!e) return;
    killFork(this, e);
    this.dropSide(tab);
  },

  dropSide(tab) {
    const { [tab]: gone, ...rest } = this.sideBranches();
    if (!gone) return;
    this.sideLaunched?.delete(gone.addr);
    this.setBranches(rest);
    if (focused()?.tab === tab) this.restorePanel(tab);
    this.sidePanels?.delete(tab);
  },
};
