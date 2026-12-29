import CryptoKit
import Foundation

private let HASH_CHUNK = 1 << 16

public struct DiskFiles: Files {
  public init() {}

  private func regular(_ path: String) -> Bool {
    var info = stat()
    return stat(path, &info) == 0 && info.st_mode & S_IFMT == S_IFREG
  }

  public func isExecutable(_ path: String) -> Bool {
    regular(path) && access(path, X_OK) == 0
  }

  public func isFile(_ path: String) -> Bool {
    regular(path)
  }

  public func sha256(_ path: String) -> String? {
    guard regular(path), let handle = FileHandle(forReadingAtPath: path) else { return nil }
    defer { try? handle.close() }
    var hasher = SHA256()
    do {
      while let chunk = try handle.read(upToCount: HASH_CHUNK), !chunk.isEmpty {
        hasher.update(data: chunk)
      }
    } catch {
      return nil
    }
    return hasher.finalize().map { String(format: "%02x", $0) }.joined()
  }

  public func firstLine(_ path: String, limit: Int) -> String? {
    let fd = open(path, O_RDONLY | O_NONBLOCK | O_CLOEXEC)
    guard fd >= 0 else { return nil }
    defer { close(fd) }
    var info = stat()
    guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFREG else { return nil }
    var bytes = [UInt8](repeating: 0, count: limit)
    let count = read(fd, &bytes, limit)
    guard count > 0 else { return nil }
    let head = bytes[0..<count].prefix { $0 != 0x0A }
    return String(decoding: head, as: UTF8.self)
  }

  public func realPath(_ path: String) -> String {
    guard let resolved = realpath(path, nil) else { return path }
    defer { free(resolved) }
    return String(cString: resolved)
  }
}

public struct SystemClock: Clock {
  public init() {}

  public func now() -> Date { Date() }

  public func sleep(seconds: Double) async {
    try? await Task.sleep(nanoseconds: UInt64(max(0, seconds) * 1_000_000_000))
  }
}
