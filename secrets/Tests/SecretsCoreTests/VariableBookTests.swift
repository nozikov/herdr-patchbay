import CryptoKit
import XCTest
@testable import SecretsCore

private let SERVICE = "patchbay-var.00112233aabbccdd"
private let OWN = "patchbay-secret.00112233aabbccdd"
private let JIRA = Variable(name: "JIRA_URL", value: "https://jira.example", at: 5)
private let MAIL = Variable(name: "MAIL_HOST", value: "smtp.example", at: 7)
private let OLD = ["S": "a"]
private let NEW = ["S": "b"]
private let GARBAGE = Data("garbage".utf8)

private struct CrashBeforeTheSecret: Error {}

private final class LockedListVault: ListVault {
  func readList(_ slot: ListSlot) throws -> VaultRead { throw VaultLockedError() }
  func writeList(_ slot: ListSlot, _ data: Data) throws { throw VaultLockedError() }
  func deleteList(_ slot: ListSlot) throws { throw VaultLockedError() }
}

private final class ForgingListVault: ListVault {
  let inner = MemoryListVault()
  private var forgedSlot: ListSlot?
  private(set) var writes = 0

  func readList(_ slot: ListSlot) throws -> VaultRead { slot == forgedSlot ? .data(GARBAGE) : try inner.readList(slot) }
  func writeList(_ slot: ListSlot, _ data: Data) throws {
    writes += 1
    try inner.writeList(slot, data)
    forgedSlot = slot
  }
  func deleteList(_ slot: ListSlot) throws { try inner.deleteList(slot) }
}

private func book(_ vault: ListVault) -> VariableBook { VariableBook(vault: vault, service: SERVICE, log: { _ in }) }

private func mac(_ secrets: [String: String], _ variables: [Variable], seq: UInt64 = 1) throws -> String {
  listDigest(key: try XCTUnwrap(variableKey(secrets)), service: SERVICE, seq: seq, variables: variables)
}

private func signed(_ variables: [Variable], _ secrets: [[String: String]], seq: UInt64 = 1) throws -> Data {
  try encodeList(variables, seq: seq, macs: secrets.map { try mac($0, variables, seq: seq) })
}

private func seeded(
  _ variables: [Variable], _ secrets: [String: String], seq: UInt64 = 1, slot: ListSlot = .a
) throws -> MemoryListVault {
  let vault = MemoryListVault()
  vault.overwrite(try signed(variables, [secrets], seq: seq), slot: slot)
  return vault
}

private func macs(_ data: Data) throws -> [String] {
  let object = try XCTUnwrap(try JSONSerialization.jsonObject(with: data) as? [String: Any])
  return try XCTUnwrap(object["macs"] as? [String])
}

private func slots(_ vault: ListVault) throws -> [VaultRead] { try ListSlot.allCases.map { try vault.readList($0) } }

private func keyBytes(_ store: SecretStore) throws -> Data? {
  variableKey(try store.readable().mapValues(\.value))?.withUnsafeBytes { Data($0) }
}

private func encodedSecret(_ value: String) throws -> Data {
  try encodeRecord(StoredRecord(value: value, meta: SecretMeta(projects: [])))
}

final class VariableBookTests: XCTestCase {
  func testAWrittenListLoadsBackValidWithItsTimes() throws {
    let vault = MemoryListVault()
    let first = book(vault)
    try first.write([JIRA], secrets: OLD)
    XCTAssertEqual(first.current, [JIRA])
    let fresh = book(vault)
    XCTAssertEqual(try fresh.load(secrets: OLD), .valid([JIRA]))
    XCTAssertEqual(fresh.current, [JIRA])
  }

  func testAWriteSortsTheVariablesByName() throws {
    let vault = MemoryListVault()
    try book(vault).write([MAIL, JIRA], secrets: OLD)
    XCTAssertEqual(try book(vault).load(secrets: OLD), .valid([JIRA, MAIL]))
  }

  func testEachWriteGoesToTheOtherSlotWithTheNextSeqAndRemovesTheOld() throws {
    let vault = MemoryListVault()
    let books = book(vault)
    try books.write([JIRA], secrets: OLD)
    try books.write([MAIL], secrets: OLD)
    XCTAssertEqual(try slots(vault), [.missing, .data(try signed([MAIL], [OLD], seq: 2))])
    try books.write([JIRA], secrets: OLD)
    XCTAssertEqual(try slots(vault), [.data(try signed([JIRA], [OLD], seq: 3)), .missing])
  }

