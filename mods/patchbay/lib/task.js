const NOT_KEYS = new Set(["issue", "bugfix", "feature", "fix", "hotfix", "release"]);
const JIRA = /(?<![A-Za-z])([A-Za-z]{2,5})-(\d{2,})/g;
const NUMBER = /(?<!\d)\d{2,}(?!\d)/;

function guess(text) {
  if (typeof text !== "string" || !text) return null;
  for (const m of text.matchAll(JIRA)) {
    if (!NOT_KEYS.has(m[1].toLowerCase())) return `${m[1]}-${m[2]}`.toUpperCase();
  }
  const n = text.match(NUMBER);
  return n ? `#${n[0]}` : null;
}

export function taskFromBranch(branch, cwd) {
  const fromBranch = guess(branch);
  if (fromBranch) return fromBranch;
  if (typeof cwd !== "string") return null;
  const segment = cwd.replace(/\/+$/, "").split("/").pop();
  return guess(segment);
}

export function taskOf(record, branch, cwd) {
  if (record?.noTask === true) return null;
  return record?.task || taskFromBranch(branch, cwd);
}

export const folderTaskOf = (s) => (s?.noTask === true ? null : taskFromBranch(null, s?.cwd));
