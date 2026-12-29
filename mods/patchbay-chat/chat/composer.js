import { TextareaState } from "gpui-base";
import { shared, nextCommand, appHome, pickFiles } from "herdr";
import * as attach from "../attach.js";
import * as slash from "../slash.js";
import { enterOk, fileLines, clean } from "../queue.js";
import { DEBUG, SENDREQ, RESTARTREQ, restarting } from "./shared.js";
import { bindNavKeys } from "./nav.js";
import { boundOnce, inFieldsOf, keysIn } from "./keys.js";
import { changedPart } from "../edges.js";
import { draftStore } from "./draft-swap.js";

const PASTE_KEPT_IN_BOX = { chars: 8192, lines: 200 };
const MAX_BOX_ROWS = 8;
const ENTER_ADDS_ITS_LINE_MS = 30;
const WENT = new Set(["now", "queue"]);
const LIST_KEYS = [["up", "pb_chat_slash_up"], ["down", "pb_chat_slash_down"], ["tab", "pb_chat_slash_take"], ["escape", "pb_chat_slash_close"]];
const bindListKeys = boundOnce(keysIn(inFieldsOf("pb_chat_slash"), LIST_KEYS));

const linesIn = (text) => text.split("\n").length;

export function bigPaste(was, now) {
  const chars = now.length - was.length, lines = linesIn(now) - linesIn(was);
  if (chars <= PASTE_KEPT_IN_BOX.chars && lines <= PASTE_KEPT_IN_BOX.lines) return null;
  const { start, wasTo, nowTo } = changedPart(was, now);
  return { pasted: now.slice(start, nowTo), rest: was.slice(0, start) + was.slice(wasTo) };
}

function leaveInBox(chat, words) {
  chat.box.set_value(words);
  chat.lastValue = words;
}

async function attachAsFile(chat, words, cx) {
  const file = await attach.textFile(words);
  if (!file) return;
  chat.addFiles([file]);
  chat.say(chat.tk.text.pastedAsFile);
  cx.notify();
}

function takeFileAddresses(chat, value) {
  const { paths, rest } = fileLines(value);
  if (!paths.length) return;
  chat.addFiles(attach.paths(paths));
  leaveInBox(chat, rest);
}

function boxChanged(chat, cx) {
  const value = chat.box.value(), big = bigPaste(chat.lastValue ?? "", value);
  chat.lastValue = value;
  chat.typedAt = Date.now();
  chat.beatSoon();
  if (big) {
    leaveInBox(chat, big.rest);
    cx.spawn((later) => attachAsFile(chat, big.pasted, later));
    return;
  }
  takeFileAddresses(chat, value);
  chat.slashSel = 0;
  chat.sizeBox();
  cx.notify();
}

async function attachClipboard(chat, cx) {
  const files = await attach.fromClipboard().catch(() => []);
  if (!files.length) return;
  chat.addFiles(files);
  cx.notify();
}

function boxFocused(chat, focused, cx) {
  chat.focused = focused;
  cx.timer.after(0, () => chat.publishDebug());
  cx.notify();
}

function listenToBox(chat) {
  const heard = {
    submit: (e, cx) => { if (!e?.shift) chat.enter(cx); },
    focus: (_e, cx) => boxFocused(chat, true, cx),
    blur: (_e, cx) => boxFocused(chat, false, cx),
    change: (_e, cx) => boxChanged(chat, cx),
    paste_other: (_e, cx) => { cx.spawn((later) => attachClipboard(chat, later)); },
  };
  for (const [event, act] of Object.entries(heard)) chat.box.on(event, act);
}

function onceEnterAddedItsLine(chat, cx, fix) {
  cx.timer.after(ENTER_ADDS_ITS_LINE_MS, () => {
    const value = chat.box.value(), fixed = fix(value);
    if (fixed !== value) chat.box.set_value(fixed);
  });
}

const COMMAND_NAP_MS = 5000;

async function settledAcrossNaps(promise, cx) {
  let settled = false, wake = () => {};
  const mark = () => { settled = true; wake(); };
  promise.then(mark, mark);
  const nap = () => new Promise((resolve, reject) => {
    wake = resolve;
    cx.sleep(COMMAND_NAP_MS).then(resolve, reject);
  });
  while (!settled) await nap();
  return promise;
}

async function pollCommands(cx, onCommand) {
  for (;;) {
    const command = await settledAcrossNaps(nextCommand(), cx);
    cx.spawn(async (cx) => {
      await onCommand(command, cx);
      cx.notify();
    });
  }
}

