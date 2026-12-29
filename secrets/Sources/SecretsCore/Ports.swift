import Foundation

public let ANSWER_WAIT_SECONDS: Double = 120
public let ASKS_POLL_FRESH_SECONDS: Double = 30

public protocol SecretStore {
  func value(_ name: String) throws -> String?
  func put(_ name: String, _ value: String, projects: [String], grants: [Grant]) throws
  func remove(_ name: String) throws
  func names() throws -> [String]
  func state() throws -> State
  @discardableResult func save(_ state: State) throws -> Set<String>
  func unreadableNames() throws -> Set<String>
  func readable() throws -> [String: StoredRecord]
  func discard(_ name: String) throws
}

extension SecretStore {
  public func unreadableNames() throws -> Set<String> { [] }
}

public protocol Presence {
  func confirm(_ reason: String) async -> Bool
}

public protocol AskBoard {
  func post(_ ask: Ask) throws
  func take(_ id: String)
}

public protocol Clock {
  func now() -> Date
  func sleep(seconds: Double) async
}

public enum Choice: String, Codable {
  case once, always, no
}

public struct Ask: Codable, Equatable {
  public let id: String
  public let at: Double
  public let names: [String]
  public let command: String
  public let file: String
  public let changed: Bool
  public let allowAlways: Bool
  public let project: String?
  public let machine: String
  public let terminal: String?
  public let interpreter: String?

  public init(
    id: String, at: Double, names: [String], command: String, file: String, changed: Bool, allowAlways: Bool,
    project: String?, machine: String, terminal: String?, interpreter: String? = nil
  ) {
    self.id = id
    self.at = at
    self.names = names
    self.command = command
    self.file = file
    self.changed = changed
    self.allowAlways = allowAlways
    self.project = project
    self.machine = machine
    self.terminal = terminal
    self.interpreter = interpreter
  }
}

public enum AnswerResult: Equatable {
  case done
  case failed
  case gone
}

public struct IssueRequest: Codable, Equatable {
  public let names: [String]
  public let argv: [String]
  public let cwd: String
  public let path: String
  public let lang: String?

  public init(names: [String], argv: [String], cwd: String, path: String, lang: String?) {
    self.names = names
    self.argv = argv
    self.cwd = cwd
    self.path = path
    self.lang = lang
  }
}

public enum IssueResult: Equatable {
  case values(exe: String, [String: String], argv: [String]? = nil, variables: [String: String] = [:])
  case refused(name: String, Reason)
  case notFound(String)
}

public struct SecretRow: Codable, Equatable {
  public let name: String
  public let projects: [String]
  public let grants: [Grant]
  public let unreadable: Bool

  public init(name: String, projects: [String], grants: [Grant], unreadable: Bool = false) {
    self.name = name
    self.projects = projects
    self.grants = grants
    self.unreadable = unreadable
  }
}
