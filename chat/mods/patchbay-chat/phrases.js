export function say(text, key, params) {
  const s = String(text?.[key] ?? key);
  return params ? s.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(params, k) ? String(params[k]) : m)) : s;
}

export function debugOf(addr, path, focused = false, asked = 0, more = {}) {
  const value = { addr: addr ?? null, path: path ?? null, focused: focused === true, asked: Number(asked) || 0,
    shown: more?.shown === true, pane: more?.pane === true, drew: more?.drew === true, renderError: typeof more?.renderError === "string" ? more.renderError : null };
  return { value, json: JSON.stringify(value) };
}

function pluralForm(n, lang) {
  if (lang === "ru") {
    const d = n % 10, h = n % 100;
    if (d === 1 && h !== 11) return "one";
    if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return "few";
    return "many";
  }
  return n === 1 ? "one" : "many";
}

function oneDecimalUnder100(x, dec) {
  const s = x >= 100 ? String(Math.round(x)) : String(Math.round(x * 10) / 10);
  return s.replace(".", dec);
}

export function turnLine(ms, tokens, text, lang) {
  const s = Math.max(0, Math.floor(ms / 1000));
  let time;
  if (s < 60) time = say(text, "turn.sec", { s });
  else if (s < 3600) time = say(text, "turn.min", { m: Math.floor(s / 60), s: s % 60 });
  else time = say(text, "turn.hour", { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60) });
  const n = Math.max(0, Math.round(Number(tokens) || 0));
  if (!n) return time;
  const dec = String(text?.["turn.dec"] ?? ".");
  const count = n < 1000 ? say(text, `turn.tokens.${pluralForm(n, lang)}`, { n })
    : say(text, "turn.tokens.many", { n: n < 999500 ? say(text, "turn.k", { n: oneDecimalUnder100(n / 1000, dec) }) : say(text, "turn.M", { n: oneDecimalUnder100(n / 1e6, dec) }) });
  return say(text, "turn.line", { time, tokens: count });
}

export function subsCount(running, done, text, lang) {
  return running > 0 ? say(text, `subs.running.${pluralForm(running, lang)}`, { n: running }) : say(text, "subs.done", { n: done });
}

export function talksCount(running, resting, text, lang) {
  return running > 0 ? say(text, `subs.running.${pluralForm(running, lang)}`, { n: running }) : say(text, "talks.resting", { n: resting });
}

export const commandsLeftWords = (n, text, lang) => say(text, `left.${pluralForm(n, lang)}`, { n });

export const letterCount = (n, text, lang) => say(text, `reports.${pluralForm(n, lang)}`, { n });

export function elapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const WORDS_MARK = "\u0000";

export function quotedFirst(text, quote, words) {
  return say(text, "side.quoteMsg", { quote, text: words });
}

export function quotePrefix(text, quote) {
  if (!quote) return "";
  const full = quotedFirst(text, quote, WORDS_MARK);
  const at = full.indexOf(WORDS_MARK);
  return at < 0 ? "" : full.slice(0, at);
}
