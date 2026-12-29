import { parseSideRecords, serializeSideRecords } from "../lib/side-records.js";
import { dataFile, readText } from "./data.js";
import { saveDocFile } from "./doc-save.js";

export const sideRecordsFile = () => dataFile("side-branches.json");

export async function readSideRecords() {
  return parseSideRecords((await readText(sideRecordsFile())) ?? "");
}

export const saveSideRecords = (edit) =>
  saveDocFile(sideRecordsFile(), { parse: parseSideRecords, serialize: serializeSideRecords }, edit);
