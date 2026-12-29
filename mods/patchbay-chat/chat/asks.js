import { InputState } from "gpui-base";
import * as fs from "fs/promises";
import { appHome, exec, shared, setShared } from "herdr";
import { ownerAsks, sessionRows } from "../live.js";
import { asksOf, openedAsk, nextAfter, postedNow, POSTED_LOST_MS } from "../asks.js";
import { MENU_ACT, PREFS } from "./shared.js";

const VERDICT_KEPT_MS = 10000;
const REDRAW_SLACK_MS = 50;
const HEX = 16, HEX_CHARS = 8;
let posts = 0;

const verdictName = (at) => `${at}-${++posts}-${Math.floor(Math.random() * HEX ** HEX_CHARS).toString(HEX).padStart(HEX_CHARS, "0")}`;

async function postVerdict(addr, args) {
  const at = Date.now(), dir = `${appHome()}/data/patchbay/agent-asks`;
  const file = `${dir}/${verdictName(at)}.json`;
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(`${file}.tmp`, JSON.stringify({ kind: "verdict", terminal: addr, args, at, until: at + VERDICT_KEPT_MS }));
  await exec("mv", [`${file}.tmp`, file]);
}

const keyOf = (world, id) => `${world}/${id}`;
const newestAt = (asks) => asks.reduce((at, a) => Math.max(at, a.at), 0);

function dropGone(chat, world, asks) {
  const kept = new Set(asks.map((a) => keyOf(world, a.id)));
  for (const map of [chat.askInputs, chat.askPosted]) {
    for (const key of map.keys()) {
      if (!key.startsWith(`${world}/`) || kept.has(key)) continue;
      map.get(key).release?.();
      map.delete(key);
    }
  }
}

function makeAskInput(chat, id, key) {
  const input = InputState.new({ placeholder: chat.tk.text["asks.own"] });
  input.on("submit", (_e, cx) => chat.answerOwner(id, input.value(), cx));
  chat.askInputs.set(key, input);
}

export const asksMethods = {
  initAsks() {
    this.askInputs = new Map();
    this.askPosted = new Map();
    this.askChosen = new Map();
    this.askSeenAt = new Map();
  },

  askWorld() {
    if (this.side || !this.addr || !ownerAsks()) return null;
    return sessionRows().find((r) => r.address === this.addr)?.coordinates ?? null;
  },

  asksShown(cx) {
    const world = this.askWorld();
    const asks = asksOf(ownerAsks(), world);
    if (!world) return null;
    dropGone(this, world, asks);
    if (!asks.length) return null;
    const folded = shared(PREFS)?.asksFolded === true;
    if (!folded || !this.askSeenAt.has(world)) this.askSeenAt.set(world, newestAt(asks));
    const opened = folded ? null : openedAsk(asks, this.askChosen.get(world));
    if (opened && !opened.answer) this.askInputSoon(opened.id, keyOf(world, opened.id), cx);
    const now = Date.now(), last = asks.at(-1);
    return { asks, folded, now, opened: opened?.id ?? null, input: opened ? this.askInputs.get(keyOf(world, opened.id)) ?? null : null,
      fresh: last.at > this.askSeenAt.get(world) ? last : null, posted: (ask) => postedNow(ask, this.askPosted.get(keyOf(world, ask.id)), now) };
  },

  asksSig() {
    const world = this.askWorld(), asks = asksOf(ownerAsks(), world);
    if (!asks.length) return "";
    return shared(PREFS)?.asksFolded === true ? "folded" : `${openedAsk(asks, this.askChosen.get(world))?.id}:${asks.map((a) => `${a.id}${a.answer ? "a" : ""}`)}`;
  },

  askInputSoon(id, key, cx) {
    if (this.askInputs.has(key) || this.askInputAsked === key || !cx) return;
    this.askInputAsked = key;
    cx.timer.after(0, (cx) => {
      this.askInputAsked = null;
      if (!this.askInputs.has(key)) makeAskInput(this, id, key);
      cx.notify();
    });
  },

  foldAsks(folded) {
    setShared(PREFS, { ...shared(PREFS), asksFolded: folded });
  },

  chooseAsk(id, opened) {
    this.askChosen.set(this.askWorld(), opened === id ? null : id);
  },

  tellVerdict(action, id, text, cx) {
    const world = this.askWorld(), key = keyOf(world, id), at = Date.now();
    const ask = asksOf(ownerAsks(), world).find((a) => a.id === id);
    const had = ask && postedNow(ask, this.askPosted.get(key), at);
    if (!ask || (had && !had.lost)) return;
    this.askPosted.set(key, { at, text, action });
    const addr = this.addr;
    cx.spawn(async (cx) => {
      try { await postVerdict(addr, { action, id, text }); } catch (e) { console.log(`patchbay-chat: the owner's word was not written: ${e?.message ?? e}`); }
      await cx.sleep(POSTED_LOST_MS + REDRAW_SLACK_MS);
      cx.notify();
    });
    cx.notify();
  },

  answerOwner(id, text, cx) {
    const words = String(text ?? "").trim(), world = this.askWorld();
    if (!words || !world) return;
    this.tellVerdict("answer", id, words, cx);
    this.askChosen.set(world, nextAfter(asksOf(ownerAsks(), world), id) ?? undefined);
    this.box.focus();
  },

  openAskedSession(ask) {
    const { id, address, name } = ask.session;
    setShared(MENU_ACT, { name: "openAsked", kind: "session", id, address, sessionName: name, at: Date.now() });
  },
};
