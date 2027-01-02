import { isHeld } from "../lib/hold.js";

export const turns = async (count) => { for (let i = 0; i < count; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

export function diskWatch() {
  let windows = [], hung = new Set();
  const isBusy = () => windows.some((view) => !hung.has(view) && isHeld(view, "write reports"));
  return {
    add(view) { windows.push(view); return view; },
    neverEnds(view) { hung.add(view); return new Promise(() => {}); },
    async atRest(rounds = 120) { do await turns(rounds); while (isBusy()); },
    forget() { windows = []; hung = new Set(); },
  };
}
