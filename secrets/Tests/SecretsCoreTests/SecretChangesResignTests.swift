import XCTest
@testable import SecretsCore

private let SERVICE = "patchbay-var.test"
private let S1 = "s1-SENTINEL-resign"
private let S2 = "s2-SENTINEL-resign"
private let TOOL = "/usr/bin/tool"
private let A = Variable(name: "A", value: "https://jira.example", at: 5)
private let B = Variable(name: "B", value: "b", at: 6)

private struct SecretWriteFailure: Error {}

private final class Events {
  private let lock = NSLock()
  private var seen: [String] = []

  func add(_ event: String) { lock.withLock { seen.append(event) } }
  func clear() { lock.withLock { seen = [] } }
  var all: [String] { lock.withLock { seen } }
}

private final class SecretVault: RecordVault {
  private let lock = NSLock()
  private let events: Events
  private var items: [String: Data] = [:]
  private var hidden: Set<String> = []
  private var failing = false

  init(_ events: Events) { self.events = events }

  var unreadable: Set<String> {
    get { lock.withLock { hidden } }
    set { lock.withLock { hidden = newValue } }
  }

  var failsWrites: Bool {
    get { lock.withLock { failing } }
    set { lock.withLock { failing = newValue } }
  }

  func accounts() throws -> [String] { lock.withLock { Array(Set(items.keys).union(hidden)).sorted() } }

  func read(_ account: String) throws -> VaultRead {
    lock.withLock { hidden.contains(account) ? .unreadable : items[account].map(VaultRead.data) ?? .missing }
  }

  func replace(_ account: String, _ data: Data) throws {
    try lock.withLock {
      if failing { throw SecretWriteFailure() }
      hidden.remove(account)
      items[account] = data
    }
    events.add("secret " + account)
  }

  func delete(_ account: String) throws {
    try lock.withLock {
      if failing { throw SecretWriteFailure() }
      hidden.remove(account)
      items[account] = nil
    }
    events.add("delete " + account)
  }

  func discard(_ account: String) throws { try delete(account) }
}

private func macCount(_ data: Data) -> Int {
  ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any]).flatMap { $0["macs"] as? [Any] }?.count ?? 0
}

private final class SeenListVault: ListVault {
  let inner = MemoryListVault()
  private let events: Events
  private let lock = NSLock()
  private var attempts = 0
  private var failing: Int?
  private var locking = false

  init(_ events: Events) { self.events = events }

  var failAt: Int? {
    get { lock.withLock { failing } }
    set { lock.withLock { failing = newValue } }
  }

  var locked: Bool {
    get { lock.withLock { locking } }
    set { lock.withLock { locking = newValue } }
  }

  func restart() { lock.withLock { attempts = 0 } }

  func readList(_ slot: ListSlot) throws -> VaultRead {
    if locked { throw VaultLockedError() }
    return try inner.readList(slot)
  }

  func writeList(_ slot: ListSlot, _ data: Data) throws {
    let refused: Bool = lock.withLock {
      attempts += 1
      return attempts == failing
    }
    if refused { throw MemoryListRefusal() }
    try inner.writeList(slot, data)
    events.add("list \(macCount(data))")
  }

  func deleteList(_ slot: ListSlot) throws { try inner.deleteList(slot) }

  var slots: [VaultRead] { ListSlot.allCases.map { (try? inner.readList($0)) ?? .unreadable } }
}

private final class Lists {
  private let lock = NSLock()
  private var seen: [[Variable]] = []

  func add(_ list: [Variable]) { lock.withLock { seen.append(list) } }
  var all: [[Variable]] { lock.withLock { seen } }
}

private final class ResignRig {
  let events = Events()
  let secrets: SecretVault
  let list: SeenListVault
  let presence = ScriptedPresence()
  let board = RecordingBoard()
  let clock = ManualClock()
  let files = FakeFiles()
  let published = Lists()
  private(set) var issuer: Issuer!

