import { HISTORY_AGENTS } from "./history-agents.js";
import { metaCandidateIds } from "./history.js";

export const ANTIGRAVITY = HISTORY_AGENTS.antigravity.key;
export const LIST_SQL = "SELECT conversation_id AS id, title, workspace_uris AS folders FROM conversation_summaries "
  + "WHERE coalesce(parent_conversation_id, '') = '' AND workspace_uris <> '';";

const FOLDER_URI = /^file:\/\/(\/.*)$/;

export const antigravityLogPath = (root, id) => `${root}/brain/${id}/.system_generated/logs/transcript_full.jsonl`;

function parsed(text) {
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

function folderOf(uri) {
  const path = FOLDER_URI.exec(uri)?.[1];
  try { return path ? decodeURIComponent(path) : null; } catch { return null; }
}

function listedLog(row, root) {
  const cwd = folderOf(parsed(row?.folders)[0]);
  const path = antigravityLogPath(root, row?.id);
  if (!cwd || HISTORY_AGENTS.antigravity.idOf(path) !== row.id) return null;
  return { agent: ANTIGRAVITY, id: row.id, path, cwd, title: typeof row.title === "string" && row.title ? row.title : null };
}

export const listedOf = (stdout, root) => parsed(stdout).map((row) => listedLog(row, root)).filter(Boolean);

export function namedOf(listed, words, names) {
  const ids = new Set(metaCandidateIds(words, names, new Map(listed.map((l) => [l.id, l.title]))));
  return listed.filter((l) => ids.has(l.id));
}
