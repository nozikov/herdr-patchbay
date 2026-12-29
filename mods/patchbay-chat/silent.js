export const SILENT_AFTER_MS = 5000;

const TURN_WORDS = { running: "working", ended: "idle" };

const turnWord = (turn, since) => {
  const cutBefore = turn?.word === "running" && (turn.lastAt ?? 0) <= since;
  return cutBefore ? "idle" : TURN_WORDS[turn?.word] ?? null;
};

export function silentWord({ row, turn, since }) {
  if (row?.asking) return "blocked";
  return turnWord(turn, since) ?? (row?.state === "working" ? "working" : "idle");
}

export function seenSilent(was, pid, now) {
  return was && was.pid === pid ? was : { pid, at: now };
}
