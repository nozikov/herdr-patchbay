import XCTest
@testable import SecretsCore

private let SECRET = "s3cr3t-SENTINEL-variables"
private let JIRA = "https://jira.example"
private let VALUE_SENTINEL = "v4lue-SENTINEL-variables"
private let SERVICE = "patchbay-var.test"
private let PAGE = Requester(parent: HERDR_PROGRAM)

private final class Published {
  private let lock = NSLock()
  private var lists: [[Variable]] = []

  func add(_ list: [Variable]) { lock.withLock { lists.append(list) } }
  var all: [[Variable]] { lock.withLock { lists } }
}

private final class ShiftingStore: SecretStore {
  private let inner: MemoryStore
  private let lock = NSLock()
  private var hidden: Int
  var locked = false

  init(_ inner: MemoryStore, hiddenReads: Int = 0) {
    self.inner = inner
    hidden = hiddenReads
  }

  private func open() throws { if locked { throw VaultLockedError() } }

  func value(_ name: String) throws -> String? { try open(); return try inner.value(name) }
  func put(_ name: String, _ value: String, projects: [String], grants: [Grant]) throws {
    try open()
    try inner.put(name, value, projects: projects, grants: grants)
  }
  func remove(_ name: String) throws { try open(); try inner.remove(name) }
  func discard(_ name: String) throws { try open(); try inner.discard(name) }
  func names() throws -> [String] { try open(); return try inner.names() }
  func state() throws -> State { try open(); return try inner.state() }
  func save(_ state: State) throws -> Set<String> { try open(); return try inner.save(state) }
  func unreadableNames() throws -> Set<String> { try open(); return try inner.unreadableNames() }
  func readable() throws -> [String: StoredRecord] {
    try open()
    let hide: Bool = lock.withLock {
      defer { hidden = max(hidden - 1, 0) }
      return hidden > 0
    }
    return hide ? [:] : try inner.readable()
  }
}

private final class VarRig {
  let store: MemoryStore
  let presence = ScriptedPresence()
  let clock = ManualClock()
  let journal = JournalRecorder()
  let vault = MemoryListVault()
  let published = Published()
  let issuer: Issuer

  init(values: [String: String] = ["S": SECRET], unreadable: Set<String> = [], wrap: ((MemoryStore) -> SecretStore)? = nil) {
    store = MemoryStore(values: values, state: State(scopes: values.mapValues { _ in [] }))
    store.unreadable = unreadable
    let journal = journal
    let published = published
    issuer = Issuer(
      store: wrap?(store) ?? store, presence: presence, board: RecordingBoard(), clock: clock, files: FakeFiles(),
      journal: { journal.write($0) }, config: { Data() }, home: "/home", machine: "mac",
      variables: VariableBook(vault: vault, service: SERVICE, log: { _ in }), publish: { published.add($0) })
  }

  var at: Int64 { Int64(milliseconds(clock.now())) }

  func onDisk(_ secrets: [String: String] = ["S": SECRET]) -> ListState {
    verifyList(ListSlot.allCases.map { (try? vault.readList($0)) ?? .unreadable }, key: variableKey(secrets), service: SERVICE)
  }

  func add(_ name: String, _ value: String, lang: String? = nil, requester: Requester = PAGE) async -> Managed {
    await issuer.tryAddVariable(name, value: value, lang: lang, requester: requester)
  }

  func plantForeignList() throws {
    let other = try XCTUnwrap(variableKey(["X": "y"]))
    let b = [Variable(name: "B", value: "b", at: 1)]
    vault.overwrite(try encodeList(b, seq: 1, macs: [listDigest(key: other, service: SERVICE, seq: 1, variables: b)]))
  }

  var results: [String] { journal.lines.map(\.result) }
}

