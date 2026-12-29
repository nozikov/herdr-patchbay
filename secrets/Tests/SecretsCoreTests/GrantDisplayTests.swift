import XCTest
@testable import SecretsCore

private let SETTINGS_RU = "показать секрет TOKEN в настройках Patchbay"
private let SETTINGS_EN = "show the secret TOKEN in the Patchbay settings"
private let PIPE_EN = "send the secret TOKEN to a pipe, not to the screen"
private let PIPE_RU = "передать секрет TOKEN в канал, не на экран"

private func encoded<T: Encodable>(_ value: T) throws -> String {
  String(decoding: try wireLine(value), as: UTF8.self)
}

final class GrantDisplayTests: XCTestCase {
  func testAlwaysStoresTheDisplayedCommandInTheGrant() async throws {
    let rig = Rig()
    let task = rig.start(rig.request(argv: ["tool", "run"]))
    let ask = await rig.board.nextPost()
    _ = await rig.issuer.answer(ask: ask.id, .always)
    _ = await task.value
    XCTAssertEqual(rig.store.current.grants.map(\.display), [ask.command])
    XCTAssertFalse(ask.command.isEmpty)
  }

  func testTheStoredDisplayIsCleanedAndCappedLikeTheAsk() {
    let who = CommandIdentity(
      exe: "/usr/bin/tool", script: nil, sha256: "h", display: "tool\u{1B}[2J " + String(repeating: "a", count: 300),
      general: false, exeSha256: "e", argvSha256: "a")
    let state = granting(State(scopes: ["TOKEN": []]), name: "TOKEN", who: who, project: nil)
    let display = state.grants.first?.display
    XCTAssertEqual(display?.unicodeScalars.count, 160)
    XCTAssertEqual(display?.hasPrefix("tool[2J aaa"), true)
    XCTAssertEqual(display?.hasSuffix("a\u{2026}"), true)
  }

  func testAnOldRecordWithoutDisplayStillDecodes() throws {
    let old = #"{"v":1,"value":"x","projects":["a"],"grants":[{"id":"g","name":"TOKEN","file":"/f","sha256":"h","project":"a","exeSha256":"e","argvSha256":"a"}]}"#
    let record = try XCTUnwrap(decodeRecord(Data(old.utf8)))
    XCTAssertEqual(record.meta.grants.map(\.id), ["g"])
    XCTAssertNil(record.meta.grants[0].display)
    let plain = Grant(id: "g", name: "TOKEN", file: "/f", sha256: "h", project: "a")
    XCTAssertFalse(try encoded(plain).contains("display"))
  }

  func testListCarriesTheGrantDisplay() async throws {
    let shown = Grant(id: "g1", name: "TOKEN", file: "/usr/bin/tool", sha256: "h", project: "a", display: "tool run")
    let bare = Grant(id: "g2", name: "TOKEN", file: "/usr/bin/tool", sha256: "h", project: nil)
    let rig = Rig(state: State(scopes: ["TOKEN": []], grants: [shown, bare]))
    let listed = await rig.issuer.list()
    let rows = try XCTUnwrap(listed)
    let item = SecretItem(rows[0], lastGiven: nil)
    XCTAssertEqual(item.grants, [
      GrantItem(id: "g1", file: "/usr/bin/tool", project: "a", display: "tool run"),
      GrantItem(id: "g2", file: "/usr/bin/tool", project: nil),
    ])
    let line = try encoded(WireResponse.secrets([item]))
    XCTAssertTrue(line.contains(#"{"display":"tool run","file":"/usr/bin/tool","id":"g1","project":"a"}"#))
    XCTAssertTrue(line.contains(#"{"file":"/usr/bin/tool","id":"g2","project":null}"#))
    let back = try JSONDecoder().decode(WireResponse.self, from: Data(line.utf8))
    XCTAssertEqual(back, .secrets([item]))
  }

  func testListCleansAndCapsAPlantedDisplay() async throws {
    let planted = "x\u{1B}[2J\u{2028}y;" + String(repeating: "b", count: 500)
    let grant = Grant(id: "g1", name: "TOKEN", file: "/usr/bin/tool", sha256: "h", project: nil, display: planted)
    let rig = Rig(state: State(scopes: ["TOKEN": []], grants: [grant]))
    let listed = await rig.issuer.list()
    let rows = try XCTUnwrap(listed)
    let display = try XCTUnwrap(SecretItem(rows[0], lastGiven: nil).grants.first?.display)
    XCTAssertEqual(display.unicodeScalars.count, 160)
    XCTAssertTrue(display.hasPrefix("x[2Jybbb"))
    XCTAssertTrue(display.hasSuffix("b\u{2026}"))
  }

  func testAShowPipedForHerdrFromATerminalKeepsThePipeText() {
    let pane = Asker(destination: .pipe, parent: HERDR_PROGRAM, terminal: "t1")
    XCTAssertEqual(manageReason(.show, "TOKEN", lang: "ru", asker: pane), PIPE_RU)
    XCTAssertEqual(manageReason(.show, "TOKEN", lang: "en", asker: pane), PIPE_EN)
  }

  func testTheShowAskerCarriesTheRequestersParentAndTerminal() {
    let settings = showAsker(.pipe, Requester(parent: HERDR_PROGRAM, terminal: nil))
    XCTAssertEqual(settings, Asker(destination: .pipe, parent: HERDR_PROGRAM))
    XCTAssertEqual(manageReason(.show, "TOKEN", lang: "en", asker: settings), SETTINGS_EN)
    let pane = showAsker(.pipe, Requester(parent: HERDR_PROGRAM, terminal: "t1"))
    XCTAssertEqual(pane, Asker(destination: .pipe, parent: HERDR_PROGRAM, terminal: "t1"))
    XCTAssertEqual(manageReason(.show, "TOKEN", lang: "en", asker: pane), PIPE_EN)
  }

  func testAShowPipedForHerdrSaysItIsShownInTheSettings() {
    let herdr = Asker(destination: .pipe, parent: HERDR_PROGRAM)
    XCTAssertEqual(manageReason(.show, "TOKEN", lang: "ru", asker: herdr), SETTINGS_RU)
    XCTAssertEqual(manageReason(.show, "TOKEN", lang: "en", asker: herdr), SETTINGS_EN)
  }

  func testAShowPipedForAnyOtherParentKeepsThePipeText() {
    for parent in ["/bin/zsh", HERDR_PROGRAM + "x", "~/Applications/Herdr.app/Contents/MacOS/Herdr", nil] {
      let other = Asker(destination: .pipe, parent: parent)
      XCTAssertEqual(manageReason(.show, "TOKEN", lang: "en", asker: other), PIPE_EN)
      XCTAssertEqual(manageReason(.show, "TOKEN", lang: "ru", asker: other), PIPE_RU)
    }
    let terminal = Asker(destination: .terminal, parent: HERDR_PROGRAM)
    XCTAssertEqual(manageReason(.show, "TOKEN", lang: "en", asker: terminal), "show the secret TOKEN in the terminal")
  }

  func testTheIssuerAsksPresenceWithTheSettingsText() async throws {
    let rig = Rig()
    _ = await rig.issuer.tryShow("TOKEN", lang: "ru", asker: Asker(destination: .pipe, parent: HERDR_PROGRAM))
    XCTAssertEqual(rig.presence.asked, [SETTINGS_RU])
  }
}
