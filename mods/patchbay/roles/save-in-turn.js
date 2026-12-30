const WRITE_ABANDONED_MS = 10000;

export async function saveInTurn(view, key, write) {
  const turns = (view.writesInTurn ??= new Map());
  for (let last = turns.get(key); last && Date.now() - last.at < WRITE_ABANDONED_MS; last = turns.get(key)) await last.writing;
  const mine = { at: Date.now(), writing: write() };
  turns.set(key, mine);
  const saved = await mine.writing;
  if (turns.get(key) === mine) turns.delete(key);
  return saved;
}
