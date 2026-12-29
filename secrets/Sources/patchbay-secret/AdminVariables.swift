import Foundation
import SecretsCore

func variableName(_ parsed: Parsed) throws -> String {
  guard parsed.positional.count == 1, let name = parsed.positional.first else {
    throw UsageError(message: "wrong number of arguments")
  }
  guard validName(name) else {
    throw UsageError(message: "a variable is named A-Z first, then A-Z, 0-9 or _, up to 64")
  }
  return name
}

private func sayOff(_ result: Talk, lang: String) {
  switch result {
  case .reply(.variables(_, off: true), _), .reply(.refused(_, .off), _): fail(variablesOffAdvice(lang: lang))
  default: break
  }
}

func runVars(_ args: [String]) -> Int32 {
  usageGuarded {
    let parsed = try parse(args, values: COMMON)
    guard parsed.positional.isEmpty else { throw UsageError(message: "vars takes no arguments") }
    let lang = try language(parsed)
    let result = talk(.vars, data: try dataFolder(parsed))
    let code = printed(result) {
      guard case .variables(_, off: false) = $0 else { return false }
      return true
    }
    sayOff(result, lang: lang)
    return code
  }
}

func runVar(_ args: [String]) -> Int32 {
  usageGuarded {
    let parsed = try parse(args, values: COMMON)
    let name = try variableName(parsed)
    let lang = try language(parsed)
    let result = talk(.variable(name: name), data: try dataFolder(parsed))
    guard case .reply(.value(let value), _) = result else {
      let code = finished(result, name: name)
      sayOff(result, lang: lang)
      return code
    }
    FileHandle.standardOutput.write(Data((value + "\n").utf8))
    return 0
  }
}

func runVarAdd(_ args: [String]) -> Int32 {
  usageGuarded { try sendValue(args, .varAdd) }
}

func runVarSet(_ args: [String]) -> Int32 {
  usageGuarded { try sendValue(args, .varSet) }
}

func runVarRemove(_ args: [String]) -> Int32 {
  usageGuarded {
    let parsed = try parse(args, values: COMMON)
    let name = try variableName(parsed)
    return finished(talk(.varRemove(name: name, lang: try language(parsed)), data: try dataFolder(parsed)), name: name)
  }
}
