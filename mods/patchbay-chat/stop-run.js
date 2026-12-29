export const STOP_READS = 3, STOP_WAIT = 150;

const NOTHING_PRESSED = Object.freeze({ pressed: false, taken: null, kept: false, failed: false });

const WORDS_KEPT = Object.freeze({ taken: null, kept: true });

const readsBox = (ad) => typeof ad?.box === "function";
const boxOf = (ad, screen) => (typeof screen === "string" ? ad.box(screen) : null);
const read = (io) => io.read().catch(() => null);

export function stopSafe(ad, screen) {
  if (typeof screen !== "string" || ad?.questions?.read(screen)) return false;
  return !readsBox(ad) || ad.box(screen) !== null;
}

async function agentInFront(io) {
  try { return typeof io.front === "function" && (await io.front()) === true; } catch { return false; }
}

async function interruptWent(io) {
  try {
    const r = await io.interrupt();
    return r?.pressed === false ? null : r?.code === 0;
  } catch { return false; }
}

async function wordsBackInBox(io, ad) {
  let words = null;
  for (let i = 0; i < STOP_READS; i++) {
    await io.wait(STOP_WAIT);
    words = boxOf(ad, await read(io));
    if (words) return words;
  }
  return words;
}

async function clearOnceAndTake(io, ad, words) {
  const clear = ad.stopKeys?.clear;
  if (!clear?.length) return WORDS_KEPT;
  try {
    await io.keys(clear);
    await io.wait(STOP_WAIT);
    if (boxOf(ad, await read(io)) === "") return { taken: ad.unwrap ? ad.unwrap(words) : words, kept: false };
  } catch {
    return WORDS_KEPT;
  }
  return WORDS_KEPT;
}

export async function stopFlow(io, ad, state) {
  if (!ad || io.status() !== "working" || state?.busy !== "working" || !(await agentInFront(io))) return NOTHING_PRESSED;
  const screen = await read(io);
  if (!stopSafe(ad, screen) || io.status() !== "working") return NOTHING_PRESSED;
  const went = await interruptWent(io);
  if (went === null) return NOTHING_PRESSED;
  if (!went) return { ...NOTHING_PRESSED, failed: true };
  if (!readsBox(ad)) return { ...NOTHING_PRESSED, pressed: true };
  const words = await wordsBackInBox(io, ad);
  if (!words) return { ...NOTHING_PRESSED, pressed: true };
  const personsWordsBefore = ad.box(screen) !== "";
  if (personsWordsBefore) return { ...NOTHING_PRESSED, pressed: true };
  return { ...NOTHING_PRESSED, pressed: true, ...(await clearOnceAndTake(io, ad, words)) };
}
