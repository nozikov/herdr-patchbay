import { exec, knownAgents } from "herdr";
import { KNOWN_MODELS_SCRIPT, parseKnownModels } from "../lib/models.js";
import { CODEX_DEFAULTS_SCRIPT, parseCodexDefaults } from "../lib/launch.js";

export async function codexDefaults() {
  try {
    const r = await exec("sh", ["-c", CODEX_DEFAULTS_SCRIPT]);
    return r.code === 0 ? parseCodexDefaults(r.stdout) : null;
  } catch { return null; }
}

export async function knownClaudeModels() {
  try {
    const r = await exec("sh", ["-c", KNOWN_MODELS_SCRIPT]);
    return r.code === 0 ? parseKnownModels(r.stdout) : null;
  } catch { return null; }
}

let thisRun = { programs: null };

export async function programsOfThisRun() {
  const run = thisRun;
  if (!run.programs) {
    const programs = await knownAgents();
    run.programs = programs;
  }
  return run.programs;
}

export function askProgramsAgain() {
  thisRun = { programs: null };
}
