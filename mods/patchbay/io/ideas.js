import * as fs from "fs/promises";
import { exec, writeTextFile } from "herdr";
import { parseIdeas, serializeIdeas } from "../lib/ideas.js";
import { parseRemoved, serializeRemoved } from "../lib/ideas-removed.js";
import { dataFile, makePrivateFolders, readText } from "./data.js";
import { saveDocFile } from "./doc-save.js";

export const ideasFile = () => dataFile("ideas.json");
const removedFile = () => dataFile("ideas-removed.json");
export const inboxDir = () => dataFile("ideas-inbox");
export const IDEAS = "patchbay.ideas";
export const IDEAS_WORK = "patchbay.ideas.work";

export async function readIdeas() {
  return parseIdeas((await readText(ideasFile())) ?? "");
}

export const saveIdeas = (edit) => saveDocFile(ideasFile(), { parse: parseIdeas, serialize: serializeIdeas }, edit);

export async function readRemoved() {
  return parseRemoved((await readText(removedFile())) ?? "");
}

export const saveRemoved = (edit) => saveDocFile(removedFile(), { parse: parseRemoved, serialize: serializeRemoved, startsOverWhenBroken: true }, edit);

export async function makeInbox() {
  try { await makePrivateFolders(inboxDir()); } catch {}
}

export function newIdeaId() {
  const hex = Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, "0");
  return `${Date.now()}-popup-${hex}`;
}

export async function writeIdeaRequest(req, ideaId = newIdeaId()) {
  await makeInbox();
  const final = `${inboxDir()}/${ideaId}.json`;
  const tmp = `${final}.tmp`;
  try {
    await writeTextFile(tmp, JSON.stringify(req), null);
    const r = await exec("mv", [tmp, final], { timeout: 5000 });
    if (r.code !== 0) throw new Error(`mv failed (${r.code})`);
    return ideaId;
  } catch (e) {
    console.log(`patchbay: ideas: request not written: ${e?.message ?? e}`);
    try { await exec("rm", ["-f", tmp], { timeout: 5000 }); } catch {}
    return null;
  }
}

async function inboxHasRequests() {
  try { return (await fs.readdir(inboxDir())).some((name) => name.endsWith(".json")); } catch { return true; }
}

export async function listInbox() {
  if (!(await inboxHasRequests())) return [];
  try {
    const r = await exec("find", [inboxDir(), "-maxdepth", "1", "-type", "f", "-name", "*.json"], { timeout: 5000 });
    return r.code === 0 ? r.stdout.split("\n").filter(Boolean).sort() : [];
  } catch { return []; }
}

export async function removeInbox(path) {
  if (typeof path !== "string" || !path.startsWith(`${inboxDir()}/`) || path.includes("/../")) return false;
  try { return (await exec("rm", ["-f", path], { timeout: 5000 })).code === 0; } catch { return false; }
}