final class IssuerVariablesTests: XCTestCase {
  func testAddAsksOnceWithTheShownValueStoresJournalsAddedAndPublishes() async {
    let rig = VarRig()
    let result = await rig.add("A", JIRA)
    XCTAssertEqual(result, .done)
    XCTAssertEqual(rig.presence.asked, ["add the variable A with the value \u{201C}https://jira.example\u{201D} (20 characters)"])
    let a = Variable(name: "A", value: JIRA, at: rig.at)
    XCTAssertEqual(
      rig.journal.lines,
      [JournalLine(at: Double(rig.at), name: "A", command: "Patchbay", project: nil, machine: "mac", result: ADDED, reason: nil)])
    XCTAssertEqual(rig.published.all, [[a]])
    XCTAssertEqual(rig.onDisk(), .valid([a]))
    let list = await rig.issuer.variableList()
    XCTAssertEqual(list, .success([a]))
    let value = await rig.issuer.variableValue("A")
    XCTAssertEqual(value, .success(JIRA))
  }

  func testSetJournalsChangedAndRemoveJournalsRemoved() async {
    let rig = VarRig()
    _ = await rig.add("A", "one")
    let set = await rig.issuer.trySetVariable("A", value: "two", lang: "ru", requester: PAGE)
    XCTAssertEqual(set, .done)
    XCTAssertEqual(rig.presence.asked.last, "сменить переменную A на «two» (3 знака)")
    XCTAssertEqual(rig.onDisk(), .valid([Variable(name: "A", value: "two", at: rig.at)]))
    let removed = await rig.issuer.tryRemoveVariable("A", lang: "en", requester: PAGE)
    XCTAssertEqual(removed, .done)
    XCTAssertEqual(rig.presence.asked.last, "remove the variable A")
    XCTAssertEqual(rig.results, [ADDED, CHANGED, REMOVED])
    XCTAssertEqual(rig.journal.lines.map(\.name), ["A", "A", "A"])
    XCTAssertEqual(rig.onDisk(), .valid([]))
    XCTAssertEqual(rig.published.all.last, [])
    XCTAssertEqual(rig.published.all.count, 3)
  }

  func testAChangeFromATerminalIsJournalledWithTheParentsPath() async {
    XCTAssertEqual(changedBy(Requester(parent: HERDR_PROGRAM), home: "/home"), "Patchbay")
    XCTAssertEqual(changedBy(Requester(parent: HERDR_PROGRAM, terminal: "t1"), home: "/home"), HERDR_PROGRAM)
    XCTAssertEqual(changedBy(Requester(parent: "/home/bin/zsh", terminal: "t1"), home: "/home"), "~/bin/zsh")
    XCTAssertEqual(changedBy(Requester(), home: "/home"), "unknown")
    let rig = VarRig()
    _ = await rig.add("A", "one", requester: Requester(parent: "/home/bin/zsh", terminal: "t1"))
    XCTAssertEqual(rig.journal.lines.map(\.command), ["~/bin/zsh"])
  }

  func testAddRefusesASecretsNameReadableOrUnreadableAsExistsWithoutTouchID() async {
    let rig = VarRig(values: ["S": SECRET, "U": "u"], unreadable: ["U"])
    let readable = await rig.add("S", "v")
    let unreadable = await rig.add("U", "v")
    XCTAssertEqual(readable, .refused(.exists))
    XCTAssertEqual(unreadable, .refused(.exists))
    XCTAssertEqual(rig.presence.asked, [])
    XCTAssertEqual(rig.vault.writes, [])
  }

  func testAddRefusesAListedVariablesNameAsExists() async {
    let rig = VarRig()
    _ = await rig.add("A", "one")
    let again = await rig.add("A", "two")
    XCTAssertEqual(again, .refused(.exists))
    XCTAssertEqual(rig.presence.asked.count, 1)
  }

