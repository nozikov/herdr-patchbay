import Foundation

public enum Adoption: Equatable {
  case adopted([String], kept: [String] = [], variables: [String] = [])
  case refused(name: String?, Reason)
  case notStored(left: [String])
  case mismatched([String], left: [String])
  case unsigned(left: [String])
}

private let STEPS_VARIABLE_SERVICE = "patchbay-var.adoption"

public struct AdoptionSteps {
  let presence: Presence
  let lang: String?
  let home: String
  let store: SecretStore
  let reread: () -> SecretStore?
  let variables: VariableBook
  let rereadVariables: () -> VariableBook?

  public init(
    presence: Presence, lang: String?, home: String, store: SecretStore, reread: @escaping () -> SecretStore?,
    variables: VariableBook, rereadVariables: @escaping () -> VariableBook?
  ) {
    self.presence = presence
    self.lang = lang
    self.home = home
    self.store = store
    self.reread = reread
    self.variables = variables
    self.rereadVariables = rereadVariables
  }

  init(presence: Presence, lang: String?, home: String, store: SecretStore, reread: @escaping () -> SecretStore?) {
    let book = VariableBook(vault: MemoryListVault(), service: STEPS_VARIABLE_SERVICE, log: { _ in })
    self.init(presence: presence, lang: lang, home: home, store: store, reread: reread, variables: book, rereadVariables: { book })
  }
}

public let VARIABLES_NOT_RESTORED = "variables: the list this build held could not be put back"
public let VARIABLES_DROPPED = "variables: the list this build held is dropped: no readable secret is left"

private final class TrackedStore: SecretStore {
  private let inner: SecretStore
  private(set) var attempted: [String] = []

  init(_ inner: SecretStore) {
    self.inner = inner
  }

  func value(_ name: String) throws -> String? { try inner.value(name) }
  func put(_ name: String, _ value: String, projects: [String], grants: [Grant]) throws {
    attempted.append(name)
    try inner.put(name, value, projects: projects, grants: grants)
  }
  func remove(_ name: String) throws { try inner.remove(name) }
  func names() throws -> [String] { try inner.names() }
  func state() throws -> State { try inner.state() }
  @discardableResult func save(_ state: State) throws -> Set<String> { try inner.save(state) }
  func unreadableNames() throws -> Set<String> { try inner.unreadableNames() }
  func readable() throws -> [String: StoredRecord] { try inner.readable() }
  func discard(_ name: String) throws { try inner.discard(name) }
}

private func undone(_ names: [String], in store: SecretStore) -> [String] {
  names.filter { (try? store.discard($0)) == nil }
}

private func extras(_ names: [String], in store: SecretStore) -> [String: StoredRecord]? {
  guard let held = try? store.readable() else { return nil }
  let taken = Set(names)
  return held.filter { !taken.contains($0.key) }
}

private func differing(_ records: [HandedRecord], kept: [String: StoredRecord], in fresh: SecretStore?) -> [String] {
  let handed = records.map(\.name)
  guard let fresh, let listed = try? fresh.readable() else { return handed }
  let unexpected = Set(listed.keys).symmetricDifference(Set(handed).union(kept.keys))
  let altered = kept.filter { name, before in listed[name].map { $0 != before } ?? false }.keys
  let changed = mismatched(records, in: fresh)
  return changed + unexpected.union(altered).sorted().filter { !changed.contains($0) }
}

public func listedNames(_ names: [String]) -> String {
  let valid = names.filter(validName)
  let unnamed = names.count - valid.count
  let parts = (valid.isEmpty ? [] : [valid.joined(separator: ",")]) + (unnamed > 0 ? ["(+\(unnamed) unnamed)"] : [])
  return parts.joined(separator: " ")
}

public func keptLine(_ names: [String]) -> String? {
  guard !names.isEmpty else { return nil }
  return "kept: " + listedNames(names.sorted())
}

private func keptOnly(_ held: [String: StoredRecord], _ steps: AdoptionSteps) async -> Adoption {
  guard !held.isEmpty else { return .adopted([]) }
  guard await steps.presence.confirm(keepReason(held, lang: steps.lang, home: steps.home)) else { return .refused(name: nil, .cancelled) }
  return .adopted([], kept: held.keys.sorted())
}

public enum Readied: Equatable {
  case asked(held: [String: StoredRecord])
  case finished(Adoption)
}

