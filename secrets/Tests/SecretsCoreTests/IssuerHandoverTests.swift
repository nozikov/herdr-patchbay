import XCTest
@testable import SecretsCore

private let CURRENT = "patchbay-secret.00112233aabbccdd"
private let EARLIER = "patchbay-secret.ffeeddccbbaa9988"
private let STAGED = "~/d/secrets/bin/new/Patchbay.app/Contents/MacOS/patchbay-secret"
private let VALUE_A = "s3cr3t-HANDOVER-a"
private let VALUE_B = "s3cr3t-HANDOVER-b"
private let HANDOVER_LINE = Data("{\"op\":\"handover\",\"lang\":\"en\"}\n".utf8)
private let CLIENT_WAIT_SECONDS = 5
private let RECHECK_CALL = 3

private func grant(_ name: String, id: String) -> Grant {
  Grant(id: id, name: name, file: "/home/a.sh", sha256: "hash:a", project: "a", exeSha256: "e", argvSha256: nil)
}

private final class Giver {
  let presence = ScriptedPresence()
  let clock = ManualClock()
  let journal = JournalRecorder()
  let issuer: Issuer

  init(store: SecretStore) {
    let journal = journal
    issuer = Issuer(
      store: store, presence: presence, board: RecordingBoard(), clock: clock, files: FakeFiles(),
      journal: { journal.write($0) }, config: { Data() }, home: "/home", machine: "mac")
  }

  func handover(lang: String? = "en") async -> Handover {
    await issuer.handover(lang: lang, asker: STAGED)
  }

  func served(genuine: @escaping () -> Bool = { true }, closeDuringTouchID: Bool = false) -> String {
    var fds: [Int32] = [0, 0]
    XCTAssertEqual(socketpair(AF_UNIX, SOCK_STREAM, 0, &fds), 0)
    let (client, server) = (fds[0], fds[1])
    var limit = timeval(tv_sec: CLIENT_WAIT_SECONDS, tv_usec: 0)
    setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &limit, socklen_t(MemoryLayout<timeval>.size))
    if closeDuringTouchID { presence.during = { close(client) } }
    let done = DispatchSemaphore(value: 0)
    let issuer = issuer
    Thread.detachNewThread {
      serveConnection(
        server, isGenuine: { _ in genuine() }, readTimeout: 5, requesterOf: { _ in Requester(program: STAGED) },
        delivery: handoverDelivery(issuer: issuer), handle: { await handoverReply($0, $1, issuer: issuer) })
      done.signal()
    }
    _ = HANDOVER_LINE.withUnsafeBytes { write(client, $0.baseAddress, $0.count) }
    var reply = Data()
    if !closeDuringTouchID {
      var chunk = [UInt8](repeating: 0, count: 4096)
      while case let count = read(client, &chunk, chunk.count), count > 0 { reply.append(contentsOf: chunk[0..<count]) }
      close(client)
    }
    done.wait()
    return String(decoding: reply, as: UTF8.self)
  }
}

private final class Counter {
  private let lock = NSLock()
  private var count = 0
  func next() -> Int { lock.withLock { count += 1; return count } }
  var value: Int { lock.withLock { count } }
}

private func twoRecords() -> MemoryStore {
  MemoryStore(
    values: ["A": VALUE_A, "B": VALUE_B],
    state: State(scopes: ["A": ["a", "b"], "B": []], grants: [grant("A", id: "g1"), grant("A", id: "g2")]))
}

private func shelfStore(_ shelf: FakeShelf) -> RecordStore {
  RecordStore(vault: GenerationVault(shelf: shelf, current: CURRENT, retired: MemoryRetired()))
}

final class IssuerHandoverTests: XCTestCase {
  func testHandoverAsksOnceWithTheCountAndAskerAndGivesEveryReadableRecordWithItsGrants() async {
    let giver = Giver(store: twoRecords())
    let result = await giver.handover()
    XCTAssertEqual(giver.presence.asked, [moveReason(count: 2, asker: STAGED, lang: "en", home: "/home")])
    XCTAssertEqual(
      result,
      .records([
        HandedRecord(name: "A", value: VALUE_A, projects: ["a", "b"], grants: [grant("A", id: "g1"), grant("A", id: "g2")]),
        HandedRecord(name: "B", value: VALUE_B, projects: [], grants: []),
      ]))
  }

  func testACancelledHandoverGivesNothingAndJournalsNothing() async {
    let giver = Giver(store: twoRecords())
    giver.presence.answer = false
    let result = await giver.handover()
    XCTAssertEqual(result, .refused(.cancelled))
    XCTAssertEqual(giver.presence.asked.count, 1)
    XCTAssertTrue(giver.journal.lines.isEmpty)
  }

  func testUnreadableAndForeignNamesAreNotHanded() async throws {
    let shelf = FakeShelf(current: CURRENT)
    let store = shelfStore(shelf)
    try store.put("A", VALUE_A, projects: ["a"], grants: [])
    shelf.put(CURRENT, "BROKEN", Data("not a record".utf8), otherProgram: false)
    shelf.put(EARLIER, "OLD")
    let giver = Giver(store: store)
    let result = await giver.handover(lang: "ru")
    XCTAssertEqual(result, .records([HandedRecord(name: "A", value: VALUE_A, projects: ["a"], grants: [])]))
    XCTAssertEqual(giver.presence.asked, [moveReason(count: 1, asker: STAGED, lang: "ru", home: "/home")])
  }

