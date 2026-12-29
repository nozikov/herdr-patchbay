import XCTest
@testable import SecretsCore

private let HOME = "/Users/o"
private let STAGED = "/Users/o/d/secrets/bin/new/Patchbay.app/Contents/MacOS/patchbay-secret"
private let SHOWN_STAGED = "~/d/secrets/bin/new/Patchbay.app/Contents/MacOS/patchbay-secret"
private let SERVICE = "patchbay-var.handover"
private let J = Variable(name: "JIRA_URL", value: "https://jira.example", at: 5)
private let H = Variable(name: "HELD", value: "held", at: 3)
private let A = Variable(name: "A_URL", value: "https://a.example", at: 9)
private let NOBODY = ". Nobody holds \u{201C}always\u{201D}"

private func bytes(_ text: String) -> Data { Data(text.utf8) }

private func secret(_ name: String, _ value: String = "v") -> HandedRecord {
  HandedRecord(name: name, value: value, projects: [], grants: [])
}

private final class Events {
  private let lock = NSLock()
  private var seen: [String] = []

  var probe: (() -> Void)?

  func add(_ event: String) {
    lock.withLock { seen.append(event) }
    probe?()
  }
  func clear() { lock.withLock { seen = [] } }
  var all: [String] { lock.withLock { seen } }
}

private final class EventStore: SecretStore {
  let inner: MemoryStore
  private let events: Events

  init(_ inner: MemoryStore, _ events: Events) {
    self.inner = inner
    self.events = events
  }

  func value(_ name: String) throws -> String? { try inner.value(name) }
  func put(_ name: String, _ value: String, projects: [String], grants: [Grant]) throws {
    try inner.put(name, value, projects: projects, grants: grants)
    events.add("secret " + name)
  }
  func remove(_ name: String) throws { try inner.remove(name) }
  func names() throws -> [String] { try inner.names() }
  func state() throws -> State { try inner.state() }
  @discardableResult func save(_ state: State) throws -> Set<String> { try inner.save(state) }
  func unreadableNames() throws -> Set<String> { try inner.unreadableNames() }
  func readable() throws -> [String: StoredRecord] { try inner.readable() }
  func discard(_ name: String) throws { try inner.discard(name) }
}

private final class EventVault: ListVault {
  let inner = MemoryListVault()
  private let events: Events

  init(_ events: Events) { self.events = events }

  func readList(_ slot: ListSlot) throws -> VaultRead { try inner.readList(slot) }
  func writeList(_ slot: ListSlot, _ data: Data) throws {
    try inner.writeList(slot, data)
    let macs = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["macs"] as? [Any]
    events.add("list \(macs?.count ?? 0)")
  }
  func deleteList(_ slot: ListSlot) throws { try inner.deleteList(slot) }
}

private func book(_ vault: ListVault) -> VariableBook { VariableBook(vault: vault, service: SERVICE, log: { _ in }) }

private func readableValues(_ store: SecretStore) -> [String: String] { ((try? store.readable()) ?? [:]).mapValues(\.value) }

private final class Receiver {
  let events = Events()
  let presence = ScriptedPresence()
  let memory: MemoryStore
  let store: EventStore
  let vault: EventVault
  var reread: (() -> SecretStore?)?

  init(holding held: [String: String] = [:], list: [Variable]? = nil) throws {
    memory = MemoryStore(values: held, state: State(scopes: held.mapValues { _ in [] }))
    store = EventStore(memory, events)
    vault = EventVault(events)
    if let list { try book(vault).write(list, secrets: held) }
    events.clear()
  }

  var steps: AdoptionSteps {
    let store = store
    return AdoptionSteps(
      presence: presence, lang: "en", home: HOME, store: store, reread: reread ?? { store }, variables: book(vault),
      rereadVariables: { [vault] in book(vault) })
  }

  func fresh() throws -> ListState { try book(vault).load(secrets: readableValues(store)) }
}

