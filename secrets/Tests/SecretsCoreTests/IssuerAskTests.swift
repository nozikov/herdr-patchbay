import XCTest
@testable import SecretsCore

private let SENTINEL = "s3cr3t-SENTINEL-value"
private let OTHER_SENTINEL = "k3y-SENTINEL-value"
private let TOOL = "/usr/bin/tool"

final class IssuerAskTests: XCTestCase {
  func testWithoutARecentPollOfTheAsksTheIssuerRefusesAtOnceAsNoUiAndPostsNothing() async throws {
    let rig = Rig()
    let never = await rig.issuer.issue(rig.request())
    XCTAssertEqual(never, .refused(name: "TOKEN", .noUi))
    await rig.polled()
    rig.clock.advance(ASKS_POLL_FRESH_SECONDS + 1)
    let stale = await rig.issuer.issue(rig.request())
    XCTAssertEqual(stale, .refused(name: "TOKEN", .noUi))
    XCTAssertTrue(rig.board.posted.isEmpty)
    XCTAssertEqual(rig.clock.sleeping, 0)
    XCTAssertEqual(rig.journal.lines.map(\.reason), ["no-ui", "no-ui"])
    XCTAssertEqual(ASKS_POLL_FRESH_SECONDS, 30)
  }

  func testAPollWithinThirtySecondsLetsTheAskBePosted() async throws {
    let rig = Rig()
    await rig.polled()
    rig.clock.advance(ASKS_POLL_FRESH_SECONDS)
    let task = Task { await rig.issuer.issue(rig.request()) }
    let ask = await rig.board.nextPost()
    _ = await rig.issuer.answer(ask: ask.id, .once)
    let result = await task.value
    XCTAssertEqual(result, .values(exe: TOOL, ["TOKEN": SENTINEL]))
  }

  func testAlwaysOnABareProgramCoversExactlyThatCommandLine() async throws {
    let rig = Rig()
    let first = rig.start(rig.request(argv: ["tool", "run"]))
    let ask = await rig.board.nextPost()
    _ = await rig.issuer.answer(ask: ask.id, .always)
    _ = await first.value
    let same = await rig.issuer.issue(rig.request(argv: ["tool", "run"]))
    XCTAssertEqual(same, .values(exe: TOOL, ["TOKEN": SENTINEL]))
    let other = rig.start(rig.request(argv: ["tool", "run", "--to", "elsewhere"]))
    let otherAsk = await rig.board.nextPost()
    XCTAssertFalse(otherAsk.changed)
    XCTAssertTrue(otherAsk.allowAlways)
    _ = await rig.issuer.answer(ask: otherAsk.id, .always)
    _ = await other.value
    XCTAssertEqual(rig.store.current.grants.count, 2)
    let again = await rig.issuer.issue(rig.request(argv: ["tool", "run"]))
    XCTAssertEqual(again, .values(exe: TOOL, ["TOKEN": SENTINEL]))
  }

  func testTwoAsksAtOnceAreAnsweredEachOnItsOwn() async throws {
    let rig = Rig(values: ["TOKEN": SENTINEL, "KEY": OTHER_SENTINEL], state: State(scopes: ["TOKEN": [], "KEY": []]))
    let first = rig.start(rig.request(["TOKEN"]))
    let firstAsk = await rig.board.nextPost()
    let second = rig.start(rig.request(["KEY"]))
    let secondAsk = await rig.board.nextPost()
    XCTAssertNotEqual(firstAsk.id, secondAsk.id)
    let waiting = await rig.issuer.pendingAsks()
    XCTAssertEqual(waiting.map(\.id), [firstAsk.id, secondAsk.id])
    let no = await rig.issuer.respond(ask: secondAsk.id, .no)
    XCTAssertEqual(no, .done)
    let refused = await second.value
    XCTAssertEqual(refused, .refused(name: "KEY", .denied))
    let left = await rig.issuer.pendingAsks()
    XCTAssertEqual(left.map(\.id), [firstAsk.id])
    let once = await rig.issuer.respond(ask: firstAsk.id, .once)
    XCTAssertEqual(once, .done)
    let given = await first.value
    XCTAssertEqual(given, .values(exe: TOOL, ["TOKEN": SENTINEL]))
  }

