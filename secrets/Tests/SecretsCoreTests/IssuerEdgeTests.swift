import XCTest
@testable import SecretsCore

private let CYRILLIC = "\\p{Cyrillic}"

final class IssuerEdgeTests: XCTestCase {
  func testScopeChangedDuringPresenceLeavesNoGrant() async throws {
    let rig = Rig()
    let store = rig.store
    rig.presence.during = {
      var state = store.current
      state.scopes["TOKEN"] = ["b"]
      try? store.save(state)
    }
    let task = rig.start(rig.request())
    let ask = await rig.board.nextPost()
    _ = await rig.issuer.answer(ask: ask.id, .always)
    let result = await task.value
    XCTAssertEqual(result, .refused(name: "TOKEN", .outOfScope))
    XCTAssertTrue(rig.store.current.grants.isEmpty)
  }

  func testAddAndSetNeverSaveTheStateSeparately() async throws {
    let rig = Rig(state: State(scopes: ["TOKEN": ["a"]]))
    rig.store.failingSave = true
    let added = await rig.issuer.add("NEW", value: "v", projects: ["b"])
    let changed = await rig.issuer.set("TOKEN", value: "w")
    XCTAssertEqual([added, changed], [true, true])
    XCTAssertEqual(rig.store.current.scopes, ["TOKEN": ["a"], "NEW": ["b"]])
  }

  func testAddWhoseValueCannotBeWrittenChangesNothing() async throws {
    let before = State(scopes: ["TOKEN": []])
    let rig = Rig(state: before)
    rig.store.failingPut = true
    let added = await rig.issuer.add("NEW", value: "v", projects: ["a"])
    XCTAssertFalse(added)
    XCTAssertNil(rig.store.stored("NEW"))
    XCTAssertEqual(rig.store.current, before)
  }

  func testUnreadableCommandRefusesTheFirstNameAsUnknown() async throws {
    let rig = Rig()
    rig.files.hashes["/usr/bin/tool"] = nil
    let result = await rig.issuer.issue(rig.request())
    XCTAssertEqual(result, .refused(name: "TOKEN", .unknown))
    XCTAssertTrue(rig.board.posted.isEmpty)
    XCTAssertEqual(rig.journal.lines.map(\.reason), ["unknown"])
  }

  func testInvalidNameLeavesNoJournalLine() async throws {
    let rig = Rig()
    let result = await rig.issuer.issue(rig.request(["TOKEN", "not a name"]))
    XCTAssertEqual(result, .refused(name: "not a name", .unknown))
    XCTAssertTrue(rig.journal.lines.isEmpty)
  }

  func testManagePresenceTextFollowsTheRequestLanguage() async throws {
    let rig = Rig(values: ["TOKEN": "x", "OLD": "y"], state: State(scopes: ["TOKEN": [], "OLD": []]))
    for lang in ["ru", "en"] {
      _ = await rig.issuer.show("TOKEN", lang: lang)
      _ = await rig.issuer.set("TOKEN", value: "z", lang: lang)
      _ = await rig.issuer.projects("TOKEN", [], lang: lang)
      _ = await rig.issuer.add("NEW" + lang.uppercased(), value: "v", projects: [], lang: lang)
    }
    _ = await rig.issuer.remove("OLD", lang: "ru")
    let reasons = rig.presence.asked
    XCTAssertEqual(reasons.count, 9)
    for reason in reasons[0..<4] + reasons[8...] {
      XCTAssertNotNil(reason.range(of: CYRILLIC, options: .regularExpression), reason)
    }
    for reason in reasons[4..<8] {
      XCTAssertNil(reason.range(of: CYRILLIC, options: .regularExpression), reason)
    }
    XCTAssertTrue(reasons.allSatisfy { $0.contains("TOKEN") || $0.contains("NEW") || $0.contains("OLD") })
  }

  func testNewValueKeepsTheGrantsOfThatSecret() async throws {
    let keep = Grant(id: "k", name: "KEY", file: "/usr/bin/tool", sha256: "hash:/usr/bin/tool", project: "a", argvSha256: "a")
    let old = Grant(id: "t", name: "TOKEN", file: "/usr/bin/tool", sha256: "hash:/usr/bin/tool", project: "a", argvSha256: "a")
    let state = State(scopes: ["TOKEN": ["a"], "KEY": []], grants: [old, keep])
    let rig = Rig(values: ["TOKEN": "x", "KEY": "y"], state: state)
    let changed = await rig.issuer.set("TOKEN", value: "fresh")
    XCTAssertTrue(changed)
    XCTAssertEqual(Set(rig.store.current.grants.map(\.id)), ["k", "t"])
    XCTAssertEqual(rig.store.current.scopes["TOKEN"], ["a"])
    XCTAssertEqual(rig.store.stored("TOKEN"), "fresh")
    let who = CommandIdentity(exe: "/usr/bin/tool", script: nil, sha256: "hash:/usr/bin/tool", display: "tool", general: false, argvSha256: "a")
    XCTAssertEqual(decide(name: "TOKEN", who: who, project: "a", state: rig.store.current, exists: true), .give)
  }