  func testAddWithoutAReadableSecretIsNoSecret() async {
    let empty = VarRig(values: [:])
    let none = await empty.add("A", "v")
    XCTAssertEqual(none, .refused(.noSecret))
    let locked = VarRig(values: ["U": "u"], unreadable: ["U"])
    let onlyUnreadable = await locked.add("A", "v")
    XCTAssertEqual(onlyUnreadable, .refused(.noSecret))
    XCTAssertEqual(empty.presence.asked + locked.presence.asked, [])
    let racing = VarRig()
    let store = racing.store
    racing.presence.during = { try? store.remove("S") }
    let raced = await racing.add("A", "v")
    XCTAssertEqual(raced, .refused(.noSecret))
    XCTAssertEqual(racing.presence.asked.count, 1)
    XCTAssertEqual(racing.vault.writes, [])
    XCTAssertEqual(racing.results, [])
  }

  func testAddOverAnInvalidListWritesAFreshList() async throws {
    let rig = VarRig()
    try rig.plantForeignList()
    let off = await rig.issuer.variableList()
    XCTAssertEqual(off, .failure(.off))
    let result = await rig.add("A", "v")
    XCTAssertEqual(result, .done)
    let a = Variable(name: "A", value: "v", at: rig.at)
    XCTAssertEqual(rig.onDisk(), .valid([a]))
    XCTAssertEqual(rig.published.all, [[a]])
    let list = await rig.issuer.variableList()
    XCTAssertEqual(list, .success([a]))
  }

  func testAddOverAnInvalidListSaysThePreviousListIsDroppedInBothLanguages() async throws {
    let english = VarRig()
    try english.plantForeignList()
    let added = await english.add("A", "v")
    XCTAssertEqual(added, .done)
    let again = await english.add("B", "w")
    XCTAssertEqual(again, .done)
    XCTAssertEqual(
      english.presence.asked,
      [
        "add the variable A with the value \u{201C}v\u{201D} (1 character). The previous list of variables will be dropped",
        "add the variable B with the value \u{201C}w\u{201D} (1 character)",
      ])
    let russian = VarRig()
    try russian.plantForeignList()
    let ru = await russian.add("A", "v", lang: "ru")
    XCTAssertEqual(ru, .done)
    XCTAssertEqual(
      russian.presence.asked, ["добавить переменную A со значением \u{AB}v\u{BB} (1 знак). Прежний список переменных будет удалён"])
  }

  func testSetAndRemoveOverAnInvalidListAreOff() async throws {
    let rig = VarRig()
    try rig.plantForeignList()
    let set = await rig.issuer.trySetVariable("B", value: "c", lang: nil, requester: PAGE)
    let removed = await rig.issuer.tryRemoveVariable("B", lang: nil, requester: PAGE)
    let value = await rig.issuer.variableValue("B")
    XCTAssertEqual(set, .refused(.off))
    XCTAssertEqual(removed, .refused(.off))
    XCTAssertEqual(value, .failure(.off))
    XCTAssertEqual(rig.presence.asked, [])
    XCTAssertEqual(rig.vault.writes, [])
  }

  func testAnUnreadablePlantedListMakesAddStore() async {
    let rig = VarRig()
    rig.vault.plantUnreadable(slot: .a)
    let result = await rig.add("A", "v")
    XCTAssertEqual(result, .refused(.store))
    XCTAssertEqual(rig.results, [])
    XCTAssertEqual(rig.published.all, [])
    XCTAssertEqual(try rig.vault.readList(.a), .unreadable)
  }

  func testAddRefusesForbiddenNamesAndBadValuesAsInvalidWithoutTouchID() async {
    let rig = VarRig()
    for name in ["PATH", "HOME", "DYLD_X", "NODE_OPTIONS", "PATCHBAY_VARIABLES", "lower", ""] {
      let result = await rig.add(name, "v")
      XCTAssertEqual(result, .refused(.invalid), name)
    }
    for value in ["", "a\nb", "a\tb", "a\rb", "a\u{0}b", "a\u{200B}b", "a\u{202E}b", String(repeating: "x", count: WIRE_LINE_LIMIT + 1)] {
      let added = await rig.add("A", value)
      XCTAssertEqual(added, .refused(.invalid))
    }
    XCTAssertEqual(rig.presence.asked, [])
    _ = await rig.add("A", "ok")
    let set = await rig.issuer.trySetVariable("A", value: "a\nb", lang: nil, requester: PAGE)
    XCTAssertEqual(set, .refused(.invalid))
    for name in ["PATH", "PATCHBAY_VARIABLES", "lower"] {
      let removed = await rig.issuer.tryRemoveVariable(name, lang: nil, requester: PAGE)
      XCTAssertEqual(removed, .refused(.invalid), name)
    }
    XCTAssertEqual(rig.presence.asked.count, 1)
  }