  init(_ values: [String: String] = ["S1": S1], unreadable: Set<String> = [], variables: [Variable]? = [A], grants: [Grant] = [])
    throws
  {
    secrets = SecretVault(events)
    list = SeenListVault(events)
    for (name, value) in values {
      let meta = SecretMeta(projects: [], grants: grants.filter { $0.name == name })
      try secrets.replace(name, try encodeRecord(StoredRecord(value: value, meta: meta)))
    }
    secrets.unreadable = unreadable
    if let variables { try book().write(variables, secrets: values) }
    files.executables.insert(TOOL)
    files.hashes[TOOL] = "hash:" + TOOL
    events.clear()
    list.restart()
    issuer = fresh()
  }

  func book() -> VariableBook { VariableBook(vault: list, service: SERVICE, log: { _ in }) }

  func fresh() -> Issuer {
    let published = published
    return Issuer(
      store: RecordStore(vault: secrets), presence: presence, board: board, clock: clock, files: files, journal: { _ in },
      config: { Data() }, home: "/home", machine: "mac", variables: book(), publish: { published.add($0) })
  }

  func onDisk(_ values: [String: String]) -> ListState {
    verifyList(list.slots, key: variableKey(values), service: SERVICE)
  }

  func listedByAFreshIssuer() async -> Result<[Variable], Reason> {
    await fresh().variableList()
  }

  func plantForeignList() throws {
    let other = try XCTUnwrap(variableKey(["X": "y"]))
    list.inner.overwrite(try encodeList([B], seq: 1, macs: [listDigest(key: other, service: SERVICE, seq: 1, variables: [B])]))
  }

  func names() throws -> [String] { try RecordStore(vault: secrets).names() }

  func issued(_ choice: Choice = .once) async -> IssueResult {
    let issuer = issuer!
    let task = Task {
      _ = await issuer.pendingAsks()
      return await issuer.issue(IssueRequest(names: ["S1"], argv: ["tool", "run"], cwd: "/proj", path: "/usr/bin", lang: nil))
    }
    let ask = await board.nextPost()
    _ = await issuer.answer(ask: ask.id, choice)
    return await task.value
  }
}

private enum SecretChange: CaseIterable {
  case add, set, remove
}

private func changed(_ rig: ResignRig, _ change: SecretChange) async -> Managed {
  switch change {
  case .add: return await rig.issuer.tryAdd("S2", value: S2, projects: [])
  case .set: return await rig.issuer.trySet("S1", value: "changed", lang: nil)
  case .remove: return await rig.issuer.tryRemove("S2")
  }
}

private func startingSecrets(_ change: SecretChange) -> [String: String] {
  change == .remove ? ["S1": S1, "S2": S2] : ["S1": S1]
}

private func comingSecrets(_ change: SecretChange) -> [String: String] {
  switch change {
  case .add: return ["S1": S1, "S2": S2]
  case .set: return ["S1": "changed"]
  case .remove: return ["S1": S1]
  }
}

final class SecretChangesResignTests: XCTestCase {
  func testTheFirstSecretWritesASignedEmptyList() async throws {
    let rig = try ResignRig([:], variables: nil)
    let added = await rig.issuer.tryAdd("S1", value: S1, projects: [])
    XCTAssertEqual(added, .done)
    XCTAssertEqual(rig.events.all, ["secret S1", "list 1"])
    XCTAssertEqual(rig.onDisk(["S1": S1]), .valid([]))
    XCTAssertEqual(rig.published.all, [[]])
  }

  func testAddingASecretReSignsTheList() async throws {
    let rig = try ResignRig()
    let added = await rig.issuer.tryAdd("S2", value: S2, projects: [])
    XCTAssertEqual(added, .done)
    XCTAssertEqual(rig.events.all, ["list 2", "secret S2", "list 1"])
    XCTAssertEqual(rig.onDisk(["S1": S1, "S2": S2]), .valid([A]))
    XCTAssertEqual(rig.onDisk(["S1": S1]), .invalid)
    XCTAssertEqual(rig.published.all, [[A]])
  }

