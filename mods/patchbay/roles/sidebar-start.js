import { unpinAutoRecords } from "../lib/store.js";
import { startTab } from "../lib/tree.js";
import { loadConfig, loadStore, removeCutWrites, removeOldFiles } from "../io.js";
import { clearDeadShared } from "./dead-shared.js";
import { clearSharedSlates } from "./clean-slate-share.js";
import { noteFailure } from "./log-reads.js";

const FIRST_WAIT_MS = 5000;
const LONGEST_WAIT_MS = 60000;

const waitOf = (start) => Math.min(FIRST_WAIT_MS * 2 ** (start - 1), LONGEST_WAIT_MS);

async function readStart(view, start, reached) {
  if (start > 1) view.agentsUnnamed = true;
  const known = view.loadKnown();
  if (start === 1) {
    reached("asking Herdr for the agents");
    await known;
  }
  reached("removing old files");
  await removeOldFiles();
  await removeCutWrites();
  clearDeadShared();
  clearSharedSlates();
  reached("reading the config and the store");
  return Promise.all([loadConfig(), loadStore()]);
}

async function runStart(view, start, reached, cx) {
  const [config, store] = await readStart(view, start, reached);
  if (view.loaded || view.starts !== start) return;
  reached("showing the sessions");
  view.keepStart(config, store);
  view.updateTick(cx);
  view.tick();
  cx.notify();
  view.readDue(cx);
  if (view.dirty) await view.flush();
}

export function startSidebar(view, cx) {
  const start = view.starts = (view.starts ?? 0) + 1;
  const wait = waitOf(start);
  let step = "waiting for its turn", failed = false;
  cx.timer.after(wait, (cx) => {
    if (view.loaded) return;
    if (!failed) noteFailure(view, "start", new Error(`start ${start} is still ${step} after ${wait} ms`));
    startSidebar(view, cx);
  });
  cx.spawn(async (cx) => {
    try { await runStart(view, start, (next) => { step = next; }, cx); } catch (e) {
      failed = true;
      noteFailure(view, "start", e);
    }
  });
}

export const sidebarStartMethods = {
  keepStart(config, store) {
    const unpinned = unpinAutoRecords(store);
    if (unpinned !== store) this.dirty = true;
    this.config = config;
    this.store = unpinned;
    this.tab = startTab(config, unpinned.ui?.tab);
    this.loaded = true;
  },
};
