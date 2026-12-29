import Foundation

public let LEGACY_SERVICE = "patchbay-secret"
public let GENERATION_MARKER = "patchbay-secret"
public let GENERATION_HASH_CHARACTERS = 16

public func generationService(codeHashHex: String) -> String? {
  let hex = codeHashHex.lowercased()
  guard hex.count >= GENERATION_HASH_CHARACTERS, hex.allSatisfy(\.isHexDigit) else { return nil }
  return LEGACY_SERVICE + "." + hex.prefix(GENERATION_HASH_CHARACTERS)
}

public struct ItemKey: Hashable, Codable {
  public let service: String
  public let account: String

  public init(service: String, account: String) {
    self.service = service
    self.account = account
  }
}

public protocol ItemShelf {
  func accounts(in service: String) throws -> [String]
  func marked() throws -> [ItemKey]
  func read(_ key: ItemKey) throws -> VaultRead
  func add(_ key: ItemKey, _ data: Data) throws
  func delete(_ key: ItemKey) throws
}

public protocol RetiredList {
  func load() -> Set<ItemKey>
  func save(_ keys: Set<ItemKey>) throws
}

public final class GenerationVault: RecordVault {
  private let shelf: ItemShelf
  private let current: String
  private let retired: RetiredList

  public init(shelf: ItemShelf, current: String, retired: RetiredList) {
    self.shelf = shelf
    self.current = current
    self.retired = retired
  }

  private func key(_ account: String) -> ItemKey { ItemKey(service: current, account: account) }

  private func foreign() -> Set<ItemKey> {
    let marked = ((try? shelf.marked()) ?? []).filter { $0.service != current }
    let legacy = ((try? shelf.accounts(in: LEGACY_SERVICE)) ?? []).map { ItemKey(service: LEGACY_SERVICE, account: $0) }
    return Set(marked).union(legacy)
  }

  private func listedForeign() -> Set<ItemKey> {
    foreign().subtracting(retired.load())
  }

  public func accounts() throws -> [String] {
    let own = try shelf.accounts(in: current)
    return Set(own).union(listedForeign().map(\.account)).sorted()
  }

  public func read(_ account: String) throws -> VaultRead {
    let own = try shelf.read(key(account))
    guard own == .missing else { return own }
    return listedForeign().contains { $0.account == account } ? .unreadable : .missing
  }

  public func replace(_ account: String, _ data: Data) throws {
    try shelf.delete(key(account))
    try shelf.add(key(account), data)
  }

  public func discard(_ account: String) throws {
    try shelf.delete(key(account))
  }

  public func delete(_ account: String) throws {
    try shelf.delete(key(account))
    let present = foreign()
    let leftovers = present.filter { $0.account == account }
    let before = retired.load()
    let kept = before.intersection(present).union(leftovers)
    guard kept != before else { return }
    try retired.save(kept)
  }
}

public struct RetiredFileError: Error, Equatable {}

public struct RetiredFile: RetiredList {
  private let path: String

  public init(path: String) {
    self.path = path
  }

  public func load() -> Set<ItemKey> {
    guard let data = FileManager.default.contents(atPath: path),
      let keys = try? JSONDecoder().decode([ItemKey].self, from: data)
    else { return [] }
    return Set(keys)
  }

  public func save(_ keys: Set<ItemKey>) throws {
    let sorted = keys.sorted { ($0.service, $0.account) < ($1.service, $1.account) }
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys]
    let temporary = path + ".tmp"
    try writePrivateFile(temporary, try encoder.encode(sorted))
    guard rename(temporary, path) == 0 else {
      unlink(temporary)
      throw RetiredFileError()
    }
  }
}