  func testAnAnswerToAnAskThatIsGoneSaysSoAndAsksNoPresence() async throws {
    let rig = Rig()
    let task = rig.start(rig.request())
    let ask = await rig.board.nextPost()
    _ = await rig.issuer.respond(ask: ask.id, .no)
    _ = await task.value
    let late = await rig.issuer.respond(ask: ask.id, .once)
    XCTAssertEqual(late, .gone)
    let unknown = await rig.issuer.respond(ask: String(repeating: "0", count: 32), .always)
    XCTAssertEqual(unknown, .gone)
    rig.presence.answer = false
    let failing = rig.start(rig.request())
    let failingAsk = await rig.board.nextPost()
    let failed = await rig.issuer.respond(ask: failingAsk.id, .once)
    XCTAssertEqual(failed, .failed)
    _ = await failing.value
  }

  func testACutCommandOffersNoAlwaysAndThePresenceTextSaysItIsShortened() async throws {
    let rig = Rig()
    let long = rig.start(rig.request(argv: ["tool", String(repeating: "x", count: DISPLAY_LIMIT)]))
    let ask = await rig.board.nextPost()
    XCTAssertFalse(ask.allowAlways)
    XCTAssertEqual(ask.command.unicodeScalars.count, DISPLAY_LIMIT)
    XCTAssertTrue(ask.command.hasSuffix("\u{2026}"))
    _ = await rig.issuer.answer(ask: ask.id, .always)
    _ = await long.value
    XCTAssertTrue(rig.store.current.grants.isEmpty)
    XCTAssertEqual(rig.presence.asked, [
      "give TOKEN to the command \u{201C}tool " + String(repeating: "x", count: 154)
        + "\u{2026}\u{201D} \u{2014} once. WARNING: answered by an unknown program, not from the Patchbay window. The text is shortened"
    ])
  }

  func testThePresenceTextOfAScriptNamesItsFileUnderHome() async throws {
    let rig = Rig()
    rig.files.plain.insert("/home/me/run.sh")
    rig.files.hashes["/home/me/run.sh"] = "hash:run"
    let request = IssueRequest(names: ["TOKEN"], argv: ["bash", "/home/me/run.sh"], cwd: "/elsewhere", path: "/bin", lang: "ru")
    let task = rig.start(request)
    let ask = await rig.board.nextPost()
    XCTAssertNil(ask.project)
    _ = await rig.issuer.answer(ask: ask.id, .always)
    _ = await task.value
    XCTAssertEqual(rig.presence.asked, ["выдать TOKEN файлу «~/me/run.sh» \u{2014} всегда. ВНИМАНИЕ: отвечает неизвестная программа, а не окно Patchbay"])
  }

  func testAGeneralCommandThatStillRunsAScriptIsNamedByItsCommandLine() async throws {
    let rig = Rig()
    rig.files.executables.insert("/usr/bin/node")
    rig.files.links["/usr/bin/node"] = "/opt/bin/bun"
    rig.files.hashes["/opt/bin/bun"] = "hash:bun"
    let task = rig.start(rig.request(argv: ["node", "/proj/tools/x.sh"], lang: "en"))
    let ask = await rig.board.nextPost()
    XCTAssertFalse(ask.allowAlways)
    _ = await rig.issuer.answer(ask: ask.id, .once, answerer: HERDR_PROGRAM)
    _ = await task.value
    XCTAssertEqual(rig.presence.asked, ["give TOKEN to the command \u{201C}node /proj/tools/x.sh\u{201D} \u{2014} once"])
  }
}
