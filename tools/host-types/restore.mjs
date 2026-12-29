import { copyFileSync, existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const MOD = resolve(HERE, "../../mods/patchbay");

for (const name of readdirSync(HERE).filter((file) => file.endsWith(".d.ts"))) {
  if (!existsSync(join(MOD, name))) copyFileSync(join(HERE, name), join(MOD, name));
}
