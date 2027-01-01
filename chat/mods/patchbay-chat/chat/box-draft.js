import { hc } from "herdr";
import { isSuggestion } from "../box-style.js";
import { agentBox } from "../restart.js";
import { HeldSet } from "../busy-hold.js";
import { styledScreenOf } from "./styled-screen.js";

const LOOK_HELD_MS = 15000, SCREEN_LINES = "40";
const looking = new HeldSet(LOOK_HELD_MS);
const isOnOtherMachine = (addr) => addr.includes("/");

export async function draftOn(addr, kind, screen) {
  const words = agentBox(kind, screen);
  if (!words || isOnOtherMachine(addr)) return null;
  const isQuiet = isSuggestion(await styledScreenOf(addr), (text) => agentBox(kind, text));
  return isQuiet === false ? words : null;
}

async function draftNow({ addr, kind, drafted }) {
  const r = await hc(["read", addr, "--lines", SCREEN_LINES]).catch(() => null);
  if (!r) return drafted;
  return agentBox(kind, r.stdout) === drafted ? drafted : draftOn(addr, kind, r.stdout);
}

const isLeft = (chat, msg) => chat.queueOf(msg.addr).includes(msg) && !msg.sending && !msg.removed;

export function waitForDraft(chat, msg, cx) {
  if (looking.has(msg.addr)) return;
  looking.add(msg.addr);
  chat.sentAt.set(msg.addr, Date.now());
  cx.spawn(async (cx) => {
    const words = await draftNow(msg).catch(() => msg.drafted);
    looking.delete(msg.addr);
    if (!isLeft(chat, msg)) return;
    msg.drafted = words;
    if (words) return;
    delete msg.drafted;
    chat.sentAt.set(msg.addr, 0);
    cx.notify();
  });
}
