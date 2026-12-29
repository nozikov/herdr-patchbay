public struct CommandIdentity: Codable, Equatable {
  public let exe: String
  public let script: String?
  public let sha256: String
  public let display: String
  public let general: Bool
  public let exeSha256: String?
  public let launch: [String]?
  public let displayCut: Bool
  public let argvSha256: String?

  public init(
    exe: String, script: String?, sha256: String, display: String, general: Bool, exeSha256: String? = nil,
    launch: [String]? = nil, displayCut: Bool = false, argvSha256: String? = nil
  ) {
    self.exe = exe
    self.script = script
    self.sha256 = sha256
    self.display = display
    self.general = general
    self.exeSha256 = exeSha256
    self.launch = launch
    self.displayCut = displayCut
    self.argvSha256 = argvSha256
  }

  public var file: String { script ?? exe }
  public var interpreter: String? { script == nil ? nil : exe }
}

public struct Grant: Codable, Equatable {
  public let id: String
  public let name: String
  public let file: String
  public let sha256: String
  public let project: String?
  public let exeSha256: String?
  public let argvSha256: String?
  public let display: String?

  public init(
    id: String, name: String, file: String, sha256: String, project: String?, exeSha256: String? = nil,
    argvSha256: String? = nil, display: String? = nil
  ) {
    self.id = id
    self.name = name
    self.file = file
    self.sha256 = sha256
    self.project = project
    self.exeSha256 = exeSha256
    self.argvSha256 = argvSha256
    self.display = display
  }
}

public struct State: Codable, Equatable {
  public var scopes: [String: [String]]
  public var grants: [Grant]

  public init(scopes: [String: [String]] = [:], grants: [Grant] = []) {
    self.scopes = scopes
    self.grants = grants
  }
}

public enum Reason: String, Codable, Error {
  case unknown
  case outOfScope = "out-of-scope"
  case denied
  case timeout
  case noUi = "no-ui"
  case unreadable
  case answered
  case cancelled
  case exists
  case invalid
  case planted
  case store
  case off
  case noSecret = "no-secret"
  case lastSecret = "last-secret"
}

public enum Managed: Equatable {
  case done
  case refused(Reason)
}

public enum Shown: Equatable {
  case value(String)
  case refused(Reason)
}

public enum Verdict: Equatable {
  case give
  case ask(changed: Bool, allowAlways: Bool)
  case refuse(Reason)
}
