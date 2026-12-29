import Foundation

private func folderIdentity(_ path: String) -> (dev_t, ino_t)? {
  var info = stat()
  guard stat(path, &info) == 0, info.st_mode & S_IFMT == S_IFDIR else { return nil }
  return (info.st_dev, info.st_ino)
}

public func isTestFolder(_ path: String, realCandidates: [String]) -> Bool {
  var info = stat()
  guard stat(path, &info) == 0, info.st_mode & S_IFMT == S_IFDIR, info.st_uid == getuid() else { return false }
  return !realCandidates.contains { candidate in
    guard let real = folderIdentity(candidate) else { return false }
    return real == (info.st_dev, info.st_ino)
  }
}

public func isRealFolder(_ path: String, realCandidates: [String]) -> Bool {
  guard let folder = folderIdentity(path) else { return false }
  return realCandidates.contains { candidate in
    guard let real = folderIdentity(candidate) else { return false }
    return real == folder
  }
}
