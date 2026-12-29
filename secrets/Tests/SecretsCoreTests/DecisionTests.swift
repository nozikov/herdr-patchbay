import XCTest
@testable import SecretsCore

final class DecisionTests: XCTestCase {
  func who(_ file: String = "/bin/tool", hash: String = "h1", general: Bool = false) -> CommandIdentity {
    CommandIdentity(exe: file, script: nil, sha256: hash, display: file, general: general)
  }
  func stateWith(scopes: [String: [String]] = ["TOKEN": []], grants: [Grant] = []) -> State {
    State(scopes: scopes, grants: grants)
  }
  func grant(file: String = "/bin/tool", hash: String = "h1", project: String? = "a") -> Grant {
    Grant(id: "g", name: "TOKEN", file: file, sha256: hash, project: project)
  }

  func testUnknownSecretIsRefusedWithoutAsking() {
    XCTAssertEqual(decide(name: "TOKEN", who: who(), project: "a", state: stateWith(), exists: false), .refuse(.unknown))
    XCTAssertEqual(decide(name: "TOKEN", who: who(), project: "a", state: stateWith(scopes: [:]), exists: true), .refuse(.unknown))
  }

  func testSecretOutsideItsProjectsIsRefusedWithoutAsking() {
    let state = stateWith(scopes: ["TOKEN": ["a"]])
    XCTAssertEqual(decide(name: "TOKEN", who: who(), project: "b", state: state, exists: true), .refuse(.outOfScope))
    XCTAssertEqual(decide(name: "TOKEN", who: who(), project: nil, state: state, exists: true), .refuse(.outOfScope))
  }

  func testEmptyScopeMeansEverywhere() {
    let state = stateWith(scopes: ["TOKEN": []])
    XCTAssertEqual(decide(name: "TOKEN", who: who(), project: "zzz", state: state, exists: true), .ask(changed: false, allowAlways: true))
    XCTAssertEqual(decide(name: "TOKEN", who: who(), project: nil, state: state, exists: true), .ask(changed: false, allowAlways: true))
  }

  func testFirstRequestAsks() {
    XCTAssertEqual(decide(name: "TOKEN", who: who(), project: "a", state: stateWith(), exists: true), .ask(changed: false, allowAlways: true))
  }

  func testAGrantOnAGeneralCommandIsNotHonoured() {
    let state = stateWith(grants: [grant(file: "/usr/bin/env", hash: "h1")])
    XCTAssertEqual(
      decide(name: "TOKEN", who: who("/usr/bin/env", general: true), project: "a", state: state, exists: true),
      .ask(changed: false, allowAlways: false))
    let cut = CommandIdentity(exe: "/bin/tool", script: nil, sha256: "h1", display: "/bin/tool", general: false, displayCut: true)
    XCTAssertEqual(
      decide(name: "TOKEN", who: cut, project: "a", state: stateWith(grants: [grant()]), exists: true),
      .ask(changed: false, allowAlways: false))
  }

  func testGrantedFileWithSameHashGets() {
    let state = stateWith(grants: [grant()])
    XCTAssertEqual(decide(name: "TOKEN", who: who(), project: "a", state: state, exists: true), .give)
  }

  func testGrantedFileWithOtherHashAsksAsChanged() {
    let state = stateWith(grants: [grant(hash: "old")])
    XCTAssertEqual(decide(name: "TOKEN", who: who(hash: "new"), project: "a", state: state, exists: true), .ask(changed: true, allowAlways: true))
  }

  func testAGrantMadeInOneProjectGivesInAnotherProjectTheSecretAllows() {
    let state = stateWith(scopes: ["TOKEN": ["a", "b"]], grants: [grant(project: "a")])
    XCTAssertEqual(decide(name: "TOKEN", who: who(), project: "b", state: state, exists: true), .give)
    let everywhere = stateWith(grants: [grant(project: "a")])
    XCTAssertEqual(decide(name: "TOKEN", who: who(), project: nil, state: everywhere, exists: true), .give)
  }

  func testAGrantMadeInAnAllowedProjectStillRefusesOutsideTheSecretsProjects() {
    let state = stateWith(scopes: ["TOKEN": ["a"]], grants: [grant(project: "a")])
    XCTAssertEqual(decide(name: "TOKEN", who: who(), project: "c", state: state, exists: true), .refuse(.outOfScope))
    XCTAssertEqual(decide(name: "TOKEN", who: who(), project: nil, state: state, exists: true), .refuse(.outOfScope))
  }

