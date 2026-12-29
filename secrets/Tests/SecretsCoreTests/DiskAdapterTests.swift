import XCTest
@testable import SecretsCore

private let SENTINEL = "inbox-SENTINEL-value"

private func mode(_ path: String) -> mode_t? {
  var info = stat()
  guard lstat(path, &info) == 0 else { return nil }
  return info.st_mode & 0o777
}

private func tempFolder() throws -> String {
  let url = FileManager.default.temporaryDirectory.appendingPathComponent("pbs-" + UUID().uuidString)
  try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
  return url.path
}

final class DiskAdapterTests: XCTestCase {
  var root = ""

  override func setUpWithError() throws { root = try tempFolder() }
  override func tearDownWithError() throws { try? FileManager.default.removeItem(atPath: root) }

  func testUnansweredAskFileAppearsPrivatelyAndIsGoneAfterTheWait() async throws {
    let asks = root + "/secret-asks"
    let store = MemoryStore(values: ["TOKEN": SENTINEL], state: State(scopes: ["TOKEN": []]))
    let files = FakeFiles()
    files.executables.insert("/usr/bin/tool")
    files.hashes["/usr/bin/tool"] = "hash:tool"
    let journal = JournalRecorder()
    let issuer = Issuer(
      store: store, presence: ScriptedPresence(), board: InboxBoard(folder: asks), clock: SystemClock(), files: files,
      journal: { journal.write($0) }, config: { Data() }, home: "/home", machine: "mac", answerWait: 1)
    let request = IssueRequest(names: ["TOKEN"], argv: ["tool"], cwd: "/p", path: "/usr/bin", lang: nil)
    let task = Task {
      _ = await issuer.pendingAsks()
      return await issuer.issue(request)
    }

    var posted: [String] = []
    for _ in 0..<100 where posted.isEmpty {
      posted = ((try? FileManager.default.contentsOfDirectory(atPath: asks)) ?? []).filter { $0.hasSuffix(".json") }
      if posted.isEmpty { try await Task.sleep(nanoseconds: 10_000_000) }
    }
    XCTAssertEqual(posted.count, 1)
    let entries = try FileManager.default.contentsOfDirectory(atPath: asks)
    XCTAssertFalse(entries.contains { $0.hasSuffix(".tmp") })
    let path = asks + "/" + posted[0]
    XCTAssertEqual(mode(path), 0o600)
    XCTAssertEqual(mode(asks), 0o700)
    let data = try Data(contentsOf: URL(fileURLWithPath: path))
    let ask = try JSONDecoder().decode(Ask.self, from: data)
    XCTAssertEqual(ask.names, ["TOKEN"])
    XCTAssertEqual(posted[0], ask.id + ".json")
    XCTAssertFalse(String(decoding: data, as: UTF8.self).contains(SENTINEL))

    let result = await task.value
    XCTAssertEqual(result, .refused(name: "TOKEN", .timeout))
    XCTAssertFalse(FileManager.default.fileExists(atPath: path))
    XCTAssertEqual(journal.lines.map(\.result), ["denied"])
    XCTAssertEqual(journal.lines.map(\.reason), ["timeout"])
  }

  func testTakeOfAMissingAskIsHarmless() {
    let board = InboxBoard(folder: root + "/none")
    board.take("0123")
    XCTAssertFalse(FileManager.default.fileExists(atPath: root + "/none"))
  }

  func testJournalFileAppendsPrivatelyAndReadsTheLastLines() throws {
    let file = JournalFile(path: root + "/secrets/journal.jsonl")
    for index in 0..<5 {
      file.append(JournalLine(at: Double(index), name: "T", command: "c", project: nil, machine: "m", result: "given", reason: nil))
    }
    XCTAssertEqual(mode(root + "/secrets/journal.jsonl"), 0o600)
    XCTAssertEqual(mode(root + "/secrets"), 0o700)
    XCTAssertEqual(file.last(2).map(\.at), [3, 4])
    XCTAssertEqual(file.last(50).count, 5)
    XCTAssertEqual(file.last(0).count, 0)
    let handle = try FileHandle(forWritingTo: URL(fileURLWithPath: root + "/secrets/journal.jsonl"))
    handle.seekToEndOfFile()
    handle.write(Data("broken\n".utf8))
    try handle.close()
    XCTAssertEqual(file.last(2).map(\.at), [4])
    XCTAssertEqual(JournalFile(path: root + "/missing.jsonl").last(10), [])
  }

