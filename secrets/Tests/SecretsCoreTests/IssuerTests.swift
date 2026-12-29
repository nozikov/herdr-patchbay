import XCTest
@testable import SecretsCore

private let SENTINEL = "s3cr3t-SENTINEL-value"
private let OTHER_SENTINEL = "k3y-SENTINEL-value"
private let TOOL = "/usr/bin/tool"
private let SCRIPT = "/proj/tools/x.sh"
private let TOOL_ARGV = ["tool", "run"]
private let CONFIG = Data(#"{"worlds":[{"projects":[{"id":"a","folder":"/proj"}]}]}"#.utf8)

final class Rig {
  let store: MemoryStore
  let presence = ScriptedPresence()
  let board = RecordingBoard()
  let clock = ManualClock()
  let files = FakeFiles()
  let journal = JournalRecorder()
  let issuer: Issuer

  init(values: [String: String] = ["TOKEN": SENTINEL], state: State = State(scopes: ["TOKEN": []])) {
    store = MemoryStore(values: values, state: state)
    for exe in [TOOL, "/bin/bash", "/usr/bin/env"] {
      files.executables.insert(exe)
      files.hashes[exe] = "hash:" + exe
    }
    files.plain.insert(SCRIPT)
    files.hashes[SCRIPT] = "hash:script"
    let journal = journal
    issuer = Issuer(
      store: store, presence: presence, board: board, clock: clock, files: files,
      journal: { journal.write($0) }, config: { CONFIG }, home: "/home", machine: "mac")
  }

  var nowMs: Double { clock.now().timeIntervalSince1970 * 1000 }

  func request(_ names: [String] = ["TOKEN"], argv: [String] = ["tool", "run"], lang: String? = nil) -> IssueRequest {
    IssueRequest(names: names, argv: argv, cwd: "/proj", path: "/usr/bin:/bin", lang: lang)
  }

  func start(_ r: IssueRequest, terminal: String? = "t1") -> Task<IssueResult, Never> {
    let issuer = issuer
    return Task {
      _ = await issuer.pendingAsks()
      return await issuer.issue(r, terminal: terminal)
    }
  }

  func polled() async {
    _ = await issuer.pendingAsks()
  }

  func leakText() throws -> String {
    let encoder = JSONEncoder()
    let lines = try journal.lines.map { String(decoding: try encoder.encode($0), as: UTF8.self) }
    let asks = try board.posted.map { String(decoding: try encoder.encode($0), as: UTF8.self) }
    return (lines + asks + presence.asked).joined(separator: "\n")
  }

  func assertNoValueLeaks(file: StaticString = #filePath, line: UInt = #line) throws {
    let text = try leakText()
    XCTAssertFalse(text.contains(SENTINEL), file: file, line: line)
    XCTAssertFalse(text.contains(OTHER_SENTINEL), file: file, line: line)
  }
}

private func grant(_ name: String = "TOKEN", file: String = TOOL, hash: String = "hash:" + TOOL, id: String = "g1") -> Grant {
  Grant(id: id, name: name, file: file, sha256: hash, project: "a", argvSha256: file == TOOL ? argvHash(TOOL_ARGV) : nil)
}

final class IssuerTests: XCTestCase {
  func testGrantedCommandGetsValuesWithoutAsking() async throws {
    let rig = Rig(state: State(scopes: ["TOKEN": []], grants: [grant()]))
    let result = await rig.issuer.issue(rig.request())
    XCTAssertEqual(result, .values(exe: TOOL, ["TOKEN": SENTINEL]))
    XCTAssertTrue(rig.board.posted.isEmpty)
    XCTAssertTrue(rig.presence.asked.isEmpty)
    XCTAssertEqual(rig.store.current, State(scopes: ["TOKEN": []], grants: [grant()]))
    try rig.assertNoValueLeaks()
  }

  func testFirstRequestPostsOneAskAndWaits() async throws {
    let rig = Rig()
    let task = rig.start(rig.request())
    let ask = await rig.board.nextPost()
    XCTAssertEqual(ask.names, ["TOKEN"])
    XCTAssertEqual(ask.command, "tool run")
    XCTAssertEqual(ask.file, TOOL)
    XCTAssertFalse(ask.changed)
    XCTAssertTrue(ask.allowAlways)
    XCTAssertEqual(ask.project, "a")
    XCTAssertEqual(ask.machine, "mac")
    XCTAssertEqual(ask.terminal, "t1")
    XCTAssertNil(ask.interpreter)
    XCTAssertEqual(ask.at, rig.nowMs)
    XCTAssertNotNil(ask.id.range(of: "^[0-9a-f]{32}$", options: .regularExpression))
    XCTAssertEqual(rig.board.posted.count, 1)
    XCTAssertTrue(rig.journal.lines.isEmpty)
    let answered = await rig.issuer.answer(ask: ask.id, .no)
    XCTAssertTrue(answered)
    _ = await task.value
    XCTAssertEqual(rig.board.posted.count, 1)
  }

  func testOnceGivesAndWritesNoGrant() async throws {
    let rig = Rig()
    let task = rig.start(rig.request())
    let ask = await rig.board.nextPost()
    let answered = await rig.issuer.answer(ask: ask.id, .once)
    XCTAssertTrue(answered)
    let result = await task.value
    XCTAssertEqual(result, .values(exe: TOOL, ["TOKEN": SENTINEL]))
    XCTAssertTrue(rig.store.current.grants.isEmpty)
    XCTAssertEqual(rig.board.taken, [ask.id])
    XCTAssertEqual(rig.presence.asked, ["give TOKEN to the command \u{201C}tool run\u{201D} \u{2014} once. WARNING: answered by an unknown program, not from the Patchbay window"])
    try rig.assertNoValueLeaks()
  }

  func testAlwaysGivesAndWritesAGrant() async throws {
    let rig = Rig()
    let task = rig.start(rig.request())
    let ask = await rig.board.nextPost()
    let answered = await rig.issuer.answer(ask: ask.id, .always)
    XCTAssertTrue(answered)
    let result = await task.value
    XCTAssertEqual(result, .values(exe: TOOL, ["TOKEN": SENTINEL]))
    let grants = rig.store.current.grants
    XCTAssertEqual(grants.count, 1)
    XCTAssertEqual(grants.first?.name, "TOKEN")
    XCTAssertEqual(grants.first?.file, TOOL)
    XCTAssertEqual(grants.first?.sha256, "hash:" + TOOL)
    XCTAssertEqual(grants.first?.project, "a")
    XCTAssertEqual(grants.first?.argvSha256, argvHash(TOOL_ARGV))
    XCTAssertEqual(rig.presence.asked, ["give TOKEN to the command \u{201C}tool run\u{201D} \u{2014} always. WARNING: answered by an unknown program, not from the Patchbay window"])
    let again = await rig.issuer.issue(rig.request())
    XCTAssertEqual(again, .values(exe: TOOL, ["TOKEN": SENTINEL]))
    XCTAssertEqual(rig.board.posted.count, 1)
  }

  func testNoRefusesAsDenied() async throws {
    let rig = Rig()
    let task = rig.start(rig.request())
    let ask = await rig.board.nextPost()
    let answered = await rig.issuer.answer(ask: ask.id, .no)
    XCTAssertTrue(answered)
    let result = await task.value
    XCTAssertEqual(result, .refused(name: "TOKEN", .denied))
    XCTAssertTrue(rig.presence.asked.isEmpty)
    XCTAssertEqual(rig.board.taken, [ask.id])
    let again = await rig.issuer.answer(ask: ask.id, .once)
    XCTAssertFalse(again)
    XCTAssertTrue(rig.presence.asked.isEmpty)
  }

  func testAnswerWithoutPresenceGivesNothing() async throws {
    let rig = Rig()
    rig.presence.answer = false
    let task = rig.start(rig.request())
    let ask = await rig.board.nextPost()
    let answered = await rig.issuer.answer(ask: ask.id, .always)
    XCTAssertFalse(answered)
    let result = await task.value
    XCTAssertEqual(result, .refused(name: "TOKEN", .denied))
    XCTAssertTrue(rig.store.current.grants.isEmpty)
    XCTAssertEqual(rig.board.taken, [ask.id])
    XCTAssertTrue(rig.store.valueReads.isEmpty)
  }

  func testNoAnswerIn120SecondsRefusesAsTimeoutAndTakesTheAskDown() async throws {
    let rig = Rig()
    let task = rig.start(rig.request())
    let ask = await rig.board.nextPost()
    await rig.clock.waitForSleeper()
    XCTAssertEqual(rig.clock.requested, [ANSWER_WAIT_SECONDS])
    XCTAssertEqual(ANSWER_WAIT_SECONDS, 120)
    rig.clock.advance(ANSWER_WAIT_SECONDS)
    let result = await task.value
    XCTAssertEqual(result, .refused(name: "TOKEN", .timeout))
    XCTAssertEqual(rig.board.taken, [ask.id])
    let late = await rig.issuer.answer(ask: ask.id, .once)
    XCTAssertFalse(late)
    XCTAssertEqual(rig.journal.lines.map(\.reason), ["timeout"])
  }

  func testAnsweredAskStopsItsTimer() async throws {
    let rig = Rig()
    let task = rig.start(rig.request())
    let ask = await rig.board.nextPost()
    await rig.clock.waitForSleeper()
    _ = await rig.issuer.answer(ask: ask.id, .once)
    _ = await task.value
    XCTAssertEqual(rig.clock.sleeping, 0)
  }

  func testChangedScriptAsksAgainAsChanged() async throws {
    let rig = Rig(state: State(scopes: ["TOKEN": []], grants: [grant(file: SCRIPT, hash: "hash:old")]))
    let task = rig.start(rig.request(argv: ["bash", "tools/x.sh"]))
    let ask = await rig.board.nextPost()
    XCTAssertTrue(ask.changed)
    XCTAssertTrue(ask.allowAlways)
    XCTAssertEqual(ask.file, SCRIPT)
    XCTAssertEqual(ask.interpreter, "/bin/bash")
    _ = await rig.issuer.answer(ask: ask.id, .always)
    let result = await task.value
    XCTAssertEqual(result, .values(exe: "/bin/bash", ["TOKEN": SENTINEL]))
    XCTAssertEqual(rig.store.current.grants.map(\.sha256), ["hash:script"])
  }

  func testAPlantedGrantForAGeneralProgramGivesNothingWithoutAsking() async throws {
    let planted = Grant(id: "p", name: "TOKEN", file: "/usr/bin/env", sha256: "hash:/usr/bin/env", project: "a")
    let rig = Rig(state: State(scopes: ["TOKEN": []], grants: [planted]))
    let task = rig.start(rig.request(argv: ["env"]))
    let ask = await rig.board.nextPost()
    XCTAssertFalse(ask.allowAlways)
    XCTAssertFalse(ask.changed)
    _ = await rig.issuer.answer(ask: ask.id, .no)
    let result = await task.value
    XCTAssertEqual(result, .refused(name: "TOKEN", .denied))
  }

  func testTheAnswerOfAChangedCommandSaysSoAndNamesTheProgramThatAnswers() async throws {
    let rig = Rig(state: State(scopes: ["TOKEN": []], grants: [grant(hash: "old")]))
    let task = rig.start(rig.request())
    let ask = await rig.board.nextPost()
    XCTAssertTrue(ask.changed)
    _ = await rig.issuer.answer(ask: ask.id, .once, answerer: "/bin/zsh")
    _ = await task.value
    XCTAssertEqual(
      rig.presence.asked,
      ["give TOKEN to the command \u{201C}tool run\u{201D} \u{2014} once. WARNING: the file changed since \u{201C}always\u{201D}. WARNING: answered by /bin/zsh, not from the Patchbay window"])
  }

  func testAlwaysOnAGeneralProgramIsTreatedAsOnce() async throws {
    let rig = Rig()
    let task = rig.start(rig.request(argv: ["env"]))
    let ask = await rig.board.nextPost()
    XCTAssertFalse(ask.allowAlways)
    let answered = await rig.issuer.answer(ask: ask.id, .always)
    XCTAssertTrue(answered)
    let result = await task.value
    XCTAssertEqual(result, .values(exe: "/usr/bin/env", ["TOKEN": SENTINEL]))
    XCTAssertTrue(rig.store.current.grants.isEmpty)
    XCTAssertEqual(rig.presence.asked, ["give TOKEN to the command \u{201C}env\u{201D} \u{2014} once. WARNING: answered by an unknown program, not from the Patchbay window"])
  }

  func testUnknownOrOutOfScopeNeverPostsAnAsk() async throws {
    let rig = Rig(values: ["TOKEN": SENTINEL, "SCOPED": OTHER_SENTINEL, "LOOSE": "x"], state: State(scopes: ["TOKEN": [], "SCOPED": ["b"]]))
    let unknown = await rig.issuer.issue(rig.request(["MISSING"]))
    XCTAssertEqual(unknown, .refused(name: "MISSING", .unknown))
    let noScope = await rig.issuer.issue(rig.request(["LOOSE"]))
    XCTAssertEqual(noScope, .refused(name: "LOOSE", .unknown))
    let outside = await rig.issuer.issue(rig.request(["SCOPED"]))
    XCTAssertEqual(outside, .refused(name: "SCOPED", .outOfScope))
    let invalid = await rig.issuer.issue(rig.request(["token"]))
    XCTAssertEqual(invalid, .refused(name: "token", .unknown))
    let missing = await rig.issuer.issue(rig.request(argv: ["nope", "x"]))
    XCTAssertEqual(missing, .notFound("nope"))
    XCTAssertTrue(rig.board.posted.isEmpty)
    XCTAssertTrue(rig.presence.asked.isEmpty)
    XCTAssertTrue(rig.store.valueReads.isEmpty)
    try rig.assertNoValueLeaks()
  }

  func testSeveralNamesAreOneAskAndAllOrNothing() async throws {
    let rig = Rig(values: ["TOKEN": SENTINEL, "KEY": OTHER_SENTINEL], state: State(scopes: ["TOKEN": [], "KEY": []], grants: [grant()]))
    let task = rig.start(rig.request(["TOKEN", "KEY"]))
    let ask = await rig.board.nextPost()
    XCTAssertEqual(ask.names, ["KEY"])
    _ = await rig.issuer.answer(ask: ask.id, .once)
    let both = await task.value
    XCTAssertEqual(both, .values(exe: TOOL, ["TOKEN": SENTINEL, "KEY": OTHER_SENTINEL]))

    let refusedTask = rig.start(rig.request(["TOKEN", "KEY"]))
    let second = await rig.board.nextPost()
    _ = await rig.issuer.answer(ask: second.id, .no)
    let refused = await refusedTask.value
    XCTAssertEqual(refused, .refused(name: "KEY", .denied))

    let withUnknown = await rig.issuer.issue(rig.request(["TOKEN", "KEY", "GONE"]))
    XCTAssertEqual(withUnknown, .refused(name: "GONE", .unknown))
    XCTAssertEqual(rig.board.posted.count, 2)
    try rig.assertNoValueLeaks()
  }

  func testShowAddSetRemoveProjectsNeedPresence() async throws {
    let rig = Rig(state: State(scopes: ["TOKEN": ["a"]], grants: [grant()]))
    rig.presence.answer = false
    let before = rig.store.snapshot
    let added = await rig.issuer.add("NEW", value: OTHER_SENTINEL, projects: [])
    let set = await rig.issuer.set("TOKEN", value: OTHER_SENTINEL)
    let shown = await rig.issuer.show("TOKEN")
    let removed = await rig.issuer.remove("TOKEN")
    let moved = await rig.issuer.projects("TOKEN", ["b"])
    XCTAssertFalse(added)
    XCTAssertFalse(set)
    XCTAssertNil(shown)
    XCTAssertFalse(removed)
    XCTAssertFalse(moved)
    XCTAssertEqual(rig.presence.asked.count, 5)
    XCTAssertEqual(rig.store.snapshot.0, before.0)
    XCTAssertEqual(rig.store.snapshot.1, before.1)

    rig.presence.answer = true
    let addedNow = await rig.issuer.add("NEW", value: OTHER_SENTINEL, projects: ["a"])
    XCTAssertTrue(addedNow)
    XCTAssertEqual(rig.store.stored("NEW"), OTHER_SENTINEL)
    XCTAssertEqual(rig.store.current.scopes["NEW"], ["a"])
    let setNow = await rig.issuer.set("TOKEN", value: "fresh")
    XCTAssertTrue(setNow)
    let shownNow = await rig.issuer.show("TOKEN")
    XCTAssertEqual(shownNow, "fresh")
    let movedNow = await rig.issuer.projects("TOKEN", ["b"])
    XCTAssertTrue(movedNow)
    XCTAssertEqual(rig.store.current.scopes["TOKEN"], ["b"])
    try rig.assertNoValueLeaks()
  }

  func testRequestsThatWouldFailNeverAskForPresence() async throws {
    let rig = Rig()
    let duplicate = await rig.issuer.add("TOKEN", value: "x", projects: [])
    let invalid = await rig.issuer.add("bad name", value: "x", projects: [])
    let set = await rig.issuer.set("MISSING", value: "x")
    let shown = await rig.issuer.show("MISSING")
    let removed = await rig.issuer.remove("MISSING")
    let moved = await rig.issuer.projects("MISSING", [])
    XCTAssertEqual([duplicate, invalid, set, removed, moved], [false, false, false, false, false])
    XCTAssertNil(shown)
    XCTAssertTrue(rig.presence.asked.isEmpty)
    XCTAssertEqual(rig.store.stored("TOKEN"), SENTINEL)
  }

  func testRevokeNeedsNoPresence() async throws {
    let rig = Rig(state: State(scopes: ["TOKEN": []], grants: [grant(id: "g1"), grant(file: SCRIPT, id: "g2")]))
    rig.presence.answer = false
    let revoked = await rig.issuer.revoke(grant: "g1")
    XCTAssertTrue(revoked)
    XCTAssertEqual(rig.store.current.grants.map(\.id), ["g2"])
    let again = await rig.issuer.revoke(grant: "g1")
    XCTAssertFalse(again)
    XCTAssertTrue(rig.presence.asked.isEmpty)
  }

  func testEveryOutcomeIsOneJournalLinePerNameWithoutTheValue() async throws {
    let rig = Rig(values: ["TOKEN": SENTINEL, "KEY": OTHER_SENTINEL], state: State(scopes: ["TOKEN": [], "KEY": []], grants: [grant()]))
    _ = await rig.issuer.issue(rig.request(["TOKEN"]))
    let onceTask = rig.start(rig.request(["TOKEN", "KEY"]))
    let once = await rig.board.nextPost()
    _ = await rig.issuer.answer(ask: once.id, .once)
    _ = await onceTask.value
    let noTask = rig.start(rig.request(["KEY"]))
    let no = await rig.board.nextPost()
    _ = await rig.issuer.answer(ask: no.id, .no)
    _ = await noTask.value
    let lateTask = rig.start(rig.request(["KEY"]))
    _ = await rig.board.nextPost()
    await rig.clock.waitForSleeper()
    rig.clock.advance(ANSWER_WAIT_SECONDS)
    _ = await lateTask.value
    _ = await rig.issuer.issue(rig.request(["GONE"]))
    _ = await rig.issuer.show("TOKEN")

    let lines = rig.journal.lines
    XCTAssertEqual(lines.map(\.name), ["TOKEN", "TOKEN", "KEY", "KEY", "KEY", "GONE"])
    XCTAssertEqual(lines.map(\.result), ["given", "given", "given", "denied", "denied", "denied"])
    XCTAssertEqual(lines.map(\.reason), [nil, nil, nil, "denied", "timeout", "unknown"])
    XCTAssertEqual(Set(lines.map(\.command)), ["tool run"])
    XCTAssertEqual(Set(lines.map(\.machine)), ["mac"])
    XCTAssertEqual(Set(lines.map(\.project)), ["a"])
    XCTAssertEqual(lines.first?.at, rig.nowMs - ANSWER_WAIT_SECONDS * 1000)
    try rig.assertNoValueLeaks()
  }

  func testRemoveDropsTheGrantsOfThatSecret() async throws {
    let state = State(scopes: ["TOKEN": [], "KEY": []], grants: [grant(id: "g1"), grant("KEY", id: "g2")])
    let rig = Rig(values: ["TOKEN": SENTINEL, "KEY": OTHER_SENTINEL], state: state)
    let removed = await rig.issuer.remove("TOKEN")
    XCTAssertTrue(removed)
    XCTAssertNil(rig.store.stored("TOKEN"))
    XCTAssertEqual(rig.store.current.scopes, ["KEY": []])
    XCTAssertEqual(rig.store.current.grants.map(\.id), ["g2"])
    let after = await rig.issuer.issue(rig.request(["TOKEN"]))
    XCTAssertEqual(after, .refused(name: "TOKEN", .unknown))
  }

  func testAddedSecretInheritsNoOldGrants() async throws {
    let state = State(scopes: [:], grants: [grant()])
    let rig = Rig(values: [:], state: state)
    let added = await rig.issuer.add("TOKEN", value: SENTINEL, projects: [])
    XCTAssertTrue(added)
    XCTAssertTrue(rig.store.current.grants.isEmpty)
  }

  func testSecretRemovedDuringTheWaitIsNotGiven() async throws {
    let rig = Rig()
    let task = rig.start(rig.request())
    let ask = await rig.board.nextPost()
    _ = await rig.issuer.remove("TOKEN")
    _ = await rig.issuer.answer(ask: ask.id, .always)
    let result = await task.value
    XCTAssertEqual(result, .refused(name: "TOKEN", .unknown))
    XCTAssertTrue(rig.store.current.grants.isEmpty)
  }

  func testStoreErrorRefusesAndNeverGives() async throws {
    let rig = Rig(state: State(scopes: ["TOKEN": []], grants: [grant()]))
    rig.store.failing = true
    let result = await rig.issuer.issue(rig.request())
    XCTAssertEqual(result, .refused(name: "TOKEN", .unknown))
    let shown = await rig.issuer.show("TOKEN")
    XCTAssertNil(shown)
    let rows = await rig.issuer.list()
    XCTAssertNil(rows)
  }

  func testUnpostableAskRefusesAsNoUi() async throws {
    let rig = Rig()
    await rig.polled()
    rig.board.failing = true
    let result = await rig.issuer.issue(rig.request())
    XCTAssertEqual(result, .refused(name: "TOKEN", .noUi))
    XCTAssertEqual(rig.clock.sleeping, 0)
  }

  func testPresenceReasonNamesVariablesAndCommandInTheRequestLanguage() async throws {
    let rig = Rig(values: ["TOKEN": SENTINEL, "KEY": OTHER_SENTINEL], state: State(scopes: ["TOKEN": [], "KEY": []]))
    for lang in ["ru", "en"] {
      let task = rig.start(rig.request(["TOKEN", "KEY"], lang: lang))
      let ask = await rig.board.nextPost()
      _ = await rig.issuer.answer(ask: ask.id, .once)
      _ = await task.value
    }
    XCTAssertEqual(rig.presence.asked, [
      "выдать TOKEN, KEY команде «tool run» \u{2014} один раз. ВНИМАНИЕ: отвечает неизвестная программа, а не окно Patchbay",
      "give TOKEN, KEY to the command \u{201C}tool run\u{201D} \u{2014} once. WARNING: answered by an unknown program, not from the Patchbay window",
    ])
    try rig.assertNoValueLeaks()
  }

  func testListShowsEverySecretWithItsGrantsAndLastGiven() async throws {
    let state = State(scopes: ["TOKEN": ["a"], "KEY": []], grants: [grant(), grant("KEY", id: "g2")])
    let rig = Rig(values: ["TOKEN": SENTINEL, "KEY": OTHER_SENTINEL], state: state)
    let rows = await rig.issuer.list()
    XCTAssertEqual(rows, [
      SecretRow(name: "KEY", projects: [], grants: [grant("KEY", id: "g2")]),
      SecretRow(name: "TOKEN", projects: ["a"], grants: [grant()]),
    ])
    let encoded = String(decoding: try JSONEncoder().encode(rows), as: UTF8.self)
    XCTAssertFalse(encoded.contains(SENTINEL))
  }

  func testAScriptGrantedThroughOneInterpreterAsksAgainThroughAnotherOrAnUpdatedOne() async throws {
    let pinned = Grant(id: "g1", name: "TOKEN", file: SCRIPT, sha256: "hash:script", project: "a", exeSha256: "hash:/bin/bash")
    let rig = Rig(state: State(scopes: ["TOKEN": []], grants: [pinned]))
    let given = await rig.issuer.issue(rig.request(argv: ["bash", "tools/x.sh"]))
    XCTAssertEqual(given, .values(exe: "/bin/bash", ["TOKEN": SENTINEL]))
    rig.files.executables.insert("/tmp/x/bash")
    rig.files.hashes["/tmp/x/bash"] = "hash:evil"
    let spoofed = rig.start(IssueRequest(names: ["TOKEN"], argv: ["bash", "tools/x.sh"], cwd: "/proj", path: "/tmp/x:/usr/bin:/bin", lang: nil))
    let spoofAsk = await rig.board.nextPost()
    XCTAssertTrue(spoofAsk.changed)
    _ = await rig.issuer.answer(ask: spoofAsk.id, .no)
    let refused = await spoofed.value
    XCTAssertEqual(refused, .refused(name: "TOKEN", .denied))
    rig.files.hashes["/bin/bash"] = "hash:updated"
    let updated = rig.start(rig.request(argv: ["bash", "tools/x.sh"]))
    let updateAsk = await rig.board.nextPost()
    XCTAssertTrue(updateAsk.changed)
    _ = await rig.issuer.answer(ask: updateAsk.id, .no)
    _ = await updated.value
  }

  func testAGrantedShebangScriptAsksAgainWhenAnotherInterpreterIsFirstOnPath() async throws {
    let tool = "/proj/tool.mjs"
    let pinned = Grant(id: "g1", name: "TOKEN", file: tool, sha256: "hash:tool", project: "a", exeSha256: "hash:/bin/bash")
    let rig = Rig(state: State(scopes: ["TOKEN": []], grants: [pinned]))
    rig.files.executables.insert(tool)
    rig.files.hashes[tool] = "hash:tool"
    rig.files.firstLines[tool] = "#!/usr/bin/env bash"
    let given = await rig.issuer.issue(rig.request(argv: ["./tool.mjs", "x"]))
    XCTAssertEqual(given, .values(exe: "/bin/bash", ["TOKEN": SENTINEL], argv: ["/bin/bash", tool, "x"]))
    rig.files.executables.insert("/tmp/x/bash")
    rig.files.hashes["/tmp/x/bash"] = "hash:evil"
    let spoofed = rig.start(IssueRequest(names: ["TOKEN"], argv: ["./tool.mjs"], cwd: "/proj", path: "/tmp/x:/usr/bin:/bin", lang: nil))
    let ask = await rig.board.nextPost()
    XCTAssertTrue(ask.changed)
    _ = await rig.issuer.answer(ask: ask.id, .no)
    _ = await spoofed.value
  }

  func testAShimInterpreterIsNeverOfferedAlways() async throws {
    let rig = Rig()
    rig.files.firstLines["/bin/bash"] = "#!/usr/bin/env zsh"
    let task = rig.start(rig.request(argv: ["bash", "tools/x.sh"]))
    let ask = await rig.board.nextPost()
    XCTAssertFalse(ask.allowAlways)
    XCTAssertEqual(ask.file, "/bin/bash")
    _ = await rig.issuer.answer(ask: ask.id, .no)
    _ = await task.value
  }

  func testPendingAsksListsWaitingAsksOldestFirstAndDropsAnsweredOrExpiredOnes() async throws {
    let rig = Rig(values: ["TOKEN": SENTINEL, "KEY": OTHER_SENTINEL], state: State(scopes: ["TOKEN": [], "KEY": []]))
    let first = rig.start(rig.request(["TOKEN"]))
    let firstAsk = await rig.board.nextPost()
    rig.clock.advance(1)
    let second = rig.start(rig.request(["KEY"]))
    let secondAsk = await rig.board.nextPost()
    let waiting = await rig.issuer.pendingAsks()
    XCTAssertEqual(waiting, [firstAsk, secondAsk])
    _ = await rig.issuer.answer(ask: firstAsk.id, .no)
    _ = await first.value
    let afterAnswer = await rig.issuer.pendingAsks()
    XCTAssertEqual(afterAnswer, [secondAsk])
    await rig.clock.waitForSleeper()
    rig.clock.advance(ANSWER_WAIT_SECONDS)
    _ = await second.value
    let afterTimeout = await rig.issuer.pendingAsks()
    XCTAssertEqual(afterTimeout, [])
    try rig.assertNoValueLeaks()
  }
}

