import { test } from "node:test";
import assert from "node:assert/strict";
import { kindOf, javaKind, folderRole, shownName, tabEntry, kindIcon } from "../kinds.js";
import { tabEntry as treeTabEntry } from "../../patchbay-files/kinds.js";
import { existsSync } from "node:fs";

test("a file's kind comes from its whole name first, then its extension, else a plain file", () => {
  assert.equal(kindOf("Dockerfile"), "docker");
  assert.equal(kindOf("build.gradle"), "build");
  assert.equal(kindOf(".gitignore"), "ignore");
  assert.equal(kindOf(".env.example"), "env");
  assert.equal(kindOf("CLAUDE.md"), "markdown");
  assert.equal(kindOf("deploy.sh"), "shell");
  assert.equal(kindOf("docker-compose.yml"), "data");
  assert.equal(kindOf("gradle.properties"), "config");
  assert.equal(kindOf("main.ts"), "code");
  assert.equal(kindOf("LICENSE"), "file");
  assert.equal(kindIcon("file"), "file");
  assert.equal(kindIcon("class"), "kind-class");
});

test("a .java file is a class until its head says interface or enum, so a tree that read no head still shows a class", () => {
  assert.equal(kindOf("UserService.java"), "class");
  assert.equal(kindOf("UserRepository.java", "public interface UserRepository extends JpaRepository<User, Long> {"), "interface");
  assert.equal(kindOf("UserStatus.java", "package a;\n\npublic enum UserStatus {"), "enum");
  assert.equal(javaKind("public @interface Audited {"), "interface");
  assert.equal(javaKind("public record Page(int n) {"), "class");
});

test("folder roles follow the Maven/Gradle layout only: src/main/java is source, src/main/resources resources, src/test test", () => {
  assert.equal(folderRole("src/main/java"), "source");
  assert.equal(folderRole("app/src/main/kotlin"), "source");
  assert.equal(folderRole("src/main/resources"), "resources");
  assert.equal(folderRole("src/test"), "test");
  assert.equal(folderRole("src/test/java"), "test");
  assert.equal(folderRole("src/main"), null);
  assert.equal(folderRole("docs/java"), null);
});

test("as in IDEA a Java file is named without .java, other files keep their extension", () => {
  assert.equal(shownName("UserService.java"), "UserService");
  assert.equal(shownName("build.gradle"), "build.gradle");
});

test("a code tab publishes its file's shown name, icon path and tone key for the tab bar, which cannot import this mod", () => {
  assert.deepEqual(tabEntry("src/User.java"), { path: "src/User.java", name: "User", icon: "mods/patchbay-code/icons/kind-class.svg", tone: "unread" });
  assert.deepEqual(tabEntry("deploy.sh"), { path: "deploy.sh", name: "deploy.sh", icon: "mods/patchbay-code/icons/kind-shell.svg", tone: "fg2" });
});

test("the tree and code tabs resolve icons in their own mod folders", () => {
  for (const path of ["A.java", "README.md", "LICENSE", "a.sh", "Dockerfile", "build.gradle", "a.yml", "a.properties", ".env", ".gitignore", "a.js"]) {
    const code = tabEntry(path), tree = treeTabEntry(path);
    assert.equal(tree.icon, `mods/patchbay-files/icons/${kindIcon(kindOf(path))}.svg`);
    assert.equal(existsSync(new URL(`../../../${code.icon}`, import.meta.url)), true, code.icon);
    assert.equal(existsSync(new URL(`../../../${tree.icon}`, import.meta.url)), true, tree.icon);
  }
});
