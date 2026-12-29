import Foundation
import SecretsCore

private let AUDIT_TOKEN_PID_INDEX = 5

private func peerPid(_ fd: Int32) -> pid_t? {
  guard let token = auditToken(fd) else { return nil }
  let words = token.withUnsafeBytes { Array($0.bindMemory(to: UInt32.self)) }
  return words.count > AUDIT_TOKEN_PID_INDEX ? pid_t(bitPattern: words[AUDIT_TOKEN_PID_INDEX]) : nil
}

private func bsdInfo(_ pid: pid_t) -> proc_bsdinfo? {
  var info = proc_bsdinfo()
  let size = Int32(MemoryLayout<proc_bsdinfo>.size)
  guard proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, size) == size else { return nil }
  return info
}

private func procArgs(_ pid: pid_t) -> Data? {
  var limit: Int32 = 0
  var limitSize = MemoryLayout<Int32>.size
  var argmax: [Int32] = [CTL_KERN, KERN_ARGMAX]
  guard sysctl(&argmax, 2, &limit, &limitSize, nil, 0) == 0, limit > 0 else { return nil }
  var buffer = [UInt8](repeating: 0, count: Int(limit))
  var size = buffer.count
  var name: [Int32] = [CTL_KERN, KERN_PROCARGS2, pid]
  guard sysctl(&name, 3, &buffer, &size, nil, 0) == 0 else { return nil }
  return Data(buffer[0..<size])
}

private func ancestorEnvironments(from pid: pid_t) -> [[String: String]] {
  var environments: [[String: String]] = []
  var current = pid
  for _ in 0..<ANCESTRY_LIMIT {
    guard current > 1, let info = bsdInfo(current), info.pbi_uid == getuid(), info.pbi_ruid == getuid() else { break }
    environments.append(procArgs(current).flatMap { environmentOf(procArgs: $0) } ?? [:])
    current = pid_t(info.pbi_ppid)
  }
  return environments
}

func requesterTerminal(_ fd: Int32) -> String? {
  peerPid(fd).flatMap { outermostTerminal(ancestorEnvironments(from: $0)) }
}

func requester(_ fd: Int32) -> Requester {
  Requester(parent: parentProgram(fd), terminal: requesterTerminal(fd))
}

func parentProgram(_ fd: Int32) -> String? {
  guard let pid = peerPid(fd), let info = bsdInfo(pid) else { return nil }
  var path = [CChar](repeating: 0, count: Int(MAXPATHLEN) * 4)
  guard proc_pidpath(pid_t(info.pbi_ppid), &path, UInt32(path.count)) > 0 else { return nil }
  let full = String(cString: path)
  return accountHome().map { tildePath(full, home: $0) } ?? full
}

func resolved(_ path: String) -> String? {
  guard let real = realpath(path, nil) else { return nil }
  defer { free(real) }
  return String(cString: real)
}

func ownedRegularFile(_ path: String) -> Bool {
  var info = stat()
  return lstat(path, &info) == 0 && info.st_mode & S_IFMT == S_IFREG && info.st_uid == getuid()
}

func fileEntry(_ path: String) -> FileEntry? {
  var info = stat()
  guard lstat(path, &info) == 0 else { return nil }
  let kind = info.st_mode & S_IFMT
  return FileEntry(isLink: kind == S_IFLNK, isRegular: kind == S_IFREG, ownedByUs: info.st_uid == getuid())
}

func handoverAsker(_ fd: Int32, paths: Paths) -> String? {
  guard let data = resolved(paths.data), let peer = peerCode(fd: fd) else { return nil }
  let staged = Paths(data: data).stagedProgram
  let facts = StagedAskerFacts(
    runningPath: codePath(peer).flatMap(resolved), stagedPath: staged, staged: fileEntry(staged), program: programFacts(peer, file: staged))
  guard stagedAskerAccepted(facts) else { return nil }
  return accountHome().map { tildePath(staged, home: $0) } ?? staged
}

func handoverRequester(_ fd: Int32, paths: Paths) -> Requester {
  Requester(parent: parentProgram(fd), terminal: requesterTerminal(fd), program: handoverAsker(fd, paths: paths))
}
