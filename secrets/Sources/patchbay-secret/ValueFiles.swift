import Foundation
import SecretsCore

let VALUE_LIMIT = WIRE_LINE_LIMIT
private let NEWLINE: UInt8 = 0x0A
private let RETURN: UInt8 = 0x0D

func readUpTo(_ fd: Int32, limit: Int) -> Data? {
  var data = Data()
  var chunk = [UInt8](repeating: 0, count: 4096)
  while data.count <= limit {
    let count = read(fd, &chunk, chunk.count)
    if count < 0, errno == EINTR { continue }
    if count < 0 { return nil }
    if count == 0 { return data }
    data.append(contentsOf: chunk[0..<count])
  }
  return nil
}

private func checked(_ value: Data?) throws -> Data {
  guard let value, !value.isEmpty, value.count <= VALUE_LIMIT, String(data: value, encoding: .utf8) != nil else {
    throw UsageError(message: "the value must be UTF-8 text, 1 byte to \(VALUE_LIMIT / 1024) KiB")
  }
  return value
}

func readValueFile(_ path: String) throws -> Data {
  let fd = open(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
  guard fd >= 0 else { throw UsageError(message: "cannot open the value file \(path)") }
  defer { close(fd) }
  var info = stat()
  guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFREG, info.st_uid == getuid() else {
    throw UsageError(message: "the value file must be a regular file of yours: \(path)")
  }
  return try checked(readUpTo(fd, limit: VALUE_LIMIT))
}

private func withoutLastNewline(_ data: Data) -> Data {
  var trimmed = data
  if trimmed.last == NEWLINE { trimmed.removeLast() }
  if trimmed.last == RETURN { trimmed.removeLast() }
  return trimmed
}

private var echoing = termios()
private let RESTORE_SIGNALS = [SIGINT, SIGTERM, SIGHUP, SIGQUIT]

private func restoreEchoAndExit(_ number: Int32) {
  tcsetattr(STDIN_FILENO, TCSAFLUSH, &echoing)
  _exit(128 + number)
}

private func readHidden() throws -> Data? {
  guard tcgetattr(STDIN_FILENO, &echoing) == 0 else { throw UsageError(message: "cannot read the terminal") }
  var hidden = echoing
  hidden.c_lflag &= ~tcflag_t(ECHO)
  let previous = RESTORE_SIGNALS.map { signal($0, restoreEchoAndExit) }
  defer {
    tcsetattr(STDIN_FILENO, TCSAFLUSH, &echoing)
    for (number, handler) in zip(RESTORE_SIGNALS, previous) { signal(number, handler) }
    FileHandle.standardError.write(Data("\n".utf8))
  }
  guard tcsetattr(STDIN_FILENO, TCSAFLUSH, &hidden) == 0 else { throw UsageError(message: "cannot turn the terminal echo off") }
  FileHandle.standardError.write(Data("value: ".utf8))
  return readLine(strippingNewline: true).map { Data($0.utf8) }
}

func readValueStdin() throws -> Data {
  guard isatty(STDIN_FILENO) == 1 else { return try checked(readUpTo(STDIN_FILENO, limit: VALUE_LIMIT).map(withoutLastNewline)) }
  return try checked(try readHidden())
}
