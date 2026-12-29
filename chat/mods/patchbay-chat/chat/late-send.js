import { hc, exec, shared } from "herdr";
import { BINDINGS } from "../binding.js";
import { judge, landed, traceIn } from "../arrival.js";
import { terminalNow } from "./foreground.js";

const LOOK_WAITS_MS = [2000, 3000, 5000, 8000, 12000, 15000, 15000];
const SCREEN_LINES = "40";
const NO_FILE = 3;
const LOG_END = 'n=$(date +%s); [ -f "$1" ] || exit 3; echo "$n"; tail -c 1048576 "$1"';

const logPathOf = (chat, addr) => (addr === chat.addr ? chat.tail?.path : null) ?? shared(BINDINGS)?.[addr]?.path ?? null;
const landedHere = (chat, msg, sent) => !msg.machine && msg.addr === chat.addr && landed(chat.conv, sent);

async function traceOf(path, msg, sent) {
  if (!path) return "nolog";
  const r = await exec("sh", ["-c", LOG_END, "log", path], { on: msg.machine }).catch(() => null);
  if (r?.code === NO_FILE) return "nolog";
  const text = String(r?.stdout ?? ""), seconds = Number(text.slice(0, text.indexOf("\n")));
  if (r?.code !== 0 || !seconds) return "unread";
  const since = sent.at + (msg.machine ? seconds * 1000 - Date.now() : 0);
  return traceIn(text, sent.typed, since) || (msg.files.length > 0 && traceIn(text, msg.text, since)) ? "found" : "none";
}

async function look(chat, msg, sent) {
  if (landedHere(chat, msg, sent)) return "sent";
  const { term } = await terminalNow(msg.addr);
  const screen = term ? (await hc(["read", msg.addr, "--lines", SCREEN_LINES]).catch(() => null))?.stdout ?? null : null;
  return judge(msg.kind, sent, { term, screen, trace: await traceOf(logPathOf(chat, msg.addr), msg, sent) });
}

const inTheBox = (verdict) => verdict === "stuck" || verdict === "boxed";
const pressEnter = (addr) => hc(["keys", addr, "enter"]).catch(() => null);

export async function settleLate(chat, msg, sent, cx) {
  const T = chat.tk.text;
  let last = null, entered = false;
  for (const wait of LOOK_WAITS_MS) {
    await cx.sleep(wait);
    msg.stepAt = Date.now();
    const now = await look(chat, msg, sent);
    if (now === "sent" || (entered && (now === "unsure" || now === "absent"))) return { code: 0 };
    if (now === last && now === "absent") return { absent: true };
    if (now === last && now === "stuck") {
      entered = true;
      await pressEnter(msg.addr);
    }
    last = now;
  }
  return inTheBox(last) ? { refused: T.leftInBox, doubt: true, boxed: true } : { refused: T.maybeSent, doubt: true };
}
