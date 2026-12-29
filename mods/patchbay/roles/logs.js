import { home, setShared } from "herdr";
import { layout, run } from "./now.js";
import { isBareId, isLogOf, sameFacts } from "../lib/live.js";
import { planRead, takeLines, utf8Length, byteBefore, grownSince } from "../lib/tail.js";
import { claudeParser } from "../lib/claude-log.js";
import { codexParser } from "../lib/codex-log.js";
import { piParser } from "../lib/pi-log.js";
import { antigravityParser } from "../lib/antigravity-log.js";
import { createdToOpen, lookDue } from "../lib/created.js";
import { stackActive } from "../lib/view.js";
import { findLog, fileSize, readRange, readFromByte, readFirstLine } from "../io.js";
import { SAFETY, SLICE_MS, FILES_OPEN, FILES_WAKE, PERF, LAYOUT_SELECT, LAYOUT_SHOW } from "./shared.js";

const FIRST_READ_TAIL_BYTES = 524288;
const GROWTH_READ_BYTES = 4194304;
const PERF_ROWS_KEPT = 2000;
const NOTHING_NEW = null;
const FIND_MS = 40000;
const noStep = () => {};
const GONE = Symbol("the log is gone");

const stopsAtLineEnd = (log, plan, lines) => lines.length > 0 || (!plan.fresh && log.atLineEnd === true);

async function grownLog(log, cx, reach) {
  if (!log.offset || !log.atLineEnd) return null;
  reach("reading what the log grew by");
  const tethered = await readFromByte(log.path, byteBefore(log.offset));
  const counting = () => reach(`counting ${tethered?.length ?? 0} letters the log grew by`);
  counting();
  return grownSince(log.offset, tethered, GROWTH_READ_BYTES, async () => { await cx.sleep(0); counting(); });
}

async function measuredLog(log, offset, reach = noStep) {
  reach("measuring the log");
  const size = await fileSize(log.path);
  if (size === null) return GONE;
  const plan = planRead(offset === null ? null : { offset }, size, FIRST_READ_TAIL_BYTES, GROWTH_READ_BYTES);
  if (!plan) return NOTHING_NEW;
  reach("reading a range of the log");
  return { plan, size, text: await readRange(log.path, plan.start, size) };
}

async function unreadOf(log, cx, reach) {
  const grown = await grownLog(log, cx, reach);
  if (!grown) return measuredLog(log, log.offset, reach);
  if (grown.replaced) return measuredLog(log, null, reach);
  return grown.text ? { plan: { start: log.offset, fresh: false }, size: grown.size, text: grown.text } : NOTHING_NEW;
}

function pathHit(view, a, log, paths) {
  for (const p of paths) {
    if (log?.path) {
      if (log.path === p || log.path.startsWith(`${p}/`)) { view.counts.watchHits++; return true; }
    } else if (log && isLogOf(a.agent, a.id, p)) {
      log.path = p;
      return true;
    }
  }
  return false;
}

function layoutHasPanel() {
  return stackActive(layout(), "panel-body") !== null;
}

function unreadLog(agent, since) {
  return { agent, path: null, since, lookedAt: 0, offset: null, atLineEnd: false, parser: null, meta: null, facts: null, created: null, read: false };
}

function logOf(view, id, a, started) {
  let log = view.logs.get(id);
  if (!log) {
    log = unreadLog(a.agent, started);
    view.logs.set(id, log);
  }
  return log;
}

async function findPathOf(log, a, id, started) {
  if (!lookDue(log, started, SAFETY)) return false;
  log.lookedAt = started;
  log.path = await findLog(a.agent, id);
  if (!log.path) { log.read = true; return false; }
  return true;
}

function parserOf(log, id) {
  if (log.agent === "codex") return codexParser();
  if (log.agent === "pi") return piParser(id, { partial: true });
  if (log.agent === "opencode") return piParser(id, { partial: true, agent: "opencode" });
  if (log.agent === "antigravity") return antigravityParser(id);
  return claudeParser(id, { partial: true });
}

