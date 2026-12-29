import { hold } from "../lib/hold.js";
import { newRun, parseRuns, serializeRuns } from "../lib/clean-slate-runs.js";
import { readCleanSlates, writeCleanSlates } from "../io.js";

const SAVE_HELD_MS = 15000;

async function save(view) {
  view.slateRunsUnsaved = true;
  const saving = hold(view, "save clean slates", SAVE_HELD_MS);
  if (!saving) return;
  try {
    view.earlierSlateRuns ??= parseRuns(await readCleanSlates());
    while (view.slateRunsUnsaved && saving.held()) {
      saving.longer(SAVE_HELD_MS);
      view.slateRunsUnsaved = false;
      await writeCleanSlates(serializeRuns([...view.earlierSlateRuns, ...view.slateRuns]));
    }
  } finally { saving.free(); }
}

export function noteStep(view, run, step) {
  const now = Date.now();
  if (!run.noted) {
    run.noted = newRun(run, now);
    view.slateRuns = [...(view.slateRuns ?? []), run.noted];
  }
  Object.assign(run.noted, { step, stepAt: now });
  save(view);
}

export function noteEnd(view, run, stop) {
  if (!run.noted) return;
  Object.assign(run.noted, { endedAt: Date.now(), reason: stop ? stop.kind : "done", cleared: run.cleared === true, ...(stop?.params?.cause ? { cause: stop.params.cause } : {}) });
  save(view);
}
