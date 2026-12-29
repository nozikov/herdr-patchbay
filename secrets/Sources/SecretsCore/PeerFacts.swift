import Foundation

public struct ProgramFacts: Equatable {
  public let ownHash: Data?
  public let fileHash: Data?
  public let runningHash: Data?
  public let runningMatchesFile: Bool

  public init(ownHash: Data?, fileHash: Data?, runningHash: Data?, runningMatchesFile: Bool) {
    self.ownHash = ownHash
    self.fileHash = fileHash
    self.runningHash = runningHash
    self.runningMatchesFile = runningMatchesFile
  }
}

public struct FileEntry: Equatable {
  public let isLink: Bool
  public let isRegular: Bool
  public let ownedByUs: Bool

  public init(isLink: Bool, isRegular: Bool, ownedByUs: Bool) {
    self.isLink = isLink
    self.isRegular = isRegular
    self.ownedByUs = ownedByUs
  }
}

public struct StagedAskerFacts: Equatable {
  public let runningPath: String?
  public let stagedPath: String
  public let staged: FileEntry?
  public let program: ProgramFacts

  public init(runningPath: String?, stagedPath: String, staged: FileEntry?, program: ProgramFacts) {
    self.runningPath = runningPath
    self.stagedPath = stagedPath
    self.staged = staged
    self.program = program
  }
}

public func runsOtherBuild(_ facts: ProgramFacts) -> Bool {
  guard let own = facts.ownHash, let file = facts.fileHash, file != own, facts.runningMatchesFile else { return false }
  return facts.runningHash == file
}

public func stagedAskerAccepted(_ facts: StagedAskerFacts) -> Bool {
  guard let running = facts.runningPath, running == facts.stagedPath, let entry = facts.staged else { return false }
  guard !entry.isLink, entry.isRegular, entry.ownedByUs else { return false }
  return runsOtherBuild(facts.program)
}