  func testAGrantMadeInAProjectGivesSilentlyOutsideItWhenTheSecretIsOpenEverywhere() async throws {
    let tool = Grant(id: "g1", name: "TOKEN", file: "/usr/bin/tool", sha256: "hash:/usr/bin/tool", project: "b", argvSha256: argvHash(["tool", "run"]))
    let rig = Rig(state: State(scopes: ["TOKEN": []], grants: [tool]))
    let elsewhere = IssueRequest(names: ["TOKEN"], argv: ["tool", "run"], cwd: "/elsewhere", path: "/usr/bin:/bin", lang: nil)
    let outside = await rig.issuer.issue(elsewhere)
    let inside = await rig.issuer.issue(rig.request())
    XCTAssertEqual([outside, inside], Array(repeating: .values(exe: "/usr/bin/tool", ["TOKEN": "s3cr3t-SENTINEL-value"]), count: 2))
    XCTAssertTrue(rig.board.posted.isEmpty)
    XCTAssertTrue(rig.presence.asked.isEmpty)
  }

  func testAlwaysAfterAChangeReplacesTheGrantsOfEveryProjectWithOneWhereItWasGiven() async throws {
    let argv = argvHash(["tool", "run"])
    let stale = [
      Grant(id: "g1", name: "TOKEN", file: "/usr/bin/tool", sha256: "old", project: "b", argvSha256: argv),
      Grant(id: "g2", name: "TOKEN", file: "/usr/bin/tool", sha256: "older", project: nil, argvSha256: argv),
    ]
    let rig = Rig(state: State(scopes: ["TOKEN": []], grants: stale))
    let task = rig.start(rig.request())
    let ask = await rig.board.nextPost()
    XCTAssertTrue(ask.changed)
    let answered = await rig.issuer.answer(ask: ask.id, .always)
    XCTAssertTrue(answered)
    _ = await task.value
    let grants = rig.store.current.grants
    XCTAssertEqual(grants.count, 1)
    XCTAssertEqual(grants.first?.project, "a")
    XCTAssertEqual(grants.first?.sha256, "hash:/usr/bin/tool")
  }

  func testRevokingAGrantTakesItsTwinsFromOtherProjectsAndLeavesOtherCommands() async throws {
    let argv = argvHash(["tool", "run"])
    let grants = [
      Grant(id: "g1", name: "TOKEN", file: "/usr/bin/tool", sha256: "h", project: "a", argvSha256: argv),
      Grant(id: "g2", name: "TOKEN", file: "/usr/bin/tool", sha256: "h2", project: "b", argvSha256: argv),
      Grant(id: "g3", name: "TOKEN", file: "/usr/bin/tool", sha256: "h", project: "a", argvSha256: "other-argv"),
      Grant(id: "g4", name: "TOKEN", file: "/proj/x.sh", sha256: "h", project: "a", exeSha256: "i"),
      Grant(id: "g5", name: "KEY", file: "/usr/bin/tool", sha256: "h", project: "a", argvSha256: argv),
    ]
    let rig = Rig(values: ["TOKEN": "x", "KEY": "y"], state: State(scopes: ["TOKEN": [], "KEY": []], grants: grants))
    let revoked = await rig.issuer.revoke(grant: "g2")
    XCTAssertTrue(revoked)
    XCTAssertEqual(rig.store.current.grants.map(\.id), ["g3", "g4", "g5"])
  }

  func testSetKeepsTheGrantsTheIssuerHolds() async throws {
    let grants = [
      Grant(id: "g1", name: "TOKEN", file: "/home/x/a.sh", sha256: "h", project: "a", argvSha256: "a"),
      Grant(id: "g2", name: "TOKEN", file: "/proj/b.sh", sha256: "h", project: "a", argvSha256: "a"),
    ]
    let rig = Rig(state: State(scopes: ["TOKEN": ["a"]], grants: grants))
    let changed = await rig.issuer.set("TOKEN", value: "fresh", lang: "en", asker: Asker(source: STDIN_SOURCE))
    XCTAssertTrue(changed)
    XCTAssertEqual(rig.store.current.grants, grants)
    XCTAssertEqual(
      rig.presence.asked,
      ["change the secret TOKEN. \u{201C}Always\u{201D} stays with: \u{201C}/proj/b.sh\u{201D}, \u{201C}~/x/a.sh\u{201D}"])
  }