  func testTheHigherSeqWinsRegardlessOfSlot() throws {
    for (newer, older) in [(ListSlot.a, ListSlot.b), (.b, .a)] {
      let vault = try seeded([MAIL], OLD, seq: 5, slot: newer)
      vault.overwrite(try signed([JIRA], [OLD], seq: 3), slot: older)
      let books = book(vault)
      XCTAssertEqual(try books.load(secrets: OLD), .valid([MAIL]))
      try books.write([JIRA, MAIL], secrets: OLD)
      XCTAssertEqual(try vault.readList(older), .data(try signed([JIRA, MAIL], [OLD], seq: 6)))
      XCTAssertEqual(try vault.readList(newer), .missing)
    }
  }

  func testLoadDeletesAnOlderValidSlotSoItCannotComeBackLater() throws {
    let vault = try seeded([MAIL], OLD, seq: 5, slot: .b)
    vault.overwrite(try signed([JIRA], [OLD], seq: 3), slot: .a)
    XCTAssertEqual(try book(vault).load(secrets: OLD), .valid([MAIL]))
    XCTAssertEqual(try slots(vault), [.missing, .data(try signed([MAIL], [OLD], seq: 5))])
    vault.remove(.b)
    XCTAssertEqual(try book(vault).load(secrets: OLD), .invalid)
  }

  func testLoadNeverDeletesASlotThatDoesNotVerify() throws {
    let vault = try seeded([JIRA], OLD)
    let coming = try signed([JIRA], [NEW], seq: 9)
    vault.overwrite(coming, slot: .b)
    XCTAssertEqual(try book(vault).load(secrets: OLD), .valid([JIRA]))
    XCTAssertEqual(try vault.readList(.b), .data(coming))
  }

  func testAnAdoptionOnAFreshBookWritesToTheSpareSlotWithTheNextSeq() throws {
    let vault = try seeded([JIRA], OLD, seq: 4)
    var during: [VaultRead] = []
    try book(vault).changingSecrets(from: OLD, to: NEW, list: [MAIL, JIRA]) { during = try slots(vault) }
    XCTAssertEqual(during, [.missing, .data(try signed([JIRA, MAIL], [OLD, NEW], seq: 5))])
    XCTAssertEqual(try book(vault).load(secrets: NEW), .valid([JIRA, MAIL]))
  }

  func testAFailedAdoptionAddOnAFreshBookLeavesTheExistingListLoadable() throws {
    let vault = try seeded([JIRA], OLD)
    vault.failAt = 1
    var called = false
    XCTAssertThrowsError(try book(vault).changingSecrets(from: OLD, to: NEW, list: [MAIL]) { called = true })
    XCTAssertFalse(called)
    XCTAssertEqual(try book(vault).load(secrets: OLD), .valid([JIRA]))
  }

  func testAnEmptyListIsSignedUnderBothKeysSoACrashAfterTheSecretReadsValidEmpty() throws {
    let vault = try seeded([], OLD)
    var atCrash: ListState?
    try book(vault).changingSecrets(from: OLD, to: NEW) {
      atCrash = verifyList(try slots(vault), key: variableKey(NEW), service: SERVICE)
    }
    XCTAssertEqual(atCrash, .valid([]))
    XCTAssertEqual(try macs(vault.writes[0]), [try mac(OLD, [], seq: 2), try mac(NEW, [], seq: 2)])
    XCTAssertEqual(try book(vault).load(secrets: NEW), .valid([]))
  }

  func testTheFirstSecretOverLeftoverSlotsClearsThemAndSignsAnEmptyList() throws {
    let vault = try seeded([JIRA], OLD, seq: 7)
    vault.overwrite(GARBAGE, slot: .b)
    let books = book(vault)
    XCTAssertEqual(try books.load(secrets: [:]), .invalid)
    try books.changingSecrets(from: [:], to: NEW) {}
    XCTAssertEqual(try slots(vault), [.data(try signed([], [NEW], seq: 1)), .missing])
    XCTAssertEqual(books.current, [])
    XCTAssertEqual(try book(vault).load(secrets: NEW), .valid([]))
  }

  func testANonVerifyingSpareIsIgnoredAndReplacedByTheNextWrite() throws {
    let vault = try seeded([JIRA], OLD)
    vault.overwrite(GARBAGE, slot: .b)
    let books = book(vault)
    XCTAssertEqual(try books.load(secrets: OLD), .valid([JIRA]))
    try books.write([MAIL], secrets: OLD)
    XCTAssertEqual(try slots(vault), [.missing, .data(try signed([MAIL], [OLD], seq: 2))])
  }

