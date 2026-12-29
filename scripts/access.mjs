import { chmodSync, existsSync, mkdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const PRIVATE = 0o600;
const home = process.argv[2];
const installed = join(home, "mods", "patchbay");
const askedBefore = () => !existsSync(installed) || existsSync(join(installed, "lib", "access.js"));
const file = join(home, "data", "patchbay", "config.json");

function contentOf(path) {
  try { return readFileSync(path, "utf8"); } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function settingsOf(raw) {
  const settings = JSON.parse(raw ?? "{}");
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) throw new Error("it is not a JSON object");
  return settings;
}

function targetOf(path) {
  try { return targetOf(resolve(dirname(path), readlinkSync(path))); } catch (error) {
    if (error.code === "ENOENT" || error.code === "EINVAL") return path;
    throw error;
  }
}

function replaceUnchanged(read, text) {
  const target = targetOf(file);
  const mode = read === null ? PRIVATE : statSync(target).mode & 0o777;
  const fresh = `${target}.tmp`;
  mkdirSync(dirname(target), { recursive: true });
  rmSync(fresh, { force: true });
  writeFileSync(fresh, text, { mode: PRIVATE, flag: "wx" });
  chmodSync(fresh, mode);
  if (contentOf(target) !== read) {
    rmSync(fresh);
    throw new Error("it changed while the install was reading it; run install again");
  }
  renameSync(fresh, target);
}

function keepFullAccess() {
  const read = contentOf(file);
  const settings = settingsOf(read);
  if (askedBefore() || Object.hasOwn(settings, "access")) return;
  replaceUnchanged(read, `${JSON.stringify({ ...settings, access: "full" }, null, 2)}\n`);
  console.log("kept: new agents still start with full access, as before this update (Settings → General changes it)");
}

try { keepFullAccess(); } catch (error) {
  console.error(`install stopped, nothing changed: ${file}: ${error.message}`);
  process.exit(1);
}
