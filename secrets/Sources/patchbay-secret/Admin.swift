import Foundation
import SecretsCore

let COMMON: Set<String> = ["data", "lang"]

func printed(_ result: Talk, expect: (WireResponse) -> Bool) -> Int32 {
  if let code = unreachable(result) { return code }
  guard case .reply(let response, let line) = result else { return EX_SOFTWARE }
  FileHandle.standardOutput.write(line + Data([0x0A]))
  return expect(response) ? 0 : EX_REFUSED
}

func runList(_ args: [String]) -> Int32 {
  usageGuarded {
    let parsed = try parse(args, values: ["data"])
    guard parsed.positional.isEmpty else { throw UsageError(message: "list takes no arguments") }
    return printed(talk(.list, data: try dataFolder(parsed))) {
      guard case .secrets = $0 else { return false }
      return true
    }
  }
}

func runAsks(_ args: [String]) -> Int32 {
  usageGuarded {
    let parsed = try parse(args, values: ["data"])
    guard parsed.positional.isEmpty else { throw UsageError(message: "asks takes no arguments") }
    return printed(talk(.asks, data: try dataFolder(parsed))) {
      guard case .asks = $0 else { return false }
      return true
    }
  }
}

func runJournal(_ args: [String]) -> Int32 {
  usageGuarded {
    let parsed = try parse(args, values: ["data", "limit"])
    guard parsed.positional.isEmpty else { throw UsageError(message: "journal takes no arguments") }
    let limit = try parsed.values["limit"].map { text -> Int in
      guard let number = Int(text), number >= 0 else { throw UsageError(message: "--limit is a whole number") }
      return number
    }
    return printed(talk(.journal(limit: limit ?? JOURNAL_DEFAULT_LIMIT), data: try dataFolder(parsed))) {
      guard case .lines = $0 else { return false }
      return true
    }
  }
}

func runAnswer(_ args: [String]) -> Int32 {
  usageGuarded {
    let parsed = try parse(args, values: COMMON)
    guard parsed.positional.count == 2, let choice = Choice(rawValue: parsed.positional[1]) else {
      throw UsageError(message: "answer <ask-id> once|always|no")
    }
    let result = talk(.answer(ask: parsed.positional[0], choice: choice), data: try dataFolder(parsed))
    guard case .reply(.refused(_, .answered), _) = result else { return finished(result, name: nil) }
    fail("the ask is already answered or gone")
    return EX_ANSWERED
  }
}

let EX_ANSWERED = EX_TEMPFAIL

func runShow(_ args: [String]) -> Int32 {
  usageGuarded {
    let parsed = try parse(args, values: COMMON, switches: ["pipe"])
    let name = try secretName(parsed)
    guard isatty(STDOUT_FILENO) == 1 || parsed.switches.contains("pipe") else {
      throw UsageError(message: "show writes a secret: add --pipe to send it anywhere but a terminal")
    }
    let destination: Destination = isatty(STDOUT_FILENO) == 1 ? .terminal : .pipe
    let tty = destination == .terminal ? ttyname(STDOUT_FILENO).map { String(cString: $0) } : nil
    let request = WireRequest.show(name: name, lang: try language(parsed), destination: destination, tty: tty)
    let result = talk(request, data: try dataFolder(parsed))
    guard case .reply(.value(let value), _) = result else { return finished(result, name: name) }
    FileHandle.standardOutput.write(Data((value + "\n").utf8))
    return 0
  }
}

func runRemove(_ args: [String]) -> Int32 {
  usageGuarded {
    let parsed = try parse(args, values: COMMON)
    let name = try secretName(parsed)
    return finished(talk(.remove(name: name, lang: try language(parsed)), data: try dataFolder(parsed)), name: name)
  }
}

func projectList(_ text: String) -> [String] {
  text.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
}

func runProjects(_ args: [String]) -> Int32 {
  usageGuarded {
    let parsed = try parse(args, values: COMMON)
    let name = try secretName(parsed, count: 2)
    let request = WireRequest.projects(name: name, projects: projectList(parsed.positional[1]), lang: try language(parsed))
    return finished(talk(request, data: try dataFolder(parsed)), name: name)
  }
}

func runRevoke(_ args: [String]) -> Int32 {
  usageGuarded {
    let parsed = try parse(args, values: ["data"])
    guard parsed.positional.count == 1 else { throw UsageError(message: "revoke <grant-id>") }
    return finished(talk(.revoke(grant: parsed.positional[0]), data: try dataFolder(parsed)), name: nil)
  }
}

func runAdd(_ args: [String]) -> Int32 {
  usageGuarded { try sendValue(args, .add) }
}

func runSet(_ args: [String]) -> Int32 {
  usageGuarded { try sendValue(args, .set) }
}

enum ValueKind {
  case add, set, varAdd, varSet
}

private func valueRequest(_ parsed: Parsed, name: String, kind: ValueKind, value: Data, test: Bool) throws -> WireRequest {
  let lang = try language(parsed)
  let source = parsed.values["value-file"].map(shownPath) ?? STDIN_SOURCE
  let text = String(decoding: value, as: UTF8.self)
  let request: WireRequest
  switch kind {
  case .add:
    request = .add(name: name, value: text, projects: projectList(parsed.values["projects"] ?? ""), lang: lang, source: source, test: test)
  case .set: request = .set(name: name, value: text, lang: lang, source: source, test: test)
  case .varAdd: request = .varAdd(name: name, value: text, lang: lang, test: test)
  case .varSet: request = .varSet(name: name, value: text, lang: lang, test: test)
  }
  guard let line = try? wireLine(request), line.count - 1 <= WIRE_LINE_LIMIT else {
    throw UsageError(message: "the value is too long: with its request it must fit in \(WIRE_LINE_LIMIT / 1024) KiB")
  }
  return request
}

func sendValue(_ args: [String], _ kind: ValueKind) throws -> Int32 {
  let parsed = try parse(args, values: COMMON.union(kind == .add ? ["value-file", "projects"] : ["value-file"]), switches: ["value-stdin"])
  let name = try kind == .add || kind == .set ? secretName(parsed) : variableName(parsed)
  _ = try language(parsed)
  let fromFile = parsed.values["value-file"]
  guard (fromFile == nil) == parsed.switches.contains("value-stdin") else {
    throw UsageError(message: "give the value with exactly one of --value-file <path> or --value-stdin")
  }
  let folder = try dataFolder(parsed)
  let value = try fromFile.map(readValueFile) ?? readValueStdin()
  let request = try valueRequest(parsed, name: name, kind: kind, value: value, test: folder.explicit)
  let code = finished(talk(request, data: folder, afterHello: true), name: name)
  if code == 0, let fromFile { unlink(fromFile) }
  return code
}

private func shownPath(_ path: String) -> String {
  let full = path.hasPrefix("/") ? path : FileManager.default.currentDirectoryPath + "/" + path
  return accountHome().map { tildePath(full, home: $0) } ?? full
}