  func testWriteWithoutASecretThrowsNoSecret() throws {
    let vault = MemoryListVault()
    XCTAssertThrowsError(try book(vault).write([JIRA], secrets: [:])) { XCTAssertEqual($0 as? NoSecretError, NoSecretError()) }
    XCTAssertEqual(vault.writes, [])
    XCTAssertEqual(try slots(vault), [.missing, .missing])
  }

  func testAnEmptyListWithoutASecretDeletesBothSlots() throws {
    let vault = try seeded([], OLD)
    vault.overwrite(GARBAGE, slot: .b)
    let books = book(vault)
    try books.write([], secrets: [:])
    XCTAssertEqual(try slots(vault), [.missing, .missing])
    XCTAssertEqual(books.current, [])
  }

  func testASignedEmptyListIsWrittenWhenASecretExists() throws {
    let vault = try seeded([JIRA], OLD)
    try book(vault).write([], secrets: OLD)
    XCTAssertEqual(try book(vault).load(secrets: OLD), .valid([]))
    XCTAssertNotEqual(try slots(vault), [.missing, .missing])
  }

  func testASecretChangedFromOutsideInvalidatesTheList() throws {
    let vault = MemoryListVault()
    try book(vault).write([JIRA], secrets: OLD)
    let fresh = book(vault)
    XCTAssertEqual(try fresh.load(secrets: NEW), .invalid)
    XCTAssertNil(fresh.current)
  }

  func testAMissingListWithASecretIsInvalidAndWithoutOneEmpty() throws {
    XCTAssertEqual(try book(MemoryListVault()).load(secrets: OLD), .invalid)
    XCTAssertEqual(try book(MemoryListVault()).load(secrets: [:]), .valid([]))
  }

  func testAnUnreadableSecretTakesNoPartInTheKey() throws {
    let plain = FakeVault()
    plain.items["S"] = try encodedSecret("a")
    let withForeign = FakeVault()
    withForeign.items["S"] = try encodedSecret("a")
    withForeign.locked = ["U"]
    let store = RecordStore(vault: withForeign)
    XCTAssertEqual(try store.unreadableNames(), ["U"])
    XCTAssertNotNil(try keyBytes(store))
    XCTAssertEqual(try keyBytes(store), try keyBytes(RecordStore(vault: plain)))
  }

  func testAnUnreadableListItemIsInvalidAndAWriteOverItFails() throws {
    let vault = MemoryListVault()
    vault.plantUnreadable()
    let books = book(vault)
    XCTAssertEqual(try books.load(secrets: OLD), .invalid)
    XCTAssertThrowsError(try books.write([JIRA], secrets: OLD))
    XCTAssertNil(books.current)
    XCTAssertEqual(try vault.readList(.a), .unreadable)
  }

  func testALockedVaultIsThrownNotInvalid() {
    XCTAssertThrowsError(try book(LockedListVault()).load(secrets: OLD)) { XCTAssertTrue($0 is VaultLockedError) }
  }

  func testDeletingTheListOfALockedVaultThrowsLockedNotAWriteError() {
    XCTAssertThrowsError(try book(LockedListVault()).write([], secrets: [:])) { XCTAssertTrue($0 is VaultLockedError) }
  }

  func testLoadRewritesATwoDigestListWithTheCurrentDigestAlone() throws {
    let vault = MemoryListVault()
    vault.overwrite(try signed([JIRA], [NEW, OLD]))
    XCTAssertEqual(try book(vault).load(secrets: OLD), .valid([JIRA]))
    XCTAssertEqual(vault.writes.count, 1)
    XCTAssertEqual(try macs(vault.writes[0]), [try mac(OLD, [JIRA], seq: 2)])
    XCTAssertEqual(try slots(vault), [.missing, .data(try signed([JIRA], [OLD], seq: 2))])
  }

  func testLoadLeavesAListWithTheCurrentDigestAlone() throws {
    let vault = try seeded([JIRA], OLD)
    XCTAssertEqual(try book(vault).load(secrets: OLD), .valid([JIRA]))
    XCTAssertEqual(vault.writes, [])
  }

