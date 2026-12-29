import { atLeast } from "./compare.js";

const DOC = /\.(md|markdown|txt)$/i;
export const isDoc = (path) => DOC.test(String(path ?? "").split("/").pop());

function withDotsResolved(path) {
  const out = [];
  for (const part of String(path).split("/")) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return `/${out.join("/")}`;
}

export function ownFile(path, home) {
  if (!home) return false;
  const p = withDotsResolved(path), own = withDotsResolved(`${home}/.claude`);
  return p === own || p.startsWith(`${own}/`);
}

const entryKey = (file) => `${file.at}\n${file.path}`;
const isShown = (shown) => (typeof shown === "function" ? shown() : shown);

export function createdToOpen(seen, files, { fresh, shown, home, boot }) {
  const next = new Set(seen ?? []);
  let open = null;
  for (const f of files ?? []) {
    const k = entryKey(f);
    if (next.has(k)) continue;
    next.add(k);
    if (fresh && !atLeast(f.at, boot)) continue;
    if (isDoc(f.path) && !ownFile(f.path, home)) open = f;
  }
  if (open && !isShown(shown)) open = null;
  return { seen: next, open };
}

export const SOON = 3000, YOUNG = 60000, QUIET_SAFETY = 300000;

export function rereadEvery({ status, turnState, watched }, safety) {
  const mayWriteUnseen = !watched || status === "working" || turnState === "running";
  return mayWriteUnseen ? safety : QUIET_SAFETY;
}

export function lookDue(log, now, safety) {
  if (!log.lookedAt) return true;
  const every = log.lookedAt - log.since < YOUNG ? SOON : safety;
  return now - log.lookedAt >= every;
}
