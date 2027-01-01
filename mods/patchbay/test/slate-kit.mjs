import { after } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const WORLD = "fw";
const silent = { code: 0, stdout: "", stderr: "" };

export function execShellAtOnce(command, args) {
  if (command !== "sh") return silent;
  try { return { ...silent, stdout: execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) }; }
  catch (e) { return { code: e.status ?? 1, stdout: "", stderr: String(e.stderr ?? e) }; }
}

export function slateHome() {
  const root = mkdtempSync(join(tmpdir(), "pb-slate-kit-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  const folder = join(root, ".herdr/coordinators", WORLD), data = join(root, "data/patchbay"), marks = join(data, "notebooks.json");
  const at = (name) => join(folder, name);
  const kit = {
    root, folder, at,
    write: (name, text) => writeFileSync(at(name), text),
    read: (name) => readFileSync(at(name), "utf8"),
    copies: () => { try { return readdirSync(at("notes/archive/copies")).sort(); } catch { return []; } },
    moved: () => { try { return Object.keys(JSON.parse(readFileSync(marks, "utf8")).moved); } catch { return []; } },
    begin({ isMoved = true } = {}) {
      rmSync(root, { recursive: true, force: true });
      mkdirSync(at("notes"), { recursive: true });
      mkdirSync(data, { recursive: true });
      kit.write("notes/index.md", "# Notebook\n");
      if (isMoved) writeFileSync(marks, JSON.stringify({ version: 1, moved: { [WORLD]: 1 } }));
      return { home: root, appHome: root, exec: execShellAtOnce };
    },
  };
  return kit;
}