  func testAFailedReSignOnLoadKeepsTheLoadedListWhichTheDiskStillHolds() throws {
    let vault = MemoryListVault()
    let twoDigests = try signed([JIRA], [NEW, OLD])
    vault.overwrite(twoDigests)
    vault.failAt = 1
    var logged: [String] = []
    let books = VariableBook(vault: vault, service: SERVICE, log: { logged.append($0) })
    XCTAssertEqual(try books.load(secrets: OLD), .valid([JIRA]))
    XCTAssertEqual(books.current, [JIRA])
    XCTAssertEqual(logged.count, 1)
    XCTAssertEqual(try vault.readList(.a), .data(twoDigests))
    XCTAssertEqual(try book(vault).load(secrets: OLD), .valid([JIRA]))
  }

  func testAFailedAddLeavesThePreviousListServedAndLoadable() throws {
    let vault = try seeded([JIRA], OLD)
    let books = book(vault)
    try books.load(secrets: OLD)
    vault.failAt = 1
    XCTAssertThrowsError(try books.write([MAIL], secrets: OLD)) { XCTAssertEqual($0 as? ListWriteError, ListWriteError()) }
    XCTAssertEqual(books.current, [JIRA])
    XCTAssertEqual(try book(vault).load(secrets: OLD), .valid([JIRA]))
  }

  func testAFailedReadBackLeavesThePreviousListServedAndLoadable() throws {
    let vault = ForgingListVault()
    vault.inner.overwrite(try signed([JIRA], [OLD]))
    let books = book(vault)
    XCTAssertThrowsError(try books.write([MAIL], secrets: OLD)) { XCTAssertEqual($0 as? ListWriteError, ListWriteError()) }
    XCTAssertEqual(books.current, [JIRA])
    XCTAssertEqual(try book(vault).load(secrets: OLD), .valid([JIRA]))
  }

  func testARefusedWriteKeepsServingTheOldList() throws {
    let vault = try seeded([JIRA], OLD)
    vault.plantUnreadable(slot: .b)
    let books = book(vault)
    XCTAssertEqual(try books.load(secrets: OLD), .valid([JIRA]))
    XCTAssertThrowsError(try books.write([MAIL], secrets: OLD))
    XCTAssertEqual(books.current, [JIRA])
    XCTAssertEqual(try vault.readList(.a), .data(try signed([JIRA], [OLD])))
  }

  func testAPlantInTheSpareSlotIsLoggedByServiceAndSlotOnly() throws {
    let vault = try seeded([JIRA], OLD)
    vault.plantUnreadable(slot: .b)
    var logged: [String] = []
    let books = VariableBook(vault: vault, service: SERVICE, log: { logged.append($0) })
    XCTAssertEqual(try books.load(secrets: OLD), .valid([JIRA]))
    XCTAssertThrowsError(try books.write([MAIL], secrets: OLD))
    XCTAssertEqual(logged, ["variables: cannot clear the spare list slot patchbay-var.00112233aabbccdd/list-b"])
    XCTAssertEqual(try vault.readList(.a), .data(try signed([JIRA], [OLD])))
  }

  func testChangingSecretsWritesBothDigestsThenTheSecretThenTheNewDigestAlone() throws {
    let vault = try seeded([JIRA], OLD)
    var atSecret: Int?
    try book(vault).changingSecrets(from: OLD, to: NEW) { atSecret = vault.writes.count }
    XCTAssertEqual(atSecret, 1)
    XCTAssertEqual(vault.writes.count, 2)
    XCTAssertEqual(try macs(vault.writes[0]), [try mac(OLD, [JIRA], seq: 2), try mac(NEW, [JIRA], seq: 2)])
    XCTAssertEqual(try macs(vault.writes[1]), [try mac(NEW, [JIRA], seq: 3)])
    XCTAssertEqual(try slots(vault), [.data(try signed([JIRA], [NEW], seq: 3)), .missing])
  }

  func testChangingSecretsWithEqualKeysWritesOnce() throws {
    let vault = try seeded([JIRA], OLD)
    var atSecret: Int?
    try book(vault).changingSecrets(from: OLD, to: OLD) { atSecret = vault.writes.count }
    XCTAssertEqual(atSecret, 0)
    XCTAssertEqual(vault.writes.count, 1)
    XCTAssertEqual(try macs(vault.writes[0]), [try mac(OLD, [JIRA], seq: 2)])
  }