  func testSettingASecretReSignsTheList() async throws {
    let rig = try ResignRig()
    let set = await rig.issuer.trySet("S1", value: "changed", lang: nil)
    XCTAssertEqual(set, .done)
    XCTAssertEqual(rig.events.all, ["list 2", "secret S1", "list 1"])
    XCTAssertEqual(rig.onDisk(["S1": "changed"]), .valid([A]))
    XCTAssertEqual(rig.onDisk(["S1": S1]), .invalid)
  }

  func testRemovingASecretReSignsTheList() async throws {
    let rig = try ResignRig(["S1": S1, "S2": S2])
    let removed = await rig.issuer.tryRemove("S2")
    XCTAssertEqual(removed, .done)
    XCTAssertEqual(rig.events.all, ["list 2", "delete S2", "list 1"])
    XCTAssertEqual(rig.onDisk(["S1": S1]), .valid([A]))
    XCTAssertEqual(rig.onDisk(["S1": S1, "S2": S2]), .invalid)
  }

  func testReEnteringAnUnreadableSecretReSignsTheList() async throws {
    let rig = try ResignRig(unreadable: ["U"])
    let added = await rig.issuer.tryAdd("U", value: "u", projects: [])
    XCTAssertEqual(added, .done)
    XCTAssertEqual(rig.events.all, ["list 2", "secret U", "list 1"])
    XCTAssertEqual(rig.onDisk(["S1": S1, "U": "u"]), .valid([A]))
    let listed = await rig.listedByAFreshIssuer()
    XCTAssertEqual(listed, .success([A]))
  }

  func testReEnteringTheOnlySecretWithItsValueBringsBackAListLeftWithoutAKey() async throws {
    let rig = try ResignRig()
    rig.secrets.unreadable = ["S1"]
    let off = await rig.issuer.variableList()
    XCTAssertEqual(off, .failure(.off))
    let planted = rig.list.slots
    let added = await rig.issuer.tryAdd("S1", value: S1, projects: [])
    XCTAssertEqual(added, .done)
    XCTAssertEqual(rig.events.all, ["secret S1"])
    XCTAssertEqual(rig.list.slots, planted)
    let listed = await rig.listedByAFreshIssuer()
    XCTAssertEqual(listed, .success([A]))
  }

  func testRemovingAnUnreadableSecretKeepsTheListValid() async throws {
    let rig = try ResignRig(unreadable: ["U"])
    let removed = await rig.issuer.tryRemove("U")
    XCTAssertEqual(removed, .done)
    XCTAssertFalse(rig.events.all.contains("list 2"))
    XCTAssertEqual(try rig.names(), ["S1"])
    XCTAssertEqual(rig.onDisk(["S1": S1]), .valid([A]))
    let listed = await rig.listedByAFreshIssuer()
    XCTAssertEqual(listed, .success([A]))
  }

  func testAGrantOrProjectChangeKeepsTheListValid() async throws {
    let held = Grant(id: "g1", name: "S1", file: "/bin/held", sha256: "hash:held", project: nil, argvSha256: "a")
    let rig = try ResignRig(grants: [held])
    let writes = rig.list.inner.writes
    let projects = await rig.issuer.tryProjects("S1", ["alpha"])
    XCTAssertEqual(projects, .done)
    let projectsBack = await rig.issuer.tryProjects("S1", [])
    XCTAssertEqual(projectsBack, .done)
    let revoked = await rig.issuer.tryRevoke(grant: "g1")
    XCTAssertEqual(revoked, .done)
    let always = await rig.issued(.always)
    XCTAssertEqual(always, .values(exe: TOOL, ["S1": S1], variables: ["A": A.value]))
    let again = await rig.issuer.issue(IssueRequest(names: ["S1"], argv: ["tool", "run"], cwd: "/proj", path: "/usr/bin", lang: nil))
    XCTAssertEqual(again, .values(exe: TOOL, ["S1": S1], variables: ["A": A.value]))
    XCTAssertEqual(rig.list.inner.writes, writes)
    XCTAssertFalse(rig.events.all.contains { $0.hasPrefix("list") })
    XCTAssertEqual(rig.onDisk(["S1": S1]), .valid([A]))
    let listed = await rig.listedByAFreshIssuer()
    XCTAssertEqual(listed, .success([A]))
  }

