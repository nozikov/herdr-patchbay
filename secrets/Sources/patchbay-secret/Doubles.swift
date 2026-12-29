import Foundation
import SecretsCore

final class MemoryStore: SecretStore {
  private let lock = NSLock()
  private var values: [String: String] = [:]
  private var saved = State()

  func value(_ name: String) throws -> String? { lock.withLock { values[name] } }
  func put(_ name: String, _ value: String, projects: [String], grants: [Grant]) throws {
    lock.withLock {
      values[name] = value
      saved.scopes[name] = projects
      saved.grants.removeAll { $0.name == name }
      saved.grants += grants.filter { $0.name == name }
    }
  }
  func remove(_ name: String) throws { lock.withLock { values[name] = nil } }
  func discard(_ name: String) throws { try remove(name) }
  func names() throws -> [String] { lock.withLock { Array(values.keys) } }
  func state() throws -> State { lock.withLock { saved } }
  func readable() throws -> [String: StoredRecord] {
    lock.withLock {
      values.reduce(into: [:]) { found, entry in
        found[entry.key] = StoredRecord(value: entry.value, meta: metaOf(saved, entry.key) ?? SecretMeta(projects: []))
      }
    }
  }
  @discardableResult func save(_ state: State) throws -> Set<String> {
    lock.withLock {
      let written = Set(values.keys.filter { metaOf(saved, $0) != metaOf(state, $0) })
      saved = state
      return written
    }
  }
}

struct FixedPresence: Presence {
  let answer: Bool

  func confirm(_ reason: String) async -> Bool { answer }
}

let PRESENCE_WAITING_NAME = "presence-waiting"
let PRESENCE_GO_NAME = "presence-go"
private let PRESENCE_POLL_NANOSECONDS: UInt64 = 50_000_000

struct WaitingPresence: Presence {
  let folder: String

  func confirm(_ reason: String) async -> Bool {
    let waiting = folder + "/" + PRESENCE_WAITING_NAME
    let go = folder + "/" + PRESENCE_GO_NAME
    guard (try? writePrivateFile(waiting, Data())) != nil else { return false }
    defer { unlink(waiting) }
    let end = Date().addingTimeInterval(PRESENCE_WAIT_SECONDS)
    while Date() < end {
      if unlink(go) == 0 { return true }
      try? await Task.sleep(nanoseconds: PRESENCE_POLL_NANOSECONDS)
    }
    return false
  }
}

struct FileVaultError: Error {}

private struct Entry: Codable {
  let writer: String
  let data: Data
}

private func writeSorted<T: Encodable>(_ value: T, to path: String) throws {
  let encoder = JSONEncoder()
  encoder.outputFormatting = [.sortedKeys]
  let temporary = path + ".tmp"
  try writePrivateFile(temporary, try encoder.encode(value))
  guard rename(temporary, path) == 0 else { throw FileVaultError() }
}

final class FileVault: RecordVault {
  private let path: String
  private let writer: String
  private let lock = NSLock()

  init(path: String) {
    self.path = path
    writer = ownCodeHashHex() ?? ""
  }

  private func load() throws -> [String: Entry] {
    guard let data = FileManager.default.contents(atPath: path) else { return [:] }
    return try JSONDecoder().decode([String: Entry].self, from: data)
  }

  private func write(_ entries: [String: Entry]) throws {
    try writeSorted(entries, to: path)
  }

  func accounts() throws -> [String] {
    try lock.withLock { try load().keys.sorted() }
  }

  func read(_ account: String) throws -> VaultRead {
    try lock.withLock {
      guard let entry = try load()[account] else { return .missing }
      return entry.writer == writer && !writer.isEmpty ? .data(entry.data) : .unreadable
    }
  }

  func replace(_ account: String, _ data: Data) throws {
    try lock.withLock {
      var entries = try load()
      entries[account] = nil
      try write(entries)
      entries[account] = Entry(writer: writer, data: data)
      try write(entries)
    }
  }

  func delete(_ account: String) throws {
    try lock.withLock {
      var entries = try load()
      entries[account] = nil
      try write(entries)
    }
  }

  func discard(_ account: String) throws {
    try lock.withLock {
      var entries = try load()
      guard entries[account]?.writer == writer else { return }
      entries[account] = nil
      try write(entries)
    }
  }
}

let FILE_LIST_SUFFIX = ".vars"

final class FileListVault: ListVault {
  private let path: String
  private let writer: String
  private let lock = NSLock()

  init(path: String) {
    self.path = path + FILE_LIST_SUFFIX
    writer = ownCodeHashHex() ?? ""
  }

  private func load() throws -> [String: Entry] {
    guard let data = FileManager.default.contents(atPath: path) else { return [:] }
    return try JSONDecoder().decode([String: Entry].self, from: data)
  }

  private func mine(_ entry: Entry) -> Bool { entry.writer == writer && !writer.isEmpty }

  func readList(_ slot: ListSlot) throws -> VaultRead {
    try lock.withLock {
      guard let entry = try load()[slot.rawValue] else { return .missing }
      return mine(entry) ? .data(entry.data) : .unreadable
    }
  }

  func writeList(_ slot: ListSlot, _ data: Data) throws {
    try lock.withLock {
      var entries = try load()
      guard entries[slot.rawValue] == nil else { throw FileVaultError() }
      entries[slot.rawValue] = Entry(writer: writer, data: data)
      try writeSorted(entries, to: path)
    }
  }

  func deleteList(_ slot: ListSlot) throws {
    try lock.withLock {
      var entries = try load()
      guard let entry = entries[slot.rawValue] else { return }
      guard mine(entry) else { throw FileVaultError() }
      entries[slot.rawValue] = nil
      try writeSorted(entries, to: path)
    }
  }
}
