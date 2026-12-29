import XCTest
@testable import SecretsCore

private let OWN = "patchbay-secret.aaaabbbbccccdddd"
private let GIVER = "patchbay-secret.1111222233334444"
private let HOME = "/Users/o"

private func grant(_ name: String, exe: String? = "e") -> Grant {
  Grant(id: "g-" + name, name: name, file: "/Users/o/run.sh", sha256: "h", project: "a", exeSha256: exe, argvSha256: nil)
}

private func handed(_ name: String, _ value: String = "v", grants: [Grant] = []) -> HandedRecord {
  HandedRecord(name: name, value: value, projects: ["a"], grants: grants)
}

private func heldRecords(_ names: [String], grants: [Grant] = []) -> [String: StoredRecord] {
  Dictionary(uniqueKeysWithValues: names.map { name in
    (name, StoredRecord(value: "v-" + name, meta: SecretMeta(projects: [], grants: grants.filter { $0.name == name })))
  })
}

private let OWNER_KEEPS = "/Users/o/keep.sh"

private func keepGrant(_ name: String) -> Grant {
  Grant(id: "k-" + name, name: name, file: OWNER_KEEPS, sha256: "h", project: nil, exeSha256: "e", argvSha256: nil)
}

private final class BreakingStore: SecretStore {
  let inner = MemoryStore()
  var putsBeforeBreaking: Int
  private(set) var discarded: [String] = []

  init(putsBeforeBreaking: Int) {
    self.putsBeforeBreaking = putsBeforeBreaking
  }

  func value(_ name: String) throws -> String? { try inner.value(name) }
  func put(_ name: String, _ value: String, projects: [String], grants: [Grant]) throws {
    guard putsBeforeBreaking > 0 else { throw StoreFailure() }
    putsBeforeBreaking -= 1
    try inner.put(name, value, projects: projects, grants: grants)
  }
  func remove(_ name: String) throws { XCTFail("adopt removed \(name) instead of discarding it") }
  func names() throws -> [String] { try inner.names() }
  func state() throws -> State { try inner.state() }
  @discardableResult func save(_ state: State) throws -> Set<String> { try inner.save(state) }
  func readable() throws -> [String: StoredRecord] { try inner.readable() }
  func discard(_ name: String) throws {
    discarded.append(name)
    try inner.remove(name)
  }
}

private final class UnlistedStore: SecretStore {
  let inner: MemoryStore

  init(_ inner: MemoryStore) {
    self.inner = inner
  }

  func value(_ name: String) throws -> String? { try inner.value(name) }
  func put(_ name: String, _ value: String, projects: [String], grants: [Grant]) throws {
    try inner.put(name, value, projects: projects, grants: grants)
  }
  func remove(_ name: String) throws { try inner.remove(name) }
  func names() throws -> [String] { try inner.names() }
  func state() throws -> State { try inner.state() }
  @discardableResult func save(_ state: State) throws -> Set<String> { try inner.save(state) }
  func readable() throws -> [String: StoredRecord] { throw StoreFailure() }
  func discard(_ name: String) throws { try inner.discard(name) }
}

final class AdoptionTests: XCTestCase {
  private var presence = ScriptedPresence()

  override func setUp() {
    presence = ScriptedPresence()
  }

  private func steps(_ store: SecretStore, reread: (() -> SecretStore?)? = nil) -> AdoptionSteps {
    AdoptionSteps(presence: presence, lang: "en", home: HOME, store: store, reread: reread ?? { store })
  }

  func testAdoptAsksOneTouchIDNamingTheKeptGrantsThenStoresAndReadsBackEveryRecord() async throws {
    let store = MemoryStore()
    let records = [handed("A", "va", grants: [grant("A")]), handed("B", "vb")]
    let result = await adopt(records, steps(store))
    XCTAssertEqual(result, .adopted(["A", "B"]))
    XCTAssertEqual(presence.asked, [acceptReason(records, lang: "en", home: HOME)])
    XCTAssertEqual(store.stored("A"), "va")
    XCTAssertEqual(store.stored("B"), "vb")
    XCTAssertEqual(try store.state().grants, [grant("A")])
    XCTAssertEqual(try store.state().scopes, ["A": ["a"], "B": ["a"]])
  }

  func testNothingHandedIsAdoptedWithoutAnyTouchID() async {
    let result = await adopt([], steps(MemoryStore()))
    XCTAssertEqual(result, .adopted([]))
    XCTAssertEqual(presence.asked, [])
  }