  func testAChangedScriptAsksAsChangedInEveryProject() {
    let state = stateWith(grants: [grant(hash: "old", project: "a")])
    for project in ["a", "b", nil] as [String?] {
      XCTAssertEqual(decide(name: "TOKEN", who: who(hash: "new"), project: project, state: state, exists: true), .ask(changed: true, allowAlways: true))
    }
  }

  func testOfTwoOldGrantsFromTwoProjectsOneSameHashGives() {
    let state = stateWith(grants: [grant(hash: "old", project: "a"), grant(hash: "h1", project: "b")])
    XCTAssertEqual(decide(name: "TOKEN", who: who(), project: "a", state: state, exists: true), .give)
    let reversed = stateWith(grants: [grant(hash: "h1", project: "b"), grant(hash: "old", project: "a")])
    XCTAssertEqual(decide(name: "TOKEN", who: who(), project: "c", state: reversed, exists: true), .give)
  }

  func testBothHashesMustBeCurrentOnTheSameGrantNotSpreadOverTwoOldOnes() {
    let script = CommandIdentity(exe: "/bin/bash", script: "/p/x.sh", sha256: "s2", display: "bash x.sh", general: false, exeSha256: "i2")
    let newScriptOldInterpreter = Grant(id: "g1", name: "TOKEN", file: "/p/x.sh", sha256: "s2", project: "a", exeSha256: "i1")
    let oldScriptNewInterpreter = Grant(id: "g2", name: "TOKEN", file: "/p/x.sh", sha256: "s1", project: "b", exeSha256: "i2")
    let state = stateWith(grants: [newScriptOldInterpreter, oldScriptNewInterpreter])
    for project in ["a", "b", nil] as [String?] {
      XCTAssertEqual(decide(name: "TOKEN", who: script, project: project, state: state, exists: true), .ask(changed: true, allowAlways: true))
    }
  }

  func testAGrantForAnotherCommandOrOtherArgumentsDoesNotMatchInAnyProject() {
    let state = stateWith(grants: [grant(file: "/bin/other", project: "b")])
    XCTAssertEqual(decide(name: "TOKEN", who: who(), project: "a", state: state, exists: true), .ask(changed: false, allowAlways: true))
    let pinned = Grant(id: "g", name: "TOKEN", file: "/bin/tool", sha256: "h1", project: "b", argvSha256: "argv1")
    let other = CommandIdentity(exe: "/bin/tool", script: nil, sha256: "h1", display: "tool x", general: false, argvSha256: "argv2")
    XCTAssertEqual(decide(name: "TOKEN", who: other, project: "a", state: stateWith(grants: [pinned]), exists: true), .ask(changed: false, allowAlways: true))
    let otherName = Grant(id: "g", name: "KEY", file: "/bin/tool", sha256: "h1", project: "b")
    XCTAssertEqual(decide(name: "TOKEN", who: who(), project: "a", state: stateWith(grants: [otherName]), exists: true), .ask(changed: false, allowAlways: true))
  }

  func testAGeneralCommandGetsNoSilenceFromAGrantOfAnyProject() {
    let state = stateWith(grants: [grant(file: "/usr/bin/env", project: "a"), grant(file: "/usr/bin/env", project: "b")])
    for project in ["a", "b", nil] as [String?] {
      XCTAssertEqual(
        decide(name: "TOKEN", who: who("/usr/bin/env", general: true), project: project, state: state, exists: true),
        .ask(changed: false, allowAlways: false))
    }
  }

  func testAlwaysInAnotherProjectLeavesOneGrantForThatCommandWhereItWasGiven() {
    let before = stateWith(grants: [
      grant(hash: "old", project: "a"), grant(hash: "older", project: "c"), grant(file: "/bin/other", hash: "x", project: "a"),
    ])
    let after = granting(before, name: "TOKEN", who: who(hash: "new"), project: "b")
    let tool = after.grants.filter { $0.file == "/bin/tool" }
    XCTAssertEqual(tool.count, 1)
    XCTAssertEqual(tool.first?.sha256, "new")
    XCTAssertEqual(tool.first?.project, "b")
    XCTAssertEqual(after.grants.count, 2)
  }

