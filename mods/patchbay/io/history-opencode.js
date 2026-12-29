import { candidatesSql, pageSql, candidatesOf, pageOf, OPENCODE_STORES } from "../lib/history-opencode.js";
import { opencodeDb } from "./data.js";
import { attempt } from "./history.js";

async function answerOf(sql, run) {
  const r = await attempt(run, "sqlite3", ["-readonly", "-json", opencodeDb(), sql]);
  return r?.code === 0 ? r.stdout : "";
}

export async function opencodeCandidates(words, ids, run) {
  const found = new Map();
  for (const store of OPENCODE_STORES) {
    for (const row of candidatesOf(await answerOf(candidatesSql(words, ids, store), run))) if (!found.has(row.id)) found.set(row.id, row);
  }
  return [...found.values()];
}

export async function opencodePage(logs, words, run) {
  const page = { convs: [], hits: new Map(), counts: new Map() };
  let left = logs;
  for (const store of OPENCODE_STORES) {
    if (!left.length) break;
    const part = pageOf(await answerOf(pageSql(left.map((l) => l.id), words, store), run), left, words);
    page.convs.push(...part.convs);
    for (const [path, hit] of part.hits) page.hits.set(path, hit);
    for (const [path, count] of part.counts) page.counts.set(path, count);
    left = left.filter((log) => !part.counts.has(log.path));
  }
  return page;
}
