import * as fs from "fs/promises";
import { home, appHome, readTextFile, writeTextFile, setShared, shared, pickFiles } from "herdr";
import { parseConfig } from "../lib/config.js";
import { withEpics } from "../lib/epic-ref.js";
import { writeWithRetry, fromEmpty, signalAt } from "../lib/settings.js";
import { dataDir, dataFile, readText } from "./data.js";
import { withWholePictures } from "./world-pictures.js";

export async function loadConfig() {
  return withWholePictures(configOf(await readText(configFile())));
}

export async function loadConfigRaw() {
  const raw = await readText(configFile());
  return { raw, config: await withWholePictures(configOf(raw)) };
}
export const loadHerdrSettingsRaw = () => readText(herdrSettingsFile());
export const configOf = (raw) => parseConfig(raw ?? "", home());

export const configFile = () => dataFile("config.json");
export const herdrSettingsFile = () => `${appHome()}/settings.json`;
export const CONFIG_SIGNAL = "patchbay.config";

let backedUp = false;
export async function saveConfig(edit) {
  const path = configFile();
  await fs.mkdir(dataDir(), { recursive: true });
  const r = await writeWithRetry({
    read: () => readTextFile(path),
    edit: fromEmpty(edit),
    before: async (current) => {
      if (backedUp || current === null) return;
      await fs.writeFile(`${path}.bak`, current);
      backedUp = true;
    },
    write: (text, expected) => writeTextFile(path, text, expected),
  });
  if (r.ok && r.changed) setShared(CONFIG_SIGNAL, { at: signalAt(shared(CONFIG_SIGNAL)?.at, Date.now()) });
  return r;
}

export const saveEpics = (refs) => saveConfig((raw) => withEpics(raw, refs));

const HERDR_SETTINGS_LOAD_MS = 400;

export async function saveHerdrSettings(edit, { sleep } = {}) {
  const path = herdrSettingsFile();
  const r = await writeWithRetry({
    read: () => readTextFile(path),
    edit: fromEmpty(edit),
    write: (text, expected) => writeTextFile(path, text, expected),
  });
  if (!r.ok || !r.changed) return { ...r, error: r.ok ? null : r.error };
  if (sleep) { try { await sleep(HERDR_SETTINGS_LOAD_MS); } catch {} }
  const error = (await readText(`${appHome()}/settings.error`))?.trim() || null;
  return error ? { ...r, ok: false, error } : { ...r, error: null };
}

export async function pickSound(prompt) {
  try {
    return { paths: (await pickFiles({ prompt, multiple: false })) ?? [] };
  } catch { return null; }
}
