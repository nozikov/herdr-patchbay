import { agents, terminals, sessionRows } from "../live.js";
import { SILENT_AFTER_MS, silentWord, seenSilent } from "../silent.js";
import { agentInFront } from "./target.js";

const reported = (addr) => agents().find((x) => x.address === addr) ?? null;
const terminalAt = (addr) => terminals().find((x) => x.address === addr);

function ownTurn(chat, addr) {
  const tasks = addr === chat.addr && chat.phase === "ready" ? chat.conv?.tasks : null;
  return tasks ? { word: tasks.turn, lastAt: tasks.lastAt } : null;
}

export const silentMethods = {
  isSilent(addr) {
    const t = reported(addr) ? null : terminalAt(addr);
    return Boolean(t) && typeof t.status !== "string" && agentInFront(t);
  },

  statusOf(addr) {
    const a = reported(addr);
    if (a) return a.status ?? null;
    const t = terminalAt(addr);
    if (typeof t?.status === "string") return this.side ? t.status : null;
    return agentInFront(t) ? this.silentStatus(addr, t) : null;
  },

  silentStatus(addr, t) {
    const seen = (this.silentSeen ??= new Map()), now = Date.now();
    const mine = seenSilent(seen.get(addr), t.foreground?.pid, now);
    seen.set(addr, mine);
    if (now - mine.at < SILENT_AFTER_MS) return null;
    const row = sessionRows().find((r) => r.address === addr) ?? null;
    return silentWord({ row, turn: ownTurn(this, addr), since: t.status_ms ?? t.created_ms ?? 0 });
  },

  isLive(addr) {
    return Boolean(reported(addr)) || agentInFront(terminalAt(addr)) || (Boolean(this.side) && this.statusOf(addr) !== null);
  },
};
