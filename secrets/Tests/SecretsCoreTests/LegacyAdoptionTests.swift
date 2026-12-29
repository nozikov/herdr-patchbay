import XCTest
@testable import SecretsCore

private let HOME = "/Users/o"

private func taken(_ name: String, _ value: String) -> HandedRecord {
  HandedRecord(name: name, value: value, projects: ["a"], grants: [])
}

final class LegacyAdoptionTests: XCTestCase {
  private var presence = ScriptedPresence()

  override func setUp() {
    presence = ScriptedPresence()
  }

  private func steps(_ store: SecretStore) -> AdoptionSteps {
    AdoptionSteps(presence: presence, lang: "en", home: HOME, store: store, reread: { store })
  }

  func testTheLegacyAcceptTextCountsTheListedSecretsAndSaysNobodyHoldsAlwaysInBothLanguages() {
    XCTAssertEqual(acceptReason(count: 13, grants: [], lang: "ru", home: HOME), "принять секреты (13) от прежней сборки. «Всегда» ни у кого")
    XCTAssertEqual(acceptReason(count: 13, grants: [], lang: "en", home: HOME), "accept 13 secrets from the previous build. Nobody holds \u{201C}always\u{201D}")
    XCTAssertEqual(acceptReason(count: 1, grants: [], lang: "en", home: HOME), "accept the 1 secret from the previous build. Nobody holds \u{201C}always\u{201D}")
    let records = [taken("A", "va"), taken("B", "vb")]
    XCTAssertEqual(acceptReason(count: 2, grants: [], lang: "en", home: HOME), acceptReason(records, lang: "en", home: HOME))
  }

  func testReadiedAsksOnceBeforeAnythingIsReadAndACancelStopsWithNothingPut() async {
    presence.answer = false
    let store = MemoryStore()
    let result = await readied(["A", "B"], grants: [], steps(store))
    XCTAssertEqual(result, .finished(.refused(name: nil, .cancelled)))
    XCTAssertEqual(presence.asked, ["accept 2 secrets from the previous build. Nobody holds \u{201C}always\u{201D}"])
    XCTAssertEqual(store.puts, [])
  }

  func testReadiedThenCommittedStoresTheTakenRecordsAndKeepsWhatTheNewBuildAlreadyHeld() async throws {
    let store = MemoryStore()
    try store.put("EXTRA", "mine", projects: [], grants: [])
    let ready = await readied(["A", "B"], grants: [], steps(store))
    guard case .asked(let held) = ready else { return XCTFail("not asked: \(ready)") }
    XCTAssertEqual(Array(held.keys), ["EXTRA"])
    XCTAssertEqual(
      presence.asked, ["accept 2 secrets from the previous build. Nobody holds \u{201C}always\u{201D}. Already in this build and kept: EXTRA"])
    let result = committed([taken("A", "va"), taken("B", "vb\n")], held: held, steps(store))
    XCTAssertEqual(result, .adopted(["A", "B"], kept: ["EXTRA"]))
    XCTAssertEqual(store.stored("B"), "vb\n")
    XCTAssertEqual(store.stored("EXTRA"), "mine")
    XCTAssertEqual(try store.state().grants, [])
  }

  func testNothingListedAndNothingHeldFinishesWithoutATouchID() async {
    let result = await readied([], grants: [], steps(MemoryStore()))
    XCTAssertEqual(result, .finished(.adopted([])))
    XCTAssertEqual(presence.asked, [])
  }
}
