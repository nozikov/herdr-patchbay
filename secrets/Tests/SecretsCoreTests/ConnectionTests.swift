import XCTest
@testable import SecretsCore

private final class Counter {
  private let lock = NSLock()
  private var count = 0
  func next() -> Int { lock.withLock { count += 1; return count } }
  var value: Int { lock.withLock { count } }
}

private func pair() -> (client: Int32, server: Int32) {
  var fds: [Int32] = [0, 0]
  XCTAssertEqual(socketpair(AF_UNIX, SOCK_STREAM, 0, &fds), 0)
  var on: Int32 = 1
  setsockopt(fds[0], SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
  return (fds[0], fds[1])
}

private func readAll(_ fd: Int32) -> String {
  var data = Data()
  var chunk = [UInt8](repeating: 0, count: 4096)
  while true {
    let count = read(fd, &chunk, chunk.count)
    guard count > 0 else { break }
    data.append(contentsOf: chunk[0..<count])
  }
  return String(decoding: data, as: UTF8.self)
}

private let LIST_LINE = Data("{\"op\":\"list\"}\n".utf8)
private let HELLO_LINE = Data("{\"op\":\"hello\"}\n".utf8)
private let ADD_LINE = Data("{\"op\":\"add\",\"name\":\"A\",\"value\":\"v\",\"projects\":[]}\n".utf8)
private let TEST_ADD_LINE = Data("{\"op\":\"add\",\"name\":\"A\",\"value\":\"v\",\"projects\":[],\"test\":true}\n".utf8)
private let CLIENT_WAIT_SECONDS = 2

private final class Recorder {
  private let lock = NSLock()
  private var seen: [Int] = []
  func add(_ value: Int) { lock.withLock { seen.append(value) } }
  var values: [Int] { lock.withLock { seen } }
}

final class ConnectionTests: XCTestCase {
  func run(
    timeout: Double = 5, testMode: Bool = false, genuine: @escaping (Int) -> Bool, send: (Int32) -> Void
  ) -> (reply: String, checks: Int, handled: Int, decodedAfterChecks: [Int]) {
    let (client, server) = pair()
    var limit = timeval(tv_sec: CLIENT_WAIT_SECONDS, tv_usec: 0)
    setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &limit, socklen_t(MemoryLayout<timeval>.size))
    let checks = Counter()
    let handled = Counter()
    let decodes = Recorder()
    let done = expectation(description: "served")
    Thread.detachNewThread {
      serveConnection(
        server, isGenuine: { _ in genuine(checks.next()) }, readTimeout: timeout,
        decode: { line in
          decodes.add(checks.value)
          return try decodeRequest(line)
        }, testMode: testMode
      ) { _, _ in
        _ = handled.next()
        return .secrets([])
      }
      done.fulfill()
    }
    send(client)
    let reply = readAll(client)
    close(client)
    wait(for: [done], timeout: Double(CLIENT_WAIT_SECONDS))
    return (reply, checks.value, handled.value, decodes.values)
  }

  func testOneRequestIsAnsweredAndTheConnectionCloses() {
    let result = run(genuine: { _ in true }) { fd in
      _ = writeAll(fd, LIST_LINE + LIST_LINE)
    }
    XCTAssertEqual(result.reply, "{\"ok\":true,\"secrets\":[]}\n")
    XCTAssertEqual(result.handled, 1)
    XCTAssertEqual(result.decodedAfterChecks, [2])
  }

  func testHelloAndOneMoreRequestShareAConnectionAndNothingElseDoes() {
    let result = run(genuine: { _ in true }) { fd in
      _ = writeAll(fd, HELLO_LINE + LIST_LINE + LIST_LINE)
    }
    XCTAssertEqual(result.reply, "{\"ok\":true}\n{\"ok\":true,\"secrets\":[]}\n")
    XCTAssertEqual(result.handled, 1)
    XCTAssertEqual(result.checks, 3)
  }

  func testASecondHelloOnTheConnectionIsRefused() {
    let result = run(genuine: { _ in true }) { fd in
      _ = writeAll(fd, HELLO_LINE + HELLO_LINE + LIST_LINE)
    }
    XCTAssertEqual(result.reply, "{\"ok\":true}\n{\"ok\":false}\n")
    XCTAssertEqual(result.handled, 0)
  }

  func testThePeerIsCheckedAgainAfterTheLineThatFollowsTheHello() {
    let result = run(genuine: { $0 <= 2 }) { fd in
      _ = writeAll(fd, HELLO_LINE + LIST_LINE)
    }
    XCTAssertEqual(result.reply, "{\"ok\":true}\n{\"ok\":false,\"reason\":\"denied\"}\n")
    XCTAssertEqual(result.handled, 0)
  }

  func testATestModeIssuerTakesAValueOnlyFromARequestThatSaysItIsATest() {
    let unmarked = run(testMode: true, genuine: { _ in true }) { fd in
      _ = writeAll(fd, HELLO_LINE + ADD_LINE)
    }
    XCTAssertEqual(unmarked.reply, "{\"ok\":true,\"test\":true}\n{\"ok\":false,\"reason\":\"denied\",\"test\":true}\n")
    XCTAssertEqual(unmarked.handled, 0)
    let marked = run(testMode: true, genuine: { _ in true }) { fd in
      _ = writeAll(fd, TEST_ADD_LINE)
    }
    XCTAssertEqual(marked.handled, 1)
    let real = run(genuine: { _ in true }) { fd in
      _ = writeAll(fd, ADD_LINE)
    }
    XCTAssertEqual(real.handled, 1)
  }

  func testThePeerIsCheckedAgainAfterTheLineIsRead() {
    let result = run(genuine: { $0 == 1 }) { fd in
      _ = writeAll(fd, LIST_LINE)
    }
    XCTAssertEqual(result.reply, "{\"ok\":false,\"reason\":\"denied\"}\n")
    XCTAssertEqual(result.checks, 2)
    XCTAssertEqual(result.handled, 0)
    XCTAssertEqual(result.decodedAfterChecks, [])
  }

  func testARefusedPeerIsAnsweredBeforeAnythingIsRead() {
    let result = run(genuine: { _ in false }) { fd in
      _ = writeAll(fd, LIST_LINE)
    }
    XCTAssertEqual(result.reply, "{\"ok\":false,\"reason\":\"denied\"}\n")
    XCTAssertEqual(result.checks, 1)
    XCTAssertEqual(result.handled, 0)
  }

  func testALineOver64KiBIsRefused() {
    let result = run(genuine: { _ in true }) { fd in
      _ = writeAll(fd, Data(repeating: 0x41, count: WIRE_LINE_LIMIT + 8192))
    }
    XCTAssertEqual(result.reply, "{\"ok\":false}\n")
    XCTAssertEqual(result.handled, 0)
  }

  func testABrokenRequestIsRefused() {
    let result = run(genuine: { _ in true }) { fd in
      _ = writeAll(fd, Data("{\"op\":\"steal\"}\n".utf8))
    }
    XCTAssertEqual(result.reply, "{\"ok\":false}\n")
    XCTAssertEqual(result.handled, 0)
  }

  func testASilentPeerIsClosedAfterTheReadTimeout() {
    let started = Date()
    let result = run(timeout: 0.2, genuine: { _ in true }) { _ in }
    XCTAssertEqual(result.reply, "")
    XCTAssertEqual(result.handled, 0)
    XCTAssertLessThan(Date().timeIntervalSince(started), 1)
  }

  func testOnlyAConnectionToANamedSocketCounts() throws {
    let (a, b) = pair()
    defer {
      close(a)
      close(b)
    }
    XCTAssertFalse(isConnectedToNamedSocket(a))
    let path = FileManager.default.temporaryDirectory.appendingPathComponent("pbs-\(getpid()).sock").path
    unlink(path)
    defer { unlink(path) }
    let listener = socket(AF_UNIX, SOCK_STREAM, 0)
    defer { close(listener) }
    var address = sockaddr_un()
    address.sun_family = sa_family_t(AF_UNIX)
    withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: Array(path.utf8)) }
    let size = socklen_t(MemoryLayout<sockaddr_un>.size)
    let bound = withUnsafePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(listener, $0, size) } }
    XCTAssertEqual(bound, 0)
    XCTAssertEqual(listen(listener, 1), 0)
    let client = socket(AF_UNIX, SOCK_STREAM, 0)
    defer { close(client) }
    let connected = withUnsafePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.connect(client, $0, size) } }
    XCTAssertEqual(connected, 0)
    XCTAssertTrue(isConnectedToNamedSocket(client))
    let file = open(path + ".plain", O_WRONLY | O_CREAT, 0o600)
    defer {
      close(file)
      unlink(path + ".plain")
    }
    XCTAssertFalse(isConnectedToNamedSocket(file))
  }

  func testAReaderWithATimeoutSaysItTimedOutAndALongerReplyLimitTakesALongLine() {
    let (client, server) = pair()
    defer {
      close(client)
      close(server)
    }
    setReadTimeout(client, 0.2)
    var reader = LineReader(fd: client, limit: REPLY_LINE_LIMIT)
    let started = Date()
    XCTAssertEqual(reader.next(), .timedOut)
    XCTAssertLessThan(Date().timeIntervalSince(started), 2)
    let long = Data(repeating: 0x61, count: WIRE_LINE_LIMIT + 10) + Data([0x0A])
    Thread.detachNewThread { _ = writeAll(server, long) }
    setReadTimeout(client, 5)
    XCTAssertEqual(reader.next(), .line(long.dropLast()))
    XCTAssertEqual(REPLY_LINE_LIMIT, 64 << 20)
  }

  func testTheClientWaitsLongestForAnIssueThenForPresenceThenForTheRest() {
    XCTAssertEqual(replyWaitSeconds(.issue(IssueRequest(names: ["A"], argv: ["x"], cwd: "/", path: "", lang: nil))), 200)
    for request: WireRequest in [
      .answer(ask: "a", choice: .once), .show(name: "A", lang: nil), .add(name: "A", value: "v", projects: [], lang: nil),
      .set(name: "A", value: "v", lang: nil), .remove(name: "A", lang: nil), .projects(name: "A", projects: [], lang: nil),
    ] {
      XCTAssertEqual(replyWaitSeconds(request), 90)
    }
    for request: WireRequest in [.list, .revoke(grant: "g"), .journal(limit: 1), .asks, .hello] {
      XCTAssertEqual(replyWaitSeconds(request), 10)
    }
  }
}