  func testACancelledTouchIDStoresNothing() async {
    presence.answer = false
    let store = MemoryStore()
    let result = await adopt([handed("A")], steps(store))
    XCTAssertEqual(result, .refused(name: nil, .cancelled))
    XCTAssertEqual(store.puts, [])
  }

  func testAPlantedOrInvalidRecordIsRefusedByNameBeforeAnyTouchIDAndStoresNothing() async {
    let store = MemoryStore()
    let planted = await adopt([handed("A"), handed("B", grants: [grant("B", exe: nil)])], steps(store))
    XCTAssertEqual(planted, .refused(name: "B", .planted))
    let invalid = await adopt([handed("A"), handed("b")], steps(store))
    XCTAssertEqual(invalid, .refused(name: "b", .invalid))
    XCTAssertEqual(presence.asked, [])
    XCTAssertEqual(store.puts, [])
  }

  func testAStoreThatBreaksHalfwayIsNotAdoptedAndDiscardsOnlyWhatThisRunPut() async throws {
    let store = BreakingStore(putsBeforeBreaking: 1)
    try store.inner.put("EARLIER", "kept", projects: [], grants: [])
    try store.inner.put("FOREIGN", "theirs", projects: [], grants: [])
    store.inner.unreadable = ["FOREIGN"]
    let result = await adopt([handed("A"), handed("B"), handed("C")], steps(store))
    XCTAssertEqual(result, .notStored(left: []))
    XCTAssertEqual(store.inner.stored("FOREIGN"), "theirs")
    XCTAssertEqual(store.discarded, ["A", "B"])
    XCTAssertNil(store.inner.stored("A"))
    XCTAssertNil(store.inner.stored("C"))
    XCTAssertEqual(store.inner.stored("EARLIER"), "kept")
  }

  func testAReadBackThatDiffersIsNotAdoptedNamesTheNamesAndDiscardsTheRun() async {
    let store = BreakingStore(putsBeforeBreaking: 2)
    let lying = MemoryStore(values: ["A": "va", "B": "other"], state: State(scopes: ["A": ["a"], "B": ["a"]]))
    let result = await adopt([handed("A", "va"), handed("B", "vb")], steps(store) { lying })
    XCTAssertEqual(result, .mismatched(["B"], left: []))
    XCTAssertEqual(store.discarded, ["A", "B"])
    XCTAssertEqual(try store.inner.names(), [])
  }

  func testAStoreThatCannotBeOpenedAgainCountsEveryNameAsDiffering() async {
    let store = MemoryStore()
    let result = await adopt([handed("A"), handed("B")], steps(store) { nil })
    XCTAssertEqual(result, .mismatched(["A", "B"], left: []))
    XCTAssertNil(store.stored("A"))
  }

  func testDiscardingInTheGenerationVaultDeletesOnlyTheOwnItemAndRetiresNothing() throws {
    let shelf = FakeShelf(current: OWN)
    shelf.put(GIVER, "A", Data("giver".utf8), otherProgram: true)
    shelf.put(OWN, "A", Data("own".utf8), otherProgram: false)
    let retired = MemoryRetired()
    try GenerationVault(shelf: shelf, current: OWN, retired: retired).discard("A")
    XCTAssertNil(shelf.items[ItemKey(service: OWN, account: "A")])
    XCTAssertEqual(shelf.items[ItemKey(service: GIVER, account: "A")]?.data, Data("giver".utf8))
    XCTAssertEqual(shelf.deletes, [ItemKey(service: OWN, account: "A")])
    XCTAssertEqual(retired.load(), [])
  }

  func testRecordsThisBuildAlreadyHoldsThatWereNotHandedAreKeptUntouchedAndNamedInTheAcceptText() async throws {
    let store = MemoryStore(values: ["ZED": "z", "EXTRA": "stale", "A": "older"], state: State(scopes: ["ZED": [], "EXTRA": [], "A": []]))
    let result = await adopt([handed("A", "va"), handed("B")], steps(store))
    XCTAssertEqual(result, .adopted(["A", "B"], kept: ["EXTRA", "ZED"]))
    XCTAssertEqual(
      presence.asked,
      ["accept 2 secrets from the previous build. Nobody holds \u{201C}always\u{201D}. Already in this build and kept: EXTRA, ZED"])
    XCTAssertEqual(store.puts, ["A", "B"])
    XCTAssertEqual(store.stored("EXTRA"), "stale")
    XCTAssertEqual(store.stored("ZED"), "z")
    XCTAssertEqual(store.stored("A"), "va")
  }

