import Foundation

public struct JournalLine: Codable, Equatable {
  public let at: Double
  public let name: String
  public let command: String
  public let project: String?
  public let machine: String
  public let result: String
  public let reason: String?

  public init(at: Double, name: String, command: String, project: String?, machine: String, result: String, reason: String?) {
    self.at = at
    self.name = name
    self.command = command
    self.project = project
    self.machine = machine
    self.result = result
    self.reason = reason
  }
}

let GIVEN = "given"
let DENIED = "denied"
public let MOVED = "moved"
public let ADOPTED = "adopted"
public let MOVED_VARIABLE = "moved-variable"
public let ADOPTED_VARIABLE = "adopted-variable"
public let ADDED = "added"
public let CHANGED = "changed"
public let REMOVED = "removed"

public func milliseconds(_ date: Date) -> Double {
  (date.timeIntervalSince1970 * 1000).rounded()
}