  func testRemovingTheLastReadableSecretWithVariablesIsLastSecret() async throws {
    let rig = try ResignRig(unreadable: ["U"])
    let removed = await rig.issuer.tryRemove("S1")
    XCTAssertEqual(removed, .refused(.lastSecret))
    XCTAssertEqual(rig.presence.asked, [])
    XCTAssertEqual(rig.events.all, [])
    XCTAssertEqual(try rig.names(), ["S1", "U"])
    XCTAssertEqual(rig.onDisk(["S1": S1]), .valid([A]))
  }

  func testAVariableAddedDuringTheLastSecretsTouchIDRefusesTheRemove() async throws {
    let rig = try ResignRig(variables: [])
    let other = rig.book()
    rig.presence.during = { try? other.write([A], secrets: ["S1": S1]) }
    let removed = await rig.issuer.tryRemove("S1")
    XCTAssertEqual(removed, .refused(.lastSecret))
    XCTAssertEqual(rig.presence.asked.count, 1)
    XCTAssertEqual(try rig.names(), ["S1"])
    XCTAssertEqual(rig.onDisk(["S1": S1]), .valid([A]))
  }

  func testRemovingTheLastSecretWithAnEmptyListDeletesTheItem() async throws {
    let rig = try ResignRig()
    let page = Requester(parent: HERDR_PROGRAM)
    let dropped = await rig.issuer.tryRemoveVariable("A", lang: nil, requester: page)
    XCTAssertEqual(dropped, .done)
    XCTAssertEqual(rig.onDisk(["S1": S1]), .valid([]))
    let removed = await rig.issuer.tryRemove("S1")
    XCTAssertEqual(removed, .done)
    XCTAssertEqual(rig.list.slots, [.missing, .missing])
    XCTAssertEqual(try rig.names(), [])
    let listed = await rig.listedByAFreshIssuer()
    XCTAssertEqual(listed, .success([]))
  }

  func testRemovingTheLastSecretWithAnInvalidListLeavesTheItem() async throws {
    let rig = try ResignRig()
    try rig.plantForeignList()
    let planted = rig.list.slots
    let removed = await rig.issuer.tryRemove("S1")
    XCTAssertEqual(removed, .done)
    XCTAssertEqual(try rig.names(), [])
    XCTAssertEqual(rig.list.slots, planted)
    XCTAssertEqual(rig.onDisk([:]), .invalid)
  }

  func testASecretChangeWithAnInvalidListLeavesTheItemAndTheWarning() async throws {
    let rig = try ResignRig()
    try rig.plantForeignList()
    let planted = rig.list.slots
    let added = await rig.issuer.tryAdd("S2", value: S2, projects: [])
    XCTAssertEqual(added, .done)
    XCTAssertEqual(rig.list.slots, planted)
    let off = await rig.issuer.variableList()
    XCTAssertEqual(off, .failure(.off))
    XCTAssertEqual(rig.published.all, [])
  }

  func testASecretOverwrittenFromOutsideIsNotBlessedByASecretChange() async throws {
    let rig = try ResignRig()
    _ = await rig.issuer.variableList()
    try rig.secrets.replace("S1", try encodeRecord(StoredRecord(value: "outside", meta: SecretMeta(projects: []))))
    rig.events.clear()
    let added = await rig.issuer.tryAdd("S2", value: S2, projects: [])
    XCTAssertEqual(added, .done)
    XCTAssertEqual(rig.events.all, ["secret S2"])
    XCTAssertEqual(rig.onDisk(["S1": "outside", "S2": S2]), .invalid)
    let off = await rig.issuer.variableList()
    XCTAssertEqual(off, .failure(.off))
  }

  func testAFailedFirstWriteRefusesTheSecretChangeAsStore() async throws {
    let rig = try ResignRig()
    rig.list.failAt = 1
    let added = await rig.issuer.tryAdd("S2", value: S2, projects: [])
    XCTAssertEqual(added, .refused(.store))
    XCTAssertEqual(try rig.names(), ["S1"])
    XCTAssertEqual(rig.events.all, [])
    XCTAssertEqual(rig.onDisk(["S1": S1]), .valid([A]))
    let listed = await rig.issuer.variableList()
    XCTAssertEqual(listed, .success([A]))
  }

