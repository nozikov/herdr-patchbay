const POLL_MS = 150;
const SEEN_WITHIN_MS = 5000;

export async function seen(io, look, ms = SEEN_WITHIN_MS) {
  for (const start = io.now(); io.now() - start < ms;) {
    const found = look(await io.read());
    if (found) return found;
    await io.sleep(POLL_MS);
  }
  return null;
}
