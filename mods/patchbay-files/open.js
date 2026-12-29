import { setShared, shared, nextCommand, layout } from "herdr";
import { layoutNode, takeOpen, rootFor } from "./lib.js";
import { openCode } from "./open-code.js";
import { location } from "./io.js";

const DEBUG_KEY = "patchbay.files.debug", OPEN = "patchbay.files.open";

export function publishDebug(files) {
  const tree = layout(), panel = layoutNode(tree, "panel"), body = layoutNode(tree, "panel-body");
  const value = { boot: files.boot,
    panelHidden: panel ? panel.hidden === true : null, panelActive: body ? body.active ?? body.children?.[0]?.id ?? null : null };
  const json = JSON.stringify(value);
  if (json === files.debug) return;
  files.debug = json;
  setShared(DEBUG_KEY, value);
}

const COMMAND_NAP_MS = 5000;

async function settledAcrossNaps(promise, cx) {
  let settled = false, wake = () => {};
  const mark = () => { settled = true; wake(); };
  promise.then(mark, mark);
  const nap = () => new Promise((resolve, reject) => {
    wake = resolve;
    cx.sleep(COMMAND_NAP_MS).then(resolve, reject);
  });
  while (!settled) await nap();
  return promise;
}

export async function pollCommands(cx, onCommand) {
  for (;;) {
    const command = await settledAcrossNaps(nextCommand(), cx);
    cx.spawn(async (cx) => {
      await onCommand(command, cx);
      cx.notify();
    });
  }
}

export const OPEN_COMMAND = "take-open";

export const commandLoop = (files, cx) => pollCommands(cx, c => {
  if (c === "focus") files.h.focus();
  if (c === OPEN_COMMAND) openTick(files);
});

export const openAsked = (files) => takeOpen(shared(OPEN), files.openSeen ?? 0, Date.now()).seen !== (files.openSeen ?? 0);

export function openTick(files) {
  const req = shared(OPEN), taken = takeOpen(req, files.openSeen ?? 0, Date.now());
  files.openSeen = taken.seen;
  if (!taken.act) return;
  setShared(OPEN, { ...req, taken: true });
  const line = Number.isInteger(req.line) && req.line > 0 ? req.line : null;
  openCode({ path: req.path, root: rootFor(req.path, files.root), on: null, line, space: location().space });
}
