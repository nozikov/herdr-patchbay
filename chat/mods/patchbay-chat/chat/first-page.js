import { exec, shared } from "herdr";
import { adapterFor } from "../agents/index.js";
import { BINDINGS } from "../binding.js";
import { SESSIONS } from "./shared.js";
import { showLog } from "./locate.js";

function rowOf(chat) {
  const row = shared(SESSIONS)?.rows?.find?.((r) => r?.address === chat.addr);
  return row?.id && !row.bare && !shared(BINDINGS)?.[chat.addr]?.manual ? row : null;
}

async function logOfTheRow(chat) {
  const row = rowOf(chat), script = adapterFor(row?.agent)?.logOf;
  if (!script) return null;
  const r = await exec("sh", ["-c", script, "log-of", row.id], { on: chat.machine }).catch(() => null);
  const path = String(r?.stdout ?? "").trim();
  return path.startsWith("/") ? { path, kind: row.agent } : null;
}

const mayShowBeforeLocate = (chat) => !chat.side && !chat.tail.path && chat.picking == null;

async function openKnownLog(chat, cx) {
  const addr = chat.addr;
  const found = await logOfTheRow(chat);
  if (!found || addr !== chat.addr || !mayShowBeforeLocate(chat)) return;
  showLog(chat, found, cx);
  await chat.pull(cx);
}

async function catchUp(chat, cx) {
  const addr = chat.addr;
  chat.catchUpDue = false;
  chat.enterLogDraft(chat.tail.path, cx);
  await chat.pull(cx);
  if (addr === chat.addr && chat.tail.path && chat.tail.start === null) await chat.pull(cx);
  if (addr === chat.addr && chat.shown) chat.placeDue = false;
}

export async function showAtOnce(chat, cx) {
  if (chat.catchUpDue) await catchUp(chat, cx);
  else if (mayShowBeforeLocate(chat)) await openKnownLog(chat, cx);
}

export const firstPageMethods = {
  async fillPage(cx) {
    if (!this.tail.short || this.far) return;
    const addr = this.addr;
    const filled = await this.earlierPage(cx);
    if (!filled || addr !== this.addr) return;
    this.phase = "ready";
    if (this.pinned) { this.anchor = null; this.reanchor = false; this.stick = true; }
    if (this.placeDue && this.shown) this.placeOpen(cx);
    cx.notify();
  },
};
