import XCTest
@testable import SecretsCore

private let CURRENT = "patchbay-secret.00112233aabbccdd"
private let EARLIER = "patchbay-secret.ffeeddccbbaa9988"
private let LATER = "patchbay-secret.0123456789abcdef"

struct ShelfRefusal: Error {}

final class FakeShelf: ItemShelf {
  struct Item {
    let data: Data
    let marked: Bool
    let otherProgram: Bool
  }

  let current: String
  var items: [ItemKey: Item] = [:]
  private(set) var adds: [ItemKey] = []
  private(set) var deletes: [ItemKey] = []
  var foreignSearchFails = false

  init(current: String = CURRENT) {
    self.current = current
  }

  func put(_ service: String, _ account: String, _ data: Data = Data("old".utf8), marked: Bool = true, otherProgram: Bool = true) {
    items[ItemKey(service: service, account: account)] = Item(data: data, marked: marked, otherProgram: otherProgram)
  }

  private func ownService(_ key: ItemKey, _ step: String) {
    if key.service != current { XCTFail("\(step) reached a foreign item \(key.service) \(key.account)") }
  }

  func accounts(in service: String) throws -> [String] {
    if foreignSearchFails, service != current { throw ShelfRefusal() }
    return items.keys.filter { $0.service == service }.map(\.account)
  }

  func marked() throws -> [ItemKey] {
    if foreignSearchFails { throw ShelfRefusal() }
    return items.filter { $0.value.marked }.map(\.key)
  }

  func read(_ key: ItemKey) throws -> VaultRead {
    ownService(key, "read")
    guard let item = items[key] else { return .missing }
    return item.otherProgram ? .unreadable : .data(item.data)
  }

  func add(_ key: ItemKey, _ data: Data) throws {
    ownService(key, "add")
    guard items[key] == nil else { throw ShelfRefusal() }
    adds.append(key)
    items[key] = Item(data: data, marked: true, otherProgram: false)
  }

  func delete(_ key: ItemKey) throws {
    ownService(key, "delete")
    deletes.append(key)
    guard let item = items[key] else { return }
    guard !item.otherProgram else { throw ShelfRefusal() }
    items[key] = nil
  }
}

final class MemoryRetired: RetiredList {
  var keys: Set<ItemKey> = []
  func load() -> Set<ItemKey> { keys }
  func save(_ keys: Set<ItemKey>) throws { self.keys = keys }
}

private func encoded(_ value: String) throws -> Data {
  try encodeRecord(StoredRecord(value: value, meta: SecretMeta(projects: [])))
}

private func scratch() throws -> String {
  let url = FileManager.default.temporaryDirectory.appendingPathComponent("pbs-retired-" + UUID().uuidString)
  try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
  return url.path
}

final class GenerationVaultTests: XCTestCase {
  private var shelf = FakeShelf()
  private var retired = MemoryRetired()
  private var rig = Rig(values: [:], state: State())

  override func setUp() {
    shelf = FakeShelf()
    retired = MemoryRetired()
    rig = Rig(values: [:], state: State())
  }

  private var vault: GenerationVault { GenerationVault(shelf: shelf, current: CURRENT, retired: retired) }

  private func issuer() -> Issuer {
    Issuer(
      store: RecordStore(vault: vault), presence: rig.presence, board: rig.board, clock: rig.clock, files: rig.files,
      journal: { _ in }, config: { Data() }, home: "/home", machine: "mac")
  }

  private func rows() async -> [SecretRow] {
    await issuer().list() ?? []
  }

  func testTheServiceIsNamedByTheFirstSixteenHexCharactersOfTheCodeHash() {
    XCTAssertEqual(generationService(codeHashHex: "00112233AABBCCDDEEFF0011"), "patchbay-secret.00112233aabbccdd")
    XCTAssertNil(generationService(codeHashHex: "0011"))
    XCTAssertNil(generationService(codeHashHex: "zz112233aabbccddeeff"))
  }

