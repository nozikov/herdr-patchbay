export const fake = {};

export function resetFake() {
  Object.assign(fake, { calls: [], search: async () => ({ convs: [], hits: new Map(), counts: new Map(), inFiles: new Set() }),
    recent: async () => ({ convs: [], hits: new Map(), counts: new Map(), inFiles: new Set() }),
    more: async () => ({ convs: [], hits: new Map(), counts: new Map(), inFiles: new Set(), rest: [] }),
    side: new Set(), outside: new Set(), folders: new Set() });
}
resetFake();

export const searchLogs = (words, opts) => { fake.calls.push(["search", words, opts]); return fake.search(words, opts); };
export const recentLogs = (opts) => { fake.calls.push(["recent", opts]); return fake.recent(opts); };
export const moreLogs = (held, opts) => { fake.calls.push(["more", held, opts]); return fake.more(held, opts); };
export const sideIds = async () => fake.side;
export const outsideSessions = async (pids) => { fake.calls.push(["outside", pids]); return fake.outside; };
export const folderExists = async (path) => { fake.calls.push(["folder", path]); return fake.folders.has(path); };
