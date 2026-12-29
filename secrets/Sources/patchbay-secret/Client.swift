import Foundation
import SecretsCore

let EX_REFUSED = EX_NOPERM
let EX_COMMAND_NOT_FOUND: Int32 = 127
let NO_ISSUER = "the issuer is not running"
private let LANGUAGES: Set<String> = ["ru", "en"]

func isLink(_ path: String) -> Bool {
  var info = stat()
  return lstat(path, &info) == 0 && info.st_mode & S_IFMT == S_IFLNK
}

func connectTo(_ socket: String) -> Int32? {
  guard !isLink(socket), let address = unixAddress(socket) else { return nil }
  guard let fd = unixStreamSocket() else { return nil }
  var copy = address
  let status = withUnsafePointer(to: &copy) {
    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
  }
  guard status == 0 else {
    close(fd)
    return nil
  }
  return fd
}

enum Talk {
  case reply(WireResponse, Data)
  case noIssuer
  case notGenuine
  case testIssuer
  case broken
  case linkedSocket
  case slow
}

struct DataFolder {
  let path: String
  let explicit: Bool
}

private func exchange(_ fd: Int32, _ request: WireRequest, _ reader: inout LineReader, data: DataFolder) -> Talk {
  guard let line = try? wireLine(request), writeAll(fd, line) else { return .broken }
  setReadTimeout(fd, replyWaitSeconds(request))
  let read = reader.next()
  if read == .timedOut { return .slow }
  guard case .line(let reply) = read, let response = try? JSONDecoder().decode(WireResponse.self, from: reply)
  else { return .broken }
  guard data.explicit || !fromTestIssuer(reply) else { return .testIssuer }
  return .reply(response, reply)
}

func talk(_ request: WireRequest, data: DataFolder, afterHello: Bool = false) -> Talk {
  let socket = Paths(data: data.path).socket
  guard !isLink(socket) else { return .linkedSocket }
  guard let fd = connectTo(socket) else { return .noIssuer }
  defer { close(fd) }
  guard peerIsThisProgram(fd: fd) else { return .notGenuine }
  var reader = LineReader(fd: fd, limit: REPLY_LINE_LIMIT)
  if afterHello {
    let hello = exchange(fd, .hello, &reader, data: data)
    guard case .reply(.ok(true), _) = hello else { return hello }
  }
  return exchange(fd, request, &reader, data: data)
}

func refusal(_ name: String?, _ text: String) {
  guard let name, validName(name) else {
    fail(text)
    return
  }
  fail(name + ": " + text)
}

func unreachable(_ result: Talk) -> Int32? {
  switch result {
  case .reply: return nil
  case .noIssuer:
    fail(NO_ISSUER)
    return EX_UNAVAILABLE
  case .notGenuine:
    fail("the program on the issuer's socket is not this program")
    return EX_UNAVAILABLE
  case .testIssuer:
    fail("the issuer at this folder runs in test mode")
    return EX_UNAVAILABLE
  case .broken:
    fail("the issuer gave no answer")
    return EX_UNAVAILABLE
  case .linkedSocket:
    fail("the issuer's socket is a symbolic link")
    return EX_UNAVAILABLE
  case .slow:
    fail("the issuer did not answer in time")
    return EX_UNAVAILABLE
  }
}

func finished(_ result: Talk, name: String?) -> Int32 {
  if let code = unreachable(result) { return code }
  guard case .reply(let response, _) = result else { return EX_SOFTWARE }
  switch response {
  case .ok(true):
    return 0
  case .refused(let refused, let reason):
    refusal(refused ?? name, reason.rawValue)
  default:
    refusal(name, "refused")
  }
  return EX_REFUSED
}

func dataFolder(_ parsed: Parsed) throws -> DataFolder {
  if let named = parsed.values["data"] { return DataFolder(path: named, explicit: isTestFolder(named)) }
  if let custom = customAppHome(), !isAccountAppHome(custom) {
    throw UsageError(message: "a custom HERDR_APP_HOME is not supported")
  }
  return DataFolder(path: defaultData(), explicit: false)
}

func language(_ parsed: Parsed) throws -> String {
  if let lang = parsed.values["lang"] {
    guard LANGUAGES.contains(lang) else { throw UsageError(message: "--lang is ru or en") }
    return lang
  }
  return (ProcessInfo.processInfo.environment["LANG"] ?? "").hasPrefix("ru") ? "ru" : "en"
}

func secretName(_ parsed: Parsed, count: Int = 1) throws -> String {
  guard parsed.positional.count == count, let name = parsed.positional.first else {
    throw UsageError(message: "wrong number of arguments")
  }
  guard validName(name) else {
    throw UsageError(message: "a secret is named like a variable: A-Z first, then A-Z, 0-9 or _, up to 64")
  }
  return name
}
