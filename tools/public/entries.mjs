import { cpSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export function copyEntries(root) {
  const entries = JSON.parse(readFileSync(join(root, "entries.json"), "utf8"));
  for (const [entry, mods] of Object.entries(entries)) {
    rmSync(join(root, entry, "mods"), { recursive: true, force: true });
    for (const mod of mods) {
      cpSync(join(root, "mods", mod), join(root, entry, "mods", mod), {
        recursive: true,
        filter: (from) => !(statSync(from).isDirectory() && from.endsWith("/test")),
      });
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) copyEntries(REPO);