public func readied(_ names: [String], variables: Int = 0, grants: [Grant], _ steps: AdoptionSteps) async -> Readied {
  guard let held = extras(names, in: steps.store) else { return .finished(.notStored(left: [])) }
  guard !names.isEmpty else { return .finished(await keptOnly(held, steps)) }
  let reason = acceptReason(count: names.count, variables: variables, grants: grants, kept: held, lang: steps.lang, home: steps.home)
  guard await steps.presence.confirm(reason) else { return .finished(.refused(name: nil, .cancelled)) }
  return .asked(held: held)
}

private func signedBack(_ list: [Variable], _ steps: AdoptionSteps) -> Bool {
  guard let book = steps.rereadVariables(), let store = steps.reread(), let readable = try? store.readable() else { return false }
  return (try? book.peek(secrets: readable.mapValues(\.value))) == .valid(list)
}

private func heldList(_ book: VariableBook, _ secrets: [String: String]) throws -> [Variable]? {
  guard case .valid(let list) = try book.load(secrets: secrets) else { return nil }
  return list
}

private func restored(_ held: [Variable]?, _ steps: AdoptionSteps) -> [String] {
  guard let now = (try? steps.store.readable())?.mapValues(\.value) else { return [VARIABLES_NOT_RESTORED] }
  do {
    guard let held else {
      try steps.variables.discard()
      return []
    }
    if !held.isEmpty, now.isEmpty {
      try steps.variables.discard()
      return [VARIABLES_DROPPED]
    }
    try steps.variables.write(held, secrets: now)
    return []
  } catch {
    return [VARIABLES_NOT_RESTORED]
  }
}

private struct Commit {
  let secrets: [HandedRecord]
  let heldVariables: [Variable]?
  let handed: [Variable]
  let tracked: TrackedStore
  let steps: AdoptionSteps

  func discarded() -> [String] {
    undone(tracked.attempted, in: steps.store) + restored(heldVariables, steps)
  }
}

private func coming(_ before: [String: String], _ secrets: [HandedRecord]) -> [String: String] {
  secrets.reduce(into: before) { $0[$1.name] = $1.value }
}

private func stored(_ commit: Commit, held: [String: StoredRecord]) -> Adoption {
  let wrong = differing(commit.secrets, kept: held, in: commit.steps.reread())
  guard wrong.isEmpty else { return .mismatched(wrong, left: commit.discarded()) }
  guard signedBack(commit.handed, commit.steps) else { return .unsigned(left: commit.discarded()) }
  return .adopted(commit.secrets.map(\.name), kept: held.keys.sorted(), variables: commit.handed.map(\.name))
}

public func committed(_ records: [HandedRecord], held: [String: StoredRecord], _ steps: AdoptionSteps) -> Adoption {
  let secrets = handedSecrets(records)
  let handed = handedVariables(records)
  guard let before = (try? steps.store.readable())?.mapValues(\.value), let names = try? steps.store.names() else {
    return .notStored(left: [])
  }
  if let clash = crossKind(records, heldSecrets: Set(names), heldVariables: []) { return .refused(name: clash, .invalid) }
  let heldVariables: [Variable]?
  do {
    heldVariables = try heldList(steps.variables, before)
  } catch {
    return .notStored(left: [])
  }
  let commit = Commit(secrets: secrets, heldVariables: heldVariables, handed: handed, tracked: TrackedStore(steps.store), steps: steps)
  do {
    try steps.variables.changingSecrets(from: before, to: coming(before, secrets), list: heldVariables ?? [], then: handed) {
      try store(secrets, in: commit.tracked)
    }
  } catch {
    return .notStored(left: commit.discarded())
  }
  return stored(commit, held: held)
}

private func heldClash(_ records: [HandedRecord], _ steps: AdoptionSteps) -> Adoption? {
  guard !records.isEmpty else { return nil }
  guard let names = try? steps.store.names() else { return .notStored(left: []) }
  return crossKind(records, heldSecrets: Set(names), heldVariables: []).map { .refused(name: $0, .invalid) }
}

public func adopt(_ records: [HandedRecord], _ steps: AdoptionSteps) async -> Adoption {
  if let refused = acceptable(records) { return .refused(name: refused.name, refused.reason) }
  if variablesWithoutSecret(records) { return .refused(name: nil, .noSecret) }
  if let clash = heldClash(records, steps) { return clash }
  let secrets = handedSecrets(records)
  let count = handedVariables(records).count
  switch await readied(secrets.map(\.name), variables: count, grants: secrets.flatMap(\.grants), steps) {
  case .finished(let adoption): return adoption
  case .asked(let held): return committed(records, held: held, steps)
  }
}
