import { exec } from "herdr";
import { parseChanges, wholeFileAdded } from "./lib/changes.js";

const DIFF_ARGS = ["--no-optional-locks", "-c", "core.fsmonitor=false", "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--inter-hunk-context=0", "-U0", "HEAD", "--"];

export async function readChanges(tab, text) {
  if (tab.on || typeof text !== "string") return [];
  try {
    const r = await exec("git", [...DIFF_ARGS, tab.path], { cwd: tab.root, timeout: 3000 });
    if (r.code !== 0) return [];
    const found = parseChanges(r.stdout);
    return found.length || tab.mark !== "A" ? found : wholeFileAdded(text);
  } catch { return []; }
}
