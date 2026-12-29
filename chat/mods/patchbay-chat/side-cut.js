import { parse, time } from "./agents/words.js";

function lineIfNew({ kind, off, data }, { cut, first }) {
  const settled = (cut !== null && off <= cut) || (first !== null && off >= first);
  return kind === "line" && !settled ? parse(data) : null;
}

function findCut(records, at, known, isPrompt) {
  const found = { cut: known?.cut ?? null, first: known?.first ?? null };
  for (const record of records) {
    const line = lineIfNew(record, found), written = time(line?.timestamp);
    if (written && written <= at) found.cut = record.off;
    else if (written && isPrompt(line)) found.first = record.off;
  }
  return found;
}

export function sinceCut(records, at, known = {}, isPrompt = () => false) {
  const { cut, first } = findCut(records, at, known, isPrompt);
  const own = first === null ? [] : records.filter(({ off }) => off >= first);
  return { records: cut === null ? records : own, cut, first };
}
