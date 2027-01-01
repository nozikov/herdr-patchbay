import { hc } from "herdr";
import { boxWords, lastTouched, readsBox } from "../lib/sleep-rules.js";
import { afterSpace } from "../lib/box-probe.js";
import { screenOf } from "../io.js";
import { DRAFT, FREE, UNSEEN, UNSURE, lookInBox } from "./box-look.js";

const SETTLE_MS = 1000;
const NOT_NOW = new Set(["working", "waiting"]);

const press = (address, key) => hc(["keys", address, key, "--json"]).then((r) => r?.code === 0, () => false);

function untouched(view, { id, address, onScreen }) {
  const s = view.sessions().find((x) => x.id === id);
  return Boolean(s) && s.address === address && (onScreen || !s.shown) && !s.blocking && !NOT_NOW.has(s.state);
}

const touchedAt = (view, id) => lastTouched(view.sessions().find((s) => s.id === id) ?? {}, view.store?.records?.[id]);

function firstLook(view, { id, asksAgain }, words) {
  if (asksAgain) return true;
  view.boxProbes ??= new Map();
  const touched = touchedAt(view, id), was = view.boxProbes.get(id);
  if (was?.words === words && was.touched === touched) return false;
  for (const known of view.boxProbes.keys()) if (!view.live.some((a) => a.id === known)) view.boxProbes.delete(known);
  view.boxProbes.set(id, { words, touched });
  return true;
}

async function pressAndTakeBack(view, target, before, cx) {
  if (!await press(target.address, "space")) return "unreadable";
  await cx.sleep(SETTLE_MS);
  const seen = afterSpace(before, boxWords(target.agent, await screenOf(target.address)));
  if (seen === "changed" || !untouched(view, target)) return "typed";
  if (!await press(target.address, "backspace")) return "unreadable";
  if (seen !== "suggestion") return seen === "draft" ? "typed" : "unreadable";
  await cx.sleep(SETTLE_MS);
  const left = boxWords(target.agent, await screenOf(target.address));
  if (left === null) return "unreadable";
  return (left === "" || left === before) && untouched(view, target) ? "empty" : "typed";
}

const SEEN = new Map([[FREE, "empty"], [DRAFT, "typed"], [UNSEEN, "unreadable"]]);

export async function boxWithoutSuggestion(view, target, cx) {
  if (!readsBox(target.agent)) return "unreadable";
  const { look, words } = await lookInBox(target.agent, target.address);
  return look === UNSURE ? askWithKey(view, target, words, cx) : SEEN.get(look);
}

export async function askWithKey(view, target, words, cx) {
  if (!untouched(view, target) || !firstLook(view, target, words)) return "typed";
  return pressAndTakeBack(view, target, words, cx);
}
