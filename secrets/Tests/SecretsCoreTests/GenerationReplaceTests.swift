import XCTest
@testable import SecretsCore

private let OWN = "patchbay-secret.00112233aabbccdd"

struct AddRefusal: Error {}

final class RecordingShelf: ItemShelf {
  enum Step: Equatable {
    case accounts(String), marked, read(ItemKey), add(ItemKey), delete(ItemKey)
  }

  var items: [ItemKey: Data] = [:]
  var planted: Set<ItemKey> = []
  var failingAdd = false
  var refusingDelete: Set<ItemKey> = []
  var only: Set<ItemKey>?
  private(set) var steps: [Step] = []

  private func touch(_ key: ItemKey, _ step: Step) {
    steps.append(step)
    if let only, !only.contains(key) { XCTFail("reached another item \(key.service) \(key.account)") }
  }

  func accounts(in service: String) throws -> [String] {
    steps.append(.accounts(service))
    if only != nil { XCTFail("searched the service \(service)") }
    return items.keys.filter { $0.service == service }.map(\.account)
  }

  func marked() throws -> [ItemKey] {
    steps.append(.marked)
    if only != nil { XCTFail("searched by the marker") }
    return []
  }

  func read(_ key: ItemKey) throws -> VaultRead {
    touch(key, .read(key))
    return items[key].map(VaultRead.data) ?? .missing
  }

  func add(_ key: ItemKey, _ data: Data) throws {
    touch(key, .add(key))
    if failingAdd { throw AddRefusal() }
    guard items[key] == nil else { throw ShelfRefusal() }
    items[key] = data
  }

  func delete(_ key: ItemKey) throws {
    touch(key, .delete(key))
    if refusingDelete.contains(key) { throw ShelfRefusal() }
    items[key] = nil
    planted.remove(key)
  }

  var writes: [Step] { steps.filter { if case .read = $0 { return false } else { return true } } }
}

private func vault(_ shelf: ItemShelf) -> GenerationVault {
  GenerationVault(shelf: shelf, current: OWN, retired: MemoryRetired())
}

private let KEY = ItemKey(service: OWN, account: "TOKEN")
private let LIST_SERVICE = "patchbay-var.00112233aabbccdd"
private let LIST_A = ItemKey(service: LIST_SERVICE, account: "list-a")
private let LIST_B = ItemKey(service: LIST_SERVICE, account: "list-b")
private let JIRA = Variable(name: "JIRA_URL", value: "https://jira.example", at: 5)
private let SECRETS = ["S": "a"]

private func listBook(_ shelf: RecordingShelf) -> VariableBook {
  VariableBook(vault: ShelfListVault(shelf: shelf, service: LIST_SERVICE), service: LIST_SERVICE, log: { _ in })
}

private func encoded(_ value: String) throws -> Data {
  try encodeRecord(StoredRecord(value: value, meta: SecretMeta(projects: [])))
}

final class GenerationReplaceTests: XCTestCase {
  func testASecretReplaceIsDeleteThenAddNeverAnUpdate() throws {
    let shelf = RecordingShelf()
    shelf.items[KEY] = Data("old".utf8)
    try vault(shelf).replace("TOKEN", Data("new".utf8))
    XCTAssertEqual(shelf.writes, [.delete(KEY), .add(KEY)])
    XCTAssertEqual(shelf.items[KEY], Data("new".utf8))
  }

  func testASetOverAPlantedReadableSecretEndsWithTheProgramsOwnItem() throws {
    let shelf = RecordingShelf()
    shelf.items[KEY] = try encoded("planted")
    shelf.planted = [KEY]
    let store = RecordStore(vault: vault(shelf))
    XCTAssertEqual(try store.value("TOKEN"), "planted")
    try store.put("TOKEN", "real", projects: [], grants: [])
    XCTAssertEqual(shelf.writes, [.delete(KEY), .add(KEY)])
    XCTAssertFalse(shelf.planted.contains(KEY))
    XCTAssertEqual(try store.value("TOKEN"), "real")
  }

  func testAWriteOverAPlantedReadableListItemEndsWithTheProgramsOwnItem() throws {
    let shelf = RecordingShelf()
    shelf.items[LIST_A] = Data("planted".utf8)
    shelf.planted = [LIST_A]
    let books = listBook(shelf)
    try books.write([JIRA], secrets: SECRETS)
    XCTAssertEqual(shelf.writes, [.delete(LIST_A), .add(LIST_A)])
    XCTAssertFalse(shelf.planted.contains(LIST_A))
    XCTAssertEqual(try listBook(shelf).load(secrets: SECRETS), .valid([JIRA]))
  }

  func testAPlantedListItemWhoseDeleteIsRefusedFailsTheWrite() throws {
    let shelf = RecordingShelf()
    shelf.items[LIST_A] = Data("planted".utf8)
    shelf.refusingDelete = [LIST_A]
    let books = listBook(shelf)
    XCTAssertThrowsError(try books.write([JIRA], secrets: SECRETS)) { XCTAssertEqual($0 as? ListWriteError, ListWriteError()) }
    XCTAssertEqual(shelf.writes, [.delete(LIST_A)])
    XCTAssertEqual(shelf.items[LIST_A], Data("planted".utf8))
    XCTAssertNil(books.current)
  }

  func testAFailedAddNeverLosesTheOnlyList() throws {
    let shelf = RecordingShelf()
    let books = listBook(shelf)
    try books.write([JIRA], secrets: SECRETS)
    shelf.failingAdd = true
    XCTAssertThrowsError(try books.write([Variable(name: "JIRA_URL", value: "https://other.example", at: 6)], secrets: SECRETS))
    XCTAssertNotNil(shelf.items[LIST_A])
    XCTAssertEqual(books.current, [JIRA])
    XCTAssertEqual(try listBook(shelf).load(secrets: SECRETS), .valid([JIRA]))
  }

  func testEachListWriteGoesToTheSpareSlotAndRemovesTheOldOne() throws {
    let shelf = RecordingShelf()
    let books = listBook(shelf)
    try books.write([JIRA], secrets: SECRETS)
    try books.write([], secrets: SECRETS)
    XCTAssertEqual(shelf.writes, [.add(LIST_A), .add(LIST_B), .delete(LIST_A)])
    XCTAssertEqual(try listBook(shelf).load(secrets: SECRETS), .valid([]))
  }
}
