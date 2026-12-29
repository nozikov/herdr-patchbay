import XCTest
@testable import SecretsCore

private let SENTINEL = "record-SENTINEL-value"

struct VaultFailure: Error {}

final class FakeVault: RecordVault {
  enum Step: Equatable {
    case delete(String)
    case add(String)
  }

  var items: [String: Data] = [:]
  var locked: Set<String> = []
  var broken: Set<String> = []
  var plantedOnAdd: [String: Data] = [:]
  var plantedBeforeWrite: [String: Data] = [:]
  var keychainLocked = false
  private(set) var steps: [Step] = []
  private(set) var reads: [String] = []
  private(set) var readsAtWrite: [Int] = []

  func accounts() throws -> [String] { Array(Set(items.keys).union(locked).union(broken)).sorted() }

  func read(_ account: String) throws -> VaultRead {
    reads.append(account)
    if keychainLocked { throw VaultLockedError() }
    if broken.contains(account) { throw VaultFailure() }
    if locked.contains(account) { return .unreadable }
    return items[account].map(VaultRead.data) ?? .missing
  }

  func replace(_ account: String, _ data: Data) throws {
    readsAtWrite.append(reads.count)
    if let planted = plantedBeforeWrite.removeValue(forKey: account) { items[account] = planted }
    try delete(account)
    steps.append(.add(account))
    if let planted = plantedOnAdd.removeValue(forKey: account) {
      items[account] = planted
      throw VaultFailure()
    }
    items[account] = data
  }

  func delete(_ account: String) throws {
    steps.append(.delete(account))
    items[account] = nil
  }

  func discard(_ account: String) throws { try delete(account) }

  var writes: [Step] { steps }
  func record(_ account: String) -> StoredRecord? { items[account].flatMap(decodeRecord) }
}

private func grant(_ name: String, id: String, file: String? = nil) -> Grant {
  Grant(id: id, name: name, file: file ?? "/bin/" + id, sha256: "hash:" + (file ?? "/bin/" + id), project: "a", argvSha256: "a")
}

private func vault(_ records: [String: StoredRecord]) throws -> FakeVault {
  let v = FakeVault()
  for (name, record) in records { v.items[name] = try encodeRecord(record) }
  return v
}

