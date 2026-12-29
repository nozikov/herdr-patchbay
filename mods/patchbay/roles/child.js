import { div } from "gpui-kit";
import { props, closeOverlay, hc } from "herdr";
import { run, terminals, agents } from "./now.js";
import { hold } from "../lib/hold.js";
import { t, formatAge } from "../lib/i18n.js";
import { killTarget, goTarget, screenTail, terminalChild } from "../lib/children.js";
import { subagentSteps } from "../lib/claude-tasks.js";
import { childPeekView } from "../ui/children.js";
import { fileSize, readRange } from "../io.js";
import { placedTerminals } from "./placed.js";
import { tok, TERMINAL_KILL } from "./shared.js";
import { showRuns, showTab } from "./open-tab.js";

const CHILD_TICK_MS = 2000;
const CHILD_READ_TIMEOUT_MS = 5000;
const SUBAGENT_LOG_TAIL_BYTES = 262144;
const SUBAGENT_STEPS_SHOWN = 8;
const READ_HELD_MS = 15000;

async function readTerminal(cw, k, timeout) {
  if (!terminals().some((x) => x.address === k.address && (!x.state || x.state === "live"))) {
    cw.closed = true;
    closeOverlay(props().overlay);
    return;
  }
  const r = await Promise.race([hc(["read", k.address]).catch(() => null), timeout()]);
  if (r?.code === 0) cw.steps = screenTail(r.stdout).map((text) => ({ text, at: "" }));
}

async function readTask(cw, k, timeout) {
  const read = async () => {
    const size = await fileSize(k.log);
    if (size === null) return null;
    return subagentSteps(await readRange(k.log, Math.max(0, size - SUBAGENT_LOG_TAIL_BYTES), size), SUBAGENT_STEPS_SHOWN);
  };
  const r = await Promise.race([read().catch(() => null), timeout()]);
  if (!r) return;
  const now = Date.now();
  cw.steps = r.steps.map((s) => ({ text: t(cw.lang, `chat.doing.${s.activity.key}`, s.activity.params), at: s.at ? formatAge(cw.lang, now - s.at) : "" }));
  cw.done = r.done;
}

function childState(k, cw, term) {
  if (term) return terminalChild(term, agents().find((x) => x.address === k.address)).state;
  if (k.kind === "task" && cw.done) return "done";
  return k.state;
}

export const childMethods = {
  initChild(cx) {
    const p = props() ?? {};
    const child = p.child && typeof p.child === "object" && typeof p.child.id === "string" ? p.child : null;
    const session = p.session && typeof p.session === "object" ? p.session : {};
    this.cw = { lang: p.lang ?? "en", dark: p.dark !== false, density: p.density, session, child, steps: [], done: false,
      closed: false };
    if (!child) return;
    cx.spawn(async (cx) => this.childRead(cx));
    this.cwTimer = cx.timer.every(CHILD_TICK_MS, (cx) => { cx.spawn(async (cx) => this.childRead(cx)); });
  },

  async childRead(cx) {
    const cw = this.cw, k = cw?.child;
    if (!k || cw.closed) return;
    const reading = hold(cw, "read", READ_HELD_MS);
    if (!reading) return;
    try {
      const timeout = () => cx.sleep(CHILD_READ_TIMEOUT_MS).then(() => null);
      if (k.kind === "terminal") await readTerminal(cw, k, timeout);
      else if (k.log) await readTask(cw, k, timeout);
    } finally { reading.free(); }
    if (!cw.closed) cx.notify();
  },

  childStop() {
    const cw = this.cw;
    const target = killTarget(terminals(), cw.session?.address ?? null, cw.child?.address ?? null);
    if (target) run(TERMINAL_KILL, { terminal: target });
    closeOverlay(props().overlay);
  },

  childOpen() {
    const cw = this.cw, k = cw.child;
    const own = props().overlay;
    if (k?.kind === "terminal") showRuns(goTarget(placedTerminals(), agents(), k.address));
    else if (cw.session?.tab) showTab(cw.session.tab);
    closeOverlay(own);
  },

  renderChild() {
    const cw = this.cw, k = cw.child;
    const tk = tok(cw.dark, cw.density);
    if (!k) return div().id("pb-peek");
    const term = k.kind === "terminal" ? terminals().find((x) => x.address === k.address) : null;
    return childPeekView({ id: k.id, name: k.name, state: childState(k, cw, term), kind: k.kind, what: k.what, parent: cw.session?.name ?? "", task: k.task, steps: cw.steps,
      canClose: k.kind === "terminal" && Boolean(killTarget(terminals(), cw.session?.address ?? null, k.address)) }, tk, cw.lang, {
      close: () => closeOverlay(props().overlay),
      open: () => this.childOpen(),
      stop: () => this.childStop(),
    });
  },
};