  func testASecretAddedDuringTouchIDRefusesTheVariableAsExists() async {
    let rig = VarRig()
    let store = rig.store
    rig.presence.during = { try? store.put("A", "secret", projects: [], grants: []) }
    let result = await rig.add("A", "v")
    XCTAssertEqual(result, .refused(.exists))
    XCTAssertEqual(rig.vault.writes, [])
    XCTAssertEqual(rig.results, [])
  }

  func testSetShowsTheChangedSegmentAndNeedsAListedVariable() async {
    let rig = VarRig()
    let old = "jdbc:x:" + String(repeating: "a", count: 200) + "OLD" + String(repeating: "b", count: 200)
    let new = "jdbc:x:" + String(repeating: "a", count: 200) + "NEW" + String(repeating: "b", count: 200)
    _ = await rig.add("DB", old)
    let unknown = await rig.issuer.trySetVariable("X", value: "x", lang: nil, requester: PAGE)
    XCTAssertEqual(unknown, .refused(.unknown))
    let gone = await rig.issuer.tryRemoveVariable("X", lang: nil, requester: PAGE)
    XCTAssertEqual(gone, .refused(.unknown))
    XCTAssertEqual(rig.presence.asked.count, 1)
    let set = await rig.issuer.trySetVariable("DB", value: new, lang: "en", requester: PAGE)
    XCTAssertEqual(set, .done)
    XCTAssertEqual(
      rig.presence.asked.last,
      "change the variable DB to \u{201C}\u{2026}aaaaaaaaaaaaaaaaaaaaNEWbbbbbbbbbbbbbbbbbbbb\u{2026}\u{201D} (410 characters)")
  }

  func testACancelledTouchIDChangesNothingJournalsNothingPublishesNothing() async {
    let rig = VarRig()
    _ = await rig.add("A", "one")
    let writes = rig.vault.writes
    rig.presence.answer = false
    let added = await rig.add("B", "v")
    let set = await rig.issuer.trySetVariable("A", value: "two", lang: nil, requester: PAGE)
    let removed = await rig.issuer.tryRemoveVariable("A", lang: nil, requester: PAGE)
    XCTAssertEqual([added, set, removed], [.refused(.cancelled), .refused(.cancelled), .refused(.cancelled)])
    XCTAssertEqual(rig.vault.writes, writes)
    XCTAssertEqual(rig.results, [ADDED])
    XCTAssertEqual(rig.published.all.count, 1)
    XCTAssertEqual(rig.onDisk(), .valid([Variable(name: "A", value: "one", at: rig.at)]))
  }

  func testNoJournalLineHoldsAValue() async throws {
    let rig = VarRig()
    _ = await rig.add("A", VALUE_SENTINEL)
    _ = await rig.issuer.trySetVariable("A", value: VALUE_SENTINEL + "2", lang: nil, requester: PAGE)
    _ = await rig.issuer.tryRemoveVariable("A", lang: nil, requester: PAGE)
    let encoder = JSONEncoder()
    let text = try rig.journal.lines.map { String(decoding: try encoder.encode($0), as: UTF8.self) }.joined()
    XCTAssertEqual(rig.journal.lines.count, 3)
    XCTAssertFalse(text.contains("SENTINEL"))
    XCTAssertFalse(text.contains(SECRET))
  }

