import Foundation
import SecretsCore

let SOCKET_NAME = "issuer.sock"
let HANDOVER_SOCKET_NAME = "handover.sock"
let PROGRAM_IN_BUNDLE = "Patchbay.app/Contents/MacOS/patchbay-secret"
let JOURNAL_NAME = "journal.jsonl"
let RETIRED_NAME = "retired.json"
let CONFIG_NAME = "config.json"
let VARS_SCRIPT_NAME = "vars.sh"

struct UsageError: Error {
  let message: String
}

func fail(_ message: String) {
  FileHandle.standardError.write(Data(("patchbay-secret: " + message + "\n").utf8))
}

struct Parsed {
  var positional: [String] = []
  var values: [String: String] = [:]
  var switches: Set<String> = []
}

private let OPTION_NAME_LIMIT = 24

private func shown(_ arg: String) -> String {
  let name = arg.dropFirst(2)
  let plain = (1...OPTION_NAME_LIMIT).contains(name.count) && name.allSatisfy { ("a"..."z").contains($0) || $0 == "-" }
  return plain ? "unknown option \(arg)" : "an unknown option"
}

func parse(_ args: some Sequence<String>, values: Set<String>, switches: Set<String> = []) throws -> Parsed {
  var parsed = Parsed()
  var rest = Array(args)[...]
  while let arg = rest.popFirst() {
    guard arg.hasPrefix("--") else {
      parsed.positional.append(arg)
      continue
    }
    let key = String(arg.dropFirst(2))
    if switches.contains(key) {
      parsed.switches.insert(key)
      continue
    }
    guard values.contains(key) else { throw UsageError(message: shown(arg)) }
    guard let value = rest.popFirst() else { throw UsageError(message: "\(arg) needs a value") }
    parsed.values[key] = value
  }
  return parsed
}

func flags(_ args: [String], allowed: Set<String>) throws -> [String: String] {
  let parsed = try parse(args, values: allowed)
  guard parsed.positional.isEmpty else { throw UsageError(message: "unexpected argument") }
  return parsed.values
}

func usageGuarded(_ body: () throws -> Int32) -> Int32 {
  do {
    return try body()
  } catch let error as UsageError {
    fail(error.message)
    return EX_USAGE
  } catch {
    fail("failed")
    return EX_SOFTWARE
  }
}

func homeFolder() -> String {
  ProcessInfo.processInfo.environment["HOME"] ?? NSHomeDirectory()
}

func literalDefaultData() -> String {
  homeFolder() + DEFAULT_DATA_UNDER_HOME
}

private let DEFAULT_DATA_UNDER_HOME = "/.config/herdr-app/data/patchbay"

func accountHome() -> String? {
  guard let entry = getpwuid(getuid()), let dir = entry.pointee.pw_dir else { return nil }
  return String(cString: dir)
}

func realDataCandidates() -> [String] {
  [defaultData(), literalDefaultData()] + (accountHome().map { [$0 + DEFAULT_DATA_UNDER_HOME] } ?? [])
}

func isTestFolder(_ path: String) -> Bool {
  SecretsCore.isTestFolder(path, realCandidates: realDataCandidates())
}

func accountData() -> String? {
  accountHome().map { $0 + DEFAULT_DATA_UNDER_HOME }
}

func isAccountDataFolder(_ path: String) -> Bool {
  SecretsCore.isRealFolder(path, realCandidates: accountData().map { [$0] } ?? [])
}

func isAccountAppHome(_ appHome: String) -> Bool {
  accountHome().map { appHome == $0 + "/.config/herdr-app" } == true || isAccountDataFolder(appHome + "/data/patchbay")
}

func customAppHome() -> String? {
  ProcessInfo.processInfo.environment["HERDR_APP_HOME"].flatMap { $0.isEmpty ? nil : $0 }
}

func defaultData() -> String {
  (customAppHome() ?? homeFolder() + "/.config/herdr-app") + "/data/patchbay"
}

struct Paths {
  let data: String

  var secrets: String { data + "/secrets" }
  var socket: String { secrets + "/" + SOCKET_NAME }
  var journal: String { secrets + "/" + JOURNAL_NAME }
  var varsScript: String { secrets + "/" + VARS_SCRIPT_NAME }
  var retired: String { secrets + "/" + RETIRED_NAME }
  var legacyIncoming: String { secrets + "/incoming" }
  var asks: String { data + "/secret-asks" }
  var config: String { data + "/" + CONFIG_NAME }
  var handoverSocket: String { secrets + "/" + HANDOVER_SOCKET_NAME }
  var bin: String { secrets + "/bin" }
  var installedProgram: String { bin + "/" + PROGRAM_IN_BUNDLE }
  var stagedProgram: String { bin + "/new/" + PROGRAM_IN_BUNDLE }
  var previousFolder: String { bin + "/previous" }
}