async function chatCommand(chat, c, cx) {
  if (DEBUG && c === "send") await chat.sendFromFile(cx);
  else if (DEBUG && c === "restart") await chat.restartFromFile();
  else if (c === "models") chat.toggleModels();
  else if (c === "focus" || c === "side-focus") chat.focusCommand(c);
}

function commandLoop(chat, cx) {
  cx.spawn((cx2) => pollCommands(cx2, (c, cx3) => chatCommand(chat, c, cx3)));
}

const emptyBoxState = () => ({
  files: [], queues: new Map(), sentAt: new Map(), goneAt: new Map(),
  cmds: [], cmdsFor: null, slashSel: 0, slashOff: null,
  note: null, ans: null, ansNote: null, stopping: false,
  reqAt: shared(SENDREQ)?.at ?? 0, restartSeen: shared(RESTARTREQ)?.at ?? 0,
});

export const composerMethods = {
  composerInit(cx) {
    this.box = TextareaState.new({ placeholder: "" });
    this.box.set_rows(1);
    listenToBox(this);
    bindListKeys(cx);
    bindNavKeys(cx);
    Object.assign(this, emptyBoxState());
    commandLoop(this, cx);
    this.prunedAt = Date.now();
    attach.prune();
    this.drafts = draftStore(`${appHome()}/data/patchbay/chat-drafts`);
    this.draftKey = null;
    this.draftSig = "";
  },

  enter(cx) {
    const now = Date.now();
    if (!enterOk(this.enterAt, now)) return;
    this.enterAt = now;
    const words = this.box.value().trim(), command = this.chosenCommand();
    if (command && words !== `/${command.name}`) {
      this.pick(command, cx);
      onceEnterAddedItsLine(this, cx, () => `/${command.name} `);
    } else if (this.hint && !words && !this.files.length) this.sendHint(cx);
    else this.sendBox(cx);
  },

  goes(message, cx) {
    return !restarting.has(this.addr) && WENT.has(this.send(message, cx));
  },

  sendHint(cx) {
    if (this.goes({ text: this.hint, files: [] }, cx)) this.hint = null;
    else this.sayRefused();
    cx.notify();
  },

  sendBox(cx) {
    const text = clean(this.box.value());
    if (this.goes({ text, files: this.files }, cx)) {
      this.emptyBox();
      onceEnterAddedItsLine(this, cx, (value) => (value.trim() ? value : ""));
      this.toNewest();
      this.placeSeen();
    } else {
      this.rememberEnter(text);
      onceEnterAddedItsLine(this, cx, (value) => (value === `${text}\n` ? text : value));
    }
    cx.notify();
  },

  emptyBox() {
    this.hint = null;
    this.setBox("", []);
    if (this.draftKey) this.drafts.clear(this.draftKey);
  },

  addFiles(list) {
    for (const file of list ?? []) {
      if (file?.path && !this.files.some((have) => have.path === file.path)) this.files.push(file);
    }
  },

  async askForFiles() {
    const chosen = await pickFiles({ prompt: this.tk.text.pickTitle, multiple: true }).catch(() => undefined);
    if (chosen === undefined) this.say(this.tk.text.pickFailed, true);
    if (!chosen?.length) return;
    this.addFiles(attach.paths(chosen));
    this.box.focus();
  },

  pickFiles(cx) {
    if (this.picking) return;
    this.picking = true;
    cx.spawn(async (later) => {
      try { await this.askForFiles(); } finally {
        this.picking = false;
        later.notify();
      }
    });
  },

  suggestions() {
    const value = clean(this.box.value()), word = slash.typing(value);
    const wanted = this.focused && word !== null && value !== this.slashOff;
    return wanted ? slash.match(this.cmds, word) : [];
  },

  chosenCommand() {
    const list = this.suggestions();
    return list[Math.min(this.slashSel, list.length - 1)] ?? null;
  },

  pick({ name }, cx) {
    this.slashOff = `/${name} `;
    this.box.set_value(this.slashOff);
    this.box.focus();
    cx.notify();
  },

  sizeBox() {
    const measured = this.lineH && this.textH ? Math.round(this.textH / this.lineH) : 1;
    const lines = Math.min(Math.max(1, measured), MAX_BOX_ROWS);
    const spare = Boolean(this.lineH) && measured <= MAX_BOX_ROWS, look = `${lines}|${spare}`;
    if (look === this.boxKey) return;
    Object.assign(this, { boxKey: look, boxSpare: spare });
    this.box.set_rows(lines + (spare ? 1 : 0));
    if (this.pinned) this.stick = true;
  },

  takeKeys() {
    this.focusAsked = (this.focusAsked ?? 0) + 1;
    this.box.focus();
    this.publishDebug();
  },
};
