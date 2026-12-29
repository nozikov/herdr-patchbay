import XCTest
@testable import SecretsCore

private let CURRENT = "patchbay-secret.00112233aabbccdd"
private let EARLIER = "patchbay-secret.ffeeddccbbaa9988"

private func grant(_ name: String, file: String = "/Users/o/a.sh", id: String = "g", exe: String? = "e", argv: String? = nil) -> Grant {
  Grant(id: id, name: name, file: file, sha256: "hash:" + file, project: "a", exeSha256: exe, argvSha256: argv)
}

private func handed(_ name: String, _ value: String = "v", projects: [String] = ["a"], grants: [Grant] = []) -> HandedRecord {
  HandedRecord(name: name, value: value, projects: projects, grants: grants)
}

private func scratch() throws -> String {
  let url = FileManager.default.temporaryDirectory.appendingPathComponent("pbs-handover-" + UUID().uuidString)
  try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
  return url.path
}

final class HandoverTests: XCTestCase {
  func testAcceptableRefusesBadNamesDuplicatesEmptyOrLongValuesAndForeignGrantNames() {
    XCTAssertNil(acceptable([handed("A", grants: [grant("A")]), handed("B")]))
    XCTAssertNil(acceptable([]))
    let badName = acceptable([handed("A"), handed("b")])
    XCTAssertEqual(badName?.name, "b")
    XCTAssertEqual(badName?.reason, .invalid)
    let duplicate = acceptable([handed("A"), handed("B"), handed("B", "w")])
    XCTAssertEqual(duplicate?.name, "B")
    XCTAssertEqual(duplicate?.reason, .invalid)
    XCTAssertEqual(acceptable([handed("A"), handed("B", "")])?.name, "B")
    XCTAssertEqual(acceptable([handed("A"), handed("B", "")])?.reason, .invalid)
    let long = String(repeating: "x", count: WIRE_LINE_LIMIT + 1)
    XCTAssertEqual(acceptable([handed("A"), handed("B", long)])?.name, "B")
    XCTAssertNil(acceptable([handed("A", String(repeating: "x", count: WIRE_LINE_LIMIT))]))
    let wide = String(repeating: "\u{44F}", count: WIRE_LINE_LIMIT / 2 + 1)
    XCTAssertEqual(acceptable([handed("C", wide)])?.name, "C")
    let foreign = acceptable([handed("A"), handed("B", grants: [grant("A")])])
    XCTAssertEqual(foreign?.name, "B")
    XCTAssertEqual(foreign?.reason, .invalid)
  }

  func testAcceptableRefusesANeverWrittenGrantAsPlanted() {
    let general = acceptable([handed("A", grants: [grant("A")]), handed("B", grants: [grant("B", file: "/usr/bin/env")])])
    XCTAssertEqual(general?.name, "B")
    XCTAssertEqual(general?.reason, .planted)
    let unhashed = acceptable([handed("A"), handed("B", grants: [grant("B", exe: nil, argv: nil)])])
    XCTAssertEqual(unhashed?.name, "B")
    XCTAssertEqual(unhashed?.reason, .planted)
    XCTAssertNil(acceptable([handed("A", grants: [grant("A", exe: nil, argv: "a")])]))
    let first = acceptable([handed("A", grants: [grant("A", exe: nil, argv: nil)]), handed("b")])
    XCTAssertEqual(first?.name, "A")
    XCTAssertEqual(first?.reason, .planted)
  }

  func testStoredRecordsReadBackEqualAndAChangedOneIsMismatched() throws {
    let shelf = FakeShelf(current: CURRENT)
    let store = RecordStore(vault: GenerationVault(shelf: shelf, current: CURRENT, retired: MemoryRetired()))
    let records = [
      handed("A", "one", projects: ["a", "b"], grants: [grant("A", id: "g1"), grant("A", file: "/Users/o/b.sh", id: "g2")]),
      handed("B", "two", projects: []),
    ]
    try SecretsCore.store(records, in: store)
    XCTAssertEqual(mismatched(records, in: store), [])
    XCTAssertEqual(try store.value("A"), "one")
    XCTAssertEqual(shelf.adds, [ItemKey(service: CURRENT, account: "A"), ItemKey(service: CURRENT, account: "B")])
    try store.put("B", "changed", projects: [], grants: [])
    XCTAssertEqual(mismatched(records, in: store), ["B"])
    try store.put("B", "two", projects: ["x"], grants: [])
    XCTAssertEqual(mismatched(records, in: store), ["B"])
    try store.put("B", "two", projects: [], grants: [grant("B")])
    XCTAssertEqual(mismatched(records, in: store), ["B"])
    try store.remove("A")
    XCTAssertEqual(mismatched(records, in: store), ["A", "B"])
  }

  func testAStoreThatFailsToReadBackMismatchesEveryName() throws {
    let memory = MemoryStore()
    let records = [handed("A"), handed("B")]
    try SecretsCore.store(records, in: memory)
    XCTAssertEqual(memory.puts, ["A", "B"])
    XCTAssertEqual(mismatched(records, in: memory), [])
    memory.failing = true
    XCTAssertEqual(mismatched(records, in: memory), ["A", "B"])
    XCTAssertThrowsError(try SecretsCore.store(records, in: memory))
  }

  func testAnAdoptedNameReadsFromTheCurrentGenerationAndTheEarlierItemStaysUntouched() throws {
    let shelf = FakeShelf(current: CURRENT)
    shelf.put(EARLIER, "TOKEN")
    let store = RecordStore(vault: GenerationVault(shelf: shelf, current: CURRENT, retired: MemoryRetired()))
    XCTAssertEqual(try store.unreadableNames(), ["TOKEN"])
    let records = [handed("TOKEN", "fresh")]
    try SecretsCore.store(records, in: store)
    XCTAssertEqual(try store.names(), ["TOKEN"])
    XCTAssertEqual(try store.unreadableNames(), [])
    XCTAssertEqual(try store.value("TOKEN"), "fresh")
    XCTAssertEqual(mismatched(records, in: store), [])
    XCTAssertNotNil(shelf.items[ItemKey(service: EARLIER, account: "TOKEN")])
    XCTAssertTrue(shelf.deletes.allSatisfy { $0.service == CURRENT })
  }

  func testMovedAndAdoptedLinesDoNotChangeLastGiven() throws {
    let journal = JournalFile(path: try scratch() + "/journal.jsonl")
    func line(_ at: Double, _ result: String) -> JournalLine {
      JournalLine(at: at, name: "A", command: "tool", project: nil, machine: "mac", result: result, reason: nil)
    }
    journal.append(line(1, GIVEN))
    journal.append(line(5, MOVED))
    journal.append(line(9, ADOPTED))
    XCTAssertEqual(journal.lastGiven(), ["A": 1])
    XCTAssertEqual(journal.last(10).map(\.result), ["given", "moved", "adopted"])
  }
}