  func testScriptIsTheGrantedFileWhenPresent() {
    let script = CommandIdentity(exe: "/usr/bin/node", script: "/p/run.js", sha256: "h1", display: "node run.js", general: false)
    let state = stateWith(grants: [grant(file: "/p/run.js")])
    XCTAssertEqual(decide(name: "TOKEN", who: script, project: "a", state: state, exists: true), .give)
  }

  func testGeneralProgramNeverGetsAlways() {
    XCTAssertEqual(decide(name: "TOKEN", who: who(general: true), project: "a", state: stateWith(), exists: true), .ask(changed: false, allowAlways: false))
  }

  func testGrantingReplacesTheStaleGrantOfThatFile() {
    let before = stateWith(grants: [grant(hash: "old"), grant(file: "/bin/other", hash: "x")])
    let after = granting(before, name: "TOKEN", who: who(hash: "new"), project: "a")
    XCTAssertEqual(after.grants.filter { $0.file == "/bin/tool" }.count, 1)
    XCTAssertEqual(after.grants.first { $0.file == "/bin/tool" }?.sha256, "new")
    XCTAssertEqual(after.grants.count, 2)
    let otherProject = granting(before, name: "TOKEN", who: who(hash: "new"), project: "b")
    XCTAssertEqual(otherProject.grants.filter { $0.file == "/bin/tool" }.count, 1)
  }

  func testACutDisplayNeverOffersAlways() {
    let cut = CommandIdentity(exe: "/bin/tool", script: nil, sha256: "h1", display: "x", general: false, displayCut: true)
    XCTAssertEqual(decide(name: "TOKEN", who: cut, project: "a", state: stateWith(), exists: true), .ask(changed: false, allowAlways: false))
  }

  func testABareProgramGrantGivesOnlyForTheSameArgvAndAnotherArgvIsAPlainAsk() {
    let run = CommandIdentity(exe: "/bin/tool", script: nil, sha256: "h1", display: "tool run", general: false, argvSha256: "argv1")
    let pinned = Grant(id: "g", name: "TOKEN", file: "/bin/tool", sha256: "h1", project: "a", argvSha256: "argv1")
    let state = stateWith(grants: [pinned])
    XCTAssertEqual(decide(name: "TOKEN", who: run, project: "a", state: state, exists: true), .give)
    let other = CommandIdentity(exe: "/bin/tool", script: nil, sha256: "h1", display: "tool x", general: false, argvSha256: "argv2")
    XCTAssertEqual(decide(name: "TOKEN", who: other, project: "a", state: state, exists: true), .ask(changed: false, allowAlways: true))
    let updated = CommandIdentity(exe: "/bin/tool", script: nil, sha256: "h2", display: "tool run", general: false, argvSha256: "argv1")
    XCTAssertEqual(decide(name: "TOKEN", who: updated, project: "a", state: state, exists: true), .ask(changed: true, allowAlways: true))
    let unpinned = stateWith(grants: [grant()])
    XCTAssertEqual(decide(name: "TOKEN", who: run, project: "a", state: unpinned, exists: true), .ask(changed: false, allowAlways: true))
    let both = granting(state, name: "TOKEN", who: other, project: "a")
    XCTAssertEqual(Set(both.grants.compactMap(\.argvSha256)), ["argv1", "argv2"])
    XCTAssertEqual(granting(state, name: "TOKEN", who: updated, project: "a").grants.map(\.sha256), ["h2"])
  }

  func testValidNameShape() {
    XCTAssertTrue(validName("JIRA_TOKEN"))
    XCTAssertTrue(validName(String(repeating: "A", count: 64)))
    for bad in ["jira", "1A", "", "A\n", "A\r\n", "A ", "JIRA_TOKEN\n", String(repeating: "A", count: 65)] { XCTAssertFalse(validName(bad), bad) }
  }

