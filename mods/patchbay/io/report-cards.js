import { exec, writeTextFile } from "herdr";
import { dataFile, makePrivateFolders } from "./data.js";

const FOLDER = "report-cards";
const KEPT_DAYS = 400;
const cleaning = { begun: false };

async function dropOldOnce(dir) {
  if (cleaning.begun) return;
  cleaning.begun = true;
  await exec("find", [dir, "-type", "f", "-mtime", `+${KEPT_DAYS}`, "-delete"], { timeout: 5000 }).catch(() => null);
}

export async function writeReportCard(key, record) {
  const dir = dataFile(FOLDER), path = `${dir}/${key}.json`, tmp = `${path}.tmp`;
  try {
    await makePrivateFolders(dir);
    await writeTextFile(tmp, JSON.stringify(record), null);
    await exec("mv", [tmp, path], { timeout: 5000 });
  } catch (e) { console.log(`patchbay: a report's card was not saved: ${e?.message ?? e}`); }
  await dropOldOnce(dir);
}
