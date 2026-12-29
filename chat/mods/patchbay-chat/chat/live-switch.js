import { hc } from "herdr";
import { adapterFor } from "../agents/index.js";
import { sendBusy } from "../queue.js";
import { pickOk } from "../agent.js";
import { switchRefusal } from "../restart.js";
import { restarting } from "./shared.js";

async function done(args) {
  const r = await hc(args);
  if (r?.code !== 0) throw new Error(String(r?.stderr ?? "").trim() || "hc");
}

async function screenWithoutHistory(addr) {
  const r = await hc(["read", addr]);
  return r?.code === 0 ? r.stdout : null;
}

const terminalOf = (addr, cx) => ({
  read: () => screenWithoutHistory(addr),
  send: (words) => done(["send", addr, "--", words]),
  startSend: (words) => { done(["send", addr, "--", words]).catch(() => {}); },
  keys: (list) => done(["keys", addr, ...list]),
  sleep: (ms) => cx.sleep(ms),
  now: () => Date.now(),
});

function refusalNow(chat, addr) {
  const sending = sendBusy(chat.queues.get(addr), chat.sentAt.get(addr) ?? 0, Date.now());
  return switchRefusal({ status: chat.settledStatus(), fgArgv: chat.t?.foreground?.argv, busy: restarting.has(addr), sending });
}

function showOutcome(chat, addr, r, what) {
  if (!r.ok) {
    if (r.reason === "notSwitched") chat.noSwitch.add(addr);
    chat.restartSay(addr, r.reason, { why: r.why ?? "" }, { warn: true, open: true, until: 0 });
    return;
  }
  if (addr === chat.addr && chat.conv) chat.conv.meta = { ...chat.conv.meta, ...r.meta, at: Date.now(), aliasAt: Date.now() };
  chat.restartSay(addr, "switched", { what });
}

export const liveSwitchMethods = {
  switchesLive() {
    const ad = adapterFor(this.kind);
    return Boolean(ad?.daemon?.model || (ad?.switchModel && !this.noSwitch.has(this.addr)));
  },

  switchModel(pick, cx) {
    const addr = this.addr, run = this.running(), ad = adapterFor(this.kind);
    if (!addr) return;
    if (!run) { this.restartSay(addr, "notReady", {}, { warn: true }); cx.notify(); return; }
    if (!pickOk(run.menu, pick)) return;
    const why = refusalNow(this, addr);
    if (why) { this.restartSay(addr, why, {}, { warn: true }); cx.notify(); return; }
    const what = this.pickWords(run.menu, pick.model, pick.effort);
    const name = run.menu.models.find((m) => m.id === pick.model).name;
    restarting.add(addr);
    this.restartSay(addr, "switching", { what }, { busy: true, until: 0 });
    cx.notify();
    cx.spawn(async (cx) => {
      let r;
      try {
        r = await ad.switchModel(terminalOf(addr, cx), { ...pick, name });
      } catch (e) {
        r = { ok: false, reason: "failed", why: String(e?.message ?? e).split("\n")[0].slice(0, 120) };
      } finally {
        restarting.delete(addr);
      }
      showOutcome(this, addr, r, what);
      cx.notify();
    });
  },
};
