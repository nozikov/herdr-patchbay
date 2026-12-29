import CryptoKit
import Foundation

public protocol Files {
  func isExecutable(_ path: String) -> Bool
  func isFile(_ path: String) -> Bool
  func sha256(_ path: String) -> String?
  func realPath(_ path: String) -> String
  func firstLine(_ path: String, limit: Int) -> String?
}

public let SHEBANG_READ_LIMIT = 256

public enum IdentityError: Error, Equatable {
  case empty
  case notFound(String)
  case unreadable(String)
}

let ALWAYS_GENERAL: Set<String> = [
  "env", "printenv", "cat", "curl", "docker", "uv", "uvx", "npx", "swift", "go", "cargo", "make", "npm", "pnpm", "yarn",
  "bunx", "deno", "bun", "java",
]
let INTERPRETERS: Set<String> = [
  "sh", "bash", "zsh", "node", "python3", "python", "ruby", "perl", "php", "osascript", "pwsh", "nodejs", "lua", "tclsh",
  "awk",
]
public let DISPLAY_LIMIT = 4096
private let CUT_MARK: Unicode.Scalar = "\u{2026}"

func displayOf(_ argv: [String]) -> (text: String, cut: Bool) {
  let joined = argv.joined(separator: " ")
  let scalars = joined.unicodeScalars
  guard scalars.count > DISPLAY_LIMIT else { return (joined, false) }
  var view = String.UnicodeScalarView()
  view.append(contentsOf: scalars.prefix(DISPLAY_LIMIT - 1))
  view.append(CUT_MARK)
  return (String(view), true)
}

private func absolute(_ path: String, cwd: String) -> String {
  let full = path.hasPrefix("/") ? path : cwd + "/" + path
  let parts = full.split(separator: "/", omittingEmptySubsequences: true).filter { $0 != "." }
  return "/" + parts.joined(separator: "/")
}

private func family(_ path: String) -> String {
  var name = (path as NSString).lastPathComponent
  while let last = name.last, last.isNumber || last == "." { name.removeLast() }
  return name
}

func neverWritten(_ grant: Grant) -> Bool {
  ALWAYS_GENERAL.contains(family(grant.file)) || (grant.exeSha256 == nil && grant.argvSha256 == nil)
}

private func belongs(_ found: String, _ real: String, to names: Set<String>) -> Bool {
  names.contains(family(found)) || names.contains(family(real))
}

private func findExecutable(_ name: String, cwd: String, path: String, files: Files) -> String? {
  if name.contains("/") {
    let candidate = absolute(name, cwd: cwd)
    return files.isExecutable(candidate) ? candidate : nil
  }
  for dir in path.split(separator: ":").map(String.init) where !dir.isEmpty {
    let candidate = absolute(dir + "/" + name, cwd: cwd)
    if files.isExecutable(candidate) { return candidate }
  }
  return nil
}

private func findScript(_ args: ArraySlice<String>, cwd: String, files: Files) -> String? {
  guard let first = args.first, !first.hasPrefix("-") else { return nil }
  let candidate = absolute(first, cwd: cwd)
  return files.isFile(candidate) ? files.realPath(candidate) : nil
}

public func identify(argv: [String], cwd: String, path: String, files: Files) throws -> CommandIdentity {
  guard let first = argv.first, !first.isEmpty else { throw IdentityError.empty }
  guard let found = findExecutable(first, cwd: cwd, path: path, files: files) else {
    throw IdentityError.notFound(first)
  }
  let exe = files.realPath(found)
  let display = displayOf(argv)
  let isInterpreter = belongs(found, exe, to: INTERPRETERS)
  if let line = files.firstLine(exe, limit: SHEBANG_READ_LIMIT), line.hasPrefix(SHEBANG) {
    guard !isInterpreter else { return try generalFile(exe, display: display, files: files) }
    return try shebangIdentity(exe, line: line, argv: argv, cwd: cwd, path: path, files: files, display: display)
  }
  let script = isInterpreter ? findScript(argv.dropFirst(), cwd: cwd, files: files) : nil
  let file = script ?? exe
  guard let hash = files.sha256(file) else { throw IdentityError.unreadable(file) }
  var exeHash: String?
  if script != nil {
    guard let interpreterHash = files.sha256(exe) else { throw IdentityError.unreadable(exe) }
    exeHash = interpreterHash
  }
  let general = belongs(found, exe, to: ALWAYS_GENERAL) || (isInterpreter && script == nil)
  return CommandIdentity(
    exe: exe, script: script, sha256: hash, display: display.text, general: general, exeSha256: exeHash,
    displayCut: display.cut, argvSha256: script == nil && !general ? argvHash(argv) : nil)
}

private let SHEBANG = "#!"
private let ENV_PROGRAM = "/usr/bin/env"

private func shebangInterpreter(_ line: String, cwd: String, path: String, files: Files) -> String? {
  let parts = line.dropFirst(SHEBANG.count).split(whereSeparator: { $0 == " " || $0 == "\t" }).map(String.init)
  guard let first = parts.first, first.hasPrefix("/") else { return nil }
  if parts.count == 1 {
    return files.isExecutable(first) ? files.realPath(first) : nil
  }
  guard first == ENV_PROGRAM, parts.count == 2, let name = parts.last, !name.hasPrefix("-"), !name.contains("="),
    !name.contains("/"), let found = findExecutable(name, cwd: cwd, path: path, files: files)
  else { return nil }
  return files.realPath(found)
}

private func generalFile(_ file: String, display: (text: String, cut: Bool), files: Files) throws -> CommandIdentity {
  guard let hash = files.sha256(file) else { throw IdentityError.unreadable(file) }
  return CommandIdentity(exe: file, script: nil, sha256: hash, display: display.text, general: true, displayCut: display.cut)
}

private func shebangIdentity(
  _ file: String, line: String, argv: [String], cwd: String, path: String, files: Files, display: (text: String, cut: Bool)
) throws -> CommandIdentity {
  guard let interpreter = shebangInterpreter(line, cwd: cwd, path: path, files: files),
    !ALWAYS_GENERAL.contains(family(interpreter)),
    files.firstLine(interpreter, limit: SHEBANG_READ_LIMIT)?.hasPrefix(SHEBANG) != true
  else { return try generalFile(file, display: display, files: files) }
  guard let hash = files.sha256(file) else { throw IdentityError.unreadable(file) }
  guard let interpreterHash = files.sha256(interpreter) else { throw IdentityError.unreadable(interpreter) }
  return CommandIdentity(
    exe: interpreter, script: file, sha256: hash, display: display.text, general: false, exeSha256: interpreterHash,
    launch: [interpreter, file] + argv.dropFirst(), displayCut: display.cut)
}

public func argvHash(_ argv: [String]) -> String {
  SHA256.hash(data: Data(argv.joined(separator: "\0").utf8)).map { String(format: "%02x", $0) }.joined()
}