async function startParser(log, id, plan) {
  log.parser = parserOf(log, id);
  let bytes = 0;
  if (log.agent === "codex" && plan.start > 0) {
    if (!log.meta) {
      const line = await readFirstLine(log.path, FIRST_READ_TAIL_BYTES);
      bytes += utf8Length(line);
      log.meta = line || null;
    }
    if (log.meta) log.parser.push(log.meta);
  }
  return bytes;
}

async function parseSlices(log, lines, cx, reach = noStep) {
  reach("parsing");
  let sliceAt = Date.now();
  let jsMs = 0;
  let maxSlice = 0;
  for (const line of lines) {
    if (Date.now() - sliceAt > SLICE_MS) {
      const ms = Date.now() - sliceAt;
      jsMs += ms; maxSlice = Math.max(maxSlice, ms);
      await cx.sleep(0);
      reach("parsing");
      sliceAt = Date.now();
    }
    log.parser.push(line);
  }
  return { jsMs, maxSlice, sliceAt };
}

function notePerf(view, timing, row) {
  const ms = Date.now() - timing.sliceAt;
  view.perf.push({ ...row, jsMs: timing.jsMs + ms, maxSlice: Math.max(timing.maxSlice, ms), totalMs: Date.now() - row.at });
  if (view.perf.length > PERF_ROWS_KEPT) view.perf.splice(0, view.perf.length - PERF_ROWS_KEPT);
}

export const logMethods = {
  async readConversation(agent, id, cx) {
    const now = Date.now(), log = unreadLog(agent, now);
    if (!(await findPathOf(log, { agent }, id, now))) return null;
    const unread = await measuredLog(log, null);
    if (unread === GONE || unread === NOTHING_NEW) return null;
    const { plan, size, text } = unread;
    await startParser(log, id, plan);
    await parseSlices(log, takeLines(plan, size, text).lines, cx);
    const facts = log.parser.facts();
    return facts ? { path: log.path, facts } : null;
  },

  changed(dir, paths) {
    if (!this.loaded) return;
    this.counts.watchBatches++;
    if (PERF) this.counts.lastPaths = [dir, paths.length, ...paths.slice(0, 4)];
    const all = paths.includes(dir);
    for (const a of this.live) {
      const log = this.logs.get(a.id);
      if (all || pathHit(this, a, log, paths)) this.request(a.id);
    }
  },

  async refresh(cx, id, reach = noStep) {
    if (isBareId(id)) return false;
    const a = this.live.find((x) => x.id === id);
    if (!a) return false;
    reach("finding the log", FIND_MS);
    const started = Date.now(), log = logOf(this, id, a, started);
    if (log.agent === "opencode" && log.path) await findLog(a.agent, id);
    if (!log.path && !(await findPathOf(log, a, id, started))) return false;
    const unread = await unreadOf(log, cx, reach);
    if (unread === GONE) { Object.assign(log, { path: null, offset: null, parser: null, meta: null }); return false; }
    if (unread === NOTHING_NEW) return false;
    const { plan, size, text } = unread;
    const bytes = size - plan.start + (plan.fresh ? await startParser(log, id, plan) : 0);
    const { lines, offset } = takeLines(plan, size, text);
    const timing = await parseSlices(log, lines, cx, reach);
    log.offset = offset;
    log.atLineEnd = stopsAtLineEnd(log, plan, lines);
    const facts = log.parser.facts();
    log.read = true;
    if (log.agent === "claude") this.openCreated(id, log, plan.fresh, facts);
    const changed = Boolean(facts) && !sameFacts(facts, log.facts);
    if (changed) log.facts = facts;
    if (PERF) notePerf(this, timing, { at: started, id: id.slice(0, 8), fresh: plan.fresh, lines: lines.length, bytes });
    return changed;
  },

  openCreated(id, log, fresh, facts) {
    const shown = () => this.snapshot().some((x) => x.id === id && x.shown);
    const { seen, open } = createdToOpen(log.created, facts?.createdFiles, { fresh, shown, home: home(), boot: this.boot });
    log.created = seen;
    if (!open || !layoutHasPanel()) return;
    run(LAYOUT_SELECT, { stack: "panel-body", child: "files" });
    run(LAYOUT_SHOW, { id: "panel" });
    setShared(FILES_OPEN, { path: open.path, sessionId: id, at: Date.now() });
    run(FILES_WAKE);
  },
};
