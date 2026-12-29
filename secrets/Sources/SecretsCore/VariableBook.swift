import CryptoKit
import Foundation

public struct ListWriteError: Error, Equatable {
  public init() {}
}

public struct NoSecretError: Error, Equatable {
  public init() {}
}

public struct LastSecretError: Error, Equatable {
  public init() {}
}

private func asWriteError<T>(_ step: () throws -> T) throws -> T {
  do {
    return try step()
  } catch let locked as VaultLockedError {
    throw locked
  } catch {
    throw ListWriteError()
  }
}

public final class VariableBook {
  private let vault: ListVault
  public let service: String
  private let log: (String) -> Void
  private var slot: ListSlot?
  private var seq: UInt64 = 0
  public private(set) var current: [Variable]?

  public var heldInAnItem: Bool { slot != nil }

  public init(
    vault: ListVault, service: String,
    log: @escaping (String) -> Void = { FileHandle.standardError.write(Data(($0 + "\n").utf8)) }
  ) {
    self.vault = vault
    self.service = service
    self.log = log
  }

  private func readItem(_ slot: ListSlot) throws -> VaultRead {
    do {
      return try vault.readList(slot)
    } catch let locked as VaultLockedError {
      throw locked
    } catch {
      return .unreadable
    }
  }

  private func forget() {
    current = nil
    slot = nil
    seq = 0
  }

  private func reload(_ secrets: [String: String]) {
    forget()
    _ = try? load(secrets: secrets)
  }

  private func clear(_ target: ListSlot) throws {
    guard try readItem(target) != .missing else { return }
    try asWriteError { try vault.deleteList(target) }
  }

  private func clearSpare(_ target: ListSlot) throws {
    do {
      try clear(target)
    } catch let locked as VaultLockedError {
      throw locked
    } catch {
      log("variables: cannot clear the spare list slot \(service)/\(target.rawValue)")
      throw error
    }
  }

  private func put(_ variables: [Variable], under keys: [SymmetricKey]) throws {
    guard seq < UInt64.max else { throw ListWriteError() }
    let target = slot?.other ?? .a
    let next = seq + 1
    let macs = keys.map { listDigest(key: $0, service: service, seq: next, variables: variables) }
    try clearSpare(target)
    try asWriteError { try vault.writeList(target, try encodeList(variables, seq: next, macs: macs)) }
    let back = try readItem(target)
    for key in keys {
      guard let item = verifiedRead(back, key: key, service: service), item.seq == next, item.variables == variables
      else { throw ListWriteError() }
    }
    slot = target
    seq = next
    do { try clear(target.other) } catch { log("variables: cannot delete the spare list: \(error)") }
  }

  private func clearBoth() throws {
    for each in ListSlot.allCases { try clear(each) }
  }

  @discardableResult public func load(secrets: [String: String]) throws -> ListState {
    let key = variableKey(secrets)
    let reads = try ListSlot.allCases.map { ($0, try readItem($0)) }
    guard let key else {
      forget()
      guard reads.allSatisfy({ $0.1 == .missing }) else { return .invalid }
      current = []
      return .valid([])
    }
    let found = reads.compactMap { each in verifiedRead(each.1, key: key, service: service).map { (each.0, $0) } }
    guard let (place, item) = found.max(by: { $0.1.seq < $1.1.seq }) else {
      forget()
      return .invalid
    }
    current = item.variables
    slot = place
    seq = item.seq
    if item.macs != [listDigest(key: key, service: service, seq: item.seq, variables: item.variables)] {
      do { try put(item.variables, under: [key]) } catch { log("variables: cannot re-sign the list: \(error)") }
    } else {
      for (older, _) in found where older != place {
        do { try clear(older) } catch { log("variables: cannot delete the older list: \(error)") }
      }
    }
    return .valid(item.variables)
  }

  public func holdsAnItem() throws -> Bool {
    try ListSlot.allCases.contains { try readItem($0) != .missing }
  }

  public func peek(secrets: [String: String]) throws -> ListState {
    verifyList(try ListSlot.allCases.map { try readItem($0) }, key: variableKey(secrets), service: service)
  }

  public func discard() throws {
    defer { forget() }
    try clearBoth()
  }

  public func write(_ variables: [Variable], secrets: [String: String]) throws {
    let sorted = sortedByName(variables)
    if current == nil { try load(secrets: secrets) }
    guard let key = variableKey(secrets) else {
      guard sorted.isEmpty else { throw NoSecretError() }
      do { try clearBoth() } catch {
        reload(secrets)
        throw error
      }
      forget()
      current = []
      return
    }
    guard listRulesHold(sorted) else { throw ListWriteError() }
    do { try put(sorted, under: [key]) } catch {
      reload(secrets)
      throw error
    }
    current = sorted
  }

  private func differ(_ old: SymmetricKey, _ coming: SymmetricKey) -> Bool {
    listDigest(key: old, service: service, seq: 0, variables: []) != listDigest(
      key: coming, service: service, seq: 0, variables: [])
  }

  public func changingSecrets(
    from before: [String: String], to after: [String: String], list: [Variable]? = nil, then final: [Variable]? = nil,
    _ write: () throws -> Void
  ) throws {
    if current == nil { try load(secrets: before) }
    let signed = current != nil
    let first = variableKey(before) == nil ? [Variable]() : nil
    guard let held = list.map(sortedByName) ?? current ?? first else { return try write() }
    let last = final.map(sortedByName) ?? held
    let coming = variableKey(after)
    if coming == nil, !held.isEmpty || !last.isEmpty { throw LastSecretError() }
    guard listRulesHold(held), listRulesHold(last) else { throw ListWriteError() }
    if signed, let old = variableKey(before), let coming, differ(old, coming) {
      do { try put(held, under: [old, coming]) } catch {
        reload(before)
        throw error
      }
    }
    do { try write() } catch {
      forget()
      throw error
    }
    finish(last, coming: coming, after: after)
  }

  private func finish(_ held: [Variable], coming: SymmetricKey?, after: [String: String]) {
    current = held
    guard let coming else {
      do {
        try clearBoth()
        forget()
        current = []
      } catch {
        log("variables: cannot delete the list: \(error)")
        reload(after)
      }
      return
    }
    do { try put(held, under: [coming]) } catch {
      log("variables: cannot re-sign the list: \(error)")
      reload(after)
    }
  }
}