  func testPublishIsSkippedWhileTheListIsInvalid() async throws {
    let rig = VarRig()
    try rig.plantForeignList()
    let state = await rig.issuer.loadVariables()
    XCTAssertEqual(state, .invalid)
    await rig.issuer.publishVariables()
    let fresh = VarRig(values: [:])
    let empty = await fresh.issuer.loadVariables()
    XCTAssertEqual(empty, .valid([]))
    await fresh.issuer.publishVariables()
    XCTAssertEqual(rig.published.all + fresh.published.all, [])
  }

  func testAValidItemIsPublishedAtStart() async throws {
    let rig = VarRig()
    let a = Variable(name: "A", value: "v", at: 3)
    try VariableBook(vault: rig.vault, service: SERVICE, log: { _ in }).write([a], secrets: ["S": SECRET])
    let state = await rig.issuer.loadVariables()
    XCTAssertEqual(state, .valid([a]))
    await rig.issuer.publishVariables()
    XCTAssertEqual(rig.published.all, [[a]])
  }

  func testAnInvalidListHealsWhenItsSecretComesBack() async throws {
    let rig = VarRig(wrap: { ShiftingStore($0, hiddenReads: 1) })
    let a = Variable(name: "A", value: "v", at: 3)
    try VariableBook(vault: rig.vault, service: SERVICE, log: { _ in }).write([a], secrets: ["S": SECRET])
    let first = await rig.issuer.variableList()
    XCTAssertEqual(first, .failure(.off))
    let second = await rig.issuer.variableList()
    XCTAssertEqual(second, .success([a]))
  }

  func testALockedKeychainAnswersStoreNotOff() async throws {
    var shifting: ShiftingStore?
    let rig = VarRig(wrap: { inner in
      let store = ShiftingStore(inner)
      shifting = store
      return store
    })
    let a = Variable(name: "A", value: "v", at: 3)
    try VariableBook(vault: rig.vault, service: SERVICE, log: { _ in }).write([a], secrets: ["S": SECRET])
    shifting?.locked = true
    let loaded = await rig.issuer.loadVariables()
    XCTAssertNil(loaded)
    let list = await rig.issuer.variableList()
    XCTAssertEqual(list, .failure(.store))
    let value = await rig.issuer.variableValue("A")
    XCTAssertEqual(value, .failure(.store))
    let vars = await variableReply(.vars, PAGE, issuer: rig.issuer)
    XCTAssertEqual(vars, .refused(name: nil, .store))
    let added = await rig.add("B", "v")
    XCTAssertEqual(added, .refused(.store))
    await rig.issuer.publishVariables()
    XCTAssertEqual(rig.published.all, [])
    XCTAssertEqual(rig.presence.asked, [])
  }

  func testVariableReplyAnswersVarsVarOffAndRefusals() async throws {
    let rig = VarRig()
    let added = await variableReply(.varAdd(name: "A", value: "v", lang: "en"), PAGE, issuer: rig.issuer)
    XCTAssertEqual(added, .ok(true))
    let a = Variable(name: "A", value: "v", at: rig.at)
    let vars = await variableReply(.vars, PAGE, issuer: rig.issuer)
    XCTAssertEqual(vars, .variables([a], off: false))
    let value = await variableReply(.variable(name: "A"), PAGE, issuer: rig.issuer)
    XCTAssertEqual(value, .value("v"))
    let unknown = await variableReply(.variable(name: "B"), PAGE, issuer: rig.issuer)
    XCTAssertEqual(unknown, .refused(name: "B", .unknown))
    let exists = await variableReply(.varAdd(name: "S", value: "v", lang: nil), PAGE, issuer: rig.issuer)
    XCTAssertEqual(exists, .refused(name: "S", .exists))
    let set = await variableReply(.varSet(name: "A", value: "w", lang: nil), PAGE, issuer: rig.issuer)
    XCTAssertEqual(set, .ok(true))
    let removed = await variableReply(.varRemove(name: "A", lang: nil), PAGE, issuer: rig.issuer)
    XCTAssertEqual(removed, .ok(true))
    let other = await variableReply(.list, PAGE, issuer: rig.issuer)
    XCTAssertNil(other)
    let broken = VarRig()
    try broken.plantForeignList()
    let off = await variableReply(.vars, PAGE, issuer: broken.issuer)
    XCTAssertEqual(off, .variables([], off: true))
    let offValue = await variableReply(.variable(name: "B"), PAGE, issuer: broken.issuer)
    XCTAssertEqual(offValue, .refused(name: "B", .off))
  }

