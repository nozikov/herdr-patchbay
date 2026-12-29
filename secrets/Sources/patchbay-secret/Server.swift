import Foundation
import SecretsCore

private let LISTEN_BACKLOG: Int32 = 16
private let MAX_CONNECTIONS = 64

func unixAddress(_ path: String) -> sockaddr_un? {
  var address = sockaddr_un()
  address.sun_family = sa_family_t(AF_UNIX)
  let bytes = Array(path.utf8)
  let capacity = MemoryLayout.size(ofValue: address.sun_path)
  guard !bytes.isEmpty, bytes.count < capacity else { return nil }
  withUnsafeMutableBytes(of: &address.sun_path) { raw in
    raw.copyBytes(from: bytes)
    raw[bytes.count] = 0
  }
  address.sun_len = UInt8(MemoryLayout<sockaddr_un>.size)
  return address
}

private final class Gate {
  private let lock = NSLock()
  private let limit: Int
  private var open = 0

  init(limit: Int) {
    self.limit = limit
  }

  func enter() -> Bool {
    lock.withLock {
      guard open < limit else { return false }
      open += 1
      return true
    }
  }

  func leave() {
    lock.withLock { open -= 1 }
  }
}

struct ServerError: Error {
  let message: String
}

struct Endpoint {
  let path: String
  let isGenuine: (Int32) -> Bool
  let requesterOf: (Int32) -> Requester
  let handle: (WireRequest, Requester) async -> WireResponse
  var delivery = Delivery.plain
}

private struct Listener {
  let endpoint: Endpoint
  let fd: Int32
  let inode: ino_t
}

private final class Stop {
  private let lock = NSLock()
  private let stopped = DispatchSemaphore(value: 0)
  private var first: ServerError?

  func fail(_ error: ServerError) {
    let isFirst: Bool = lock.withLock {
      guard first == nil else { return false }
      first = error
      return true
    }
    if isFirst { stopped.signal() }
  }

  func wait() -> ServerError {
    stopped.wait()
    return lock.withLock { first ?? ServerError(message: "stopped") }
  }
}

private func unlinkIfOwn(_ path: String, _ inode: ino_t) {
  var info = stat()
  if lstat(path, &info) == 0, info.st_ino == inode { unlink(path) }
}

private func clearStale(_ path: String) throws {
  var info = stat()
  guard lstat(path, &info) == 0 else { return }
  guard info.st_mode & S_IFMT == S_IFSOCK else { throw ServerError(message: "not a socket: \(path)") }
  if let live = connectTo(path) {
    close(live)
    throw ServerError(message: "an issuer already listens on \(path)")
  }
  unlink(path)
}

private func bindAndListen(_ path: String, _ address: sockaddr_un) throws -> (fd: Int32, inode: ino_t) {
  let listener = socket(AF_UNIX, SOCK_STREAM, 0)
  guard listener >= 0 else { throw ServerError(message: "socket failed") }
  closeOnExec(listener)
  var copy = address
  let previous = umask(0o177)
  let bound = withUnsafePointer(to: &copy) {
    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(listener, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
  }
  umask(previous)
  guard bound == 0 else {
    close(listener)
    throw ServerError(message: "bind failed: \(String(cString: strerror(errno)))")
  }
  var info = stat()
  guard chmod(path, PRIVATE_FILE_MODE) == 0, lstat(path, &info) == 0, listen(listener, LISTEN_BACKLOG) == 0 else {
    unlink(path)
    close(listener)
    throw ServerError(message: "listen failed")
  }
  return (listener, info.st_ino)
}

final class Server {
  private let endpoints: [Endpoint]
  private var signals: [DispatchSourceSignal] = []
  private let gate = Gate(limit: MAX_CONNECTIONS)
  private let testMode: Bool

  init(endpoints: [Endpoint], testMode: Bool) {
    self.endpoints = endpoints
    self.testMode = testMode
  }

  func run(listening: () -> Void = {}) throws -> Never {
    signal(SIGPIPE, SIG_IGN)
    let addresses = try endpoints.map { endpoint in
      guard let address = unixAddress(endpoint.path) else { throw ServerError(message: "socket path too long: \(endpoint.path)") }
      return address
    }
    for endpoint in endpoints { try clearStale(endpoint.path) }
    let listeners = try listenAll(addresses)
    listening()
    watchSignals(listeners)
    let stop = Stop()
    for listener in listeners {
      Thread.detachNewThread { [self] in stop.fail(acceptLoop(listener)) }
    }
    let error = stop.wait()
    for listener in listeners { unlinkIfOwn(listener.endpoint.path, listener.inode) }
    throw error
  }

  private func listenAll(_ addresses: [sockaddr_un]) throws -> [Listener] {
    var listeners: [Listener] = []
    do {
      for (endpoint, address) in zip(endpoints, addresses) {
        let (fd, inode) = try bindAndListen(endpoint.path, address)
        listeners.append(Listener(endpoint: endpoint, fd: fd, inode: inode))
      }
    } catch {
      for listener in listeners { unlinkIfOwn(listener.endpoint.path, listener.inode) }
      throw error
    }
    return listeners
  }

  private func acceptLoop(_ listener: Listener) -> ServerError {
    let endpoint = listener.endpoint
    while true {
      let client = accept(listener.fd, nil, nil)
      if client < 0 {
        if errno == EINTR || errno == ECONNABORTED { continue }
        return ServerError(message: "accept failed: \(String(cString: strerror(errno)))")
      }
      closeOnExec(client)
      guard gate.enter() else {
        close(client)
        continue
      }
      Thread.detachNewThread { [gate, testMode] in
        serveConnection(
          client, isGenuine: endpoint.isGenuine, readTimeout: READ_TIMEOUT_SECONDS, requesterOf: endpoint.requesterOf,
          testMode: testMode, delivery: endpoint.delivery, handle: endpoint.handle)
        gate.leave()
      }
    }
  }

  private func watchSignals(_ listeners: [Listener]) {
    let owned = listeners.map { ($0.endpoint.path, $0.inode) }
    for number in [SIGTERM, SIGINT, SIGHUP] {
      signal(number, SIG_IGN)
      let source = DispatchSource.makeSignalSource(signal: number, queue: .global())
      source.setEventHandler {
        for (path, inode) in owned { unlinkIfOwn(path, inode) }
        exit(0)
      }
      source.resume()
      signals.append(source)
    }
  }
}