private final class Giver {
  let presence = ScriptedPresence()
  let journal = JournalRecorder()
  let vault = MemoryListVault()
  let issuer: Issuer

  init(secrets: [String: String], signed list: [Variable]? = nil, signedUnder: [String: String]? = nil) throws {
    let store = MemoryStore(values: secrets, state: State(scopes: secrets.mapValues { _ in [] }))
    if let list { try book(vault).write(list, secrets: signedUnder ?? secrets) }
    let journal = journal
    issuer = Issuer(
      store: store, presence: presence, board: RecordingBoard(), clock: ManualClock(), files: FakeFiles(),
      journal: { journal.write($0) }, config: { Data() }, home: HOME, machine: "mac", variables: book(vault))
  }
}

final class VariableHandoverTests: XCTestCase {
  func testTodaysHandedRecordWithoutKindIsASecret() throws {
    let today = try JSONDecoder().decode(HandedRecord.self, from: bytes(#"{"grants":[],"name":"A","projects":["a"],"value":"v"}"#))
    XCTAssertEqual(today, HandedRecord(name: "A", value: "v", projects: ["a"], grants: []))
    XCTAssertEqual(today.kind, .secret)
    XCTAssertNil(today.at)
  }

  func testASecretEncodesExactlyAsToday() throws {
    let line = try wireLine(HandedRecord(name: "A", value: "v", projects: ["a"], grants: []))
    XCTAssertEqual(String(decoding: line, as: UTF8.self), #"{"grants":[],"name":"A","projects":["a"],"value":"v"}"# + "\n")
  }

  func testAVariableRecordRoundTripsWithKindAndTime() throws {
    let record = HandedRecord(J)
    let line = try wireLine(record)
    XCTAssertEqual(
      String(decoding: line, as: UTF8.self),
      #"{"at":5,"grants":[],"kind":"variable","name":"JIRA_URL","projects":[],"value":"https://jira.example"}"# + "\n")
    XCTAssertEqual(try JSONDecoder().decode(HandedRecord.self, from: line.dropLast()), record)
    XCTAssertEqual(handedVariables([record, secret("S")]), [J])
  }

  func testAnUnknownKindFailsTheDecode() {
    let odd = bytes(#"{"grants":[],"kind":"token","name":"A","projects":[],"value":"v"}"#)
    XCTAssertThrowsError(try JSONDecoder().decode(HandedRecord.self, from: odd))
    XCTAssertThrowsError(try JSONDecoder().decode(WireResponse.self, from: bytes(#"{"ok":true,"records":[{"grants":[],"kind":"token","name":"A","projects":[],"value":"v"}]}"#)))
  }

  func testTodaysHandoverRequestHasNoKinds() throws {
    XCTAssertEqual(try decodeRequest(bytes(#"{"lang":"ru","op":"handover"}"#)), .handover(lang: "ru", kinds: []))
    XCTAssertEqual(String(decoding: try wireLine(WireRequest.handover(lang: "ru")), as: UTF8.self), #"{"lang":"ru","op":"handover"}"# + "\n")
  }

  func testThisBuildsRequestNamesBothKinds() throws {
    let request = WireRequest.handover(lang: "en", kinds: [.secret, .variable])
    let line = try wireLine(request)
    XCTAssertEqual(String(decoding: line, as: UTF8.self), #"{"kinds":["secret","variable"],"lang":"en","op":"handover"}"# + "\n")
    XCTAssertEqual(try decodeRequest(line.dropLast()), request)
  }

  func testTodaysListLineHasNoVariables() throws {
    let line = bytes(#"{"ok":true,"secrets":[]}"#)
    XCTAssertEqual(try JSONDecoder().decode(WireResponse.self, from: line), .secrets([], variables: [], variablesOff: false))
    XCTAssertEqual(legacyListing(line), LegacyListing(readable: [], unreadable: [], skipped: [], variables: [], variablesOff: false))
    XCTAssertEqual(String(decoding: try wireLine(WireResponse.secrets([])), as: UTF8.self), #"{"ok":true,"secrets":[]}"# + "\n")
  }

  func testAListWithVariablesCountsThem() throws {
    let response = WireResponse.secrets([], variables: [ListedVariable(name: "A", at: 1), ListedVariable(name: "B", at: 2)])
    let line = try wireLine(response)
    XCTAssertEqual(
      String(decoding: line, as: UTF8.self), #"{"ok":true,"secrets":[],"variables":[{"at":1,"name":"A"},{"at":2,"name":"B"}]}"# + "\n")
    XCTAssertEqual(legacyListing(line)?.variables.count, 2)
    XCTAssertEqual(legacyListing(line)?.variablesOff, false)
    XCTAssertFalse(String(decoding: line, as: UTF8.self).contains("value"))
  }

  func testAnInvalidListIsListedAsNoVariables() throws {
    let line = try wireLine(WireResponse.secrets([], variablesOff: true))
    XCTAssertEqual(String(decoding: line, as: UTF8.self), #"{"ok":true,"secrets":[],"variables":[],"variablesOff":true}"# + "\n")
    XCTAssertEqual(legacyListing(line)?.variables, [])
    XCTAssertEqual(legacyListing(line)?.variablesOff, true)
    let forged = bytes(#"{"ok":true,"secrets":[],"variables":[{"at":1,"name":"A"}],"variablesOff":true}"#)
    XCTAssertEqual(legacyListing(forged)?.variables, [])
  }

  func testVariablesListingTakesOnlyOneVarsLine() throws {
    let line = try wireLine(WireResponse.variables([J], off: false))
    XCTAssertEqual(variablesListing(line), [J])
    XCTAssertEqual(variablesListing(line.dropLast()), [J])
    XCTAssertEqual(variablesListing(try wireLine(MarkedResponse(.variables([J], off: false), test: true))), [J])
    XCTAssertEqual(variablesListing(bytes(#"{"off":true,"ok":true,"variables":[]}"# + "\n")), [])
    XCTAssertEqual(variablesListing(bytes(#"{"off":true,"ok":true,"test":true,"variables":[]}"# + "\n")), [])
    XCTAssertNil(variablesListing(Data()))
    XCTAssertNil(variablesListing(line + line))
    XCTAssertNil(variablesListing(bytes(#"{"ok":true,"secrets":[]}"# + "\n")))
    XCTAssertNil(variablesListing(bytes(#"{"name":"A","ok":false,"reason":"off"}"# + "\n")))
    XCTAssertNil(variablesListing(bytes("not json\n")))
  }

  func testSameListingComparesVariableNamesAndTimes() {
    func listing(_ variables: [ListedVariable], off: Bool = false) -> LegacyListing {
      LegacyListing(readable: [], unreadable: [], skipped: [], variables: variables, variablesOff: off)
    }
    let a = ListedVariable(name: "A", at: 1)
    let b = ListedVariable(name: "B", at: 2)
    XCTAssertTrue(sameListing(listing([a, b]), listing([b, a])))
    XCTAssertFalse(sameListing(listing([a, b]), listing([a])))
    XCTAssertFalse(sameListing(listing([a]), listing([ListedVariable(name: "A", at: 3)])))
    XCTAssertFalse(sameListing(listing([a]), listing([ListedVariable(name: "C", at: 1)])))
    XCTAssertFalse(sameListing(listing([]), listing([], off: true)))
    XCTAssertEqual(listed([J, H]), [ListedVariable(name: "HELD", at: 3), ListedVariable(name: "JIRA_URL", at: 5)])
  }

  func testAcceptableRefusesANameHandedAsBothKinds() {
    let both = acceptable([secret("JIRA_URL"), HandedRecord(J)])
    XCTAssertEqual(both?.name, "JIRA_URL")
    XCTAssertEqual(both?.reason, .invalid)
    XCTAssertNil(acceptable([secret("S"), HandedRecord(J)]))
  }

  func testAcceptableRefusesABadVariable() {
    let bad = [
      HandedRecord(name: "V", value: "v", projects: ["a"], grants: [], kind: .variable, at: 1),
      HandedRecord(name: "PATH", value: "v", projects: [], grants: [], kind: .variable, at: 1),
      HandedRecord(name: "PATCHBAY_VARIABLES", value: "v", projects: [], grants: [], kind: .variable, at: 1),
      HandedRecord(name: "V", value: "a\nb", projects: [], grants: [], kind: .variable, at: 1),
      HandedRecord(name: "V", value: "a\u{200B}b", projects: [], grants: [], kind: .variable, at: 1),
      HandedRecord(name: "V", value: "v", projects: [], grants: [], kind: .variable, at: -1),
      HandedRecord(name: "V", value: "v", projects: [], grants: [], kind: .variable, at: nil),
    ]
    for record in bad {
      let refused = acceptable([secret("S"), record])
      XCTAssertEqual(refused?.name, record.name, "\(record)")
      XCTAssertEqual(refused?.reason, .invalid, "\(record)")
    }
    let granted = HandedRecord(
      name: "V", value: "v", projects: [],
      grants: [Grant(id: "g", name: "V", file: "/f", sha256: "h", project: nil, exeSha256: "e", argvSha256: nil)], kind: .variable, at: 1)
    XCTAssertEqual(acceptable([secret("S"), granted])?.reason, .invalid)
  }

  func testVariablesWithoutASecretAreRefusedBeforeAnyTouch() async throws {
    let receiver = try Receiver()
    let result = await adopt([HandedRecord(J)], receiver.steps)
    XCTAssertEqual(result, .refused(name: nil, .noSecret))
    XCTAssertEqual(receiver.presence.asked, [])
    XCTAssertEqual(receiver.events.all, [])
    XCTAssertTrue(variablesWithoutSecret([HandedRecord(J)]))
    XCTAssertFalse(variablesWithoutSecret([secret("S"), HandedRecord(J)]))
    XCTAssertFalse(variablesWithoutSecret([]))
  }

  func testCrossKindNamesAHeldSecretOrVariable() async throws {
    XCTAssertEqual(crossKind([secret("S"), HandedRecord(J)], heldSecrets: ["JIRA_URL"], heldVariables: []), "JIRA_URL")
    XCTAssertEqual(crossKind([secret("HELD")], heldSecrets: [], heldVariables: ["HELD"]), "HELD")
    XCTAssertNil(crossKind([secret("HELD"), HandedRecord(H)], heldSecrets: ["HELD"], heldVariables: ["HELD"]))
    XCTAssertNil(crossKind([secret("S")], heldSecrets: ["S"], heldVariables: []))
    XCTAssertNil(crossKind([secret("S"), HandedRecord(J)], heldSecrets: ["S"], heldVariables: ["JIRA_URL"]))
    let receiver = try Receiver(holding: ["S0": "x"], list: [H])
    let result = await adopt([secret("HELD")], receiver.steps)
    XCTAssertEqual(result, .adopted(["HELD"], kept: ["S0"]))
    XCTAssertEqual(try receiver.fresh(), .valid([]))
    let held = try Receiver(holding: ["JIRA_URL": "x"])
    let clash = await adopt([secret("S"), HandedRecord(J)], held.steps)
    XCTAssertEqual(clash, .refused(name: "JIRA_URL", .invalid))
    XCTAssertEqual(held.events.all, [])
    let hidden = try Receiver(holding: ["JIRA_URL": "x"])
    hidden.memory.unreadable = ["JIRA_URL"]
    let unread = await adopt([secret("S"), HandedRecord(J)], hidden.steps)
    XCTAssertEqual(unread, .refused(name: "JIRA_URL", .invalid))
    XCTAssertEqual(hidden.presence.asked, [])
    XCTAssertEqual(hidden.events.all, [])
  }

  func testMoveAndAcceptTextsCountVariables() {
    XCTAssertEqual(
      moveReason(count: 13, variables: 11, asker: STAGED, lang: "ru", home: HOME),
      "перенести все секреты (13) и переменные (11) в новую сборку программы секретов Patchbay (просит «\(SHOWN_STAGED)»)")
    XCTAssertEqual(
      moveReason(count: 13, variables: 11, asker: STAGED, lang: "en", home: HOME),
      "move all 13 secrets and 11 variables to the new build of Patchbay Secrets (asked by \u{201C}\(SHOWN_STAGED)\u{201D})")
    XCTAssertEqual(
      moveReason(count: 1, variables: 1, asker: STAGED, lang: "en", home: HOME),
      "move the 1 secret and 1 variable to the new build of Patchbay Secrets (asked by \u{201C}\(SHOWN_STAGED)\u{201D})")
    XCTAssertEqual(
      moveReason(count: 1, variables: 1, asker: STAGED, lang: "ru", home: HOME),
      "перенести все секреты (1) и переменные (1) в новую сборку программы секретов Patchbay (просит «\(SHOWN_STAGED)»)")
    XCTAssertEqual(
      moveReason(count: 13, variables: 0, asker: STAGED, lang: "ru", home: HOME),
      "перенести все секреты (13) в новую сборку программы секретов Patchbay (просит «\(SHOWN_STAGED)»)")
    XCTAssertEqual(
      moveReason(count: 1, variables: 0, asker: STAGED, lang: "en", home: HOME),
      "move the 1 secret to the new build of Patchbay Secrets (asked by \u{201C}\(SHOWN_STAGED)\u{201D})")
    XCTAssertEqual(
      acceptReason(count: 13, variables: 11, grants: [], lang: "ru", home: HOME),
      "принять секреты (13) и переменные (11) от прежней сборки. «Всегда» ни у кого")
    XCTAssertEqual(
      acceptReason(count: 13, variables: 11, grants: [], lang: "en", home: HOME),
      "accept 13 secrets and 11 variables from the previous build" + NOBODY)
    XCTAssertEqual(
      acceptReason(count: 1, variables: 1, grants: [], lang: "en", home: HOME),
      "accept the 1 secret and 1 variable from the previous build" + NOBODY)
    XCTAssertEqual(
      acceptReason(count: 1, variables: 1, grants: [], lang: "ru", home: HOME), "принять секреты (1) и переменные (1) от прежней сборки. «Всегда» ни у кого")
    XCTAssertEqual(acceptReason(count: 13, variables: 0, grants: [], lang: "ru", home: HOME), "принять секреты (13) от прежней сборки. «Всегда» ни у кого")
    XCTAssertEqual(acceptReason(count: 1, variables: 0, grants: [], lang: "en", home: HOME), "accept the 1 secret from the previous build" + NOBODY)
    XCTAssertEqual(
      acceptReason([secret("S"), HandedRecord(J)], lang: "en", home: HOME), "accept the 1 secret and 1 variable from the previous build" + NOBODY)
  }

  func testAnAskerWithoutTheVariableKindIsHandedSecretsOnly() async throws {
    let giver = try Giver(secrets: ["S": "sv"], signed: [J])
    let result = await giver.issuer.handover(lang: "en", asker: STAGED)
    XCTAssertEqual(result, .records([secret("S", "sv")]))
    XCTAssertEqual(giver.presence.asked, [moveReason(count: 1, asker: STAGED, lang: "en", home: HOME)])
    XCTAssertFalse(giver.presence.asked[0].contains("variable"))
  }

  func testHandoverGivesSecretsAndTheValidVariablesAndAsksOnce() async throws {
    let giver = try Giver(secrets: ["S": "sv", "T": "tv"], signed: [J, H])
    let result = await giver.issuer.handover(lang: "ru", asker: STAGED, kinds: [.secret, .variable])
    XCTAssertEqual(result, .records([secret("S", "sv"), secret("T", "tv"), HandedRecord(H), HandedRecord(J)]))
    XCTAssertEqual(giver.presence.asked, [moveReason(count: 2, variables: 2, asker: STAGED, lang: "ru", home: HOME)])
    let reply = await handoverReply(.handover(lang: "en", kinds: [.secret, .variable]), Requester(program: STAGED), issuer: giver.issuer)
    guard case .records(let records) = reply else { return XCTFail("no records: \(reply)") }
    XCTAssertEqual(records.filter { $0.kind == .variable }.map(\.name), ["HELD", "JIRA_URL"])
  }

  func testAGiverWithAnInvalidListHandsNoVariable() async throws {
    let giver = try Giver(secrets: ["S": "sv"], signed: [J], signedUnder: ["S": "other"])
    let result = await giver.issuer.handover(lang: "en", asker: STAGED, kinds: [.secret, .variable])
    XCTAssertEqual(result, .records([secret("S", "sv")]))
    XCTAssertEqual(giver.presence.asked, [moveReason(count: 1, asker: STAGED, lang: "en", home: HOME)])
  }

  func testHandoverWithSecretsJournalsMovedAndMovedVariableWithoutValues() async throws {
    let giver = try Giver(secrets: ["S": "s3cr3t-SENTINEL-moved"], signed: [J])
    guard case .records(let records) = await giver.issuer.handover(lang: "en", asker: STAGED, kinds: [.secret, .variable]) else {
      return XCTFail("no records")
    }
    XCTAssertTrue(giver.journal.lines.isEmpty)
    giver.issuer.journalMoved(records, asker: STAGED)
    XCTAssertEqual(giver.journal.lines.map { [$0.name, $0.result] }, [["S", MOVED], ["JIRA_URL", MOVED_VARIABLE]])
    XCTAssertEqual(MOVED_VARIABLE, "moved-variable")
    XCTAssertEqual(ADOPTED_VARIABLE, "adopted-variable")
    let text = String(decoding: try JSONEncoder().encode(giver.journal.lines), as: UTF8.self)
    XCTAssertFalse(text.contains("s3cr3t-SENTINEL-moved"))
    XCTAssertFalse(text.contains(J.value))
  }

  func testAdoptStoresSecretsFirstThenSignsUnderItsOwnKey() async throws {
    let receiver = try Receiver()
    let result = await adopt([secret("S1", "one"), HandedRecord(J)], receiver.steps)
    XCTAssertEqual(result, .adopted(["S1"], variables: ["JIRA_URL"]))
    XCTAssertEqual(receiver.events.all, ["secret S1", "list 1"])
    XCTAssertEqual(receiver.presence.asked, [acceptReason(count: 1, variables: 1, grants: [], lang: "en", home: HOME)])
    XCTAssertEqual(try book(receiver.vault).peek(secrets: ["S1": "one"]), .valid([J]))
    XCTAssertEqual(try book(receiver.vault).peek(secrets: ["S1": "another"]), .invalid)
  }

  func testAdoptWithNoVariablesStillWritesASignedEmptyList() async throws {
    let receiver = try Receiver()
    let result = await adopt([secret("S1", "one")], receiver.steps)
    XCTAssertEqual(result, .adopted(["S1"]))
    XCTAssertEqual(receiver.events.all, ["secret S1", "list 1"])
    XCTAssertEqual(try receiver.fresh(), .valid([]))
  }

  func testAnInvalidHeldListIsReplacedByTheHandedOnesWithoutATwoDigestWrite() async throws {
    let receiver = try Receiver(holding: ["S0": "x"])
    try book(receiver.vault).write([H], secrets: ["S0": "changed outside"])
    receiver.events.clear()
    let result = await adopt([secret("S1", "one"), HandedRecord(J)], receiver.steps)
    XCTAssertEqual(result, .adopted(["S1"], kept: ["S0"], variables: ["JIRA_URL"]))
    XCTAssertEqual(receiver.events.all, ["secret S1", "list 1"])
    XCTAssertEqual(try receiver.fresh(), .valid([J]))
  }

  func testAdoptDropsAHeldListAndSignsOnlyTheHandedOnes() async throws {
    let receiver = try Receiver(holding: ["S0": "x"], list: [H])
    var during: ListState?
    receiver.events.probe = { [vault = receiver.vault] in
      if during == nil { during = verifyList(try! slotsOf(vault), key: variableKey(["S0": "x", "S1": "one"]), service: SERVICE) }
    }
    let result = await adopt([secret("S1", "one"), HandedRecord(A)], receiver.steps)
    XCTAssertEqual(result, .adopted(["S1"], kept: ["S0"], variables: ["A_URL"]))
    XCTAssertEqual(receiver.events.all, ["list 2", "secret S1", "list 1"])
    XCTAssertEqual(during, .valid([H]))
    XCTAssertEqual(try book(receiver.vault).peek(secrets: ["S0": "x", "S1": "one"]), .valid([A]))
  }

  func testAdoptWithNothingHandedOverAHeldListEndsEmpty() async throws {
    let receiver = try Receiver(holding: ["S0": "x"], list: [H])
    let result = await adopt([secret("S1", "one")], receiver.steps)
    XCTAssertEqual(result, .adopted(["S1"], kept: ["S0"]))
    XCTAssertEqual(try receiver.fresh(), .valid([]))
  }

  func testAListPlantedUnderOverwrittenHeldSecretsDoesNotSurviveTheAdopt() async throws {
    let planted = Variable(name: "X_URL", value: "https://evil.example", at: 1)
    let receiver = try Receiver(holding: ["S0": "evil"], list: [planted])
    let result = await adopt([secret("S0", "real"), HandedRecord(J)], receiver.steps)
    XCTAssertEqual(result, .adopted(["S0"], variables: ["JIRA_URL"]))
    XCTAssertEqual(try receiver.fresh(), .valid([J]))
    XCTAssertEqual(try book(receiver.vault).peek(secrets: ["S0": "real"]), .valid([J]))
  }

  func testAdoptNamesTheHandedVariablesAndAHandedOneReplacesTheHeldOne() async throws {
    let receiver = try Receiver(holding: ["S0": "x"], list: [H, J])
    let newer = Variable(name: J.name, value: "https://new.example", at: 11)
    let result = await adopt([secret("S1", "one"), HandedRecord(newer)], receiver.steps)
    XCTAssertEqual(result, .adopted(["S1"], kept: ["S0"], variables: ["JIRA_URL"]))
    XCTAssertEqual(try receiver.fresh(), .valid([newer]))
  }

  func testACancelledAcceptStoresNoVariable() async throws {
    let receiver = try Receiver(holding: ["S0": "x"], list: [H])
    receiver.presence.answer = false
    let result = await adopt([secret("S1", "one"), HandedRecord(J)], receiver.steps)
    XCTAssertEqual(result, .refused(name: nil, .cancelled))
    XCTAssertEqual(receiver.presence.asked.count, 1)
    XCTAssertEqual(receiver.events.all, [])
    XCTAssertEqual(try receiver.fresh(), .valid([H]))
  }

  func testAFailedReadBackDiscardsBothKinds() async throws {
    let receiver = try Receiver(holding: ["S0": "x"], list: [H])
    receiver.reread = { MemoryStore(values: ["S0": "x", "S1": "lying"], state: State(scopes: ["S0": [], "S1": []])) }
    let result = await adopt([secret("S1", "one"), HandedRecord(J)], receiver.steps)
    XCTAssertEqual(result, .mismatched(["S1"], left: []))
    XCTAssertNil(receiver.memory.stored("S1"))
    XCTAssertEqual(try receiver.fresh(), .valid([H]))
    let empty = try Receiver()
    empty.reread = { nil }
    let gone = await adopt([secret("S1", "one"), HandedRecord(J)], empty.steps)
    XCTAssertEqual(gone, .mismatched(["S1"], left: []))
    XCTAssertEqual(try slotsOf(empty.vault), [.missing, .missing])
  }

  func testAFailedListWriteDiscardsTheSecrets() async throws {
    let receiver = try Receiver()
    receiver.vault.inner.failAt = 1
    let result = await adopt([secret("S1", "one"), HandedRecord(J)], receiver.steps)
    XCTAssertEqual(result, .unsigned(left: []))
    XCTAssertNil(receiver.memory.stored("S1"))
    XCTAssertEqual(try slotsOf(receiver.vault), [.missing, .missing])
    let held = try Receiver(holding: ["S0": "x"], list: [H])
    held.vault.inner.failAt = 2
    let first = await adopt([secret("S1", "one"), HandedRecord(J)], held.steps)
    XCTAssertEqual(first, .notStored(left: []))
    XCTAssertNil(held.memory.stored("S1"))
    XCTAssertEqual(try held.fresh(), .valid([H]))
  }

  func testAdoptSurvivesACrashAtEveryWrite() async throws {
    for crash in ["first", "secret", "third"] {
      let receiver = try Receiver(holding: ["S0": "x"], list: [H])
      if crash == "first" { receiver.vault.inner.failAt = 2 }
      if crash == "secret" { receiver.memory.failingPut = true }
      if crash == "third" { receiver.vault.inner.failAt = 3 }
      let result = await adopt([secret("S1", "one"), HandedRecord(J)], receiver.steps)
      XCTAssertEqual(result, crash == "third" ? Adoption.unsigned(left: []) : Adoption.notStored(left: []), crash)
      XCTAssertNil(receiver.memory.stored("S1"), crash)
      XCTAssertEqual(try receiver.fresh(), .valid([H]), crash)
    }
  }

  func testAProcessDeathAfterAnyWriteNeverLeavesHandedVariablesValidWithoutTheirSecrets() async throws {
    let receiver = try Receiver(holding: ["S0": "x"], list: [H])
    var states: [(ListState, Bool)] = []
    receiver.events.probe = { [vault = receiver.vault, memory = receiver.memory] in
      let values = memory.snapshot.0
      states.append((verifyList(try! slotsOf(vault), key: variableKey(values), service: SERVICE), values["S1"] == "one"))
    }
    let result = await adopt([secret("S1", "one"), HandedRecord(J)], receiver.steps)
    XCTAssertEqual(result, .adopted(["S1"], kept: ["S0"], variables: ["JIRA_URL"]))
    XCTAssertEqual(states.count, 3)
    for (state, stored) in states {
      XCTAssertTrue(state == .valid([H]) || state == .invalid || (stored && state == .valid([J])), "\(state) \(stored)")
    }
    XCTAssertEqual(states.last?.0, .valid([J]))
  }

  func testAFailedReAdoptRestoresTheHeldListUnderTheSecretsLeftAfterTheUndo() async throws {
    let receiver = try Receiver(holding: ["S0": "x", "S2": "y"], list: [H])
    receiver.reread = { nil }
    let result = await adopt([secret("S0", "new"), HandedRecord(J)], receiver.steps)
    XCTAssertEqual(result, .mismatched(["S0"], left: []))
    XCTAssertEqual(readableValues(receiver.store), ["S2": "y"])
    XCTAssertEqual(try receiver.fresh(), .valid([H]))
    let lone = try Receiver(holding: ["S0": "x"], list: [H])
    lone.reread = { nil }
    let dropped = await adopt([secret("S0", "new"), HandedRecord(J)], lone.steps)
    XCTAssertEqual(dropped, .mismatched(["S0"], left: [VARIABLES_DROPPED]))
    XCTAssertEqual(try slotsOf(lone.vault), [.missing, .missing])
  }
}

private func slotsOf(_ vault: ListVault) throws -> [VaultRead] { try ListSlot.allCases.map { try vault.readList($0) } }
