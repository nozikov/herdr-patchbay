import { shared } from "herdr";
import { sessionRows } from "../live.js";
import { TOLD } from "./shared.js";
import { postVerdict } from "./asks.js";

const waitsHere = (chat, { to, address }) => (address ? address === chat.addr : sessionRows().some((row) => row.id === to && row.address === chat.addr));

export const toldMethods = {
  toldTick(cx) {
    if (this.side || this.shown === false) return;
    const waiting = (shared(TOLD)?.waiting ?? []).filter((one) => waitsHere(this, one)), now = JSON.stringify(waiting);
    if (now === (this.toldSeen ?? "[]")) return;
    Object.assign(this, { toldSeen: now, toldWaiting: waiting });
    cx.notify();
  },

  pressTold(action, { key }, cx) {
    postVerdict(null, { action, id: key, at: Date.now() });
    this.toldWaiting = this.toldWaiting.map((one) => (one.key === key ? { ...one, cancelled: action === "untell" } : one));
    cx.notify();
  },
};