  func testALegacyItemIsListedUnreadableAndAddingAgainReadsTheNewValue() async throws {
    shelf.put(LEGACY_SERVICE, "TOKEN", marked: false)
    let before = await rows()
    XCTAssertEqual(before, [SecretRow(name: "TOKEN", projects: [], grants: [], unreadable: true)])
    let refused = await issuer().set("TOKEN", value: "new")
    XCTAssertFalse(refused)
    let added = await issuer().add("TOKEN", value: "new", projects: ["a"])
    XCTAssertTrue(added)
    XCTAssertEqual(try RecordStore(vault: vault).value("TOKEN"), "new")
    let after = await rows()
    XCTAssertEqual(after, [SecretRow(name: "TOKEN", projects: ["a"], grants: [])])
    XCTAssertNotNil(shelf.items[ItemKey(service: LEGACY_SERVICE, account: "TOKEN")])
  }

  func testAnItemOfAnotherGenerationIsListedUnreadableAndAddingAgainWorks() async throws {
    shelf.put(EARLIER, "TOKEN")
    let unreadable = await issuer().unreadable("TOKEN")
    XCTAssertTrue(unreadable)
    let added = await issuer().add("TOKEN", value: "new", projects: [])
    XCTAssertTrue(added)
    XCTAssertEqual(try RecordStore(vault: vault).value("TOKEN"), "new")
    XCTAssertEqual(shelf.adds, [ItemKey(service: CURRENT, account: "TOKEN")])
  }

  func testSetReplacesTheCurrentItem() async throws {
    shelf.put(CURRENT, "TOKEN", try encoded("one"), otherProgram: false)
    let changed = await issuer().set("TOKEN", value: "two")
    XCTAssertTrue(changed)
    XCTAssertEqual(try RecordStore(vault: vault).value("TOKEN"), "two")
    XCTAssertEqual(shelf.deletes, [ItemKey(service: CURRENT, account: "TOKEN")])
  }

  func testRemovingACurrentItemWithAForeignLeftoverLeavesTheNameOutOfTheList() async throws {
    shelf.put(CURRENT, "TOKEN", try encoded("one"), otherProgram: false)
    shelf.put(LEGACY_SERVICE, "TOKEN", marked: false)
    let removed = await issuer().remove("TOKEN")
    XCTAssertTrue(removed)
    let after = await rows()
    XCTAssertEqual(after, [])
    XCTAssertEqual(retired.keys, [ItemKey(service: LEGACY_SERVICE, account: "TOKEN")])
  }

  func testRemovingAForeignOnlyNameRetiresItAfterPresence() async throws {
    shelf.put(EARLIER, "TOKEN")
    rig.presence.answer = false
    let refused = await issuer().remove("TOKEN")
    XCTAssertFalse(refused)
    XCTAssertEqual(retired.keys, [])
    rig.presence.answer = true
    let removed = await issuer().remove("TOKEN")
    XCTAssertTrue(removed)
    XCTAssertEqual(rig.presence.asked.count, 2)
    let after = await rows()
    XCTAssertEqual(after, [])
    XCTAssertNotNil(shelf.items[ItemKey(service: EARLIER, account: "TOKEN")])
  }

  func testALaterForeignServiceWithTheSameAccountIsListedAgain() async throws {
    shelf.put(EARLIER, "TOKEN")
    try vault.delete("TOKEN")
    XCTAssertEqual(try vault.accounts(), [])
    shelf.put(LATER, "TOKEN")
    XCTAssertEqual(try vault.accounts(), ["TOKEN"])
    XCTAssertEqual(try vault.read("TOKEN"), .unreadable)
  }

  func testAPlantedItemInTheCurrentServiceThatCannotBeDeletedBlocksAddAndSet() async throws {
    shelf.put(CURRENT, "TOKEN")
    let unreadable = await issuer().unreadable("TOKEN")
    XCTAssertTrue(unreadable)
    let added = await issuer().add("TOKEN", value: "new", projects: [])
    XCTAssertFalse(added)
    let changed = await issuer().set("TOKEN", value: "new")
    XCTAssertFalse(changed)
    XCTAssertEqual(shelf.adds, [])
  }

  func testRetiringPrunesEntriesWhoseItemsAreGone() throws {
    retired.keys = [ItemKey(service: EARLIER, account: "GONE")]
    shelf.put(LATER, "TOKEN")
    try vault.delete("TOKEN")
    XCTAssertEqual(retired.keys, [ItemKey(service: LATER, account: "TOKEN")])
  }

