import Foundation

public let JOURNAL_READ_LIMIT = 1 << 20

private func tail(_ path: String) -> Data? {
  let fd = open(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
  guard fd >= 0 else { return nil }
  defer { close(fd) }
  var info = stat()
  guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFREG, info.st_uid == getuid() else { return nil }
  let start = max(0, Int(info.st_size) - JOURNAL_READ_LIMIT)
  guard lseek(fd, off_t(start), SEEK_SET) == off_t(start) else { return nil }
  let data = FileHandle(fileDescriptor: fd, closeOnDealloc: false).readData(ofLength: JOURNAL_READ_LIMIT)
  guard start > 0, let firstBreak = data.firstIndex(of: 0x0A) else { return data }
  return data.suffix(from: data.index(after: firstBreak))
}

public final class JournalFile {
  private let path: String
  private let lock = NSLock()

  public init(path: String) {
    self.path = path
  }

  public func append(_ line: JournalLine) {
    guard var data = try? JSONEncoder().encode(line) else { return }
    data.append(0x0A)
    lock.withLock {
      guard (try? makePrivateFolder((path as NSString).deletingLastPathComponent)) != nil else { return }
      let fd = open(path, O_WRONLY | O_CREAT | O_APPEND | O_NOFOLLOW | O_CLOEXEC, PRIVATE_FILE_MODE)
      guard fd >= 0 else { return }
      defer { close(fd) }
      fchmod(fd, PRIVATE_FILE_MODE)
      _ = writeAll(fd, data)
    }
  }

  public func lastGiven() -> [String: Double] {
    var latest: [String: Double] = [:]
    for line in last(Int.max) where line.result == GIVEN {
      latest[line.name] = max(latest[line.name] ?? line.at, line.at)
    }
    return latest
  }

  public func last(_ limit: Int) -> [JournalLine] {
    guard limit > 0 else { return [] }
    let text: Data? = lock.withLock { tail(path) }
    guard let text else { return [] }
    let decoder = JSONDecoder()
    return text.split(separator: 0x0A).suffix(limit).compactMap { try? decoder.decode(JournalLine.self, from: Data($0)) }
  }
}
