import Foundation

public let PRIVATE_FOLDER_MODE: mode_t = 0o700
public let PRIVATE_FILE_MODE: mode_t = 0o600

public struct PrivateFileError: Error, Equatable {
  public let path: String
  public let code: Int32
}

private func failure(_ path: String) -> PrivateFileError { PrivateFileError(path: path, code: errno) }

public func makePrivateFolder(_ path: String) throws {
  let parent = (path as NSString).deletingLastPathComponent
  var info = stat()
  if lstat(path, &info) != 0 {
    if !parent.isEmpty, parent != path, lstat(parent, &info) != 0 { try makePrivateFolder(parent) }
    guard mkdir(path, PRIVATE_FOLDER_MODE) == 0 || errno == EEXIST else { throw failure(path) }
    guard lstat(path, &info) == 0 else { throw failure(path) }
  }
  guard info.st_mode & S_IFMT == S_IFDIR, info.st_uid == getuid() else { throw PrivateFileError(path: path, code: ENOTDIR) }
  guard chmod(path, PRIVATE_FOLDER_MODE) == 0 else { throw failure(path) }
}

public func writePrivateFile(_ path: String, _ data: Data) throws {
  unlink(path)
  let fd = open(path, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, PRIVATE_FILE_MODE)
  guard fd >= 0 else { throw failure(path) }
  defer { close(fd) }
  guard fchmod(fd, PRIVATE_FILE_MODE) == 0, writeAll(fd, data) else {
    unlink(path)
    throw failure(path)
  }
}

public func writeAll(_ fd: Int32, _ data: Data) -> Bool {
  data.withUnsafeBytes { raw -> Bool in
    guard let base = raw.baseAddress else { return true }
    var offset = 0
    while offset < raw.count {
      let written = write(fd, base + offset, raw.count - offset)
      if written < 0, errno == EINTR { continue }
      guard written > 0 else { return false }
      offset += written
    }
    return true
  }
}