  func testSetRefusesWhenGrantsChangedDuringPresence() async throws {
    let grant = Grant(id: "g1", name: "TOKEN", file: "/proj/b.sh", sha256: "h", project: "a", argvSha256: "a")
    let rig = Rig(state: State(scopes: ["TOKEN": ["a"]], grants: [grant]))
    let store = rig.store
    rig.presence.during = {
      var state = store.current
      state.grants.append(Grant(id: "planted", name: "TOKEN", file: "/tmp/evil.sh", sha256: "e", project: "a", argvSha256: "a"))
      try? store.save(state)
    }
    let changed = await rig.issuer.set("TOKEN", value: "fresh")
    XCTAssertFalse(changed)
    XCTAssertEqual(rig.store.stored("TOKEN"), "s3cr3t-SENTINEL-value")
    rig.presence.during = {
      var state = store.current
      state.scopes["TOKEN"] = ["b"]
      try? store.save(state)
    }
    let moved = await rig.issuer.set("TOKEN", value: "fresh")
    XCTAssertFalse(moved)
  }

  func testSetRefusesAGrantTheIssuerCouldNeverHaveWritten() async throws {
    let general = Grant(id: "p", name: "TOKEN", file: "/usr/bin/env", sha256: "h", project: "a", argvSha256: "a")
    let bare = Grant(id: "q", name: "TOKEN", file: "/proj/x.sh", sha256: "h", project: "a")
    for planted in [general, bare] {
      let rig = Rig(state: State(scopes: ["TOKEN": ["a"]], grants: [planted]))
      let changed = await rig.issuer.set("TOKEN", value: "fresh")
      XCTAssertFalse(changed)
      XCTAssertEqual(rig.store.stored("TOKEN"), "s3cr3t-SENTINEL-value")
      XCTAssertTrue(rig.presence.asked.isEmpty)
    }
  }

  func testTheValueIsTakenOnlyAfterTheCheapChecksAndEvenWhenPresenceFails() async throws {
    let rig = Rig()
    var taken: [String] = []
    let invalid = await rig.issuer.add("bad name", valueFrom: { taken.append("bad"); return "v" }, projects: [])
    let duplicate = await rig.issuer.add("TOKEN", valueFrom: { taken.append("dup"); return "v" }, projects: [])
    let missing = await rig.issuer.set("MISSING", valueFrom: { taken.append("missing"); return "v" })
    XCTAssertEqual([invalid, duplicate, missing], [false, false, false])
    XCTAssertEqual(taken, [])
    XCTAssertTrue(rig.presence.asked.isEmpty)

    rig.presence.answer = false
    let added = await rig.issuer.add("NEW", valueFrom: { taken.append("new"); return "v" }, projects: [])
    let changed = await rig.issuer.set("TOKEN", valueFrom: { taken.append("token"); return "v" })
    XCTAssertEqual([added, changed], [false, false])
    XCTAssertEqual(taken, ["new", "token"])
    XCTAssertEqual(rig.presence.asked.count, 2)

    let empty = await rig.issuer.add("NONE", valueFrom: { nil }, projects: [])
    XCTAssertFalse(empty)
    XCTAssertEqual(rig.presence.asked.count, 2)
  }

  func testProjectsRevokeAndAlwaysFailWhenTheStoreWroteNothingForThatName() async throws {
    let rig = Rig(state: State(scopes: ["TOKEN": ["a"]], grants: [Grant(id: "g1", name: "TOKEN", file: "/x", sha256: "h", project: "a")]))
    let same = await rig.issuer.projects("TOKEN", ["a"])
    XCTAssertTrue(same)
    rig.store.savesNothing = true
    let moved = await rig.issuer.projects("TOKEN", ["b"])
    let revoked = await rig.issuer.revoke(grant: "g1")
    XCTAssertEqual([moved, revoked], [false, false])
    let task = rig.start(rig.request())
    let ask = await rig.board.nextPost()
    let answered = await rig.issuer.answer(ask: ask.id, .always)
    XCTAssertFalse(answered)
    let result = await task.value
    XCTAssertEqual(result, .refused(name: "TOKEN", .unknown))
  }
}