  func testTheAcceptTextNamesTheKeptRecordsSortedInBothLanguagesAndCountsOnlyTheHandedOnes() {
    let one = [handed("A", grants: [grant("A")])]
    XCTAssertEqual(
      acceptReason(one, kept: heldRecords(["Z", "B"]), lang: "en", home: HOME),
      "accept the 1 secret from the previous build. \u{201C}Always\u{201D} stays with: \u{201C}~/run.sh\u{201D}. Already in this build and kept: B, Z")
    XCTAssertEqual(
      acceptReason(one, kept: heldRecords(["Z", "B"]), lang: "ru", home: HOME),
      "принять секреты (1) от прежней сборки. «Всегда» остаётся у: «~/run.sh». Уже есть у новой сборки и останутся: B, Z")
    let two = [handed("A"), handed("B")]
    XCTAssertEqual(
      acceptReason(two, kept: heldRecords(["X"]), lang: "ru", home: HOME),
      "принять секреты (2) от прежней сборки. «Всегда» ни у кого. Уже есть у новой сборки и останутся: X")
    XCTAssertEqual(acceptReason(two, kept: [:], lang: "en", home: HOME), "accept 2 secrets from the previous build. Nobody holds \u{201C}always\u{201D}")
    XCTAssertEqual(acceptReason(two, kept: [:], lang: "ru", home: HOME), "принять секреты (2) от прежней сборки. «Всегда» ни у кого")
  }

  func testALongListOfKeptRecordsShowsSixWholeNamesThenHowManyMore() {
    let many = (1...8).reversed().map { "LONG_NAME_OF_A_SECRET_\($0)" }
    let shown = (1...6).map { "LONG_NAME_OF_A_SECRET_\($0)" }.joined(separator: ", ")
    XCTAssertEqual(
      acceptReason([handed("A")], kept: heldRecords(many), lang: "en", home: HOME),
      "accept the 1 secret from the previous build. Nobody holds \u{201C}always\u{201D}. Already in this build and kept: \(shown) and 2 more")
    XCTAssertEqual(
      acceptReason([handed("A")], kept: heldRecords(many), lang: "ru", home: HOME),
      "принять секреты (1) от прежней сборки. «Всегда» ни у кого. Уже есть у новой сборки и останутся: \(shown) и ещё 2")
  }

  func testNamesCutByTheCapAndNamesThisBuildDoesNotAcceptAreCountedApart() {
    let many = (1...8).reversed().map { "LONG_NAME_OF_A_SECRET_\($0)" } + ["bad name", "BAD\nX"]
    let shown = (1...6).map { "LONG_NAME_OF_A_SECRET_\($0)" }.joined(separator: ", ")
    XCTAssertEqual(
      acceptReason([handed("A")], kept: heldRecords(many), lang: "en", home: HOME),
      "accept the 1 secret from the previous build. Nobody holds \u{201C}always\u{201D}. Already in this build and kept: \(shown) and 2 more, plus 2 with names this build does not accept")
    XCTAssertEqual(
      acceptReason([handed("A")], kept: heldRecords(many), lang: "ru", home: HOME),
      "принять секреты (1) от прежней сборки. «Всегда» ни у кого. Уже есть у новой сборки и останутся: \(shown) и ещё 2, а также 2 с недопустимыми именами")
  }

  func testAKeptRecordsAlwaysHolderJoinsTheHandedOnesInTheAcceptText() async throws {
    let store = MemoryStore(values: ["EXTRA": "x"], state: State(scopes: ["EXTRA": []], grants: [keepGrant("EXTRA")]))
    let result = await adopt([handed("A", "va")], steps(store))
    XCTAssertEqual(result, .adopted(["A"], kept: ["EXTRA"]))
    XCTAssertEqual(
      presence.asked,
      ["accept the 1 secret from the previous build. \u{201C}Always\u{201D} stays with: \u{201C}~/keep.sh\u{201D}. Already in this build and kept: EXTRA"])
    XCTAssertFalse(presence.asked.joined().contains("Nobody"))
    let both = acceptReason(
      [handed("A", grants: [grant("A")])], kept: heldRecords(["EXTRA"], grants: [keepGrant("EXTRA")]), lang: "ru", home: HOME)
    XCTAssertEqual(both, "принять секреты (1) от прежней сборки. «Всегда» остаётся у: «~/keep.sh», «~/run.sh». Уже есть у новой сборки и останутся: EXTRA")
  }