  func testANameThatAppearsDuringTouchIDRefusesTheHandoverAsStore() async {
    let store = twoRecords()
    let giver = Giver(store: store)
    giver.presence.during = { try? store.put("C", "late", projects: [], grants: []) }
    let result = await giver.handover()
    XCTAssertEqual(result, .refused(.store))
    XCTAssertTrue(giver.journal.lines.isEmpty)
  }

  func testAStoreThatCannotBeReadRefusesWithoutAsking() async {
    let store = twoRecords()
    store.failing = true
    let giver = Giver(store: store)
    let result = await giver.handover()
    XCTAssertEqual(result, .refused(.store))
    XCTAssertTrue(giver.presence.asked.isEmpty)
  }

  func testEmptyStoreHandsNothingWithoutAsking() async {
    let giver = Giver(store: MemoryStore())
    let result = await giver.handover()
    XCTAssertEqual(result, .records([]))
    XCTAssertTrue(giver.presence.asked.isEmpty)
    XCTAssertTrue(giver.journal.lines.isEmpty)
  }

  func testHandoverJournalsNothingBeforeTheReplyIsWritten() async {
    let giver = Giver(store: twoRecords())
    _ = await giver.handover()
    XCTAssertTrue(giver.journal.lines.isEmpty)
  }

  func testHandoverJournalsMovedLinesWithoutValuesAfterTheReplyIsWritten() throws {
    let giver = Giver(store: twoRecords())
    let reply = giver.served()
    XCTAssertTrue(reply.contains(VALUE_A))
    let lines = giver.journal.lines
    XCTAssertEqual(lines.map(\.name), ["A", "B"])
    XCTAssertTrue(lines.allSatisfy { $0.result == MOVED && $0.command == STAGED && $0.reason == nil && $0.machine == "mac" })
    let text = String(decoding: try JSONEncoder().encode(lines), as: UTF8.self)
    XCTAssertFalse(text.contains(VALUE_A))
    XCTAssertFalse(text.contains(VALUE_B))
  }

  func testHandoverDeletesNothing() async throws {
    let shelf = FakeShelf(current: CURRENT)
    for (name, value) in [("A", VALUE_A), ("B", VALUE_B)] {
      shelf.put(CURRENT, name, try encodeRecord(StoredRecord(value: value, meta: SecretMeta(projects: []))), otherProgram: false)
    }
    let store = shelfStore(shelf)
    let giver = Giver(store: store)
    let result = await giver.handover()
    XCTAssertEqual((try? store.names()) ?? [], ["A", "B"])
    XCTAssertEqual(shelf.deletes, [])
    guard case .records(let records) = result else { return XCTFail("no records: \(result)") }
    XCTAssertEqual(records.map(\.name), ["A", "B"])
  }

  func testAPeerThatIsNoLongerGenuineAfterTouchIDIsDeniedAndNothingIsJournalled() {
    let giver = Giver(store: twoRecords())
    let checks = Counter()
    let reply = giver.served(genuine: { checks.next() < RECHECK_CALL })
    XCTAssertEqual(checks.value, RECHECK_CALL)
    XCTAssertEqual(giver.presence.asked.count, 1)
    XCTAssertEqual(reply, "{\"ok\":false,\"reason\":\"denied\"}\n")
    XCTAssertFalse(reply.contains(VALUE_A))
    XCTAssertTrue(giver.journal.lines.isEmpty)
  }

  func testAReplyThatCannotBeWrittenJournalsNoMovedLine() {
    let giver = Giver(store: twoRecords())
    let reply = giver.served(closeDuringTouchID: true)
    XCTAssertEqual(reply, "")
    XCTAssertEqual(giver.presence.asked.count, 1)
    XCTAssertTrue(giver.journal.lines.isEmpty)
  }

  func testTheHandoverEndpointAnswersOnlyHandoverFromANamedProgram() async {
    let giver = Giver(store: twoRecords())
    let staged = Requester(program: STAGED)
    let listed = await handoverReply(.list, staged, issuer: giver.issuer)
    XCTAssertEqual(listed, .denied)
    let shown = await handoverReply(.show(name: "A", lang: nil, destination: .pipe), staged, issuer: giver.issuer)
    XCTAssertEqual(shown, .denied)
    let nameless = await handoverReply(.handover(lang: "en"), Requester(), issuer: giver.issuer)
    XCTAssertEqual(nameless, .denied)
    XCTAssertTrue(giver.presence.asked.isEmpty)
    let given = await handoverReply(.handover(lang: "en"), staged, issuer: giver.issuer)
    guard case .records(let records) = given else { return XCTFail("no records: \(given)") }
    XCTAssertEqual(records.map(\.name), ["A", "B"])
  }

  func testTheHandoverEndpointAnswersACancelledTouchIDAsCancelled() async {
    let giver = Giver(store: twoRecords())
    giver.presence.answer = false
    let reply = await handoverReply(.handover(lang: nil), Requester(program: STAGED), issuer: giver.issuer)
    XCTAssertEqual(reply, .refused(name: nil, .cancelled))
  }
}