  func testAScriptGrantGivesOnlyThroughTheSameInterpreterBinary() {
    let script = CommandIdentity(exe: "/bin/bash", script: "/p/x.sh", sha256: "s1", display: "bash x.sh", general: false, exeSha256: "i1")
    let pinned = Grant(id: "g", name: "TOKEN", file: "/p/x.sh", sha256: "s1", project: "a", exeSha256: "i1")
    let state = stateWith(grants: [pinned])
    XCTAssertEqual(decide(name: "TOKEN", who: script, project: "a", state: state, exists: true), .give)
    let other = CommandIdentity(exe: "/tmp/x/bash", script: "/p/x.sh", sha256: "s1", display: "bash x.sh", general: false, exeSha256: "evil")
    XCTAssertEqual(decide(name: "TOKEN", who: other, project: "a", state: state, exists: true), .ask(changed: true, allowAlways: true))
    let unpinned = stateWith(grants: [Grant(id: "g", name: "TOKEN", file: "/p/x.sh", sha256: "s1", project: "a")])
    XCTAssertEqual(decide(name: "TOKEN", who: script, project: "a", state: unpinned, exists: true), .ask(changed: true, allowAlways: true))
    let granted = granting(stateWith(), name: "TOKEN", who: script, project: "a")
    XCTAssertEqual(granted.grants.first?.exeSha256, "i1")
  }

  func testAGrantWithoutAnInterpreterHashStillDecodes() throws {
    let json = Data(#"{"id":"g","name":"T","file":"/f","sha256":"h","project":null}"#.utf8)
    XCTAssertNil(try JSONDecoder().decode(Grant.self, from: json).exeSha256)
  }

  func testCodeLoadingVariablesAreOneList() {
    for name in ["BASH_ENV", "ENV", "NODE_OPTIONS", "PYTHONSTARTUP", "PYTHONPATH", "RUBYOPT", "RUBYLIB", "PERL5OPT",
      "PERL5LIB", "ZDOTDIR", "PERLLIB", "PERL5DB", "PYTHONHOME", "NODE_PATH", "JAVA_TOOL_OPTIONS", "_JAVA_OPTIONS",
      "JDK_JAVA_OPTIONS", "GIT_EXEC_PATH", "GIT_SSH", "GIT_SSH_COMMAND", "LD_PRELOAD", "LD_LIBRARY_PATH", "CDPATH", "IFS",
      "PROMPT_COMMAND", "DYLD_INSERT_LIBRARIES", "DYLD_ANYTHING", "BASH_FUNC_x%%", "DEVELOPER_DIR", "SDKROOT", "TOOLCHAINS",
      "XCODE_DEVELOPER_DIR_PATH", "PYTHONEXECUTABLE", "PYTHONUSERBASE", "PYTHONINSPECT", "PYTHONBREAKPOINT",
      "NODE_REPL_EXTERNAL_MODULE", "BUNDLE_GEMFILE", "CLASSPATH", "SHELLOPTS", "BASHOPTS", "PS4", "GIT_CONFIG_COUNT",
      "GIT_CONFIG_PARAMETERS", "GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM", "GIT_CONFIG_NOSYSTEM", "GIT_DIR", "GIT_WORK_TREE",
      "GIT_TEMPLATE_DIR", "GIT_PAGER", "GIT_ASKPASS", "GIT_PROXY_COMMAND", "GIT_EXTERNAL_DIFF", "GIT_SSL_NO_VERIFY",
      "NODE_TLS_REJECT_UNAUTHORIZED", "PYTHONHTTPSVERIFY", "RUBYGEMS_GEMDEPS", "__PYVENV_LAUNCHER__", "PYTHONWARNINGS",
      "XDG_CONFIG_HOME", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0"]
    {
      XCTAssertTrue(loadsCode(name), name)
      XCTAssertTrue(cannotBeGiven(name), name)
    }
    XCTAssertTrue(cannotBeGiven("PATH"))
    XCTAssertFalse(loadsCode("PATH"))
    XCTAssertFalse(cannotBeGiven("TOKEN"))
    XCTAssertFalse(loadsCode("BASH"))
    XCTAssertFalse(loadsCode("JAVA_HOME"))
    XCTAssertTrue(cannotBeGiven("HOME"))
    XCTAssertTrue(cannotBeGiven("PYTHONNOUSERSITE"))
    XCTAssertEqual(CHILD_SETTINGS, ["PYTHONNOUSERSITE": "1"])
    XCTAssertFalse(loadsCode("HOME"))
    for kept in ["SSL_CERT_FILE", "SSL_CERT_DIR", "REQUESTS_CA_BUNDLE", "NODE_EXTRA_CA_CERTS", "CURL_CA_BUNDLE", "HTTPS_PROXY",
      "HTTP_PROXY", "NO_PROXY", "https_proxy", "GIT_AUTHOR_NAME"]
    {
      XCTAssertFalse(loadsCode(kept), kept)
    }
  }
}
