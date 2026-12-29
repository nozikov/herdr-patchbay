import { matches, plan, ownOf } from "./questions.js";

export const OWN_MAX = 500;
const RUNS_AS_COMMAND = /^[/!]/;
const hasControlChar = (s) => [...s].some((ch) => { const c = ch.charCodeAt(0); return c === 127 || (c < 32 && !"\t\n\r".includes(ch)); });
export function ownWords(text) {
  const raw = String(text ?? "");
  const words = raw.replace(/\s+/g, " ").trim();
  if (hasControlChar(raw) || RUNS_AS_COMMAND.test(words)) return null;
  return words && words.length <= OWN_MAX ? words : null;
}

function reviewAnswers(state, list, join) {
  return list.map((q, step) => {
    if (!q.multi && ownOf(state)[step]) return ownWords(state.other[step]);
    return join((state.picks[step] ?? []).map((i) => q.options[i]?.label ?? ""));
  });
}

function stepActs(state, q, step) {
  const picks = state.picks[step] ?? [];
  const own = ownOf(state)[step] && String(state.other[step] ?? "").trim();
  if (q.multi) {
    if (own || !picks.length) return null;
    return q.options.map((_o, index) => ({ type: "tick", step, index, on: picks.includes(index) }));
  }
  if (own) {
    const text = ownWords(state.other[step]);
    return text ? [{ type: "other", step }, { type: "type", step, text }] : null;
  }
  return picks.length === 1 ? [{ type: "pick", step, index: picks[0] }] : null;
}

function stepsActs(flow, state, list) {
  const acts = [], last = list.length - 1;
  for (let step = 0; step <= last; step++) {
    const own = stepActs(state, list[step], step);
    if (!own) return null;
    acts.push(...own);
    if (!flow.advances(list[step]) && step < last) acts.push({ type: "next", step, want: [...state.picks[step]] });
  }
  return acts;
}

export function actsFor(ad, state, ask) {
  const flow = ad?.questions?.flow;
  const list = Array.isArray(ask?.questions) ? ask.questions : [];
  if (!flow || !list.length || !state || state.id !== ask.id) return null;
  const acts = stepsActs(flow, state, list), last = list.length - 1;
  if (!acts) return null;
  if (!flow.reviews(list)) return flow.advances(list[last]) ? acts : null;
  if (!flow.advances(list[last])) acts.push({ type: "submit", step: last, want: [...state.picks[last]] });
  acts.push({ type: "confirm", step: last, answers: reviewAnswers(state, list, flow.join) });
  return acts;
}

function textRowReady(ad, screen, ask, d, act) {
  const k = plan(ad, screen, ask, act.step ?? 0, { type: "other" });
  return k && !k.length && !d.multi && ownWords(act.text) === act.text ? [] : null;
}

function keysFor(ad, screen, ask, act) {
  const step = act.step ?? 0;
  const d = typeof screen === "string" ? ad?.questions?.read(screen) ?? null : null;
  if (!d) return null;
  if (act.type === "type") return textRowReady(ad, screen, ask, d, act);
  if (act.type === "submit") return d.review ? null : plan(ad, screen, ask, step, act);
  if (act.type === "confirm") return d.review ? plan(ad, screen, ask, step, { type: "submit", answers: act.answers }) : null;
  return plan(ad, screen, ask, step, act);
}

const DIRECT_SUBMIT_LOOKS = 2;

async function submitDirectly(io, ad, ask, act, sent) {
  for (let look = 0; look < DIRECT_SUBMIT_LOOKS; look++) {
    const screen = look ? await io.read() : act.screen;
    const keys = keysFor(ad, screen, ask, act);
    if (!keys) return false;
    await io.keys(keys);
    sent.push(keys);
    if (keys.join() === ad.questions.keys.submit.join()) return "done";
  }
  return false;
}

async function runOne(io, ad, ask, act, sent) {
  const screen = await io.read();
  if (act.type === "submit" && ad?.questions?.read(screen)?.direct) return submitDirectly(io, ad, ask, { ...act, screen }, sent);
  const keys = keysFor(ad, screen, ask, act);
  if (!keys) return false;
  if (act.type === "type") {
    if (typeof io.type !== "function") return false;
    await io.type(act.text, act.step ?? 0);
    sent.push(["type", act.text]);
  } else if (keys.length) {
    await io.keys(keys);
    sent.push(keys);
  }
  return true;
}

export async function runActs(io, ad, ask, acts) {
  const sent = [];
  for (let i = 0; i < (acts ?? []).length; i++) {
    const went = await runOne(io, ad, ask, acts[i], sent).catch(() => false);
    if (!went) return { sent, stopped: i };
    if (went === "done") break;
  }
  return { sent, stopped: null };
}

const atFirstQuestion = (d) => (d.step === null ? d.untouched : d.step === 0);
const unseenTicks = (d) => d.multi && (Boolean(d.typed) || Boolean(d.ownTicked) || d.options.includes(null));

export function fits(ad, screen, ask) {
  const list = Array.isArray(ask?.questions) ? ask.questions : [];
  const d = list.length && ad?.questions && typeof screen === "string" ? ad.questions.read(screen) : null;
  if (!d || d.review || !atFirstQuestion(d) || d.steps !== list.length || unseenTicks(d)) return false;
  return matches(d, list[0]) && list.every((q, j) => j === 0 || !matches(d, q));
}
