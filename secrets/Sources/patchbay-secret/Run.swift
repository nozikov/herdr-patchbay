import Foundation
import SecretsCore

private let FALLBACK_SEARCH_PATH = "/usr/bin:/bin:/usr/sbin:/sbin"
private let EX_CANNOT_EXECUTE: Int32 = 126

private func cStrings(_ items: [String]) -> [UnsafeMutablePointer<CChar>?] {
  items.map { strdup($0) } + [nil]
}

private let CANNOT_BE_PUT = "cannot be put into an environment"

private func environment(_ request: IssueRequest, values: [String: String], variables given: [String: String]) -> [String: String]? {
  var variables = ProcessInfo.processInfo.environment.filter { !loadsCode($0.key) }
  for name in given.keys.sorted() {
    guard let value = given[name], variableNameAllowed(name), values[name] == nil, !value.contains("\0") else {
      refusal(name, CANNOT_BE_PUT)
      return nil
    }
    variables[name] = value
  }
  variables[RUN_VARIABLES_NAME] = given.keys.sorted().joined(separator: ",")
  for (name, value) in values {
    guard request.names.contains(name), validName(name), !cannotBeGiven(name), !value.contains("\0") else {
      refusal(name, CANNOT_BE_PUT)
      return nil
    }
    variables[name] = value
  }
  if let home = accountHome() { variables[HOME_VARIABLE] = home }
  variables.merge(CHILD_SETTINGS) { _, setting in setting }
  return variables
}

private func launch(
  _ exe: String, _ request: IssueRequest, values: [String: String], variables given: [String: String], argv: [String]
) -> Int32 {
  guard let variables = environment(request, values: values, variables: given) else { return EX_REFUSED }
  let args = cStrings(argv)
  let env = cStrings(variables.map { $0.key + "=" + $0.value })
  execve(exe, args, env)
  let code = errno
  fail("cannot run \(exe): \(String(cString: strerror(code)))")
  return code == ENOENT ? EX_COMMAND_NOT_FOUND : EX_CANNOT_EXECUTE
}

private func issueRequest(_ args: [String]) throws -> (IssueRequest, DataFolder) {
  guard let split = args.firstIndex(of: "--") else { throw UsageError(message: "run --with NAME[,NAME…] -- <command> [args…]") }
  let parsed = try parse(args[..<split], values: ["data", "lang", "with"])
  let command = Array(args[args.index(after: split)...])
  guard parsed.positional.isEmpty, !command.isEmpty, let with = parsed.values["with"] else {
    throw UsageError(message: "run --with NAME[,NAME…] -- <command> [args…]")
  }
  let names = with.split(separator: ",", omittingEmptySubsequences: false).map(String.init)
  if names.contains(RUN_VARIABLES_NAME) {
    throw UsageError(message: RUN_VARIABLES_NAME + " is set by run itself and is never given as a secret")
  }
  if let blocked = names.first(where: cannotBeGiven) {
    let shown = validName(blocked) ? blocked + " " : ""
    throw UsageError(message: "\(shown)changes how a command finds or loads its code and is never given as a secret")
  }
  let env = ProcessInfo.processInfo.environment
  let request = IssueRequest(
    names: names, argv: command, cwd: FileManager.default.currentDirectoryPath,
    path: env[SEARCH_PATH_VARIABLE] ?? FALLBACK_SEARCH_PATH, lang: try language(parsed))
  return (request, try dataFolder(parsed))
}

func runRun(_ args: [String]) -> Int32 {
  usageGuarded {
    let (request, data) = try issueRequest(args)
    let result = talk(.issue(request), data: data)
    if let code = unreachable(result) { return code }
    guard case .reply(let response, _) = result else { return EX_SOFTWARE }
    switch response {
    case .values(let exe, let values, let argv, let variables):
      return launch(exe, request, values: values, variables: variables, argv: argv ?? request.argv)
    case .notFound(let command):
      fail(command + ": command not found")
      return EX_COMMAND_NOT_FOUND
    case .refused(let name, let reason):
      refusal(name, reason.rawValue)
    default:
      fail("refused")
    }
    return EX_REFUSED
  }
}
