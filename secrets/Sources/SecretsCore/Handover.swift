import Foundation

public enum RecordKind: String, Codable {
  case secret, variable
}

public struct HandedRecord: Codable, Equatable {
  public let name: String
  public let value: String
  public let projects: [String]
  public let grants: [Grant]
  public let kind: RecordKind
  public let at: Int64?

  public init(name: String, value: String, projects: [String], grants: [Grant], kind: RecordKind = .secret, at: Int64? = nil) {
    self.name = name
    self.value = value
    self.projects = projects
    self.grants = grants
    self.kind = kind
    self.at = at
  }

  public init(_ variable: Variable) {
    self.init(name: variable.name, value: variable.value, projects: [], grants: [], kind: .variable, at: variable.at)
  }

  private enum CodingKeys: String, CodingKey { case name, value, projects, grants, kind, at }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    name = try c.decode(String.self, forKey: .name)
    value = try c.decode(String.self, forKey: .value)
    projects = try c.decode([String].self, forKey: .projects)
    grants = try c.decode([Grant].self, forKey: .grants)
    kind = try c.decodeIfPresent(RecordKind.self, forKey: .kind) ?? .secret
    at = try c.decodeIfPresent(Int64.self, forKey: .at)
  }

  public func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: CodingKeys.self)
    try c.encode(name, forKey: .name)
    try c.encode(value, forKey: .value)
    try c.encode(projects, forKey: .projects)
    try c.encode(grants, forKey: .grants)
    guard kind == .variable else { return }
    try c.encode(kind, forKey: .kind)
    try c.encodeIfPresent(at, forKey: .at)
  }
}

public func handedSecrets(_ records: [HandedRecord]) -> [HandedRecord] {
  records.filter { $0.kind == .secret }
}

public func handedVariables(_ records: [HandedRecord]) -> [Variable] {
  sortedByName(records.filter { $0.kind == .variable }.map { Variable(name: $0.name, value: $0.value, at: $0.at ?? -1) })
}

private func malformed(_ record: HandedRecord, seen: Set<String>) -> Bool {
  !validName(record.name) || seen.contains(record.name) || record.value.isEmpty
    || record.value.utf8.count > WIRE_LINE_LIMIT || record.grants.contains { $0.name != record.name }
}

private func badVariable(_ record: HandedRecord) -> Bool {
  guard record.kind == .variable else { return false }
  return !record.projects.isEmpty || !record.grants.isEmpty || !variableNameAllowed(record.name)
    || !variableValueAllowed(record.value) || (record.at ?? -1) < 0
}

public func acceptable(_ records: [HandedRecord]) -> (name: String, reason: Reason)? {
  var seen: Set<String> = []
  for record in records {
    if malformed(record, seen: seen) || badVariable(record) { return (record.name, .invalid) }
    if record.grants.contains(where: neverWritten) { return (record.name, .planted) }
    seen.insert(record.name)
  }
  return nil
}

public func variablesWithoutSecret(_ records: [HandedRecord]) -> Bool {
  records.contains { $0.kind == .variable } && !records.contains { $0.kind == .secret }
}

public func clashing(secrets: Set<String>, variables: Set<String>, heldSecrets: Set<String>, heldVariables: Set<String>) -> String? {
  let kept = heldSecrets.subtracting(secrets)
  let keptVariables = heldVariables.subtracting(variables)
  return (variables.intersection(kept).union(secrets.intersection(keptVariables))).sorted(by: byteOrder).first
}

public func crossKind(_ records: [HandedRecord], heldSecrets: Set<String>, heldVariables: Set<String>) -> String? {
  clashing(
    secrets: Set(handedSecrets(records).map(\.name)), variables: Set(handedVariables(records).map(\.name)),
    heldSecrets: heldSecrets, heldVariables: heldVariables)
}

public func store(_ records: [HandedRecord], in store: SecretStore) throws {
  for record in handedSecrets(records) {
    try store.put(record.name, record.value, projects: record.projects, grants: record.grants)
  }
}

public func mismatched(_ records: [HandedRecord], in store: SecretStore) -> [String] {
  let state = try? store.state()
  return handedSecrets(records).filter { record in
    guard let state, let value = try? store.value(record.name), let meta = metaOf(state, record.name) else { return true }
    return value != record.value || meta != SecretMeta(projects: record.projects, grants: record.grants)
  }.map(\.name)
}
