import Foundation
@testable import SecretsCore

struct StoreFailure: Error {}

final class MemoryStore: SecretStore {
  private let lock = NSLock()
  private var values: [String: String] = [:]
  private var saved = State()
  var failing = false
  var failingPut = false
  var failingSave = false
  var savesNothing = false
  var unreadable: Set<String> = []
  var failingUnreadable = false
  private(set) var valueReads: [String] = []
  private(set) var puts: [String] = []

  init(values: [String: String] = [:], state: State = State()) {
    self.values = values
    self.saved = state
  }

  private func guarded<T>(_ body: () throws -> T) throws -> T {
    try lock.withLock {
      if failing { throw StoreFailure() }
      return try body()
    }
  }

  func value(_ name: String) throws -> String? { try guarded { valueReads.append(name); return values[name] } }
  func put(_ name: String, _ value: String, projects: [String], grants: [Grant]) throws {
    try guarded {
      if failingPut { throw StoreFailure() }
      puts.append(name)
      values[name] = value
      saved.scopes[name] = projects
      saved.grants.removeAll { $0.name == name }
      saved.grants += grants.filter { $0.name == name }
    }
  }
  func remove(_ name: String) throws { try guarded { values[name] = nil } }
  func discard(_ name: String) throws { try remove(name) }
  func names() throws -> [String] { try guarded { values.keys.sorted() } }
  func state() throws -> State { try guarded { saved } }
  func unreadableNames() throws -> Set<String> {
    try guarded {
      if failingUnreadable { throw StoreFailure() }
      return unreadable
    }
  }
  func readable() throws -> [String: StoredRecord] {
    try guarded {
      values.filter { !unreadable.contains($0.key) }.reduce(into: [:]) { found, entry in
        found[entry.key] = StoredRecord(value: entry.value, meta: metaOf(saved, entry.key) ?? SecretMeta(projects: []))
      }
    }
  }
  @discardableResult func save(_ state: State) throws -> Set<String> {
    try guarded {
      if failingSave { throw StoreFailure() }
      if savesNothing { return [] }
      let written = Set(values.keys.filter { metaOf(saved, $0) != metaOf(state, $0) })
      saved = state
      return written
    }
  }

  var snapshot: ([String: String], State) { lock.withLock { (values, saved) } }
  var current: State { lock.withLock { saved } }
  func stored(_ name: String) -> String? { lock.withLock { values[name] } }
}

final class ScriptedPresence: Presence {
  private let lock = NSLock()
  var answer = true
  var during: (() -> Void)?
  private(set) var reasons: [String] = []

  func confirm(_ reason: String) async -> Bool {
    let (result, hook): (Bool, (() -> Void)?) = lock.withLock {
      reasons.append(reason)
      return (answer, during)
    }
    hook?()
    return result
  }

  var asked: [String] { lock.withLock { reasons } }
}

final class RecordingBoard: AskBoard {
  private let lock = NSLock()
  private var posts: [Ask] = []
  private var removed: [String] = []
  private var consumed = 0
  private var waiter: CheckedContinuation<Ask, Never>?
  var failing = false

  func post(_ ask: Ask) throws {
    let ready: (CheckedContinuation<Ask, Never>, Ask)? = try lock.withLock {
      if failing { throw StoreFailure() }
      posts.append(ask)
      guard let waiting = waiter else { return nil }
      waiter = nil
      consumed += 1
      return (waiting, ask)
    }
    if let (waiting, ask) = ready { waiting.resume(returning: ask) }
  }

  func take(_ id: String) { lock.withLock { removed.append(id) } }

  func nextPost() async -> Ask {
    await withCheckedContinuation { continuation in
      let ready: Ask? = lock.withLock {
        guard consumed < posts.count else {
          waiter = continuation
          return nil
        }
        consumed += 1
        return posts[consumed - 1]
      }
      if let ready { continuation.resume(returning: ready) }
    }
  }

  var posted: [Ask] { lock.withLock { posts } }
  var taken: [String] { lock.withLock { removed } }
}

final class ManualClock: SecretsCore.Clock {
  private struct Sleeper {
    let token: UUID
    let deadline: Date
    let continuation: CheckedContinuation<Void, Never>
  }

  private let lock = NSLock()
  private var current: Date
  private var sleepers: [Sleeper] = []
  private var cancelled: Set<UUID> = []
  private var waiters: [CheckedContinuation<Void, Never>] = []
  private(set) var requested: [Double] = []

  init(_ start: Date = Date(timeIntervalSince1970: 1_800_000_000)) { current = start }

  func now() -> Date { lock.withLock { current } }

  func sleep(seconds: Double) async {
    let token = UUID()
    await withTaskCancellationHandler {
      await withCheckedContinuation { continuation in
        let (resumeNow, woken): (Bool, [CheckedContinuation<Void, Never>]) = lock.withLock {
          requested.append(seconds)
          if cancelled.remove(token) != nil { return (true, []) }
          sleepers.append(Sleeper(token: token, deadline: current.addingTimeInterval(seconds), continuation: continuation))
          defer { waiters = [] }
          return (false, waiters)
        }
        woken.forEach { $0.resume() }
        if resumeNow { continuation.resume() }
      }
    } onCancel: {
      let found: Sleeper? = lock.withLock {
        guard let index = sleepers.firstIndex(where: { $0.token == token }) else {
          cancelled.insert(token)
          return nil
        }
        return sleepers.remove(at: index)
      }
      found?.continuation.resume()
    }
  }

  func waitForSleeper() async {
    await withCheckedContinuation { continuation in
      let ready: Bool = lock.withLock {
        if sleepers.isEmpty { waiters.append(continuation) }
        return !sleepers.isEmpty
      }
      if ready { continuation.resume() }
    }
  }

  func advance(_ seconds: Double) {
    let due: [Sleeper] = lock.withLock {
      current = current.addingTimeInterval(seconds)
      let ready = sleepers.filter { $0.deadline <= current }
      sleepers.removeAll { $0.deadline <= current }
      return ready
    }
    due.forEach { $0.continuation.resume() }
  }

  var sleeping: Int { lock.withLock { sleepers.count } }
}

final class JournalRecorder {
  private let lock = NSLock()
  private var written: [JournalLine] = []

  func write(_ line: JournalLine) { lock.withLock { written.append(line) } }
  var lines: [JournalLine] { lock.withLock { written } }
}