  func testACrashAfterTheFirstWriteLeavesAListValidUnderTheOldSecrets() throws {
    let vault = try seeded([JIRA], OLD)
    let books = book(vault)
    XCTAssertThrowsError(try books.changingSecrets(from: OLD, to: NEW) { throw CrashBeforeTheSecret() }) {
      XCTAssertTrue($0 is CrashBeforeTheSecret)
    }
    XCTAssertNil(books.current)
    XCTAssertEqual(vault.writes.count, 1)
    XCTAssertEqual(try book(vault).load(secrets: OLD), .valid([JIRA]))
    XCTAssertEqual(try books.load(secrets: OLD), .valid([JIRA]))
  }

  func testACrashAfterTheSecretLeavesAListValidUnderTheComingSecrets() throws {
    let vault = try seeded([JIRA], OLD)
    vault.failAt = 2
    var logged: [String] = []
    let books = VariableBook(vault: vault, service: SERVICE, log: { logged.append($0) })
    XCTAssertNoThrow(try books.changingSecrets(from: OLD, to: NEW) {})
    XCTAssertTrue(logged.first?.hasPrefix("variables: cannot re-sign the list: ") ?? false)
    XCTAssertEqual(books.current, [JIRA])
    XCTAssertEqual(try book(vault).load(secrets: NEW), .valid([JIRA]))
  }

  func testAFailedThirdWriteOverATwoDigestListReloadsTheSameBookValidUnderTheComingKey() throws {
    let vault = try seeded([JIRA], OLD)
    vault.failAt = 2
    let books = book(vault)
    try books.changingSecrets(from: OLD, to: NEW) {}
    XCTAssertEqual(books.current, [JIRA])
    XCTAssertEqual(try books.load(secrets: NEW), .valid([JIRA]))
    XCTAssertEqual(try book(vault).load(secrets: OLD), .invalid)
  }

  func testAFailedFirstWriteNeverWritesTheSecretAndTheSameBookKeepsTheDisksList() throws {
    let vault = try seeded([JIRA], OLD)
    vault.failAt = 1
    let books = book(vault)
    var called = false
    XCTAssertThrowsError(try books.changingSecrets(from: OLD, to: NEW) { called = true }) {
      XCTAssertEqual($0 as? ListWriteError, ListWriteError())
    }
    XCTAssertFalse(called)
    XCTAssertEqual(books.current, [JIRA])
    XCTAssertEqual(try book(vault).load(secrets: OLD), .valid([JIRA]))
  }

  func testAFirstWriteThatDoesNotReadBackNeverWritesTheSecret() throws {
    let vault = ForgingListVault()
    vault.inner.overwrite(try signed([JIRA], [OLD]))
    let books = book(vault)
    var called = false
    XCTAssertThrowsError(try books.changingSecrets(from: OLD, to: NEW) { called = true }) {
      XCTAssertEqual($0 as? ListWriteError, ListWriteError())
    }
    XCTAssertEqual(vault.writes, 1)
    XCTAssertFalse(called)
    XCTAssertEqual(books.current, [JIRA])
  }

  func testAFailedThirdWriteWithTheFirstSkippedLeavesTheSameBookInvalid() throws {
    let vault = MemoryListVault()
    vault.failAt = 1
    let books = book(vault)
    XCTAssertNoThrow(try books.changingSecrets(from: [:], to: OLD) {})
    XCTAssertNil(books.current)
    XCTAssertEqual(try books.load(secrets: OLD), .invalid)
  }

  func testChangingSecretsWithAnInvalidListLeavesTheItemUntouched() throws {
    let vault = try seeded([JIRA], ["S": "x"])
    let before = try slots(vault)
    let books = book(vault)
    XCTAssertEqual(try books.load(secrets: OLD), .invalid)
    var called = false
    try books.changingSecrets(from: OLD, to: NEW) { called = true }
    XCTAssertTrue(called)
    XCTAssertEqual(vault.writes, [])
    XCTAssertEqual(try slots(vault), before)
    XCTAssertNil(books.current)
  }

  func testChangingSecretsToNoneWithVariablesThrowsLastSecret() throws {
    let vault = try seeded([JIRA], OLD)
    var called = false
    XCTAssertThrowsError(try book(vault).changingSecrets(from: OLD, to: [:]) { called = true }) {
      XCTAssertEqual($0 as? LastSecretError, LastSecretError())
    }
    XCTAssertFalse(called)
    XCTAssertEqual(vault.writes, [])
  }