  func testNothingHandedButRecordsHeldAsksToKeepThemAndAYesKeepsThem() async {
    let store = MemoryStore(values: ["EXTRA": "x"], state: State(scopes: ["EXTRA": []], grants: [keepGrant("EXTRA")]))
    let result = await adopt([], steps(store))
    XCTAssertEqual(result, .adopted([], kept: ["EXTRA"]))
    XCTAssertEqual(
      presence.asked, ["keep the 1 record this build already holds: EXTRA. \u{201C}Always\u{201D} stays with: \u{201C}~/keep.sh\u{201D}"])
    XCTAssertEqual(store.puts, [])
    XCTAssertEqual(store.stored("EXTRA"), "x")
  }

  func testNothingHandedButRecordsHeldAndACancelledTouchIDChangesNothing() async {
    presence.answer = false
    let store = MemoryStore(values: ["EXTRA": "x"], state: State(scopes: ["EXTRA": []]))
    let result = await adopt([], steps(store))
    XCTAssertEqual(result, .refused(name: nil, .cancelled))
    XCTAssertEqual(presence.asked.count, 1)
    XCTAssertEqual(store.puts, [])
    XCTAssertEqual(store.stored("EXTRA"), "x")
  }

  func testTheKeepTextCountsAndNamesTheHeldRecordsInBothLanguages() {
    let one = heldRecords(["EXTRA"], grants: [keepGrant("EXTRA")])
    XCTAssertEqual(
      keepReason(one, lang: "ru", home: HOME),
      "оставить запись, которая уже есть у новой сборки: EXTRA. «Всегда» остаётся у: «~/keep.sh»")
    let two = heldRecords(["Z", "B"])
    XCTAssertEqual(keepReason(two, lang: "en", home: HOME), "keep 2 records this build already holds: B, Z. Nobody holds \u{201C}always\u{201D}")
    XCTAssertEqual(keepReason(two, lang: "ru", home: HOME), "оставить записи (2), которые уже есть у новой сборки: B, Z. «Всегда» ни у кого")
  }

  func testANameThatIsNotASecretNameIsCountedButNeverShown() {
    let odd = "BAD\n\"X\" \u{201D}"
    let records = heldRecords([odd, "GOOD"])
    let accept = acceptReason([handed("A")], kept: records, lang: "en", home: HOME)
    XCTAssertEqual(
      accept,
      "accept the 1 secret from the previous build. Nobody holds \u{201C}always\u{201D}. Already in this build and kept: GOOD, plus 1 with names this build does not accept")
    XCTAssertEqual(
      keepReason(records, lang: "ru", home: HOME),
      "оставить записи (2), которые уже есть у новой сборки: GOOD, а также 1 с недопустимыми именами. «Всегда» ни у кого")
    XCTAssertEqual(
      keepReason(heldRecords([odd]), lang: "en", home: HOME),
      "keep the 1 record this build already holds: 1 with names this build does not accept. Nobody holds \u{201C}always\u{201D}")
    XCTAssertEqual(
      keepReason(heldRecords([odd]), lang: "ru", home: HOME), "оставить запись, которая уже есть у новой сборки: 1 с недопустимыми именами. «Всегда» ни у кого")
    XCTAssertEqual(keptLine([odd, "GOOD", "ALSO"]), "kept: ALSO,GOOD (+1 unnamed)")
    XCTAssertEqual(keptLine([odd]), "kept: (+1 unnamed)")
    XCTAssertEqual(keptLine(["B"]), "kept: B")
    XCTAssertNil(keptLine([]))
  }

  func testAKeptRecordThatChangesDuringTheRunIsNotAdoptedAndOnlyTheRunIsDiscarded() async throws {
    let store = BreakingStore(putsBeforeBreaking: 2)
    try store.inner.put("EXTRA", "kept", projects: [], grants: [])
    let changed = MemoryStore(
      values: ["A": "va", "B": "vb", "EXTRA": "kept"], state: State(scopes: ["A": ["a"], "B": ["a"], "EXTRA": ["z"]]))
    let result = await adopt([handed("A", "va"), handed("B", "vb")], steps(store) { changed })
    XCTAssertEqual(result, .mismatched(["EXTRA"], left: []))
    XCTAssertEqual(store.discarded, ["A", "B"])
    XCTAssertEqual(store.inner.stored("EXTRA"), "kept")
  }

