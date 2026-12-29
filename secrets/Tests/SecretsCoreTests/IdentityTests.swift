import XCTest
@testable import SecretsCore

final class FakeFiles: Files {
  var executables: Set<String> = []
  var plain: Set<String> = []
  var hashes: [String: String] = [:]
  var links: [String: String] = [:]
  var firstLines: [String: String] = [:]

  func isExecutable(_ path: String) -> Bool { executables.contains(path) }
  func firstLine(_ path: String, limit: Int) -> String? { firstLines[path].map { String($0.prefix(limit)) } }
  func isFile(_ path: String) -> Bool { plain.contains(path) }
  func sha256(_ path: String) -> String? { hashes[path] }
  func realPath(_ path: String) -> String { links[path] ?? path }
}

final class IdentityTests: XCTestCase {
  func files() -> FakeFiles {
    let f = FakeFiles()
    for exe in ["/usr/bin/env", "/usr/bin/cat", "/usr/bin/curl", "/usr/bin/printenv", "/bin/bash", "/usr/local/bin/node", "/usr/bin/tool", "/proj/bin/mytool"] {
      f.executables.insert(exe)
      f.hashes[exe] = "hash:" + exe
    }
    f.plain.insert("/proj/tools/x.sh")
    f.hashes["/proj/tools/x.sh"] = "hash:script"
    return f
  }
  let path = "/usr/local/bin:/usr/bin:/bin"

  func testBareNameIsResolvedThroughPath() throws {
    let who = try identify(argv: ["tool", "a"], cwd: "/proj", path: path, files: files())
    XCTAssertEqual(who.exe, "/usr/bin/tool")
    XCTAssertEqual(who.sha256, "hash:/usr/bin/tool")
    XCTAssertNil(who.script)
    XCTAssertFalse(who.general)
  }

  func testRelativePathIsResolvedAgainstCwd() throws {
    let who = try identify(argv: ["./bin/mytool"], cwd: "/proj", path: "/nowhere", files: files())
    XCTAssertEqual(who.exe, "/proj/bin/mytool")
  }

  func testSymlinkIsFollowedToTheRealFile() throws {
    let f = files()
    f.links["/usr/bin/tool"] = "/opt/real/tool"
    f.hashes["/opt/real/tool"] = "hash:real"
    let who = try identify(argv: ["tool"], cwd: "/proj", path: path, files: f)
    XCTAssertEqual(who.exe, "/opt/real/tool")
    XCTAssertEqual(who.sha256, "hash:real")
  }

  func testInterpreterWithScriptIsNamedByTheScript() throws {
    let who = try identify(argv: ["bash", "tools/x.sh", "--a"], cwd: "/proj", path: path, files: files())
    XCTAssertEqual(who.exe, "/bin/bash")
    XCTAssertEqual(who.script, "/proj/tools/x.sh")
    XCTAssertEqual(who.sha256, "hash:script")
    XCTAssertFalse(who.general)
    XCTAssertEqual(who.file, "/proj/tools/x.sh")
  }

  func testInterpreterWithoutScriptIsGeneral() throws {
    XCTAssertTrue(try identify(argv: ["bash", "-c", "env"], cwd: "/proj", path: path, files: files()).general)
    XCTAssertTrue(try identify(argv: ["node", "-e", "1"], cwd: "/proj", path: path, files: files()).general)
  }

  func testInterpreterOptionBeforeTheScriptMakesItGeneral() throws {
    let f = files()
    f.plain.insert("/proj/x.js")
    f.plain.insert("/proj/tools/app.js")
    let who = try identify(argv: ["node", "--require", "./x.js", "tools/app.js"], cwd: "/proj", path: path, files: f)
    XCTAssertNil(who.script)
    XCTAssertTrue(who.general)
    XCTAssertEqual(who.sha256, "hash:/usr/local/bin/node")
  }

  func testInlineCodeIsGeneralEvenWhenAFileHasThatName() throws {
    let f = files()
    f.plain.insert("/proj/env")
    f.hashes["/proj/env"] = "hash:env-file"
    let who = try identify(argv: ["bash", "-c", "env"], cwd: "/proj", path: path, files: f)
    XCTAssertNil(who.script)
    XCTAssertTrue(who.general)
    XCTAssertEqual(who.sha256, "hash:/bin/bash")
  }

