import { adapterFor } from "../agents/index.js";
import { restarting } from "./shared.js";
import { asksAfterUpdate, slateHolds, slateSays, updatingTo } from "./slate-watch.js";

const NEW_TALK = "slate.clear", UPDATE = "slate.update";
const ASKS = "slate.asks", SLATE = "slate.";
const WAITED_FOR = new Set([ASKS, "enter.opening", "enter.starting", NEW_TALK, UPDATE]);
const NO_AGENT = "enter.noAgent";
const PHASE_KEYS = { finding: "enter.opening", ended: NO_AGENT, unsupported: NO_AGENT };

const newTalkStarts = (chat) => slateHolds(chat.addr) && chat.isLive(chat.addr) && chat.phase !== "ended" && chat.busy() !== "blocked";

function reasonOf(chat) {
  const { addr, phase, kind } = chat;
  if (addr && updatingTo(addr) !== null) return asksAfterUpdate(addr) ? ASKS : UPDATE;
  if (addr && restarting.has(addr)) return "enter.restarting";
  if (!addr && !chat.awaitsAgent()) return NO_AGENT;
  if (newTalkStarts(chat)) return NEW_TALK;
  if (phase === "none") return adapterFor(kind)?.choices ? "enter.pick" : "enter.notFound";
  if (PHASE_KEYS[phase]) return PHASE_KEYS[phase];
  if (chat.busy() === "blocked") return "enter.asks";
  return chat.isLive(addr) ? "enter.starting" : NO_AGENT;
}

export const refusedMethods = {
  willGoLater() {
    return WAITED_FOR.has(reasonOf(this));
  },

  sayRefused(waitMs = 0) {
    const key = reasonOf(this), goesLater = WAITED_FOR.has(key);
    if (goesLater && waitMs) this.say(key.startsWith(SLATE) ? slateSays(this.addr, this.tk.text, key) : this.tk.text[key], false, waitMs);
    else this.say(this.tk.text[goesLater ? "enter.notYet" : key], true);
  },
};