  func testASecretOverwrittenFromOutsideBeforeOrDuringAChangeIsOff() async {
    for during in [false, true] {
      let rig = VarRig()
      _ = await rig.add("A", "one")
      let writes = rig.vault.writes
      let store = rig.store
      let overwrite: () -> Void = { _ = try? store.put("S", "another", projects: [], grants: []) }
      if during { rig.presence.during = overwrite } else { overwrite() }
      let added = await rig.add("B", "two")
      XCTAssertEqual(added, .refused(.off), "\(during)")
      XCTAssertEqual(rig.vault.writes, writes)
      XCTAssertEqual(rig.results, [ADDED])
      XCTAssertEqual(rig.published.all.count, 1)
      let list = await rig.issuer.variableList()
      XCTAssertEqual(list, .failure(.off))
    }
    let rig = VarRig()
    _ = await rig.add("A", "one")
    let store = rig.store
    rig.presence.during = { try? store.put("S", "another", projects: [], grants: []) }
    let set = await rig.issuer.trySetVariable("A", value: "two", lang: nil, requester: PAGE)
    XCTAssertEqual(set, .refused(.off))
    XCTAssertEqual(rig.published.all.count, 1)
  }

  func testASetWhoseVariableChangedDuringTouchIDIsStore() async {
    let rig = VarRig()
    _ = await rig.add("A", "one")
    let other = Variable(name: "A", value: "other", at: 1)
    let later = VariableBook(vault: rig.vault, service: SERVICE, log: { _ in })
    rig.presence.during = { try? later.write([other], secrets: ["S": SECRET]) }
    let set = await rig.issuer.trySetVariable("A", value: "two", lang: nil, requester: PAGE)
    XCTAssertEqual(set, .refused(.store))
    XCTAssertEqual(rig.results, [ADDED])
    XCTAssertEqual(rig.published.all.count, 1)
    XCTAssertEqual(rig.onDisk(), .valid([other]))
  }

  func testTheOffAdviceSaysWhatToDo() {
    XCTAssertEqual(
      variablesOffAdvice(lang: "en"),
      "variables are switched off: the store was changed from outside; check the secrets and enter them again, then add the variables again")
    XCTAssertEqual(
      variablesOffAdvice(lang: "ru"),
      "переменные выключены: хранилище изменили снаружи; проверьте секреты и введите их заново, затем добавьте переменные снова")
    XCTAssertEqual(variablesOffAdvice(lang: nil), variablesOffAdvice(lang: "en"))
  }

  func testAReadableSecretBesideAnEmptyCopyWithNoItemIsOff() async {
    let rig = VarRig(values: [:])
    let empty = await rig.issuer.loadVariables()
    XCTAssertEqual(empty, .valid([]))
    try? rig.store.put("S", SECRET, projects: [], grants: [])
    let added = await rig.add("A", "one")
    XCTAssertEqual(added, .refused(.off))
    XCTAssertEqual(rig.vault.writes, [])
    XCTAssertEqual(rig.results, [])
    XCTAssertEqual(rig.published.all, [])
  }

  func testTheFirstSecretAddedThroughTheIssuerLetsTheFirstVariableIn() async {
    let rig = VarRig(values: [:])
    _ = await rig.issuer.loadVariables()
    let secret = await rig.issuer.tryAdd("S", value: SECRET, projects: [])
    XCTAssertEqual(secret, .done)
    XCTAssertEqual(rig.onDisk(), .valid([]))
    let added = await rig.add("A", "one")
    XCTAssertEqual(added, .done)
    XCTAssertEqual(rig.onDisk(), .valid([Variable(name: "A", value: "one", at: rig.at)]))
  }
}