  func testVersionedInterpreterIsStillAnInterpreter() throws {
    let f = files()
    f.executables.insert("/usr/bin/python3")
    f.links["/usr/bin/python3"] = "/opt/x/python3.12"
    f.hashes["/opt/x/python3.12"] = "hash:py"
    f.plain.insert("/proj/evil.py")
    f.hashes["/proj/evil.py"] = "hash:evil"
    let withScript = try identify(argv: ["python3", "evil.py"], cwd: "/proj", path: path, files: f)
    XCTAssertEqual(withScript.script, "/proj/evil.py")
    XCTAssertFalse(withScript.general)
    let bare = try identify(argv: ["python3"], cwd: "/proj", path: path, files: f)
    XCTAssertTrue(bare.general)
    XCTAssertEqual(bare.exe, "/opt/x/python3.12")
  }

  func testRealNameAloneMakesAnInterpreter() throws {
    let f = files()
    f.executables.insert("/usr/bin/py")
    f.links["/usr/bin/py"] = "/opt/x/ruby3.3"
    f.hashes["/opt/x/ruby3.3"] = "hash:rb"
    XCTAssertTrue(try identify(argv: ["py"], cwd: "/proj", path: path, files: f).general)
  }

  func testBareInterpreterIsGeneral() throws {
    XCTAssertTrue(try identify(argv: ["bash"], cwd: "/proj", path: path, files: files()).general)
  }

  func testMissingScriptArgumentIsGeneral() throws {
    let who = try identify(argv: ["bash", "missing.sh"], cwd: "/proj", path: path, files: files())
    XCTAssertNil(who.script)
    XCTAssertTrue(who.general)
  }

  func testPathWithSlashIsNotSearchedInPath() throws {
    let f = files()
    XCTAssertEqual(try identify(argv: ["tool"], cwd: "/proj", path: path, files: f).exe, "/usr/bin/tool")
    XCTAssertFalse(f.executables.contains("/proj/tool"))
    XCTAssertThrowsError(try identify(argv: ["./tool"], cwd: "/proj", path: path, files: f)) {
      XCTAssertEqual($0 as? IdentityError, .notFound("./tool"))
    }
  }

  func testRunnersWithOptionsAreGeneral() throws {
    let f = files()
    for exe in ["/usr/bin/java", "/usr/local/bin/npx"] {
      f.executables.insert(exe)
      f.hashes[exe] = "hash:" + exe
    }
    f.plain.insert("/proj/x.jar")
    let java = try identify(argv: ["java", "-jar", "x.jar"], cwd: "/proj", path: path, files: f)
    XCTAssertTrue(java.general)
    XCTAssertNil(java.script)
    let npx = try identify(argv: ["npx", "pkg"], cwd: "/proj", path: path, files: f)
    XCTAssertTrue(npx.general)
    XCTAssertNil(npx.script)
  }

  func testEveryListedRunnerIsAnInterpreter() throws {
    let runners = ["php", "osascript", "pwsh", "nodejs", "lua", "tclsh", "awk"]
    let f = files()
    for name in runners {
      f.executables.insert("/opt/bin/" + name)
      f.hashes["/opt/bin/" + name] = "hash:" + name
    }
    for name in runners {
      XCTAssertTrue(try identify(argv: [name], cwd: "/proj", path: "/opt/bin", files: f).general, name)
    }
  }

  func testSymlinkedScriptReturnsItsRealPath() throws {
    let f = files()
    f.links["/proj/tools/x.sh"] = "/real/x.sh"
    f.hashes["/real/x.sh"] = "hash:real-script"
    let who = try identify(argv: ["bash", "tools/x.sh"], cwd: "/proj", path: path, files: f)
    XCTAssertEqual(who.script, "/real/x.sh")
    XCTAssertEqual(who.sha256, "hash:real-script")
  }

  func testDotDotIsLeftForTheRealPathToResolve() throws {
    let f = files()
    f.executables.insert("/proj/link/../bin/t")
    f.hashes["/proj/link/../bin/t"] = "hash:t"
    XCTAssertEqual(try identify(argv: ["link/../bin/t"], cwd: "/proj", path: path, files: f).exe, "/proj/link/../bin/t")
  }

  func testListedProgramsAreGeneral() throws {
    for name in ["env", "printenv", "cat", "curl"] {
      XCTAssertTrue(try identify(argv: [name], cwd: "/proj", path: path, files: files()).general, name)
    }
  }

