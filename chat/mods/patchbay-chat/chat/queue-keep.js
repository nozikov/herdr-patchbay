import { appHome, exec, terminals, writeTextFile } from "herdr";
import * as fs from "fs/promises";
import { QueueStore, WRITE_HELD_MS, recordOf, rowOf, whereTo } from "../queue-store.js";
import { HeldSet } from "../busy-hold.js";
import { sessionOfPath } from "../queue.js";

const LOAD_HELD_MS = 10000;
const SURE_WAIT_MS = 2 * WRITE_HELD_MS, SURE_LOOK_MS = 20;
const OWNER_ONLY = "700";

const folder = () => `${appHome()}/data/patchbay/chat-queue`;

async function privateFolder() {
  await fs.mkdir(folder(), { recursive: true });
  await exec("chmod", [OWNER_ONLY, folder()]);
}

async function write(name, text, was) {
  const path = `${folder()}/${name}`;
  try { await writeTextFile(path, text, was); } catch {
    await privateFolder();
    await fs.writeFile(path, text);
  }
}

const store = new QueueStore({
  list: async () => { await privateFolder(); return fs.readdir(folder()); },
  read: (name) => fs.readFile(`${folder()}/${name}`, "utf8"),
  write,
  remove: (name) => fs.unlink(`${folder()}/${name}`),
  exists: async (path) => { try { return await fs.exists(path); } catch { return false; } },
});
const loading = new HeldSet(LOAD_HELD_MS);

const bornAt = (addr) => terminals().find((t) => t.address === addr)?.created_ms ?? null;
const sessionShown = (chat) => sessionOfPath(chat.tail?.path);
const placeOf = (chat, addr, was) => ({ born: bornAt(addr) ?? was?.born ?? null, session: (addr === chat.addr ? sessionShown(chat) : null) ?? was?.session ?? null });

export const queueKeepMethods = {
  loadKept(cx) {
    if (store.loaded || loading.has("queue")) return;
    loading.add("queue");
    cx.spawn(async (cx) => {
      try { await store.load(); } catch {} finally { loading.delete("queue"); }
      if (store.orphans.size) cx.notify();
    });
  },

  keepRow(row) {
    this.keptPlaces ??= new Map();
    const place = placeOf(this, row.addr, this.keptPlaces.get(row.id));
    this.keptPlaces.set(row.id, place);
    store.save(recordOf(row, place));
  },

  async keepSurely(row, cx) {
    this.keepRow(row);
    for (const end = Date.now() + SURE_WAIT_MS; !store.isSettled(row.id) && Date.now() < end;) {
      await cx.sleep(SURE_LOOK_MS);
      store.settle(row.id);
    }
  },

  takeKept(cx) {
    const at = { addr: this.addr, session: this.phase === "ready" ? sessionShown(this) : null, bornAt, shows: this.side ? "side" : "main", now: Date.now() };
    const taken = store.waiting().map((record) => [record, whereTo(record, at)]).filter(([, to]) => to && this.isLive(to.addr));
    for (const [record, to] of taken.reverse()) {
      store.take(record.id);
      (this.keptPlaces ??= new Map()).set(record.id, record.place);
      this.queueOf(to.addr).unshift(rowOf(record, to, this.tk.text.maybeSent));
    }
    if (taken.length) cx.notify();
  },

  keepTick(cx) {
    if (!store.loaded) this.loadKept(cx);
    if (store.orphans.size) this.takeKept(cx);
    this.keepAll();
  },

  keepAll() {
    store.settleAll();
    const here = new Set();
    for (const q of this.queues.values()) {
      for (const row of q) {
        if (row.removed) continue;
        here.add(row.id);
        this.keepRow(row);
      }
    }
    for (const id of this.keptPlaces?.keys() ?? []) {
      if (here.has(id)) continue;
      this.keptPlaces.delete(id);
      store.drop(id);
    }
  },

  letRowsGo(rows) {
    for (const row of rows) {
      if (row.removed) continue;
      this.keepRow(row);
      this.keptPlaces.delete(row.id);
      store.letGo(row.id);
    }
  },

  letAllRowsGo() {
    if (!this.queues) return;
    this.keepAll();
    for (const q of this.queues.values()) this.letRowsGo(q);
    this.queues.clear();
  },
};
