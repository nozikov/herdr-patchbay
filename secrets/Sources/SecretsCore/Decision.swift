import Foundation

public func validName(_ s: String) -> Bool {
  let scalars = Array(s.unicodeScalars)
  guard (1...64).contains(scalars.count) else { return false }
  let upper: ClosedRange<Unicode.Scalar> = "A"..."Z"
  let digit: ClosedRange<Unicode.Scalar> = "0"..."9"
  guard upper.contains(scalars[0]) else { return false }
  return scalars.dropFirst().allSatisfy { upper.contains($0) || digit.contains($0) || $0 == "_" }
}

private func inScope(_ projects: [String], _ project: String?) -> Bool {
  guard !projects.isEmpty else { return true }
  guard let project else { return false }
  return projects.contains(project)
}

private func matches(_ grant: Grant, name: String, who: CommandIdentity) -> Bool {
  grant.name == name && grant.file == who.file && grant.argvSha256 == who.argvSha256
}

private func pinsTheSameContent(_ grant: Grant, _ who: CommandIdentity) -> Bool {
  grant.sha256 == who.sha256 && grant.exeSha256 == who.exeSha256
}

func sameCommand(_ grant: Grant, _ other: Grant) -> Bool {
  grant.name == other.name && grant.file == other.file && grant.argvSha256 == other.argvSha256
}

public func decide(name: String, who: CommandIdentity, project: String?, state: State, exists: Bool) -> Verdict {
  guard exists, let projects = state.scopes[name] else { return .refuse(.unknown) }
  guard inScope(projects, project) else { return .refuse(.outOfScope) }
  let allowAlways = !who.general && !who.displayCut
  guard allowAlways else { return .ask(changed: false, allowAlways: false) }
  let granted = state.grants.filter { matches($0, name: name, who: who) }
  guard !granted.isEmpty else { return .ask(changed: false, allowAlways: allowAlways) }
  return granted.contains { pinsTheSameContent($0, who) } ? .give : .ask(changed: true, allowAlways: allowAlways)
}

public func granting(_ state: State, name: String, who: CommandIdentity, project: String?) -> State {
  var next = state
  next.grants.removeAll { matches($0, name: name, who: who) }
  next.grants.append(
    Grant(
      id: UUID().uuidString, name: name, file: who.file, sha256: who.sha256, project: project, exeSha256: who.exeSha256,
      argvSha256: who.argvSha256, display: shownCommand(who.display)))
  return next
}
