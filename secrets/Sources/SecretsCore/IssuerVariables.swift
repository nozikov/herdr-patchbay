import Foundation

public let CHANGED_BY_PATCHBAY = "Patchbay"
public let CHANGED_BY_UNKNOWN = "unknown"

public func changedBy(_ requester: Requester, home: String) -> String {
  if requester.parent == HERDR_PROGRAM, requester.terminal == nil { return CHANGED_BY_PATCHBAY }
  return requester.parent.map { tildePath($0, home: home) } ?? CHANGED_BY_UNKNOWN
}

public let VARIABLES_OFF_ADVICE_EN =
  "variables are switched off: the store was changed from outside; check the secrets and enter them again, then add the variables again"
public let VARIABLES_OFF_ADVICE_RU =
  "переменные выключены: хранилище изменили снаружи; проверьте секреты и введите их заново, затем добавьте переменные снова"

public func variablesOffAdvice(lang: String?) -> String {
  lang == "ru" ? VARIABLES_OFF_ADVICE_RU : VARIABLES_OFF_ADVICE_EN
}

private func refusal(_ error: Error) -> Reason {
  error is NoSecretError ? .noSecret : .store
}

extension Issuer {
  public func loadVariables() -> ListState? {
    guard let secrets = readableSecrets() else { return nil }
    return try? variables.load(secrets: secrets)
  }

  public func variableList() -> Result<[Variable], Reason> {
    if let held = variables.current { return .success(held) }
    switch loadVariables() {
    case nil: return .failure(.store)
    case .invalid?: return .failure(.off)
    case .valid(let held)?: return .success(held)
    }
  }

  public func variableValue(_ name: String) -> Result<String, Reason> {
    variableList().flatMap { list in
      list.first { $0.name == name }.map { .success($0.value) } ?? .failure(.unknown)
    }
  }

  private func secretNamed(_ name: String) -> Reason? {
    guard let names = try? store.names() else { return .store }
    return names.contains(name) ? .exists : nil
  }

  private func addRefusal(_ name: String, _ value: String) -> Reason? {
    guard variableNameAllowed(name), variableValueAllowed(value) else { return .invalid }
    guard let secrets = readableSecrets() else { return .store }
    if let taken = secretNamed(name) { return taken }
    guard !secrets.isEmpty else { return .noSecret }
    switch variableList() {
    case .failure(.off): return nil
    case .failure(let reason): return reason
    case .success(let list): return list.contains { $0.name == name } ? .exists : nil
    }
  }

  private func changeRefusal(_ name: String, _ value: String?) -> Result<Variable, Reason> {
    guard variableNameAllowed(name), value.map(variableValueAllowed) ?? true else { return .failure(.invalid) }
    return variableList().flatMap { list in
      list.first { $0.name == name }.map { .success($0) } ?? .failure(.unknown)
    }
  }

  private func verifiedBase(_ secrets: [String: String]) -> Result<[Variable], Reason> {
    guard variables.current != nil else { return .success([]) }
    do {
      switch try variables.load(secrets: secrets) {
      case .valid(let list): return .success(list)
      case .invalid: return .failure(.off)
      }
    } catch {
      return .failure(.store)
    }
  }

  private func written(
    _ name: String, _ result: String, requester: Requester, check: ([Variable]) -> Reason?, _ change: ([Variable]) -> [Variable]
  ) -> Managed {
    guard let secrets = readableSecrets() else { return .refused(.store) }
    let base: [Variable]
    switch verifiedBase(secrets) {
    case .failure(let refused): return .refused(refused)
    case .success(let list): base = list
    }
    if let refused = check(base) { return .refused(refused) }
    do {
      try variables.write(change(base), secrets: secrets)
    } catch {
      return .refused(refusal(error))
    }
    journal(
      JournalLine(
        at: milliseconds(clock.now()), name: name, command: changedBy(requester, home: home), project: nil, machine: machine,
        result: result, reason: nil))
    publishVariables()
    return .done
  }

  private func now() -> Int64 { Int64(milliseconds(clock.now())) }

  public func tryAddVariable(_ name: String, value: String, lang: String?, requester: Requester) async -> Managed {
    if let refused = addRefusal(name, value) { return .refused(refused) }
    let dropping = variableList() == .failure(.off) && (try? variables.holdsAnItem()) == true
    let reason = variableReason(.add, name, value: value, old: nil, lang: lang) + (dropping ? droppedListNote(lang: lang) : "")
    guard await presence.confirm(reason) else { return .refused(.cancelled) }
    if let refused = addRefusal(name, value) { return .refused(refused) }
    let added = Variable(name: name, value: value, at: now())
    let absent: ([Variable]) -> Reason? = { list in list.contains { $0.name == name } ? .exists : nil }
    return written(name, ADDED, requester: requester, check: absent) { $0 + [added] }
  }

  public func trySetVariable(_ name: String, value: String, lang: String?, requester: Requester) async -> Managed {
    let before: Variable
    switch changeRefusal(name, value) {
    case .failure(let refused): return .refused(refused)
    case .success(let found): before = found
    }
    let reason = variableReason(.change, name, value: value, old: before.value, lang: lang)
    guard await presence.confirm(reason) else { return .refused(.cancelled) }
    switch changeRefusal(name, value) {
    case .failure(let refused): return .refused(refused)
    case .success(let found) where found != before: return .refused(.store)
    case .success: break
    }
    let changed = Variable(name: name, value: value, at: now())
    let unchanged: ([Variable]) -> Reason? = { list in list.contains(before) ? nil : .store }
    return written(name, CHANGED, requester: requester, check: unchanged) { list in list.map { $0.name == name ? changed : $0 } }
  }

  public func tryRemoveVariable(_ name: String, lang: String?, requester: Requester) async -> Managed {
    if case .failure(let refused) = changeRefusal(name, nil) { return .refused(refused) }
    guard await presence.confirm(variableReason(.remove, name, value: nil, old: nil, lang: lang)) else {
      return .refused(.cancelled)
    }
    if case .failure(let refused) = changeRefusal(name, nil) { return .refused(refused) }
    let listed: ([Variable]) -> Reason? = { list in list.contains { $0.name == name } ? nil : .unknown }
    return written(name, REMOVED, requester: requester, check: listed) { $0.filter { $0.name != name } }
  }

  public func publishVariables() {
    guard variables.heldInAnItem, let held = variables.current else { return }
    publish(held)
  }
}

private func answered(_ managed: Managed, _ name: String) -> WireResponse {
  switch managed {
  case .done: return .ok(true)
  case .refused(let reason): return .refused(name: name, reason)
  }
}

public func variableReply(_ request: WireRequest, _ requester: Requester, issuer: Issuer) async -> WireResponse? {
  switch request {
  case .vars:
    switch await issuer.variableList() {
    case .success(let list): return .variables(list, off: false)
    case .failure(.off): return .variables([], off: true)
    case .failure(let reason): return .refused(name: nil, reason)
    }
  case .variable(let name):
    switch await issuer.variableValue(name) {
    case .success(let value): return .value(value)
    case .failure(let reason): return .refused(name: name, reason)
    }
  case .varAdd(let name, let value, let lang, _):
    return answered(await issuer.tryAddVariable(name, value: value, lang: lang, requester: requester), name)
  case .varSet(let name, let value, let lang, _):
    return answered(await issuer.trySetVariable(name, value: value, lang: lang, requester: requester), name)
  case .varRemove(let name, let lang):
    return answered(await issuer.tryRemoveVariable(name, lang: lang, requester: requester), name)
  default:
    return nil
  }
}
