const MOST = 50;
const TRIES = 3;

function parsed(text) {
  try { const kept = JSON.parse(text); return Array.isArray(kept) ? kept : []; } catch { return []; }
}

export async function keepError(entry, { path, read, write }) {
  for (let i = 0; i < TRIES; i++) {
    try {
      const was = await read(path);
      await write(path, `${JSON.stringify([...parsed(was), entry].slice(-MOST), null, 1)}\n`, was);
      return true;
    } catch { continue; }
  }
  return false;
}
