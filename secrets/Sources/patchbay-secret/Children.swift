import Foundation
import SecretsCore

struct ChildResult {
  let status: Int32
  var stdout: Data
  let stderr: String
}

private let CHILD_SEARCH_PATH = "PATH=/usr/bin:/bin"
private let DEFAULT_LANG = "en_US.UTF-8"
private let NULL_DEVICE = "/dev/null"
private let EXIT_STATUS_MASK: Int32 = 0x7f
private let READ_CHUNK = 4096

private func childEnvironment() -> [String] {
  let lang = ProcessInfo.processInfo.environment["LANG"].flatMap { $0.isEmpty ? nil : $0 } ?? DEFAULT_LANG
  return [CHILD_SEARCH_PATH, "HOME=" + (accountHome() ?? "/"), "LANG=" + lang]
}

private func cStrings(_ items: [String]) -> [UnsafeMutablePointer<CChar>?] {
  items.map { strdup($0) } + [nil]
}

private func freed(_ items: [UnsafeMutablePointer<CChar>?]) {
  items.forEach { free($0) }
}

private struct Pipes {
  var out: [Int32] = [-1, -1]
  var err: [Int32] = [-1, -1]

  mutating func open() -> Bool {
    guard pipe(&out) == 0 else { return false }
    guard pipe(&err) == 0 else {
      closeAll()
      return false
    }
    (out + err).forEach(closeOnExec)
    return true
  }

  func closeAll() {
    (out + err).filter { $0 >= 0 }.forEach { close($0) }
  }
}

private func spawned(_ program: String, _ args: [String], _ pipes: Pipes) -> pid_t? {
  var actions: posix_spawn_file_actions_t?
  var attributes: posix_spawnattr_t?
  posix_spawn_file_actions_init(&actions)
  posix_spawnattr_init(&attributes)
  defer {
    posix_spawn_file_actions_destroy(&actions)
    posix_spawnattr_destroy(&attributes)
  }
  posix_spawn_file_actions_addopen(&actions, STDIN_FILENO, NULL_DEVICE, O_RDONLY, 0)
  posix_spawn_file_actions_adddup2(&actions, pipes.out[1], STDOUT_FILENO)
  posix_spawn_file_actions_adddup2(&actions, pipes.err[1], STDERR_FILENO)
  posix_spawnattr_setflags(&attributes, Int16(POSIX_SPAWN_CLOEXEC_DEFAULT))
  let argv = cStrings([program] + args)
  let env = cStrings(childEnvironment())
  defer {
    freed(argv)
    freed(env)
  }
  var pid: pid_t = 0
  guard posix_spawn(&pid, program, &actions, &attributes, argv, env) == 0 else { return nil }
  return pid
}

private struct Collected {
  var stdout = Data()
  var stderr = Data()
  var timedOut = false
}

private func remainingMilliseconds(_ end: Date) -> Int32 {
  Int32(max(0, min(Double(Int32.max), end.timeIntervalSinceNow * 1000)))
}

private func drain(_ fd: Int32, into data: inout Data) -> Bool {
  var chunk = [UInt8](repeating: 0, count: READ_CHUNK)
  let count = read(fd, &chunk, READ_CHUNK)
  if count < 0, errno == EINTR { return true }
  guard count > 0 else { return false }
  data.append(contentsOf: chunk[0..<count])
  return true
}

private func collect(out: Int32, err: Int32, until end: Date) -> Collected {
  var collected = Collected()
  var open: [Int32] = [out, err]
  while !open.isEmpty {
    var polled = open.map { pollfd(fd: $0, events: Int16(POLLIN), revents: 0) }
    let ready = poll(&polled, nfds_t(polled.count), remainingMilliseconds(end))
    if ready < 0, errno == EINTR { continue }
    guard ready > 0 else {
      collected.timedOut = true
      return collected
    }
    for entry in polled where entry.revents != 0 {
      let more = entry.fd == out ? drain(out, into: &collected.stdout) : drain(err, into: &collected.stderr)
      if !more { open.removeAll { $0 == entry.fd } }
    }
  }
  return collected
}

private let EXIT_POLL_MICROSECONDS: useconds_t = 10_000

private func exitStatus(_ status: Int32) -> Int32 {
  status & EXIT_STATUS_MASK == 0 ? (status >> 8) & 0xff : EX_UNAVAILABLE
}

private func reaped(_ pid: pid_t, by end: Date) -> Int32? {
  var status: Int32 = 0
  while true {
    let done = waitpid(pid, &status, WNOHANG)
    if done == pid { return exitStatus(status) }
    if done < 0, errno != EINTR { return EX_UNAVAILABLE }
    guard Date() < end else { return nil }
    usleep(EXIT_POLL_MICROSECONDS)
  }
}

private func killed(_ pid: pid_t) {
  kill(pid, SIGKILL)
  var status: Int32 = 0
  while waitpid(pid, &status, 0) < 0, errno == EINTR {}
}

func runChild(_ program: String, _ args: [String], limitSeconds: Double) -> ChildResult {
  var pipes = Pipes()
  guard pipes.open() else { return ChildResult(status: EX_UNAVAILABLE, stdout: Data(), stderr: "cannot open a pipe") }
  guard let pid = spawned(program, args, pipes) else {
    pipes.closeAll()
    return ChildResult(status: EX_UNAVAILABLE, stdout: Data(), stderr: "cannot start \(program)")
  }
  close(pipes.out[1])
  close(pipes.err[1])
  let end = Date().addingTimeInterval(limitSeconds)
  let collected = collect(out: pipes.out[0], err: pipes.err[0], until: end)
  close(pipes.out[0])
  close(pipes.err[0])
  let status = collected.timedOut ? nil : reaped(pid, by: end)
  if status == nil { killed(pid) }
  let stderr = String(decoding: collected.stderr, as: UTF8.self)
  return ChildResult(status: status ?? EX_UNAVAILABLE, stdout: collected.stdout, stderr: stderr)
}
