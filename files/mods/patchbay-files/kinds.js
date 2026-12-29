const ICONS = "mods/patchbay-files/icons";

const BY_NAME = Object.freeze({
  dockerfile: "docker", ".dockerignore": "ignore", ".gitignore": "ignore", ".env": "env",
  "build.gradle": "build", "settings.gradle": "build", "build.gradle.kts": "build", "pom.xml": "build", "package.json": "build",
  gradlew: "shell", "gradlew.bat": "shell", makefile: "shell",
});

const BY_EXT = Object.freeze({
  java: "class", md: "markdown", markdown: "markdown", sh: "shell", zsh: "shell", bash: "shell", bat: "shell",
  yml: "data", yaml: "data", json: "data", toml: "data", xml: "data",
  properties: "config", conf: "config", ini: "config", env: "env",
  js: "code", mjs: "code", ts: "code", tsx: "code", jsx: "code", kt: "code", kts: "code", py: "code", go: "code", rs: "code",
  swift: "code", sql: "code", html: "code", css: "code",
});

const TONE = Object.freeze({
  class: "unread", interface: "done", enum: "run", markdown: "unread", docker: "unread",
  data: "run", env: "run", ignore: "fg3",
});

const JAVA_KIND = /\b(class|interface|enum|record|@interface)\s+[A-Z]\w*/;
const JAVA_HEAD_LINES = 60;

export function kindOf(name, head = null) {
  const lower = String(name ?? "").toLowerCase();
  if (Object.hasOwn(BY_NAME, lower)) return BY_NAME[lower];
  if (lower.startsWith(".env.")) return "env";
  const ext = lower.includes(".") ? lower.split(".").pop() : "";
  const kind = Object.hasOwn(BY_EXT, ext) ? BY_EXT[ext] : "file";
  return kind === "class" && head ? javaKind(head) : kind;
}

export function javaKind(head) {
  const found = String(head).split("\n").slice(0, JAVA_HEAD_LINES).join("\n").match(JAVA_KIND)?.[1];
  if (found === "interface" || found === "@interface") return "interface";
  if (found === "enum") return "enum";
  return "class";
}

export const kindIcon = (kind) => (kind === "file" ? "file" : `kind-${kind}`);
export const kindTone = (kind, c) => c[TONE[kind] ?? "fg2"];

const FOLDER_ROLE = Object.freeze({ java: "source", kotlin: "source", js: "source", resources: "resources", test: "test" });
const SOURCE_PARENTS = new Set(["main", "test"]);

export function folderRole(path) {
  const parts = String(path ?? "").split("/");
  const name = parts.at(-1), parent = parts.at(-2);
  if (name === "test" && parent === "src") return "test";
  if (!SOURCE_PARENTS.has(parent) || parts.at(-3) !== "src") return null;
  const role = Object.hasOwn(FOLDER_ROLE, name) ? FOLDER_ROLE[name] : null;
  return parent === "test" && role === "source" ? "test" : role;
}

const ROLE_TONE = Object.freeze({ source: "unread", test: "done", resources: "run" });
export const folderTone = (role, c) => c[ROLE_TONE[role] ?? "fg2"];

export const shownName = (name) => (/\.java$/i.test(name) ? name.slice(0, -5) : name);

const GIT_TONE = Object.freeze({ M: "unread", A: "done", U: "wait", D: "fg3" });
export const gitTone = (mark, c) => (mark && Object.hasOwn(GIT_TONE, mark) ? c[GIT_TONE[mark]] : c.fg);

export function tabEntry(path, head = null) {
  const name = String(path ?? "").split("/").pop(), kind = kindOf(name, head);
  return { path, name: shownName(name), icon: `${ICONS}/${kindIcon(kind)}.svg`, tone: TONE[kind] ?? "fg2" };
}