  func testAFailedRetiredWriteFailsTheRemove() async throws {
    final class Refusing: RetiredList {
      func load() -> Set<ItemKey> { [] }
      func save(_ keys: Set<ItemKey>) throws { throw ShelfRefusal() }
    }
    shelf.put(EARLIER, "TOKEN")
    let failing = GenerationVault(shelf: shelf, current: CURRENT, retired: Refusing())
    XCTAssertThrowsError(try failing.delete("TOKEN"))
  }

  func testTheRetiredFileRoundTripsAndAMalformedOneCountsAsEmpty() throws {
    let folder = try scratch()
    defer { try? FileManager.default.removeItem(atPath: folder) }
    let file = RetiredFile(path: folder + "/retired.json")
    XCTAssertEqual(file.load(), [])
    let keys: Set<ItemKey> = [ItemKey(service: EARLIER, account: "A"), ItemKey(service: LEGACY_SERVICE, account: "B")]
    try file.save(keys)
    XCTAssertEqual(file.load(), keys)
    var info = stat()
    XCTAssertEqual(stat(folder + "/retired.json", &info), 0)
    XCTAssertEqual(info.st_mode & 0o777, PRIVATE_FILE_MODE)
    try Data("{not json".utf8).write(to: URL(fileURLWithPath: folder + "/retired.json"))
    XCTAssertEqual(file.load(), [])
    shelf.put(EARLIER, "A")
    XCTAssertEqual(try GenerationVault(shelf: shelf, current: CURRENT, retired: file).accounts(), ["A"])
  }

  func testTheRetiredListNeverReadsOrDeletesAndNeverHidesACurrentItem() throws {
    shelf.put(CURRENT, "TOKEN", try encoded("one"), otherProgram: false)
    retired.keys = [ItemKey(service: CURRENT, account: "TOKEN")]
    XCTAssertEqual(try vault.accounts(), ["TOKEN"])
    XCTAssertEqual(try RecordStore(vault: vault).value("TOKEN"), "one")
  }

  func testAFailedSearchForEarlierItemsCountsAsNoneAndTheIssuerKeepsWorking() throws {
    let shelf = FakeShelf()
    shelf.put(EARLIER, "OLD")
    shelf.foreignSearchFails = true
    let vault = GenerationVault(shelf: shelf, current: CURRENT, retired: MemoryRetired())
    try vault.replace("TOKEN", try encoded("v"))
    XCTAssertEqual(try vault.accounts(), ["TOKEN"])
    XCTAssertEqual(try vault.read("OLD"), .missing)
    XCTAssertNoThrow(try vault.delete("TOKEN"))
    XCTAssertEqual(try vault.accounts(), [])
  }

  func testGenerationVaultDiscardDeletesOnlyTheCurrentServicesItemAndLeavesTheRetiredFileAlone() throws {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent("pbs-discardvault-" + UUID().uuidString).path
    try FileManager.default.createDirectory(atPath: folder, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(atPath: folder) }
    let current = "patchbay-secret.aaaabbbbccccdddd"
    let other = "patchbay-secret.1111222233334444"
    let shelf = FakeShelf(current: current)
    shelf.put(current, "A", Data("own".utf8), otherProgram: false)
    shelf.put(current, "KEEP", Data("keep".utf8), otherProgram: false)
    shelf.put(other, "A", Data("other".utf8), otherProgram: true)
    let retiredPath = folder + "/retired.json"
    let retiredBytes = Data(#"[{"account":"Z","service":"patchbay-secret.1111222233334444"}]"#.utf8)
    try retiredBytes.write(to: URL(fileURLWithPath: retiredPath))
    try GenerationVault(shelf: shelf, current: current, retired: RetiredFile(path: retiredPath)).discard("A")
    XCTAssertNil(shelf.items[ItemKey(service: current, account: "A")])
    XCTAssertEqual(shelf.items[ItemKey(service: current, account: "KEEP")]?.data, Data("keep".utf8))
    XCTAssertEqual(shelf.items[ItemKey(service: other, account: "A")]?.data, Data("other".utf8))
    XCTAssertEqual(shelf.deletes, [ItemKey(service: current, account: "A")])
    XCTAssertEqual(FileManager.default.contents(atPath: retiredPath), retiredBytes)
  }
}
