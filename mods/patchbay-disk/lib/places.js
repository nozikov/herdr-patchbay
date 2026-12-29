export const LSOF_ARGS = Object.freeze(["-n", "-P", "-w", "-d", "cwd", "-F", "pcn"]);

const obj = (value) => (value && typeof value === "object" ? value : null);
const isAsleep = (card) => Boolean(card.sleeping || card.slept);
const isLive = (term) => !term.state || term.state === "live";

function unescaped(path) {
  const bytes = path.replace(/%/g, "%25").replace(/\\x([0-9a-f]{2})/gi, "%$1");
  try { return decodeURIComponent(bytes); } catch { return path; }
}

function processesOf(lsof) {
  if (lsof?.code !== 0) return null;
  const found = [];
  let name = "";
  for (const line of String(lsof.stdout ?? "").split("\n")) {
    if (line.startsWith("c")) name = unescaped(line.slice(1));
    if (line.startsWith("n/")) found.push({ dir: unescaped(line.slice(1)), name });
  }
  return found.length ? found : null;
}

function boardSessions(board) {
  if (!Array.isArray(board?.cards)) return null;
  return board.cards.filter((card) => !card.closed || isAsleep(card)).map((card) => ({ dir: card.dir, asleep: Boolean(card.closed) }));
}

function storeSessions(text) {
  let records;
  try { records = obj(JSON.parse(text)?.records); } catch { return null; }
  if (!records) return null;
  return Object.values(records).filter((record) => record && !record.archived)
    .flatMap((record) => [record.parkedAt ? record.parkedSnap : null, record.asleepAt ? record.asleepSnap : null])
    .filter(obj).map((snap) => ({ dir: snap.cwd, asleep: true }));
}

function terminalSessions(terminals) {
  if (!Array.isArray(terminals)) return null;
  return terminals.filter(isLive).flatMap((term) => [term.cwd, term.foreground?.cwd]).map((dir) => ({ dir, asleep: false }));
}

export function placesOf({ board, store, terminals, lsof }) {
  const sessions = [boardSessions(board), storeSessions(store), terminalSessions(terminals)];
  const processes = processesOf(lsof);
  return {
    known: processes !== null && sessions.every(Boolean),
    sessions: sessions.flatMap((found) => found ?? []).filter((session) => session.dir),
    processes: processes ?? [],
  };
}
