import Foundation
import SecretsCore

if (0...2).contains(where: isConnectedToNamedSocket) { exit(EX_USAGE) }

let commands: [String: ([String]) -> Int32] = [
  "add": runAdd,
  "adopt": runAdopt,
  "answer": runAnswer,
  "asks": runAsks,
  "daemon": runDaemon,
  "journal": runJournal,
  "list": runList,
  "projects": runProjects,
  "remove": runRemove,
  "revoke": runRevoke,
  "run": runRun,
  "set": runSet,
  "show": runShow,
  "var": runVar,
  "var-add": runVarAdd,
  "var-remove": runVarRemove,
  "var-set": runVarSet,
  "vars": runVars,
]

let arguments = Array(CommandLine.arguments.dropFirst())
guard let name = arguments.first, let command = commands[name] else {
  fail("usage: patchbay-secret <\(commands.keys.sorted().joined(separator: "|"))> … (see docs/scripts.md)")
  exit(EX_USAGE)
}
exit(command(Array(arguments.dropFirst())))
