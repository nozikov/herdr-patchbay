const RULE = /^─{10,}$/;
const NAMED_RULE = /^─{10,}(\s.*\S\s─+)?$/;
const DASHES = /^╌{10,}$/;
const FOOTER = /^ (?:.* · )?esc to cancel(?: · tab to amend)?$/i;
const MORE_ABOVE = /^ ↑ \d+ more lines?$/;
const OPTION = /^ (❯| ) (\d)\. (\S.*)$/;
const OPTION_REST = /^ {6}\S/;
const QUESTION_START = /^ Do you want /;
const QUESTION = /^Do you want .+\?$/;
const HINT_AT_RIGHT = /\s{3,}\S.*$/;
const BAR = /^ │ ?/;
const CLOCK = /^ ⚠ .*automatically block this request in (\d+:\d\d)/;
const OPTIONS_MIN = 2;
const QUESTION_LINES_MAX = 4;

function linesOf(text) {
  const ls = String(text).replace(/\u00a0/g, " ").split("\n").map((l) => l.trimEnd()).filter((l) => !l.startsWith("[hc]"));
  const dropBlank = () => { while (ls.length && !ls.at(-1)) ls.pop(); };
  dropBlank();
  if (NAMED_RULE.test(ls.at(-1) ?? "")) { ls.pop(); dropBlank(); }
  return ls;
}

const lastWhere = (ls, end, test) => { for (let i = end - 1; i >= 0; i--) if (test(ls[i])) return i; return -1; };
const skipBlank = (ls, end) => { let i = end; while (i > 0 && !ls[i - 1]) i--; return i; };

function optionsAbove(ls, end) {
  let from = end;
  while (from > 0 && (OPTION.test(ls[from - 1]) || OPTION_REST.test(ls[from - 1]))) from--;
  const rows = [];
  for (const l of ls.slice(from, end)) {
    const m = OPTION.exec(l);
    if (m) rows.push({ cursor: m[1] === "❯", n: Number(m[2]), label: m[3] });
    else if (!rows.length) return null;
    else rows.at(-1).label += ` ${l.trim()}`;
  }
  const fine = rows.length >= OPTIONS_MIN && rows.every((r, i) => r.n === i + 1) && rows.filter((r) => r.cursor).length === 1
    && /^Yes\b/.test(rows[0].label) && /^No\b/.test(rows.at(-1).label);
  return fine ? { from, labels: rows.map((r) => r.label) } : null;
}

function questionAbove(ls, end) {
  const from = lastWhere(ls, end, (l) => QUESTION_START.test(l));
  if (from < 0 || end - from > QUESTION_LINES_MAX || ls.slice(from, end).includes("")) return null;
  const text = ls.slice(from, end).map((l) => l.trim()).join(" ");
  return QUESTION.test(text) ? { from, text } : null;
}

function reasons(ls) {
  const at = ls.findIndex((l) => CLOCK.test(l));
  let past = at;
  if (at >= 0) do { past++; } while (past < ls.length && ls[past]);
  const told = at < 0 ? ls : [...ls.slice(0, at), ...ls.slice(past)];
  return { left: at < 0 ? null : CLOCK.exec(ls[at])[1], why: told.map((l) => l.replace(BAR, "").trim()).filter(Boolean) };
}

const codeLine = (l) => (BAR.test(l) ? l.replace(BAR, "") : l.replace(/^ /, ""));

function headOf(ls, top) {
  const rule = lastWhere(ls, top, (l) => RULE.test(l));
  const [title, ...about] = rule < 0 ? [] : ls.slice(rule + 1, top).map((l) => l.trim()).filter(Boolean);
  return title ? { title: title.replace(HINT_AT_RIGHT, ""), about } : null;
}

export function read(text) {
  if (typeof text !== "string") return null;
  const ls = linesOf(text);
  if (!FOOTER.test(ls.at(-1) ?? "")) return null;
  let end = skipBlank(ls, ls.length - 1);
  const cut = MORE_ABOVE.test(ls[end - 1] ?? "");
  if (cut) end = skipBlank(ls, end - 1);
  const options = optionsAbove(ls, end);
  const question = options && questionAbove(ls, skipBlank(ls, options.from));
  const bottom = question ? lastWhere(ls, question.from, (l) => DASHES.test(l)) : -1;
  if (bottom < 0) return null;
  const top = lastWhere(ls, bottom, (l) => DASHES.test(l)), head = cut || top < 0 ? null : headOf(ls, top);
  return {
    title: head?.title ?? null, about: head?.about ?? [], whole: Boolean(head), code: ls.slice(top + 1, bottom).map(codeLine), width: ls[bottom].length,
    ...reasons(ls.slice(bottom + 1, question.from)), question: question.text, options: options.labels,
  };
}