  func testChangingSecretsToNoneWithAnEmptyListDeletesTheItem() throws {
    let vault = try seeded([], OLD)
    var called = false
    let books = book(vault)
    try books.changingSecrets(from: OLD, to: [:]) { called = true }
    XCTAssertTrue(called)
    XCTAssertEqual(try slots(vault), [.missing, .missing])
    XCTAssertEqual(books.current, [])
    XCTAssertEqual(try book(vault).load(secrets: [:]), .valid([]))
  }

  func testAFailedDeleteOfTheLastListLeavesTheBookSayingWhatTheDiskSays() throws {
    let vault = try seeded([], OLD)
    vault.refusesDeletes = true
    let books = book(vault)
    XCTAssertNoThrow(try books.changingSecrets(from: OLD, to: [:]) {})
    XCTAssertNil(books.current)
    XCTAssertEqual(try book(vault).load(secrets: [:]), .invalid)
  }

  func testTheFirstSecretWritesASignedEmptyList() throws {
    let vault = MemoryListVault()
    try book(vault).changingSecrets(from: [:], to: OLD) {}
    XCTAssertNotEqual(try slots(vault), [.missing, .missing])
    XCTAssertEqual(try book(vault).load(secrets: OLD), .valid([]))
  }

  func testChangingSecretsSignsTheGivenListForAdoption() throws {
    let vault = try seeded([JIRA], OLD)
    let books = book(vault)
    try books.load(secrets: OLD)
    try books.changingSecrets(from: OLD, to: NEW, list: [MAIL, JIRA]) {}
    XCTAssertEqual(books.current, [JIRA, MAIL])
    XCTAssertEqual(try book(vault).load(secrets: NEW), .valid([JIRA, MAIL]))
  }

  func testASecretLostBetweenDeleteAndAddSwitchesTheVariablesOffUntilItIsStoredAgain() throws {
    let shelf = RecordingShelf()
    shelf.items[ItemKey(service: OWN, account: "S")] = try encodedSecret("a")
    shelf.failingAdd = true
    let store = RecordStore(vault: GenerationVault(shelf: shelf, current: OWN, retired: MemoryRetired()))
    let vault = try seeded([JIRA], OLD)
    let books = book(vault)
    XCTAssertThrowsError(
      try books.changingSecrets(from: OLD, to: NEW) { try store.put("S", "b", projects: [], grants: []) }
    ) { XCTAssertTrue($0 is AddRefusal) }
    XCTAssertNil(try store.value("S"))
    XCTAssertNil(books.current)
    XCTAssertEqual(try books.load(secrets: try store.readable().mapValues(\.value)), .invalid)
    shelf.failingAdd = false
    try store.put("S", "a", projects: [], grants: [])
    XCTAssertEqual(try books.load(secrets: try store.readable().mapValues(\.value)), .valid([JIRA]))
  }

  func testShelfListVaultTouchesOnlyItsTwoItems() throws {
    let a = ItemKey(service: SERVICE, account: "list-a")
    let b = ItemKey(service: SERVICE, account: "list-b")
    let shelf = RecordingShelf()
    shelf.only = [a, b]
    let vault = ShelfListVault(shelf: shelf, service: SERVICE)
    XCTAssertEqual(try vault.readList(.a), .missing)
    try vault.writeList(.a, Data("one".utf8))
    try vault.writeList(.b, Data("two".utf8))
    XCTAssertEqual(try vault.readList(.b), .data(Data("two".utf8)))
    try vault.deleteList(.a)
    XCTAssertEqual(shelf.steps, [.read(a), .add(a), .add(b), .read(b), .delete(a)])
    XCTAssertNil(shelf.items[a])
  }

  func testMemoryListVaultFailsTheNthAddAndRecordsTheRest() throws {
    let vault = MemoryListVault()
    vault.failAt = 2
    try vault.writeList(.a, Data("one".utf8))
    XCTAssertThrowsError(try vault.writeList(.b, Data("two".utf8)))
    try vault.writeList(.b, Data("three".utf8))
    XCTAssertThrowsError(try vault.writeList(.b, Data("over".utf8)))
    XCTAssertEqual(vault.writes, [Data("one".utf8), Data("three".utf8)])
    vault.overwrite(Data("outside".utf8), slot: .b)
    XCTAssertEqual(try vault.readList(.b), .data(Data("outside".utf8)))
    vault.plantUnreadable()
    XCTAssertThrowsError(try vault.writeList(.a, Data("four".utf8)))
    XCTAssertThrowsError(try vault.deleteList(.a))
    vault.refusesDeletes = true
    XCTAssertThrowsError(try vault.deleteList(.b))
  }
}
