import Foundation

public let READ_TIMEOUT_SECONDS: Double = 10
private let READ_CHUNK = 4096

public let REPLY_LINE_LIMIT = 64 * 1024 * 1024

public enum ReadLine: Equatable {
  case line(Data)
  case tooLong
  case closed
  case timedOut
}

public struct LineReader {
  let fd: Int32
  let limit: Int
  private var buffer = Data()

  public init(fd: Int32, limit: Int = WIRE_LINE_LIMIT) {
    self.fd = fd
    self.limit = limit
  }

  public mutating func next() -> ReadLine {
    while true {
      if let end = buffer.firstIndex(of: 0x0A) {
        let line = buffer[buffer.startIndex..<end]
        buffer.removeSubrange(buffer.startIndex...end)
        return line.count > limit ? .tooLong : .line(Data(line))
      }
      guard buffer.count <= limit else { return .tooLong }
      var chunk = [UInt8](repeating: 0, count: READ_CHUNK)
      let count = read(fd, &chunk, READ_CHUNK)
      if count < 0, errno == EINTR { continue }
      if count < 0, errno == EAGAIN || errno == EWOULDBLOCK { return .timedOut }
      guard count > 0 else { return .closed }
      buffer.append(contentsOf: chunk[0..<count])
    }
  }
}

public func setOption(_ fd: Int32, _ option: Int32, _ value: Int32) {
  var on = value
  setsockopt(fd, SOL_SOCKET, option, &on, socklen_t(MemoryLayout<Int32>.size))
}

public func closeOnExec(_ fd: Int32) {
  _ = fcntl(fd, F_SETFD, FD_CLOEXEC)
}

public func unixStreamSocket() -> Int32? {
  let fd = socket(AF_UNIX, SOCK_STREAM, 0)
  guard fd >= 0 else { return nil }
  closeOnExec(fd)
  setOption(fd, SO_NOSIGPIPE, 1)
  return fd
}

public func setReadTimeout(_ fd: Int32, _ seconds: Double) {
  var limit = timeval(tv_sec: Int(seconds), tv_usec: Int32((seconds - seconds.rounded(.down)) * 1_000_000))
  setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &limit, socklen_t(MemoryLayout<timeval>.size))
}

private final class Box<T> {
  var value: T?
}

private func blocking<T>(_ body: @escaping () async -> T) -> T {
  let done = DispatchSemaphore(value: 0)
  let box = Box<T>()
  Task {
    box.value = await body()
    done.signal()
  }
  done.wait()
  return box.value!
}

@discardableResult
private func reply(_ fd: Int32, _ response: WireResponse, test: Bool) -> Bool {
  guard let line = try? wireLine(MarkedResponse(response, test: test)) else { return false }
  return writeAll(fd, line)
}

public struct Requester: Equatable {
  public let parent: String?
  public let terminal: String?
  public let program: String?

  public init(parent: String? = nil, terminal: String? = nil, program: String? = nil) {
    self.parent = parent
    self.terminal = terminal
    self.program = program
  }
}

public struct Delivery {
  public let recheck: Bool
  public let delivered: (WireResponse, Requester) -> Void

  public init(recheck: Bool = false, delivered: @escaping (WireResponse, Requester) -> Void = { _, _ in }) {
    self.recheck = recheck
    self.delivered = delivered
  }

  public static let plain = Delivery()
}

public func serveConnection(
  _ fd: Int32, isGenuine: (Int32) -> Bool, readTimeout: Double, decode: (Data) throws -> WireRequest = decodeRequest,
  requesterOf: (Int32) -> Requester = { _ in Requester() }, testMode: Bool = false, delivery: Delivery = .plain,
  handle: @escaping (WireRequest, Requester) async -> WireResponse
) {
  defer { close(fd) }
  closeOnExec(fd)
  setOption(fd, SO_NOSIGPIPE, 1)
  setReadTimeout(fd, readTimeout)
  guard isGenuine(fd) else {
    reply(fd, .denied, test: testMode)
    return
  }
  func requestOf(_ read: ReadLine) -> WireRequest? {
    switch read {
    case .closed, .timedOut:
      return nil
    case .tooLong:
      reply(fd, .ok(false), test: testMode)
      return nil
    case .line(let line):
      guard isGenuine(fd) else {
        reply(fd, .denied, test: testMode)
        return nil
      }
      guard let request = try? decode(line) else {
        reply(fd, .ok(false), test: testMode)
        return nil
      }
      return request
    }
  }
  var reader = LineReader(fd: fd)
  guard var request = requestOf(reader.next()) else { return }
  if request == WireRequest.hello {
    reply(fd, .ok(true), test: testMode)
    guard let next = requestOf(reader.next()) else { return }
    guard next != WireRequest.hello else {
      reply(fd, .ok(false), test: testMode)
      return
    }
    request = next
  }
  guard valueAllowed(request, testMode: testMode) else {
    reply(fd, .denied, test: testMode)
    return
  }
  let requester = requesterOf(fd)
  let response = blocking { await handle(request, requester) }
  let sent = delivery.recheck && !isGenuine(fd) ? WireResponse.denied : response
  if reply(fd, sent, test: testMode) { delivery.delivered(sent, requester) }
}

public func isConnectedToNamedSocket(_ fd: Int32) -> Bool {
  var info = stat()
  guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFSOCK else { return false }
  var address = sockaddr_storage()
  var length = socklen_t(MemoryLayout<sockaddr_storage>.size)
  let status = withUnsafeMutablePointer(to: &address) {
    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { getpeername(fd, $0, &length) }
  }
  guard status == 0 else { return errno != ENOTCONN }
  guard address.ss_family == sa_family_t(AF_UNIX) else { return false }
  let pathOffset = MemoryLayout<sockaddr_un>.offset(of: \sockaddr_un.sun_path) ?? 2
  guard Int(length) > pathOffset else { return false }
  return withUnsafeBytes(of: &address) { $0[pathOffset] != 0 }
}