  func testAReadBackThatDiffersNeverDiscardsARecordThisBuildAlreadyHeld() async throws {
    let store = BreakingStore(putsBeforeBreaking: 2)
    try store.inner.put("EXTRA", "kept", projects: [], grants: [])
    let lying = MemoryStore(values: ["A": "va", "B": "other", "EXTRA": "kept"], state: State(scopes: ["A": ["a"], "B": ["a"], "EXTRA": []]))
    let result = await adopt([handed("A", "va"), handed("B", "vb")], steps(store) { lying })
    XCTAssertEqual(result, .mismatched(["B"], left: []))
    XCTAssertEqual(store.discarded, ["A", "B"])
    XCTAssertEqual(store.inner.stored("EXTRA"), "kept")
  }

  func testAReadBackWhereAKeptRecordIsGoneIsNotAdoptedAndDiscardsOnlyTheRun() async throws {
    let store = BreakingStore(putsBeforeBreaking: 2)
    try store.inner.put("EXTRA", "kept", projects: [], grants: [])
    let shrunk = MemoryStore(values: ["A": "va", "B": "vb"], state: State(scopes: ["A": ["a"], "B": ["a"]]))
    let result = await adopt([handed("A", "va"), handed("B", "vb")], steps(store) { shrunk })
    XCTAssertEqual(result, .mismatched(["EXTRA"], left: []))
    XCTAssertEqual(store.discarded, ["A", "B"])
    XCTAssertEqual(store.inner.stored("EXTRA"), "kept")
  }

  func testAReadBackThatCannotListItsReadableNamesIsNotAdopted() async {
    let store = MemoryStore()
    let unlisted = UnlistedStore(MemoryStore(values: ["A": "va"], state: State(scopes: ["A": ["a"]])))
    let result = await adopt([handed("A", "va")], steps(store) { unlisted })
    XCTAssertEqual(result, .mismatched(["A"], left: []))
    XCTAssertNil(store.stored("A"))
  }

  func testANameHandedAndAlreadyHeldIsOverwrittenByTheHandedRecord() async {
    let store = MemoryStore(values: ["A": "older"], state: State(scopes: ["A": []]))
    let result = await adopt([handed("A", "va")], steps(store))
    XCTAssertEqual(result, .adopted(["A"]))
    XCTAssertEqual(store.stored("A"), "va")
  }

  func testAStoreThatCannotBeReadBeforeTouchIDStoresNothingAndAsksNothing() async {
    let store = MemoryStore()
    store.failing = true
    let result = await adopt([handed("A")], steps(store))
    XCTAssertEqual(result, .notStored(left: []))
    XCTAssertEqual(presence.asked, [])
  }

  func testAReadBackHoldingANameBeyondTheHandedOnesIsNotAdoptedAndDiscardsTheRun() async {
    let store = BreakingStore(putsBeforeBreaking: 2)
    let grown = MemoryStore(
      values: ["A": "va", "B": "vb", "EXTRA": "x"], state: State(scopes: ["A": ["a"], "B": ["a"], "EXTRA": []]))
    let result = await adopt([handed("A", "va"), handed("B", "vb")], steps(store) { grown })
    XCTAssertEqual(result, .mismatched(["EXTRA"], left: []))
    XCTAssertEqual(store.discarded, ["A", "B"])
  }

  func testRecordStoreDiscardForwardsToTheVaultAndWritesNoRetiredFile() throws {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent("pbs-discard-" + UUID().uuidString).path
    try FileManager.default.createDirectory(atPath: folder, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(atPath: folder) }
    let shelf = FakeShelf(current: OWN)
    shelf.put(GIVER, "A", Data("giver".utf8), otherProgram: true)
    let retiredPath = folder + "/retired.json"
    let store = RecordStore(vault: GenerationVault(shelf: shelf, current: OWN, retired: RetiredFile(path: retiredPath)))
    try store.put("A", "own", projects: [], grants: [])
    try store.discard("A")
    XCTAssertNil(shelf.items[ItemKey(service: OWN, account: "A")])
    XCTAssertEqual(shelf.items[ItemKey(service: GIVER, account: "A")]?.data, Data("giver".utf8))
    XCTAssertFalse(FileManager.default.fileExists(atPath: retiredPath))
  }

  func testTheClientSocketIsClosedOnExecAndRaisesNoSigpipe() throws {
    let fd = try XCTUnwrap(unixStreamSocket())
    defer { close(fd) }
    XCTAssertNotEqual(fcntl(fd, F_GETFD) & FD_CLOEXEC, 0)
    var on: Int32 = 0
    var length = socklen_t(MemoryLayout<Int32>.size)
    XCTAssertEqual(getsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, &length), 0)
    XCTAssertNotEqual(on, 0)
  }
}
