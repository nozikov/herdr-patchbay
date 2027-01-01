const ESC = "\u001b";
const BELL = "\u0007";
const SEQUENCE = new RegExp(`${ESC}(?:\\[([0-9;:?<=>]*)[ -/]*([@-~])|\\][^${BELL}${ESC}]*(?:${BELL}|${ESC}\\\\)|[^\\[\\]])`, "y");
const SUGGESTION_GREYS = new Set(["38;2;95;95;95", "38;5;8", "90"]);
const PLAIN = Object.freeze({ dim: false, inverse: false, ink: null });
const SWITCHES = new Map([["0", PLAIN], ["", PLAIN], ["2", { dim: true }], ["22", { dim: false }], ["7", { inverse: true }], ["27", { inverse: false }], ["39", { ink: null }]]);
const LONG_COLORS = new Map([["5", 3], ["2", 5]]);
const IS_INK = /^(3[0-7]|9[0-7])$/;
const TAKES_COLOR = new Set(["38", "48", "58"]);

function plainCodes(params) {
  return params.split(";").flatMap((code) => {
    if (!code.includes(":")) return [code];
    const [kind, form, ...rest] = code.split(":");
    return TAKES_COLOR.has(kind) ? [kind, form, ...rest.filter(Boolean).slice(0, (LONG_COLORS.get(form) ?? 2) - 2)] : [];
  });
}

function restyled(style, codes) {
  let now = style;
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i], size = TAKES_COLOR.has(code) ? LONG_COLORS.get(codes[i + 1]) ?? 1 : 1;
    if (code === "38") now = { ...now, ink: codes.slice(i, i + size).join(";") };
    else if (IS_INK.test(code)) now = { ...now, ink: code };
    else now = { ...now, ...SWITCHES.get(code) };
    i += size - 1;
  }
  return now;
}

const isQuiet = ({ dim, ink }) => dim || SUGGESTION_GREYS.has(ink);
const gap = (count) => Array.from({ length: Number(count) || 1 }, () => ({ sign: " ", style: PLAIN }));

export function styledRows(painted) {
  const rows = [[]];
  let style = PLAIN, at = 0;
  while (at < painted.length) {
    SEQUENCE.lastIndex = at;
    const found = painted[at] === ESC ? SEQUENCE.exec(painted) : null;
    if (found) {
      const [all, params = "", verb] = found;
      if (verb === "m") style = restyled(style, plainCodes(params));
      if (verb === "C") rows.at(-1).push(...gap(params));
      at += all.length;
      continue;
    }
    const sign = String.fromCodePoint(painted.codePointAt(at));
    if (sign === "\n") rows.push([]);
    else if (sign !== "\r" && sign !== ESC) rows.at(-1).push({ sign, style });
    at += sign.length;
  }
  return rows;
}

const textOf = (row) => row.map(({ sign }) => sign).join("");
const isBlank = (row) => !textOf(row).trim();

function cellsOf(row, words) {
  const text = textOf(row), from = text.lastIndexOf(words);
  return from < 0 ? null : row.slice([...text.slice(0, from)].length).slice(0, [...words].length);
}

function wordsFrom(rows, start, lines) {
  const cells = [];
  let at = start;
  for (const line of lines) {
    while (cells.length && at < rows.length && isBlank(rows[at])) at++;
    const here = at < rows.length ? cellsOf(rows[at], line) : null;
    if (!here) return null;
    cells.push(...here);
    at++;
  }
  return cells;
}

function lastPlaceOf(rows, lines) {
  for (let start = rows.length - 1; start >= 0; start--) {
    const cells = wordsFrom(rows, start, lines);
    if (cells) return cells;
  }
  return null;
}

export function isSuggestion(painted, readWords) {
  if (typeof painted !== "string" || !painted.includes(`${ESC}[`)) return null;
  const rows = styledRows(painted), words = readWords(rows.map(textOf).join("\n"));
  if (!words) return words === "" ? true : null;
  const cells = lastPlaceOf(rows, words.split("\n").map((line) => line.trim()).filter(Boolean));
  if (!cells) return null;
  const letters = cells.filter(({ sign }) => sign.trim());
  const beyondCursor = letters[0].style.inverse ? letters.slice(1) : letters;
  return beyondCursor.length > 0 && beyondCursor.every(({ style }) => isQuiet(style));
}