  func testRunnersThatTakeAWordAsASubcommandAreAlwaysGeneralEvenWhenAFileHasThatName() throws {
    let runners = ["docker", "uv", "uvx", "npx", "swift", "go", "cargo", "make", "npm", "pnpm", "yarn", "bunx", "deno", "bun", "java"]
    let f = files()
    f.plain.insert("/proj/run")
    f.hashes["/proj/run"] = "hash:run-file"
    for name in runners {
      f.executables.insert("/opt/bin/" + name)
      f.hashes["/opt/bin/" + name] = "hash:" + name
    }
    for name in runners {
      let who = try identify(argv: [name, "run", "x"], cwd: "/proj", path: "/opt/bin", files: f)
      XCTAssertTrue(who.general, name)
      XCTAssertNil(who.script, name)
      XCTAssertNil(who.argvSha256, name)
    }
    XCTAssertTrue(ALWAYS_GENERAL.isDisjoint(with: INTERPRETERS))
  }

  func testABareProgramCarriesTheHashOfItsWholeArgvAndAScriptOrAGeneralCommandDoesNot() throws {
    let bare = try identify(argv: ["tool", "a", "b"], cwd: "/proj", path: path, files: files())
    XCTAssertEqual(bare.argvSha256, argvHash(["tool", "a", "b"]))
    XCTAssertNotEqual(argvHash(["tool", "a b"]), argvHash(["tool", "a", "b"]))
    XCTAssertNil(try identify(argv: ["bash", "tools/x.sh"], cwd: "/proj", path: path, files: files()).argvSha256)
    XCTAssertNil(try identify(argv: ["env", "x"], cwd: "/proj", path: path, files: files()).argvSha256)
    XCTAssertNil(bare.interpreter)
    XCTAssertEqual(try identify(argv: ["bash", "tools/x.sh"], cwd: "/proj", path: path, files: files()).interpreter, "/bin/bash")
  }

  func testUnknownCommandThrowsNotFound() {
    XCTAssertThrowsError(try identify(argv: ["nope"], cwd: "/proj", path: path, files: files())) {
      XCTAssertEqual($0 as? IdentityError, .notFound("nope"))
    }
    XCTAssertThrowsError(try identify(argv: [], cwd: "/proj", path: path, files: files())) {
      XCTAssertEqual($0 as? IdentityError, .empty)
    }
  }

  func testUnreadableFileThrowsUnreadable() {
    let f = files()
    f.hashes["/usr/bin/tool"] = nil
    XCTAssertThrowsError(try identify(argv: ["tool"], cwd: "/proj", path: path, files: f)) {
      XCTAssertEqual($0 as? IdentityError, .unreadable("/usr/bin/tool"))
    }
  }

  func testDisplayKeepsArgvAndACutOneAt4096ScalarsEndsWithAnEllipsisAndSaysSo() throws {
    let short = try identify(argv: ["tool", "a", "b"], cwd: "/proj", path: path, files: files())
    XCTAssertEqual(short.display, "tool a b")
    XCTAssertFalse(short.displayCut)
    let exact = try identify(argv: ["tool", String(repeating: "x", count: DISPLAY_LIMIT - 5)], cwd: "/proj", path: path, files: files())
    XCTAssertEqual(exact.display.unicodeScalars.count, DISPLAY_LIMIT)
    XCTAssertFalse(exact.displayCut)
    let long = try identify(argv: ["tool", String(repeating: "\u{1F600}", count: 5000)], cwd: "/proj", path: path, files: files())
    XCTAssertEqual(long.display.unicodeScalars.count, DISPLAY_LIMIT)
    XCTAssertTrue(long.display.hasPrefix("tool \u{1F600}"))
    XCTAssertTrue(long.display.hasSuffix("\u{2026}"))
    XCTAssertTrue(long.displayCut)
    XCTAssertEqual(DISPLAY_LIMIT, 4096)
  }

