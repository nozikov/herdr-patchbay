import * as fs from "fs/promises";
import { exec } from "herdr";
import { dataDir, dataFile } from "./data.js";

const KEYCHAIN_SERVICE = "patchbay";
const TOKEN_ACCOUNTS = ["jira", "gitlab"];

export async function readToken(account) {
  if (!TOKEN_ACCOUNTS.includes(account)) return null;
  try {
    const r = await exec("security", ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", account, "-w"], { timeout: 10000 });
    return r.code === 0 ? r.stdout.replace(/\r?\n$/, "") || null : null;
  } catch { return null; }
}

export async function writeToken(account, token) {
  if (!TOKEN_ACCOUNTS.includes(account)) return { ok: false, error: "unknown account" };
  await removeCommandFilesOfDeadRuns();
  if (typeof token !== "string" || !TOKEN_SHAPE.test(token.trim())) return { ok: false, error: "bad-token" };
  const value = token.trim();
  const file = `${dataDir()}/${COMMAND_FILE_PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  try {
    await fs.mkdir(dataDir(), { recursive: true });
    if (!(await makeEmptyPrivateFile(file))) return { ok: false, error: "could not prepare the keychain command" };
    await fs.writeFile(file, `add-generic-password -U -s ${KEYCHAIN_SERVICE} -a ${account} -w "${value}"\n`);
    await exec("sh", ["-c", 'security -i < "$1" >/dev/null 2>&1; rm -f "$1"', "x", file], { timeout: 15000 });
    const keychainTookIt = (await readToken(account)) === value;
    return keychainTookIt ? { ok: true } : { ok: false, error: "the keychain did not take the token" };
  } catch {
    return { ok: false, error: "could not write to the keychain" };
  } finally {
    try { await fs.unlink(file); } catch {}
    try { await exec("rm", ["-f", file], { timeout: 5000 }); } catch {}
  }
}
const COMMAND_FILE_PREFIX = ".kc-";
const makeEmptyPrivateFile = async (file) => (await exec("sh", ["-c", 'umask 077; : > "$1"', "x", file], { timeout: 5000 })).code === 0;
const TOKEN_SHAPE = /^[A-Za-z0-9._~+/=-]{8,512}$/;
async function removeCommandFilesOfDeadRuns() {
  try {
    for (const name of await fs.readdir(dataDir())) {
      if (name.startsWith(COMMAND_FILE_PREFIX)) { try { await fs.unlink(dataFile(name)); } catch {} }
    }
  } catch {}
}