  func testEverySecretChangeSurvivesACrashAtEveryWrite() async throws {
    for change in SecretChange.allCases {
      for crash in ["first", "secret", "last"] {
        let rig = try ResignRig(startingSecrets(change))
        if crash == "first" { rig.list.failAt = 1 }
        if crash == "secret" { rig.secrets.failsWrites = true }
        if crash == "last" { rig.list.failAt = 2 }
        let result = await changed(rig, change)
        XCTAssertEqual(result, crash == "last" ? .done : .refused(.store), "\(change) \(crash)")
        rig.secrets.failsWrites = false
        let listed = await rig.listedByAFreshIssuer()
        XCTAssertEqual(listed, .success([A]), "\(change) \(crash)")
        let expected = crash == "last" ? comingSecrets(change) : startingSecrets(change)
        XCTAssertEqual(rig.onDisk(expected), .valid([A]), "\(change) \(crash)")
      }
    }
  }

  func testIssueGivesTheValidVariables() async throws {
    let rig = try ResignRig(variables: [A, Variable(name: "C", value: "c", at: 7)])
    let given = await rig.issued()
    XCTAssertEqual(given, .values(exe: TOOL, ["S1": S1], variables: ["A": A.value, "C": "c"]))
  }

  func testIssueWithAnInvalidListGivesSecretsAndNoVariables() async throws {
    let rig = try ResignRig()
    try rig.plantForeignList()
    let given = await rig.issued()
    XCTAssertEqual(given, .values(exe: TOOL, ["S1": S1], variables: [:]))
  }

  func testIssueRefusesAsStoreWhenTheListIsLocked() async throws {
    let rig = try ResignRig()
    rig.list.locked = true
    let given = await rig.issued()
    XCTAssertEqual(given, .refused(name: "S1", .store))
  }

  func testASecretAddOfAListedVariablesNameIsExistsWithoutTouchID() async throws {
    let rig = try ResignRig()
    let added = await rig.issuer.tryAdd("A", value: "x", projects: [])
    XCTAssertEqual(added, .refused(.exists))
    XCTAssertEqual(rig.presence.asked, [])
    XCTAssertEqual(try rig.names(), ["S1"])
  }

  func testAVariableAddedDuringASecretsTouchIDRefusesItAsExists() async throws {
    let rig = try ResignRig()
    let other = rig.book()
    rig.presence.during = { try? other.write([A, B], secrets: ["S1": S1]) }
    let added = await rig.issuer.tryAdd("B", value: "x", projects: [])
    XCTAssertEqual(added, .refused(.exists))
    XCTAssertEqual(rig.presence.asked.count, 1)
    XCTAssertEqual(try rig.names(), ["S1"])
    XCTAssertEqual(rig.onDisk(["S1": S1]), .valid([A, B]))
  }

  func testIssueReplyWithoutVarsDecodesAsNone() throws {
    let today = Data("{\"exe\":\"/bin/x\",\"ok\":true,\"values\":{\"K\":\"s\"}}".utf8)
    XCTAssertEqual(try JSONDecoder().decode(WireResponse.self, from: today), .values(exe: "/bin/x", ["K": "s"]))
  }

  func testPatchbayVariablesCannotBeGivenOrStored() async throws {
    XCTAssertTrue(cannotBeGiven(RUN_VARIABLES_NAME))
    XCTAssertFalse(variableNameAllowed(RUN_VARIABLES_NAME))
    let rig = try ResignRig()
    let page = Requester(parent: HERDR_PROGRAM)
    let added = await rig.issuer.tryAddVariable(RUN_VARIABLES_NAME, value: "A", lang: nil, requester: page)
    XCTAssertEqual(added, .refused(.invalid))
    XCTAssertEqual(rig.presence.asked, [])
  }
}