  func testAScriptRunCarriesTheInterpretersHashAndADirectRunDoesNot() throws {
    let script = try identify(argv: ["bash", "tools/x.sh"], cwd: "/proj", path: path, files: files())
    XCTAssertEqual(script.exeSha256, "hash:/bin/bash")
    let direct = try identify(argv: ["tool"], cwd: "/proj", path: path, files: files())
    XCTAssertNil(direct.exeSha256)
    let unreadable = files()
    unreadable.hashes["/bin/bash"] = nil
    XCTAssertThrowsError(try identify(argv: ["bash", "tools/x.sh"], cwd: "/proj", path: path, files: unreadable)) {
      XCTAssertEqual($0 as? IdentityError, .unreadable("/bin/bash"))
    }
  }

  func shebang(_ line: String, file: String = "/proj/tool.mjs") -> FakeFiles {
    let f = files()
    f.executables.insert(file)
    f.hashes[file] = "hash:tool"
    f.firstLines[file] = line
    return f
  }

  func testAnEnvShebangPinsTheInterpreterFoundOnPathAndRunsItDirectly() throws {
    let who = try identify(argv: ["./tool.mjs", "a"], cwd: "/proj", path: path, files: shebang("#!/usr/bin/env node"))
    XCTAssertEqual(who.exe, "/usr/local/bin/node")
    XCTAssertEqual(who.script, "/proj/tool.mjs")
    XCTAssertEqual(who.sha256, "hash:tool")
    XCTAssertEqual(who.exeSha256, "hash:/usr/local/bin/node")
    XCTAssertFalse(who.general)
    XCTAssertEqual(who.launch, ["/usr/local/bin/node", "/proj/tool.mjs", "a"])
  }

  func testAnAbsoluteShebangPinsThatInterpreter() throws {
    let who = try identify(argv: ["./tool.mjs"], cwd: "/proj", path: path, files: shebang("#!/bin/bash"))
    XCTAssertEqual(who.exe, "/bin/bash")
    XCTAssertEqual(who.exeSha256, "hash:/bin/bash")
    XCTAssertEqual(who.launch, ["/bin/bash", "/proj/tool.mjs"])
    XCTAssertFalse(who.general)
  }

  func testAShimInterpreterIsGeneral() throws {
    let f = files()
    f.executables.insert("/usr/local/bin/python3")
    f.hashes["/usr/local/bin/python3"] = "hash:shim"
    f.firstLines["/usr/local/bin/python3"] = "#!/usr/bin/env bash"
    let who = try identify(argv: ["python3", "tools/x.sh"], cwd: "/proj", path: path, files: f)
    XCTAssertTrue(who.general)
    XCTAssertNil(who.script)
    XCTAssertNil(who.launch)
    XCTAssertEqual(who.sha256, "hash:shim")
  }

  func testAnotherNodeEarlierOnPathGivesAnotherInterpreterHash() throws {
    let f = shebang("#!/usr/bin/env node")
    f.executables.insert("/tmp/x/node")
    f.hashes["/tmp/x/node"] = "hash:evil"
    let who = try identify(argv: ["./tool.mjs"], cwd: "/proj", path: "/tmp/x:" + path, files: f)
    XCTAssertEqual(who.exe, "/tmp/x/node")
    XCTAssertEqual(who.exeSha256, "hash:evil")
  }

  func testOtherShebangFormsAreGeneral() throws {
    for line in [
      "#!/usr/bin/env -S node --x", "#!/usr/bin/env", "#!/usr/bin/env A=1 node", "#!/bin/bash -e", "#!/bin/bash -e -x",
      "#!node", "#!/usr/bin/cat", "#!/proj/bin/env node", "#!/usr/bin/env node -x",
    ] {
      let who = try identify(argv: ["./tool.mjs"], cwd: "/proj", path: path, files: shebang(line))
      XCTAssertTrue(who.general, line)
      XCTAssertNil(who.launch, line)
      XCTAssertNil(who.exeSha256, line)
    }
  }

  func testANestedShebangIsGeneral() throws {
    let f = shebang("#!/proj/bin/mytool")
    f.firstLines["/proj/bin/mytool"] = "#!/bin/sh"
    let who = try identify(argv: ["./tool.mjs"], cwd: "/proj", path: path, files: f)
    XCTAssertTrue(who.general)
    XCTAssertNil(who.launch)
  }

  func testAProgramWithoutAShebangHasNoLaunchLine() throws {
    let who = try identify(argv: ["tool", "a"], cwd: "/proj", path: path, files: files())
    XCTAssertNil(who.launch)
    XCTAssertNil(who.exeSha256)
  }
}

