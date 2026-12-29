import { mergeEpics } from "../lib/tasks-store.js";
import { fetchEpics } from "../io.js";

export async function readEpics(view, now, sleep) {
  try {
    return await (view.tasksEpicsFn ?? fetchEpics)(view.config, { now, sleep, prev: view.tasks.epics ?? {} });
  } catch {
    return null;
  }
}

export const epicsAfter = (view, fetched) =>
  (fetched ? mergeEpics(view.tasks.epics, fetched, view.config?.trackers?.epics) : view.tasks.epics ?? {});
