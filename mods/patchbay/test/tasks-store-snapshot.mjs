import { pathToFileURL } from "node:url";
import { parseTasks, mergeFetch, SOURCES } from "../lib/tasks-store.js";

const SOURCE = [undefined, 7, { at: 5, error: null, connected: true, okAt: 4 }, { at: "x", error: 3, connected: "yes", okAt: Infinity },
  { connected: true, at: 2, error: "timed out" }, { okAt: 1, at: 9 }];
const REMOTES = [undefined, "x", { at: 3, map: { "/a": "h/g/p" }, key: "/a" }, { map: { "/a": 5, "/b": "gh/o/n" }, key: 7, at: NaN },
  { map: [], at: "x" }];
const SEEN = [undefined, [], { at: 4, mrs: { g1: { head: "h", notes: 2 } }, issues: ["AB-1"] },
  { at: "4", mrs: { g1: 5, g2: { notes: "x" }, g3: { head: null, notes: 1 } }, issues: ["A", 5, null] }, { mrs: [], issues: "x" }];
const AT = [5, undefined, "5", -1];
const LISTS = [[{ source: "jira", key: "A-1" }, { source: "evil" }, 5, null, [], { source: "github", key: "o/n#1", x: 1 }], "x", undefined];

function storeTexts() {
  const out = [null, undefined, "", "{", "[]", "null", JSON.stringify({ version: 2 }), JSON.stringify({ at: 1 })];
  for (let i = 0; i < 30; i++) {
    const nth = (n, list) => list[(i * n + Math.floor(i / list.length)) % list.length];
    const s = SOURCE[i % SOURCE.length];
    const sources = i % 4 === 0 ? s : { jira: s, gitlab: nth(5, SOURCE), github: nth(7, SOURCE) };
    out.push(JSON.stringify({ seen: nth(3, SEEN), version: 1, mrs: nth(2, LISTS), at: nth(1, AT), issues: nth(5, LISTS), remotes: nth(7, REMOTES), sources }));
  }
  return out;
}

const ANSWER = [undefined, { at: 9, error: null, connected: true }, { at: 9, error: "timed out", connected: true },
  { at: 9, error: "gh not found", connected: false }, { at: 9, connected: false }, { at: 9, connected: "yes", error: undefined },
  { at: 9, connected: true }];
const PREV = [undefined, { at: 1, error: null, connected: true, okAt: 1 }, { at: 1, error: "x", connected: true }, { at: 1, okAt: null }];
const COMBOS = ANSWER.length * PREV.length;
const item = (source, n) => (source === "github" ? { source, key: `o/n#${n}` } : { source, key: `${source}-${n}` });

function mergeCase(i) {
  const comboOfSource = [i, (i * 5 + 3) % COMBOS, (i * 11 + 7) % COMBOS];
  const prev = { sources: {}, issues: [], mrs: [] }, result = { sources: {}, issues: [], mrs: [] };
  SOURCES.forEach((k, n) => {
    const a = ANSWER[comboOfSource[n] % ANSWER.length], p = PREV[Math.floor(comboOfSource[n] / ANSWER.length)];
    if (p) prev.sources[k] = p;
    if (a) result.sources[k] = a;
    prev.issues.push(item(k, `old${n}`)); prev.mrs.push({ ...item(k, `oldmr${n}`), id: n });
    result.issues.unshift(item(k, `new${n}`), item(k, `next${n}`)); result.mrs.push({ ...item(k, `newmr${n}`), id: n });
  });
  return [prev, result];
}

function mergeCases() {
  const out = [[null, null], [undefined, { sources: { jira: ANSWER[1] } }], [{ sources: { jira: PREV[1] } }, { sources: { jira: ANSWER[2] } }]];
  for (let i = 0; i < COMBOS; i++) out.push(mergeCase(i));
  return out;
}

const json = (fn) => { try { return JSON.stringify(fn()); } catch (e) { return `throw ${e.message}`; } };

export const snapshot = () => ({
  parseTasks: storeTexts().map((text) => json(() => parseTasks(text))),
  mergeFetch: mergeCases().map(([prev, result]) => json(() => mergeFetch(prev, result))),
});

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(`${JSON.stringify(snapshot(), null, 1)}\n`);
