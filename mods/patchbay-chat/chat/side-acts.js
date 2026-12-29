import { say } from "../phrases.js";
import { ACTED_MS } from "../ui/look.js";
import { branchKey } from "./shared.js";
import { adapterFor } from "../agents/index.js";

const ideaWord = (kind) => (adapterFor(kind)?.sidePrompt === true ? "side.ideaMsg" : "side.ideaCmd");

function actTarget(chat, what) {
  if (what === "idea") return chat.addr;
  return what === "main" ? chat.branch?.parentAddr : null;
}

export const sideActMethods = {
  act(what, bar, cx) {
    const T = this.tk.text, key = `${branchKey(this.branch)} ${bar.id} ${what}`;
    if (this.acting?.has(key)) return;
    const start = Array.from(String(bar.text ?? "").replace(/\s+/g, " ").trim()).slice(0, 80).join("");
    const to = actTarget(this, what);
    const text = what === "idea" ? say(T, ideaWord(this.kind), { start }) : `${T["side.fromBranch"]}\n${bar.text}`;
    const msg = this.sendTo(to, text, cx);
    if (msg) (this.acting ??= new Map()).set(key, { msg: msg.id, addr: to, state: "going" });
  },

  actWord(bar, what) {
    const a = this.acting?.get(`${branchKey(this.branch)} ${bar.id} ${what}`);
    if (!a) return null;
    const T = this.tk.text;
    if (a.state === "sent") return T["side.sent"];
    return this.queues.get(a.addr)?.find((m) => m.id === a.msg)?.sending ? T["side.sending"] : T["side.queued"];
  },

  actResult(msg, r) {
    for (const [k, a] of this.acting ?? []) {
      if (a.msg !== msg.id) continue;
      if (r?.code === 0) { a.state = "sent"; a.until = Date.now() + ACTED_MS; return; }
      const m = this.queueOf(msg.addr).find((x) => x.id === msg.id);
      if (m && !m.failed) return;
      if (m) this.unqueue(m);
      this.acting.delete(k);
      this.say(this.tk.text[m?.doubt ? "maybeSent" : "side.notSent"], true);
    }
  },

  actTick(now, cx) {
    for (const [k, a] of this.acting ?? []) {
      if (a.state === "sent") { if (now > a.until) { this.acting.delete(k); cx.notify(); } continue; }
      if (this.queues.get(a.addr)?.some((m) => m.id === a.msg)) continue;
      this.acting.delete(k);
      this.say(this.tk.text["side.notSent"], true);
      cx.notify();
    }
  },

  barAlways(bar) {
    return Boolean(this.side && bar?.side === "agent");
  },
};
