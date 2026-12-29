const REPLACEMENT_CHAR = "\uFFFD";
const isHighSurrogate = (c) => c >= 0xd800 && c <= 0xdbff;

const ASCII_RUNS = /[^\u0080-\uffff]+/g;
const LETTERS_OF_AN_ENCODED_BYTE = "%FF".length;
export const COUNT_AT_ONCE = 262144;

export function utf8Length(s) {
  const whole = s.toWellFormed(), wide = whole.replace(ASCII_RUNS, "");
  return s.length - wide.length + encodeURIComponent(wide).length / LETTERS_OF_AN_ENCODED_BYTE;
}

async function utf8LengthInParts(s, pause) {
  let bytes = 0;
  for (let at = 0; at < s.length;) {
    if (at > 0) await pause();
    const end = Math.min(s.length, at + COUNT_AT_ONCE);
    const whole = end < s.length && isHighSurrogate(s.charCodeAt(end - 1)) ? end - 1 : end;
    bytes += utf8Length(s.slice(at, whole));
    at = whole;
  }
  return bytes;
}

export function planRead(prev, size, cap, growthCap = cap) {
  const from = Math.max(0, size - cap);
  if (!prev || size < prev.offset || size - prev.offset > growthCap) return { start: from, fresh: true };
  if (size === prev.offset) return null;
  return { start: prev.offset, fresh: false };
}

const LINE_END = "\n";

export function byteBefore(offset) {
  return offset;
}

export async function grownSince(offset, tethered, cap, pause) {
  if (typeof tethered !== "string" || !tethered) return null;
  if (tethered[0] !== LINE_END) return { replaced: true };
  const text = tethered.slice(1);
  if (text.length > cap) return null;
  const bytes = await utf8LengthInParts(text, pause);
  return bytes > cap ? null : { text, size: offset + bytes };
}

function bytesFrom(start, s) {
  let lead = 0;
  if (start > 0) while (lead < s.length && s[lead] === REPLACEMENT_CHAR) lead++;
  return lead + utf8Length(s.slice(lead));
}

export function takeLines(plan, size, text) {
  let body = text;
  let skipped = 0;
  if (plan.fresh && plan.start > 0) {
    const nl = body.indexOf("\n");
    if (nl < 0) return { lines: [], offset: size };
    skipped = nl + 1;
    body = body.slice(skipped);
  }
  const last = body.lastIndexOf("\n");
  if (last < 0) return { lines: [], offset: plan.fresh ? size : plan.start };
  const rest = body.slice(last + 1);
  const offset = rest.endsWith(REPLACEMENT_CHAR)
    ? plan.start + bytesFrom(plan.start, text.slice(0, skipped + last + 1))
    : size - utf8Length(rest);
  return { lines: body.slice(0, last).split("\n"), offset };
}
