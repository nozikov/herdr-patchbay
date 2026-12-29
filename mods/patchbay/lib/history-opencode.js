import { personText } from "./history-agents.js";
import { snippetOf } from "./history.js";
import { knownId } from "./session-id.js";

export const OPENCODE = "opencode";
export const TURN_CHARS = 3000;
export const LAST_TURNS = 6;
export const HIT_BEFORE = 200;
export const HIT_CHARS = 800;

const PATH_PREFIX = "opencode:";
const UNTITLED = /^New session - \d{4}-/;
const TEXT_PART = "json_extract(p.data, '$.type') = 'text' AND coalesce(json_extract(p.data, '$.synthetic'), 0) = 0";
const PART_TEXT = "json_extract(p.data, '$.text')";
const OPENING = "(n.role = 'user' AND n.turn = 1)";
const FIRST_HIT = "(n.place IS NOT NULL AND n.found = 1)";

export const opencodePath = (id) => `${PATH_PREFIX}${id}`;

const quoted = (text) => `'${String(text).replaceAll("'", "''")}'`;
const idList = (ids) => ids.filter((id) => knownId(id)).map(quoted).join(", ");

function capitalized(word) {
  const [first = "", ...rest] = [...word];
  return first.toUpperCase() + rest.join("");
}

const otherSpellings = (word) => [...new Set([word.toUpperCase(), capitalized(word)])].filter((s) => s !== word);
const placesOf = (expr, word) => [`instr(lower(${expr}), ${quoted(word)})`, ...otherSpellings(word).map((s) => `instr(${expr}, ${quoted(s)})`)];
const holds = (expr, word) => `(${placesOf(expr, word).map((place) => `${place} > 0`).join(" OR ")})`;
const placeQueries = (expr, words) => words.flatMap((w) => placesOf(expr, w)).map((place) => `SELECT ${place} AS x`);
const firstPlace = (expr, words) => `(SELECT min(x) FROM (${placeQueries(expr, words).join(" UNION ALL ")}) WHERE x > 0)`;
const USER_TEXT = "json_extract(m.data, '$.text')";

const STORES = Object.freeze({
  v1: Object.freeze({
    sessions: "session",
    holding: (word) => `EXISTS (SELECT 1 FROM part p WHERE p.session_id = s.id AND ${TEXT_PART} AND ${holds(PART_TEXT, word)})`,
    turns: (ids) => [
      `SELECT p.session_id AS sid, json_extract(m.data, '$.role') AS role, p.time_created AS at, p.id AS pid, ${PART_TEXT} AS text`,
      `FROM part p JOIN message m ON m.id = p.message_id WHERE p.session_id IN (${ids}) AND ${TEXT_PART}`,
    ].join(" "),
  }),
  v2: Object.freeze({
    sessions: "session_v2",
    holding: (word) => [
      `(EXISTS (SELECT 1 FROM session_part p WHERE p.session_id = s.id AND p.type = 'text' AND ${holds(PART_TEXT, word)})`,
      `OR EXISTS (SELECT 1 FROM session_message m WHERE m.session_id = s.id AND m.type = 'user' AND ${holds(USER_TEXT, word)}))`,
    ].join(" "),
    turns: (ids) => [
      `SELECT m.session_id AS sid, 'user' AS role, m.time_created AS at, m.id AS pid, ${USER_TEXT} AS text`,
      `FROM session_message m WHERE m.session_id IN (${ids}) AND m.type = 'user'`,
      "UNION ALL SELECT p.session_id, 'assistant', p.time_created, p.message_id || printf(':%06d', p.ordinal),",
      `${PART_TEXT} FROM session_part p WHERE p.session_id IN (${ids}) AND p.type = 'text'`,
    ].join(" "),
  }),
});

export const OPENCODE_STORES = Object.freeze(["v2", "v1"]);

