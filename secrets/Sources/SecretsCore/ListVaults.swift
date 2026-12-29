import Foundation

public protocol ListVault {
  func readList(_ slot: ListSlot) throws -> VaultRead
  func writeList(_ slot: ListSlot, _ data: Data) throws
  func deleteList(_ slot: ListSlot) throws
}

public struct MemoryListRefusal: Error, Equatable {
  public init() {}
}

public final class ShelfListVault: ListVault {
  private let shelf: ItemShelf
  private let service: String

  public init(shelf: ItemShelf, service: String) {
    self.shelf = shelf
    self.service = service
  }

  private func key(_ slot: ListSlot) -> ItemKey { ItemKey(service: service, account: slot.rawValue) }

  public func readList(_ slot: ListSlot) throws -> VaultRead { try shelf.read(key(slot)) }
  public func writeList(_ slot: ListSlot, _ data: Data) throws { try shelf.add(key(slot), data) }
  public func deleteList(_ slot: ListSlot) throws { try shelf.delete(key(slot)) }
}

public final class MemoryListVault: ListVault {
  private enum Item {
    case data(Data)
    case unreadable
  }

  private let lock = NSLock()
  private var items: [ListSlot: Item] = [:]
  private var attempts = 0
  private var written: [Data] = []
  private var failing: Int?
  private var refusing = false

  public init() {}

  public var failAt: Int? {
    get { lock.withLock { failing } }
    set { lock.withLock { failing = newValue } }
  }

  public var refusesDeletes: Bool {
    get { lock.withLock { refusing } }
    set { lock.withLock { refusing = newValue } }
  }

  public var writes: [Data] { lock.withLock { written } }

  public func overwrite(_ data: Data, slot: ListSlot = .a) { lock.withLock { items[slot] = .data(data) } }
  public func plantUnreadable(slot: ListSlot = .a) { lock.withLock { items[slot] = .unreadable } }
  public func remove(_ slot: ListSlot) { lock.withLock { items[slot] = nil } }

  public func readList(_ slot: ListSlot) throws -> VaultRead {
    lock.withLock {
      switch items[slot] {
      case .none: return .missing
      case .unreadable: return .unreadable
      case .data(let data): return .data(data)
      }
    }
  }

  public func writeList(_ slot: ListSlot, _ data: Data) throws {
    try lock.withLock {
      attempts += 1
      if attempts == failing || items[slot] != nil { throw MemoryListRefusal() }
      items[slot] = .data(data)
      written.append(data)
    }
  }

  public func deleteList(_ slot: ListSlot) throws {
    try lock.withLock {
      if refusing { throw MemoryListRefusal() }
      if case .unreadable = items[slot] { throw MemoryListRefusal() }
      items[slot] = nil
    }
  }
}