private func issuer(_ v: FakeVault, _ rig: Rig) -> Issuer {
  Issuer(
    store: RecordStore(vault: v), presence: rig.presence, board: rig.board, clock: rig.clock, files: rig.files,
    journal: { _ in }, config: { Data(#"{"worlds":[{"projects":[{"id":"a","folder":"/proj"}]}]}"#.utf8) }, home: "/home",
    machine: "mac")
}

final class RecordStoreTests: XCTestCase {
  func testRecordRoundTripsWithItsVersion() throws {
    let record = StoredRecord(value: SENTINEL, meta: SecretMeta(projects: ["a"], grants: [grant("T", id: "g")]))
    let data = try encodeRecord(record)
    XCTAssertEqual(decodeRecord(data), record)
    let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:]
    XCTAssertEqual(json["v"] as? Int, 1)
    XCTAssertEqual(Set(json.keys), ["v", "value", "projects", "grants"])
    XCTAssertNil(decodeRecord(Data(#"{"v":2,"value":"x","projects":[],"grants":[]}"#.utf8)))
    XCTAssertNil(decodeRecord(Data("not json".utf8)))
  }

  func testStateIsAssembledFromSeveralRecords() throws {
    let v = try vault([
      "A": StoredRecord(value: "1", meta: SecretMeta(projects: ["a"], grants: [grant("A", id: "ga"), grant("B", id: "stray")])),
      "B": StoredRecord(value: "2", meta: SecretMeta(projects: [], grants: [grant("B", id: "gb")])),
    ])
    let state = try RecordStore(vault: v).state()
    XCTAssertEqual(state.scopes, ["A": ["a"], "B": []])
    XCTAssertEqual(state.grants.map(\.id), ["ga", "gb"])
  }

  func testAChangedGrantRewritesOnlyThatRecord() throws {
    let v = try vault([
      "A": StoredRecord(value: "1", meta: SecretMeta(projects: [])),
      "B": StoredRecord(value: SENTINEL, meta: SecretMeta(projects: ["b"])),
    ])
    let store = RecordStore(vault: v)
    var state = try store.state()
    state.grants.append(grant("B", id: "new"))
    try store.save(state)
    XCTAssertEqual(v.writes, [.delete("B"), .add("B")])
    XCTAssertEqual(v.record("B")?.value, SENTINEL)
    XCTAssertEqual(v.record("B")?.meta.grants.map(\.id), ["new"])
    XCTAssertEqual(v.record("A")?.meta.grants, [])
  }

  func testEveryWriteIsDeleteThenAdd() throws {
    let v = try vault(["A": StoredRecord(value: "old", meta: SecretMeta(projects: ["a"]))])
    let store = RecordStore(vault: v)
    try store.put("A", "new", projects: ["a"], grants: [])
    _ = try store.state()
    try store.save(State(scopes: ["A": ["b"]]))
    try store.save(State(scopes: ["A": ["b"], "N": []]))
    try store.put("N", "n", projects: [], grants: [])
    try store.remove("A")
    XCTAssertEqual(v.writes, [.delete("A"), .add("A"), .delete("A"), .add("A"), .delete("N"), .add("N"), .delete("A")])
  }

  func testADuplicateOnAddFailsAndWritesNothingElse() throws {
    let planted = try encodeRecord(StoredRecord(value: "fake", meta: SecretMeta(projects: [], grants: [grant("A", id: "evil")])))
    let v = try vault([
      "A": StoredRecord(value: SENTINEL, meta: SecretMeta(projects: ["a"])),
      "B": StoredRecord(value: "2", meta: SecretMeta(projects: [])),
    ])
    v.plantedOnAdd["A"] = planted
    let store = RecordStore(vault: v)
    var state = try store.state()
    state.grants += [grant("A", id: "ga"), grant("B", id: "gb")]
    XCTAssertThrowsError(try store.save(state))
    XCTAssertEqual(v.writes, [.delete("A"), .add("A")])
    XCTAssertEqual(v.items["A"], planted)
    XCTAssertEqual(v.record("B")?.meta.grants, [])
    v.plantedOnAdd["B"] = planted
    XCTAssertThrowsError(try store.put("B", SENTINEL, projects: [], grants: []))
    XCTAssertNotEqual(v.record("B")?.value, SENTINEL)
  }

  func testAGiveWritesNothingToTheVault() async throws {
    let tool = "/usr/bin/tool"
    let v = try vault([
      "TOKEN": StoredRecord(
        value: SENTINEL,
        meta: SecretMeta(
          projects: [],
          grants: [Grant(id: "g", name: "TOKEN", file: tool, sha256: "hash:" + tool, project: "a", argvSha256: argvHash(["tool", "run"]))]))
    ])
    let rig = Rig(values: [:], state: State())
    let result = await issuer(v, rig).issue(rig.request())
    XCTAssertEqual(result, .values(exe: tool, ["TOKEN": SENTINEL]))
    XCTAssertEqual(v.writes, [])
  }

  func testOneUnreadableItemDoesNotFailTheStore() throws {
    let v = try vault(["A": StoredRecord(value: "1", meta: SecretMeta(projects: []))])
    v.broken.insert("BAD")
    let store = RecordStore(vault: v)
    XCTAssertEqual(try store.names(), ["A", "BAD"])
    XCTAssertEqual(try store.unreadableNames(), ["BAD"])
    XCTAssertEqual(try store.state().scopes, ["A": []])
    XCTAssertNil(try store.value("BAD"))
    XCTAssertEqual(try store.value("A"), "1")
  }

  func testAnUnreadableRecordIsSkippedButNamed() throws {
    let v = try vault(["A": StoredRecord(value: "1", meta: SecretMeta(projects: []))])
    v.locked.insert("LOCKED")
    v.items["BROKEN"] = Data("garbage".utf8)
    let store = RecordStore(vault: v)
    XCTAssertEqual(try store.names(), ["A", "BROKEN", "LOCKED"])
    XCTAssertEqual(try store.unreadableNames(), ["BROKEN", "LOCKED"])
    XCTAssertEqual(try store.state().scopes, ["A": []])
    XCTAssertNil(try store.value("LOCKED"))
    XCTAssertNil(try store.value("BROKEN"))
    var state = try store.state()
    state.scopes["LOCKED"] = ["x"]
    XCTAssertThrowsError(try store.save(state))
    XCTAssertEqual(v.writes, [])
  }

  func testTheIssuerWorksOverRecordsAndListsUnreadableOnes() async throws {
    let v = FakeVault()
    v.locked.insert("LOCKED")
    let rig = Rig(values: [:], state: State())
    let issuer = issuer(v, rig)
    let added = await issuer.add("TOKEN", value: SENTINEL, projects: ["a"])
    XCTAssertTrue(added)
    XCTAssertEqual(v.record("TOKEN"), StoredRecord(value: SENTINEL, meta: SecretMeta(projects: ["a"])))
    let rows = await issuer.list()
    XCTAssertEqual(rows, [
      SecretRow(name: "LOCKED", projects: [], grants: [], unreadable: true),
      SecretRow(name: "TOKEN", projects: ["a"], grants: []),
    ])
    let shown = await issuer.show("LOCKED")
    XCTAssertNil(shown)
  }

  func testAValueWriteCarriesExactlyTheProjectsAndGrantsItIsGivenAndReadsNothing() throws {
    let v = try vault(["A": StoredRecord(value: "old", meta: SecretMeta(projects: ["a"], grants: [grant("A", id: "g")]))])
    try RecordStore(vault: v).put("A", SENTINEL, projects: ["z"], grants: [])
    XCTAssertEqual(v.record("A"), StoredRecord(value: SENTINEL, meta: SecretMeta(projects: ["z"])))
    let kept = [grant("A", id: "k"), grant("B", id: "other")]
    try RecordStore(vault: v).put("A", SENTINEL, projects: ["z"], grants: kept)
    XCTAssertEqual(v.record("A"), StoredRecord(value: SENTINEL, meta: SecretMeta(projects: ["z"], grants: [grant("A", id: "k")])))
    XCTAssertEqual(v.reads, [])
  }

  func testAMetadataSaveNeverCreatesARecord() throws {
    let v = FakeVault()
    let store = RecordStore(vault: v)
    _ = try store.state()
    try store.save(State(scopes: ["NEW": ["a"]], grants: [grant("NEW", id: "g")]))
    XCTAssertEqual(v.writes, [])
    XCTAssertTrue(v.items.isEmpty)
  }

  func testAddWritesTheOwnersProjectsInOneWriteAndReadsNothing() async throws {
    let v = FakeVault()
    try RecordStore(vault: v).put("NEW", SENTINEL, projects: ["a"], grants: [])
    XCTAssertEqual(v.reads, [])
    XCTAssertEqual(v.writes, [.delete("NEW"), .add("NEW")])
    let rig = Rig(values: [:], state: State())
    let added = await issuer(v, rig).add("OTHER", value: SENTINEL, projects: ["b"])
    XCTAssertTrue(added)
    XCTAssertEqual(v.writes.suffix(2), [.delete("OTHER"), .add("OTHER")])
    XCTAssertEqual(v.writes.count, 4)
    XCTAssertEqual(v.record("OTHER"), StoredRecord(value: SENTINEL, meta: SecretMeta(projects: ["b"])))
  }

  func testAnItemPlantedBeforeAddsWriteIsReplacedWithTheOwnersProjects() async throws {
    let planted = try encodeRecord(StoredRecord(value: "fake", meta: SecretMeta(projects: [], grants: [grant("NEW", id: "evil")])))
    let v = FakeVault()
    v.plantedBeforeWrite["NEW"] = planted
    let rig = Rig(values: [:], state: State())
    let added = await issuer(v, rig).add("NEW", value: SENTINEL, projects: ["a"])
    XCTAssertTrue(added)
    XCTAssertEqual(v.record("NEW"), StoredRecord(value: SENTINEL, meta: SecretMeta(projects: ["a"])))
    XCTAssertEqual(v.reads, [])
    XCTAssertEqual(v.readsAtWrite, [0])

    let raced = FakeVault()
    raced.plantedOnAdd["NEW"] = planted
    let failed = await issuer(raced, rig).add("NEW", value: SENTINEL, projects: ["a"])
    XCTAssertFalse(failed)
    XCTAssertEqual(raced.items["NEW"], planted)

    let early = FakeVault()
    let earlyRig = Rig(values: [:], state: State())
    earlyRig.presence.during = { early.items["NEW"] = planted }
    let refused = await issuer(early, earlyRig).add("NEW", value: SENTINEL, projects: ["a"])
    XCTAssertFalse(refused)
    XCTAssertEqual(early.items["NEW"], planted)
    XCTAssertEqual(early.writes, [])
  }

  func testSetKeepsTheIssuersProjectsAndGrantsNotTheItems() async throws {
    let planted = try encodeRecord(StoredRecord(value: "fake", meta: SecretMeta(projects: [], grants: [grant("TOKEN", id: "evil")])))
    let v = try vault(["TOKEN": StoredRecord(value: "old", meta: SecretMeta(projects: ["a"], grants: [grant("TOKEN", id: "g")]))])
    v.plantedBeforeWrite["TOKEN"] = planted
    let rig = Rig(values: [:], state: State())
    let changed = await issuer(v, rig).set("TOKEN", value: SENTINEL)
    XCTAssertTrue(changed)
    XCTAssertEqual(v.record("TOKEN"), StoredRecord(value: SENTINEL, meta: SecretMeta(projects: ["a"], grants: [grant("TOKEN", id: "g")])))
    XCTAssertEqual(v.readsAtWrite, [v.reads.count])

    let moved = try vault(["TOKEN": StoredRecord(value: "old", meta: SecretMeta(projects: ["a"]))])
    let movedRig = Rig(values: [:], state: State())
    movedRig.presence.during = { moved.items["TOKEN"] = planted }
    let refused = await issuer(moved, movedRig).set("TOKEN", value: SENTINEL)
    XCTAssertFalse(refused)
    XCTAssertEqual(moved.items["TOKEN"], planted)
  }

  func testAMetadataSaveLeavesAnItemThatAppearedFromNowhereAlone() throws {
    let v = try vault(["A": StoredRecord(value: "1", meta: SecretMeta(projects: []))])
    let store = RecordStore(vault: v)
    var state = try store.state()
    let planted = try encodeRecord(StoredRecord(value: "fake", meta: SecretMeta(projects: ["x"])))
    v.items["B"] = planted
    state.scopes["B"] = []
    state.grants += [grant("A", id: "ga"), grant("B", id: "gb")]
    try store.save(state)
    XCTAssertEqual(v.writes, [.delete("A"), .add("A")])
    XCTAssertEqual(v.items["B"], planted)
  }

  func testSaveReportsTheNamesItWrote() throws {
    let v = try vault([
      "A": StoredRecord(value: "1", meta: SecretMeta(projects: [])),
      "B": StoredRecord(value: "2", meta: SecretMeta(projects: [])),
    ])
    let store = RecordStore(vault: v)
    var state = try store.state()
    state.scopes["A"] = ["a"]
    XCTAssertEqual(try store.save(state), ["A"])
    XCTAssertEqual(try store.save(state), [])
    state.scopes["B"] = ["b"]
    v.items["B"] = nil
    XCTAssertEqual(try store.save(state), [])
  }

  func testAddReplacesAnUnreadableItemAndSetDoesNot() async throws {
    let v = try vault(["READABLE": StoredRecord(value: "1", meta: SecretMeta(projects: []))])
    v.locked.insert("LOCKED")
    let rig = Rig(values: [:], state: State())
    let issuer = issuer(v, rig)
    let changed = await issuer.set("LOCKED", value: SENTINEL)
    XCTAssertFalse(changed)
    let unreadable = await issuer.unreadable("LOCKED")
    XCTAssertTrue(unreadable)
    let duplicate = await issuer.add("READABLE", value: SENTINEL, projects: [])
    XCTAssertFalse(duplicate)
    XCTAssertEqual(v.record("READABLE")?.value, "1")
    v.locked.remove("LOCKED")
    v.items["LOCKED"] = Data("garbage".utf8)
    let added = await issuer.add("LOCKED", value: SENTINEL, projects: ["a"])
    XCTAssertTrue(added)
    XCTAssertEqual(v.record("LOCKED"), StoredRecord(value: SENTINEL, meta: SecretMeta(projects: ["a"])))
    XCTAssertEqual(v.writes, [.delete("LOCKED"), .add("LOCKED")])
    let readableNow = await issuer.unreadable("LOCKED")
    XCTAssertFalse(readableNow)
  }

  func testAddOfAnUnreadableNameStillNeedsPresence() async throws {
    let v = FakeVault()
    v.items["LOCKED"] = Data("garbage".utf8)
    let rig = Rig(values: [:], state: State())
    rig.presence.answer = false
    let added = await issuer(v, rig).add("LOCKED", value: SENTINEL, projects: [])
    XCTAssertFalse(added)
    XCTAssertEqual(v.writes, [])
  }

  func testALockedKeychainIsAStoreErrorNotUnreadableItems() async throws {
    let v = try vault(["A": StoredRecord(value: "1", meta: SecretMeta(projects: []))])
    v.keychainLocked = true
    let store = RecordStore(vault: v)
    XCTAssertThrowsError(try store.state())
    XCTAssertThrowsError(try store.unreadableNames())
    let rig = Rig(values: [:], state: State())
    let issuer = issuer(v, rig)
    let rows = await issuer.list()
    XCTAssertNil(rows)
    let added = await issuer.add("A", value: SENTINEL, projects: [])
    XCTAssertFalse(added)
    XCTAssertEqual(v.writes, [])
    XCTAssertTrue(rig.presence.asked.isEmpty)
  }

  func testReadableGivesOnlyTheCurrentGenerationsDecodableRecords() throws {
    let current = "patchbay-secret.00112233aabbccdd"
    let shelf = FakeShelf(current: current)
    let own = StoredRecord(value: SENTINEL, meta: SecretMeta(projects: ["a"], grants: [grant("A", id: "g")]))
    shelf.put(current, "A", try encodeRecord(own), otherProgram: false)
    shelf.put(current, "BROKEN", Data("garbage".utf8), otherProgram: false)
    shelf.put(current, "LOCKED", try encodeRecord(own))
    shelf.put("patchbay-secret.ffeeddccbbaa9988", "OLD", try encodeRecord(own))
    shelf.put(LEGACY_SERVICE, "LEGACY", try encodeRecord(own))
    let store = RecordStore(vault: GenerationVault(shelf: shelf, current: current, retired: MemoryRetired()))
    XCTAssertEqual(try store.readable(), ["A": own])
    XCTAssertEqual(try store.unreadableNames(), ["BROKEN", "LOCKED", "OLD", "LEGACY"])
    let stray = try vault(["S": StoredRecord(value: "1", meta: SecretMeta(projects: [], grants: [grant("OTHER", id: "x")]))])
    XCTAssertEqual(try RecordStore(vault: stray).readable()["S"]?.meta.grants.map(\.name), ["OTHER"])
    let memory = MemoryStore(values: ["A": "1", "B": "2"], state: State(scopes: ["A": ["a"]], grants: [grant("A", id: "g")]))
    memory.unreadable = ["B"]
    XCTAssertEqual(try memory.readable(), ["A": StoredRecord(value: "1", meta: SecretMeta(projects: ["a"], grants: [grant("A", id: "g")]))])
  }

  func testANameThatBecomesReadableDuringPresenceIsNotReplaced() async throws {
    let v = FakeVault()
    v.items["NAME"] = Data("garbage".utf8)
    let rig = Rig(values: [:], state: State())
    let readable = try encodeRecord(StoredRecord(value: "real", meta: SecretMeta(projects: [])))
    rig.presence.during = { v.items["NAME"] = readable }
    let added = await issuer(v, rig).add("NAME", value: SENTINEL, projects: [])
    XCTAssertFalse(added)
    XCTAssertEqual(v.items["NAME"], readable)
    XCTAssertEqual(v.writes, [])
  }
}