export function candidatesSql(words, ids = [], store = "v1") {
  const { sessions, holding } = STORES[store];
  const base = "SELECT s.id AS id, s.time_updated AS updated";
  if (!words.length) return `${base}, 0 AS inText FROM ${sessions} s WHERE s.parent_id IS NULL;`;
  const text = words.map(holding).join(" AND ");
  const title = words.map((w) => holds("s.title", w)).join(" AND ");
  const named = idList(ids) ? ` OR s.id IN (${idList(ids)})` : "";
  return `${base}, (${text}) AS inText FROM ${sessions} s WHERE s.parent_id IS NULL AND ((${text}) OR (${title})${named});`;
}

export function pageSql(ids, words, store = "v1") {
  const place = words.length ? firstPlace("text", words) : "NULL";
  return [
    `WITH t AS (${STORES[store].turns(idList(ids))}),`,
    `u AS (SELECT *, ${place} AS place FROM t),`,
    "n AS (SELECT *, row_number() OVER (PARTITION BY sid ORDER BY at DESC, pid DESC) AS back,",
    "row_number() OVER (PARTITION BY sid, role ORDER BY at, pid) AS turn,",
    "row_number() OVER (PARTITION BY sid, place IS NULL ORDER BY at, pid) AS found,",
    "count(*) OVER (PARTITION BY sid) AS total FROM u)",
    "SELECT n.sid AS id, s.title AS title, s.directory AS cwd, n.role AS role, n.at AS at, n.back AS back, n.total AS total,",
    `${OPENING} AS opening, CASE WHEN ${FIRST_HIT} THEN substr(n.text, max(1, n.place - ${HIT_BEFORE}), ${HIT_CHARS}) END AS near,`,
    `substr(n.text, 1, ${TURN_CHARS}) AS text FROM n JOIN ${STORES[store].sessions} s ON s.id = n.sid`,
    `WHERE n.back <= ${LAST_TURNS} OR ${OPENING} OR ${FIRST_HIT} ORDER BY n.sid, n.at, n.pid;`,
  ].join(" ");
}

function jsonRows(stdout) {
  try {
    const rows = JSON.parse(String(stdout ?? "").trim() || "[]");
    return Array.isArray(rows) ? rows.filter((r) => r && typeof r === "object") : [];
  } catch { return []; }
}

export function candidatesOf(stdout) {
  return jsonRows(stdout).filter((r) => knownId(r.id) && Number.isFinite(r.updated))
    .map((r) => ({ agent: OPENCODE, id: r.id, path: opencodePath(r.id), mtime: r.updated, inText: Boolean(r.inText) }));
}

function turnOf(row) {
  const mine = row.role === "user";
  const text = mine ? personText(row.text) : String(row.text ?? "").trim();
  return text ? { who: mine ? "you" : "agent", at: Number.isFinite(row.at) ? row.at : null, text } : null;
}

const titleOf = (title) => (typeof title === "string" && title && !UNTITLED.test(title) ? title : null);
const folderOf = (cwd) => (typeof cwd === "string" && cwd ? cwd : null);

function conversationOf(log, rows) {
  const opening = rows.find((r) => r.opening);
  return {
    id: log.id, agent: OPENCODE, path: log.path, at: log.mtime, cwd: folderOf(rows[0].cwd), branch: null, title: titleOf(rows[0].title),
    sidechain: false, first: opening ? turnOf(opening) : null,
    last: rows.filter((r) => r.back <= LAST_TURNS).map(turnOf).filter(Boolean),
  };
}

function rowsBySession(stdout) {
  const bySession = new Map();
  for (const row of jsonRows(stdout)) {
    if (!bySession.has(row.id)) bySession.set(row.id, []);
    bySession.get(row.id).push(row);
  }
  return bySession;
}

export function pageOf(stdout, logs, words) {
  const page = { convs: [], hits: new Map(), counts: new Map() };
  const bySession = rowsBySession(stdout);
  for (const log of logs) {
    const rows = bySession.get(log.id);
    if (!rows) continue;
    page.convs.push(conversationOf(log, rows));
    page.counts.set(log.path, rows[0].total);
    const hit = snippetOf(rows.find((r) => typeof r.near === "string")?.near, words);
    if (hit) page.hits.set(log.path, hit);
  }
  return page;
}
