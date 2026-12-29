import { exec, hc, appHome } from "herdr";
import * as fs from "fs/promises";
import { pickShrink, findTool } from "./thumbs.js";
import { readClipboard } from "./clipboard.js";

const IMAGE = /\.(png|jpe?g|gif|webp|bmp|tiff?|heic)$/i;
export const isImage = (path) => IMAGE.test(path);
const attached = (path, temp) => ({ path, name: path.split("/").filter(Boolean).pop() ?? path, image: isImage(path), temp });

const dataDir = (name) => `${appHome()}/data/patchbay/${name}`;
export const dir = () => dataDir("chat-attach");
const inOurFolder = (path) => path.startsWith(`${dir()}/`) && !path.includes("/../");
const secondNow = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, "");

const found = new Map();
async function foundOnce(name, find) {
  if (found.has(name)) return found.get(name);
  const value = await find();
  found.set(name, value);
  return value;
}

const isMac = () => foundOnce("mac", async () => {
  try { return (await exec("uname", [])).stdout.trim() === "Darwin"; } catch { return false; }
});

export const paths = (list) => list.filter((path) => typeof path === "string" && path.startsWith("/")).map((path) => attached(path, false));

export async function fromClipboard() {
  const { files, picture } = await readClipboard({ mac: await isMac(), folder: dir(), name: `pasted-${secondNow()}` });
  if (files.length) return paths(files);
  return picture ? [attached(picture, true)] : [];
}

function landedAt({ stdout }) {
  try { return JSON.parse(stdout || "{}").path ?? null; } catch { return stdout.trim() || null; }
}

async function putOn(addr, { name }, path) {
  const answer = await hc(["put", addr, path, "--json"]);
  const there = answer.code === 0 ? landedAt(answer) : null;
  if (!there) throw new Error(`${name}: ${(answer.stderr || answer.stdout).trim()}`);
  return there;
}

export async function deliver(files, addr, machine) {
  const there = [];
  for (const file of files) {
    const here = file.image ? await shrink(file.path) : file.path;
    there.push(machine ? await putOn(addr, file, here) : here);
  }
  return there;
}

const quietly = (command, args) => { exec(command, args).catch(() => {}); };

export function drop({ temp, path }) {
  if (temp && inOurFolder(path)) quietly("rm", ["-f", path]);
}

const DAY_MIN = 24 * 60;
const KEPT_FOR = [["chat-attach", '-name "pasted-*"', 14 * DAY_MIN], ["chat-diagrams", '-name "*.svg"', DAY_MIN], ["chat-thumbs", "-type f", DAY_MIN]];
const PRUNE = KEPT_FOR.map(([, which, minutes], i) => `find "$${i + 1}" -maxdepth 1 ${which} -mmin +${minutes} -delete 2>/dev/null; `).join("");

export const prune = () => quietly("sh", ["-c", `${PRUNE}true`, "prune", ...KEPT_FOR.map(([folder]) => dataDir(folder))]);

export const pastedName = (first) => {
  const cps = [...first];
  return cps.length > 40 ? `${cps.slice(0, 39).join("")}…` : first;
};

const FILE_NAME_CHARS = 40;
const forFileName = (words) => words.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, FILE_NAME_CHARS) || "pasted-text";

export async function textFile(text) {
  const firstWords = text.split("\n").map((l) => l.trim()).find(Boolean) ?? "pasted text";
  const path = `${dir()}/pasted-${Date.now().toString(36)}-${forFileName(firstWords)}.txt`;
  try {
    await fs.mkdir(dir(), { recursive: true });
    await fs.writeFile(path, text);
  } catch { return null; }
  return { path, name: pastedName(firstWords), image: false, text: true, temp: true };
}

const FILE_CALL_TIMEOUT_MS = 3000;
const SHRINK_TIMEOUT_MS = 10000;
const stdoutOf = (r) => (r?.code === 0 ? r.stdout : null);
const run1 = (cmd, args) => exec(cmd, args, { timeout: FILE_CALL_TIMEOUT_MS }).then(stdoutOf, () => null);
const line = (s) => (s == null ? null : s.replace(/\n$/, "") || null);

async function statOf(p) {
  const s = (await isMac()) ? await run1("/usr/bin/stat", ["-L", "-f", "%HT|%z", "--", p]) : await run1("stat", ["-L", "-c", "%F|%s", "--", p]);
  const t = line(s);
  if (t == null) return null;
  const [kind, size] = t.split("|");
  return { file: kind.toLowerCase().startsWith("regular"), size: Number(size) };
}
const bytesAt = async (p, at, n) => String(await run1("od", ["-An", "-tx1", "-j", String(at), "-N", String(n), "--", p]) ?? "")
  .trim().split(/\s+/).filter(Boolean).map((h) => parseInt(h, 16));

async function shrunkName() {
  await fs.mkdir(dir(), { recursive: true }).catch(() => {});
  return `${dir()}/pasted-${secondNow()}-${Math.random().toString(36).slice(2, 8)}-small.jpg`;
}

export async function fileIo() {
  const io = {
    stat: statOf,
    head: (p, n) => bytesAt(p, 0, n),
    tail: (p, size, n) => bytesAt(p, Math.max(0, size - n), n),
    exists: async (p) => { try { return await fs.exists(p); } catch { return false; } },
    run: (argv) => exec(argv[0], argv.slice(1), { timeout: SHRINK_TIMEOUT_MS }).catch(() => null),
    dest: shrunkName,
  };
  io.tool = () => foundOnce("tool", () => findTool(io));
  return io;
}

export async function shrink(path) {
  try { return await pickShrink(await fileIo(), path); } catch { return path; }
}
