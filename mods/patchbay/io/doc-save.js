import * as fs from "fs/promises";
import { readTextFile, writeTextFile } from "herdr";
import { writeWithRetry } from "../lib/settings.js";
import { dataDir } from "./data.js";

const throwUnlessJson = (raw) => { if (raw !== null && raw.trim()) JSON.parse(raw); };

const editDocText = ({ parse, serialize, startsOverWhenBroken = false }, edit) => (raw) => {
  if (!startsOverWhenBroken) throwUnlessJson(raw);
  const doc = parse(raw ?? "");
  const next = edit(doc);
  return next === doc ? raw : serialize(next);
};

export async function saveDocFile(path, format, edit) {
  await fs.mkdir(dataDir(), { recursive: true });
  return writeWithRetry({
    read: () => readTextFile(path),
    edit: editDocText(format, edit),
    write: (text, expected) => writeTextFile(path, text, expected),
  });
}
