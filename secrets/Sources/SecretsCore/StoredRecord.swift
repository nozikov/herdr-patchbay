import Foundation

public let RECORD_VERSION = 1

public struct SecretMeta: Equatable {
  public var projects: [String]
  public var grants: [Grant]

  public init(projects: [String], grants: [Grant] = []) {
    self.projects = projects
    self.grants = grants
  }
}

public struct StoredRecord: Equatable, Codable {
  public var value: String
  public var meta: SecretMeta

  public init(value: String, meta: SecretMeta) {
    self.value = value
    self.meta = meta
  }

  private enum CodingKeys: String, CodingKey { case v, value, projects, grants }

  private struct WrongVersion: Error {}

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    guard try c.decode(Int.self, forKey: .v) == RECORD_VERSION else { throw WrongVersion() }
    value = try c.decode(String.self, forKey: .value)
    meta = SecretMeta(
      projects: try c.decode([String].self, forKey: .projects), grants: try c.decode([Grant].self, forKey: .grants))
  }

  public func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: CodingKeys.self)
    try c.encode(RECORD_VERSION, forKey: .v)
    try c.encode(value, forKey: .value)
    try c.encode(meta.projects, forKey: .projects)
    try c.encode(meta.grants, forKey: .grants)
  }
}

public func decodeRecord(_ data: Data) -> StoredRecord? {
  try? JSONDecoder().decode(StoredRecord.self, from: data)
}

public func encodeRecord(_ record: StoredRecord) throws -> Data {
  try JSONEncoder().encode(record)
}

public func assembleState(_ metas: [String: SecretMeta]) -> State {
  var state = State()
  for name in metas.keys.sorted() {
    guard let meta = metas[name] else { continue }
    state.scopes[name] = meta.projects
    state.grants += meta.grants.filter { $0.name == name }
  }
  return state
}

public func metaOf(_ state: State, _ name: String) -> SecretMeta? {
  guard let projects = state.scopes[name] else { return nil }
  return SecretMeta(projects: projects, grants: state.grants.filter { $0.name == name })
}

public func changedMetas(_ current: [String: SecretMeta], _ state: State) -> [String: SecretMeta] {
  var changed: [String: SecretMeta] = [:]
  for (name, meta) in current {
    guard let next = metaOf(state, name), next != meta else { continue }
    changed[name] = next
  }
  return changed
}

public enum VaultRead: Equatable {
  case data(Data)
  case missing
  case unreadable
}

public protocol RecordVault {
  func accounts() throws -> [String]
  func read(_ account: String) throws -> VaultRead
  func replace(_ account: String, _ data: Data) throws
  func delete(_ account: String) throws
  func discard(_ account: String) throws
}

public struct VaultLockedError: Error, Equatable {
  public init() {}
}

public struct RecordStoreError: Error, Equatable {
  public let name: String
}

public final class RecordStore: SecretStore {
  private let vault: RecordVault
  private let lock = NSLock()
  private var loaded: Set<String> = []

  public init(vault: RecordVault) {
    self.vault = vault
  }

  private func records() throws -> (readable: [String: StoredRecord], unreadable: Set<String>) {
    var readable: [String: StoredRecord] = [:]
    var unreadable: Set<String> = []
    for name in try vault.accounts() {
      switch try readOrUnreadable(name) {
      case .data(let data):
        if let record = decodeRecord(data) { readable[name] = record } else { unreadable.insert(name) }
      case .unreadable:
        unreadable.insert(name)
      case .missing:
        continue
      }
    }
    return (readable, unreadable)
  }

  private func readOrUnreadable(_ name: String) throws -> VaultRead {
    do {
      return try vault.read(name)
    } catch let locked as VaultLockedError {
      throw locked
    } catch {
      return .unreadable
    }
  }

  public func value(_ name: String) throws -> String? {
    guard case .data(let data) = (try? vault.read(name)) ?? .unreadable else { return nil }
    return decodeRecord(data)?.value
  }

  public func put(_ name: String, _ value: String, projects: [String], grants: [Grant]) throws {
    let meta = SecretMeta(projects: projects, grants: grants.filter { $0.name == name })
    try vault.replace(name, try encodeRecord(StoredRecord(value: value, meta: meta)))
  }

  public func remove(_ name: String) throws {
    try vault.delete(name)
  }

  public func discard(_ name: String) throws {
    try vault.discard(name)
  }

  public func names() throws -> [String] {
    try vault.accounts()
  }

  public func unreadableNames() throws -> Set<String> {
    try records().unreadable
  }

  public func readable() throws -> [String: StoredRecord] {
    try records().readable
  }

  public func state() throws -> State {
    let metas = try records().readable.mapValues(\.meta)
    lock.withLock { loaded = Set(metas.keys) }
    return assembleState(metas)
  }

  @discardableResult public func save(_ state: State) throws -> Set<String> {
    let found = try records()
    if let blocked = found.unreadable.first(where: { state.scopes[$0] != nil }) { throw RecordStoreError(name: blocked) }
    let known = lock.withLock { loaded }
    let changed = changedMetas(found.readable.filter { known.contains($0.key) }.mapValues(\.meta), state)
    var written: Set<String> = []
    for name in changed.keys.sorted() {
      guard let record = found.readable[name], let meta = changed[name] else { continue }
      try vault.replace(name, try encodeRecord(StoredRecord(value: record.value, meta: meta)))
      written.insert(name)
    }
    return written
  }
}
