import * as fs from "fs/promises";
import { appHome, setShared } from "herdr";
import { sessionRows } from "../live.js";
import { lettersOf, keyOfLetter } from "../letters.js";
import { cardOf, recordIn } from "../report-card.js";
import { MENU_ACT } from "./shared.js";
import { itemsHeld } from "./far.js";

export const LOOK_AGAIN_MS = 5000;
const MAY_STILL_COME_MS = 60000;
export const LOOKS_AT_ONCE = 60;
const CARDS_MAX = 4000;

const fileOf = (key) => `${appHome()}/data/patchbay/report-cards/${key}.json`;

async function readCard(chat, { key, at }, cx) {
  const askedAt = Date.now();
  const text = await fs.readFile(fileOf(key), "utf8").catch(() => null);
  const record = text === null ? null : recordIn(text);
  if (!record && askedAt - at < MAY_STILL_COME_MS) return;
  chat.letterCards.set(key, record);
  if (record) cx.notify();
}

function* reportsFromTheNewest(items) {
  for (let i = items.length - 1; i >= 0; i--) {
    const x = items[i];
    if (x.kind !== "user" || x.from) continue;
    for (const letter of lettersOf(x) ?? []) if (letter.kind === "report") yield { key: keyOfLetter(letter), at: x.at ?? 0 };
  }
}

function dueNow(items, waits) {
  const due = [];
  for (const one of reportsFromTheNewest(items)) {
    if (waits(one.key)) due.push(one);
    if (due.length === LOOKS_AT_ONCE) break;
  }
  return due;
}

export function reportRows(chat, id, list, at) {
  const news = list.some((letter) => letter.notice);
  return list.flatMap((letter, n) => {
    const row = { id: n ? `${id}:r${n}` : id, card: chat.letterCard(letter), at };
    const open = chat.opened.has(row.id), last = n === list.length - 1;
    const head = { kind: "report", ...row, text: letter.text, count: n ? 0 : list.length, news, first: n === 0, last: last && !open, open };
    return open ? [head, { kind: "reportopen", id: `${row.id}:open`, of: row.id, card: row.card, at, text: row.card.more.join("\n"), last }] : [head];
  });
}

export const letterCardMethods = {
  letterCardsSoon(cx) {
    this.letterCards ??= new Map();
    this.letterCardsAsked ??= new Map();
    if (this.letterCards.size > CARDS_MAX) this.letterCards.clear();
    const now = Date.now(), asked = this.letterCardsAsked;
    for (const [key, at] of asked) if (now - at >= LOOK_AGAIN_MS) asked.delete(key);
    for (const one of dueNow(itemsHeld(this), (key) => !this.letterCards.has(key) && !asked.has(key))) {
      asked.set(one.key, now);
      cx.spawn((cx) => readCard(this, one, cx));
    }
  },

  letterCard(letter) {
    const record = this.letterCards?.get(letter.key) ?? null;
    if (letter.card?.record !== record) letter.card = { record, card: cardOf(letter, record) };
    return letter.card.card;
  },

  openLetterSession({ session }) {
    if (!session) return;
    const { id, address, name } = session;
    const stillThere = address && sessionRows().some((r) => r.address === address && r.name === name);
    setShared(MENU_ACT, { name: "openAsked", kind: "session", id, address: stillThere ? address : null, sessionName: name, at: Date.now() });
  },
};