  func testJournalReadRefusesFifosAndLinksAndReadsOnlyTheLastMebibyte() throws {
    try makePrivateFolder(root + "/secrets")
    XCTAssertEqual(mkfifo(root + "/secrets/fifo.jsonl", 0o600), 0)
    let started = Date()
    XCTAssertEqual(JournalFile(path: root + "/secrets/fifo.jsonl").last(10), [])
    XCTAssertLessThan(Date().timeIntervalSince(started), 1)

    let real = JournalFile(path: root + "/secrets/real.jsonl")
    real.append(JournalLine(at: 1, name: "T", command: "c", project: nil, machine: "m", result: "given", reason: nil))
    try FileManager.default.createSymbolicLink(atPath: root + "/secrets/link.jsonl", withDestinationPath: root + "/secrets/real.jsonl")
    XCTAssertEqual(JournalFile(path: root + "/secrets/link.jsonl").last(10), [])

    let big = JournalFile(path: root + "/secrets/big.jsonl")
    let line = JournalLine(at: 0, name: "OLD", command: String(repeating: "x", count: 1000), project: nil, machine: "m", result: "given", reason: nil)
    let count = JOURNAL_READ_LIMIT / 1000 + 200
    var blob = Data()
    let encoded = try JSONEncoder().encode(line) + Data([0x0A])
    for _ in 0..<count { blob.append(encoded) }
    try writePrivateFile(root + "/secrets/big.jsonl", blob)
    big.append(JournalLine(at: 7, name: "NEW", command: "c", project: nil, machine: "m", result: "given", reason: nil))
    let lines = big.last(Int.max)
    XCTAssertEqual(lines.last?.name, "NEW")
    XCTAssertLessThan(lines.count, count)
    XCTAssertTrue(lines.dropLast().allSatisfy { $0.name == "OLD" })
  }

  func testLastGivenComesFromTheLatestGivenLinePerName() {
    let file = JournalFile(path: root + "/secrets/journal.jsonl")
    let lines: [(Double, String, String)] = [(1, "A", "given"), (5, "A", "given"), (3, "A", "given"), (9, "A", "denied"), (2, "B", "denied")]
    for (at, name, result) in lines {
      file.append(JournalLine(at: at, name: name, command: "c", project: nil, machine: "m", result: result, reason: nil))
    }
    XCTAssertEqual(file.lastGiven(), ["A": 5])
    XCTAssertEqual(JournalFile(path: root + "/none.jsonl").lastGiven(), [:])
  }

  func testDiskFilesTellExecutablesHashAndResolveLinks() throws {
    let disk = DiskFiles()
    let script = root + "/x.sh"
    try Data("abc".utf8).write(to: URL(fileURLWithPath: script))
    XCTAssertTrue(disk.isFile(script))
    XCTAssertFalse(disk.isExecutable(script))
    chmod(script, 0o755)
    XCTAssertTrue(disk.isExecutable(script))
    let folder = root + "/dir"
    try FileManager.default.createDirectory(atPath: folder, withIntermediateDirectories: true)
    chmod(folder, 0o755)
    XCTAssertFalse(disk.isExecutable(folder))
    XCTAssertFalse(disk.isFile(folder))
    XCTAssertEqual(disk.sha256(script), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    XCTAssertNil(disk.sha256(root + "/missing"))
    let link = root + "/link"
    try FileManager.default.createSymbolicLink(atPath: link, withDestinationPath: script)
    XCTAssertEqual(disk.realPath(link), disk.realPath(script))
    XCTAssertTrue(disk.realPath(link).hasSuffix("/x.sh"))
    XCTAssertEqual(disk.realPath(root + "/missing"), root + "/missing")
  }
}
