import Foundation

public let WIRE_LINE_LIMIT = 64 * 1024
public let JOURNAL_DEFAULT_LIMIT = 200
public let NOT_FOUND_REASON = "not-found"

public enum WireError: Error, Equatable {
  case tooLong
  case unknownOp(String)
}

public enum WireRequest: Equatable {
  case issue(IssueRequest)
  case answer(ask: String, choice: Choice)
  case list
  case add(name: String, value: String, projects: [String], lang: String?, source: String? = nil, test: Bool = false)
  case set(name: String, value: String, lang: String?, source: String? = nil, test: Bool = false)
  case show(name: String, lang: String?, destination: Destination? = nil, tty: String? = nil)
  case remove(name: String, lang: String?)
  case projects(name: String, projects: [String], lang: String?)
  case revoke(grant: String)
  case journal(limit: Int)
  case asks
  case hello
  case handover(lang: String?, kinds: [RecordKind] = [])
  case vars
  case variable(name: String)
  case varAdd(name: String, value: String, lang: String?, test: Bool = false)
  case varSet(name: String, value: String, lang: String?, test: Bool = false)
  case varRemove(name: String, lang: String?)
}

enum RequestKey: String, CodingKey {
  case op, names, argv, cwd, path, lang, ask, choice, name, value, projects, grant, limit, source, destination, tty, test, kinds
}

extension WireRequest: Codable {
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: RequestKey.self)
    let op = try c.decode(String.self, forKey: .op)
    let lang = try c.decodeIfPresent(String.self, forKey: .lang)
    func text(_ key: RequestKey) throws -> String { try c.decode(String.self, forKey: key) }
    func list(_ key: RequestKey) throws -> [String] { try c.decode([String].self, forKey: key) }
    func marked() throws -> Bool { try c.decodeIfPresent(Bool.self, forKey: .test) ?? false }
    switch op {
    case "issue":
      self = .issue(
        IssueRequest(
          names: try list(.names), argv: try list(.argv), cwd: try text(.cwd), path: try text(.path), lang: lang))
    case "answer": self = .answer(ask: try text(.ask), choice: try c.decode(Choice.self, forKey: .choice))
    case "list": self = .list
    case "add":
      self = .add(
        name: try text(.name), value: try text(.value), projects: try list(.projects), lang: lang,
        source: try c.decodeIfPresent(String.self, forKey: .source), test: try marked())
    case "set":
      self = .set(
        name: try text(.name), value: try text(.value), lang: lang,
        source: try c.decodeIfPresent(String.self, forKey: .source), test: try marked())
    case "show":
      self = .show(
        name: try text(.name), lang: lang, destination: try c.decodeIfPresent(Destination.self, forKey: .destination),
        tty: try c.decodeIfPresent(String.self, forKey: .tty))
    case "remove": self = .remove(name: try text(.name), lang: lang)
    case "projects": self = .projects(name: try text(.name), projects: try list(.projects), lang: lang)
    case "revoke": self = .revoke(grant: try text(.grant))
    case "journal": self = .journal(limit: try c.decodeIfPresent(Int.self, forKey: .limit) ?? JOURNAL_DEFAULT_LIMIT)
    case "asks": self = .asks
    case "hello": self = .hello
    case "handover":
      let kinds = try c.decodeIfPresent([String].self, forKey: .kinds) ?? []
      self = .handover(lang: lang, kinds: kinds.compactMap(RecordKind.init(rawValue:)))
    case "vars", "var", "var-add", "var-set", "var-remove": self = try Self.variableRequest(op, c)
    default: throw WireError.unknownOp(op)
    }
  }

  public func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: RequestKey.self)
    switch self {
    case .issue(let r):
      try c.encode("issue", forKey: .op)
      try c.encode(r.names, forKey: .names)
      try c.encode(r.argv, forKey: .argv)
      try c.encode(r.cwd, forKey: .cwd)
      try c.encode(r.path, forKey: .path)
      try c.encodeIfPresent(r.lang, forKey: .lang)
    case .answer(let ask, let choice):
      try c.encode("answer", forKey: .op)
      try c.encode(ask, forKey: .ask)
      try c.encode(choice, forKey: .choice)
    case .list:
      try c.encode("list", forKey: .op)
    case .add(let name, let value, let projects, let lang, let source, let test):
      try c.encode("add", forKey: .op)
      try c.encode(name, forKey: .name)
      try c.encode(value, forKey: .value)
      try c.encode(projects, forKey: .projects)
      try c.encodeIfPresent(lang, forKey: .lang)
      try c.encodeIfPresent(source, forKey: .source)
      if test { try c.encode(true, forKey: .test) }
    case .set(let name, let value, let lang, let source, let test):
      try c.encode("set", forKey: .op)
      try c.encode(name, forKey: .name)
      try c.encode(value, forKey: .value)
      try c.encodeIfPresent(lang, forKey: .lang)
      try c.encodeIfPresent(source, forKey: .source)
      if test { try c.encode(true, forKey: .test) }
    case .show(let name, let lang, let destination, let tty):
      try c.encode("show", forKey: .op)
      try c.encode(name, forKey: .name)
      try c.encodeIfPresent(lang, forKey: .lang)
      try c.encodeIfPresent(destination, forKey: .destination)
      try c.encodeIfPresent(tty, forKey: .tty)
    case .remove(let name, let lang):
      try c.encode("remove", forKey: .op)
      try c.encode(name, forKey: .name)
      try c.encodeIfPresent(lang, forKey: .lang)
    case .projects(let name, let projects, let lang):
      try c.encode("projects", forKey: .op)
      try c.encode(name, forKey: .name)
      try c.encode(projects, forKey: .projects)
      try c.encodeIfPresent(lang, forKey: .lang)
    case .revoke(let grant):
      try c.encode("revoke", forKey: .op)
      try c.encode(grant, forKey: .grant)
    case .journal(let limit):
      try c.encode("journal", forKey: .op)
      try c.encode(limit, forKey: .limit)
    case .asks:
      try c.encode("asks", forKey: .op)
    case .hello:
      try c.encode("hello", forKey: .op)
    case .handover(let lang, let kinds):
      try c.encode("handover", forKey: .op)
      try c.encodeIfPresent(lang, forKey: .lang)
      if !kinds.isEmpty { try c.encode(kinds, forKey: .kinds) }
    case .vars, .variable, .varAdd, .varSet, .varRemove:
      try encodeVariable(&c)
    }
  }
}

public struct GrantItem: Codable, Equatable {
  public let id: String
  public let file: String
  public let project: String?
  public let display: String?

  public init(id: String, file: String, project: String?, display: String? = nil) {
    self.id = id
    self.file = file
    self.project = project
    self.display = display
  }

  private enum CodingKeys: String, CodingKey { case id, file, project, display }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = try c.decode(String.self, forKey: .id)
    file = try c.decode(String.self, forKey: .file)
    project = try c.decodeIfPresent(String.self, forKey: .project)
    display = try c.decodeIfPresent(String.self, forKey: .display)
  }

  public func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: CodingKeys.self)
    try c.encode(id, forKey: .id)
    try c.encode(file, forKey: .file)
    try c.encode(project, forKey: .project)
    try c.encodeIfPresent(display, forKey: .display)
  }
}

public struct SecretItem: Codable, Equatable {
  public let name: String
  public let projects: [String]
  public let grants: [GrantItem]
  public let lastGiven: Double?
  public let unreadable: Bool

  public init(name: String, projects: [String], grants: [GrantItem], lastGiven: Double?, unreadable: Bool = false) {
    self.name = name
    self.projects = projects
    self.grants = grants
    self.lastGiven = lastGiven
    self.unreadable = unreadable
  }

  public init(_ row: SecretRow, lastGiven: Double?) {
    self.init(
      name: row.name, projects: row.projects,
      grants: row.grants.map { GrantItem(id: $0.id, file: $0.file, project: $0.project, display: $0.display.map(shownCommand)) },
      lastGiven: lastGiven,
      unreadable: row.unreadable)
  }

  private enum CodingKeys: String, CodingKey { case name, projects, grants, lastGiven, unreadable }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    name = try c.decode(String.self, forKey: .name)
    projects = try c.decode([String].self, forKey: .projects)
    grants = try c.decode([GrantItem].self, forKey: .grants)
    lastGiven = try c.decodeIfPresent(Double.self, forKey: .lastGiven)
    unreadable = try c.decodeIfPresent(Bool.self, forKey: .unreadable) ?? false
  }

  public func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: CodingKeys.self)
    try c.encode(name, forKey: .name)
    try c.encode(projects, forKey: .projects)
    try c.encode(grants, forKey: .grants)
    try c.encode(lastGiven, forKey: .lastGiven)
    try c.encode(unreadable, forKey: .unreadable)
  }
}

public struct ListedVariable: Codable, Equatable {
  public let name: String
  public let at: Int64

  public init(name: String, at: Int64) {
    self.name = name
    self.at = at
  }
}

public enum WireResponse: Equatable {
  case ok(Bool)
  case values(exe: String, [String: String], argv: [String]? = nil, variables: [String: String] = [:])
  case refused(name: String?, Reason)
  case notFound(command: String)
  case secrets([SecretItem], variables: [ListedVariable] = [], variablesOff: Bool = false)
  case value(String)
  case lines([JournalLine])
  case asks([Ask])
  case records([HandedRecord])
  case variables([Variable], off: Bool)

  public static let denied = WireResponse.refused(name: nil, .denied)

  public init(_ result: IssueResult) {
    switch result {
    case .values(let exe, let values, let argv, let variables): self = .values(exe: exe, values, argv: argv, variables: variables)
    case .refused(let name, let reason): self = .refused(name: name, reason)
    case .notFound(let command): self = .notFound(command: command)
    }
  }
}

private enum ResponseKey: String, CodingKey {
  case ok, exe, values, argv, name, reason, command, secrets, value, lines, asks, records, variables, off, vars, variablesOff
}

extension WireResponse: Codable {
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: ResponseKey.self)
    if try c.decode(Bool.self, forKey: .ok) {
      self = try Self.success(c)
    } else {
      self = try Self.failure(c)
    }
  }

  private static func success(_ c: KeyedDecodingContainer<ResponseKey>) throws -> WireResponse {
    if c.contains(.exe) {
      return .values(
        exe: try c.decode(String.self, forKey: .exe), try c.decode([String: String].self, forKey: .values),
        argv: try c.decodeIfPresent([String].self, forKey: .argv),
        variables: try c.decodeIfPresent([String: String].self, forKey: .vars) ?? [:])
    }
    if c.contains(.variables), !c.contains(.secrets) {
      return .variables(
        try c.decode([Variable].self, forKey: .variables), off: try c.decodeIfPresent(Bool.self, forKey: .off) ?? false)
    }
    if c.contains(.secrets) {
      return .secrets(
        try c.decode([SecretItem].self, forKey: .secrets),
        variables: try c.decodeIfPresent([ListedVariable].self, forKey: .variables) ?? [],
        variablesOff: try c.decodeIfPresent(Bool.self, forKey: .variablesOff) ?? false)
    }
    if c.contains(.value) { return .value(try c.decode(String.self, forKey: .value)) }
    if c.contains(.lines) { return .lines(try c.decode([JournalLine].self, forKey: .lines)) }
    if c.contains(.asks) { return .asks(try c.decode([Ask].self, forKey: .asks)) }
    if c.contains(.records) { return .records(try c.decode([HandedRecord].self, forKey: .records)) }
    return .ok(true)
  }

  private static func failure(_ c: KeyedDecodingContainer<ResponseKey>) throws -> WireResponse {
    guard let reason = try c.decodeIfPresent(String.self, forKey: .reason) else { return .ok(false) }
    if reason == NOT_FOUND_REASON { return .notFound(command: try c.decode(String.self, forKey: .command)) }
    guard let known = Reason(rawValue: reason) else { return .ok(false) }
    return .refused(name: try c.decodeIfPresent(String.self, forKey: .name), known)
  }

  public func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: ResponseKey.self)
    switch self {
    case .ok(let ok):
      try c.encode(ok, forKey: .ok)
    case .values(let exe, let values, let argv, let variables):
      try c.encode(true, forKey: .ok)
      try c.encode(exe, forKey: .exe)
      try c.encode(values, forKey: .values)
      try c.encodeIfPresent(argv, forKey: .argv)
      try c.encode(variables, forKey: .vars)
    case .refused(let name, let reason):
      try c.encode(false, forKey: .ok)
      try c.encodeIfPresent(name, forKey: .name)
      try c.encode(reason, forKey: .reason)
    case .notFound(let command):
      try c.encode(false, forKey: .ok)
      try c.encode(NOT_FOUND_REASON, forKey: .reason)
      try c.encode(command, forKey: .command)
    case .secrets(let items, let variables, let off):
      try c.encode(true, forKey: .ok)
      try c.encode(items, forKey: .secrets)
      if !variables.isEmpty || off { try c.encode(variables, forKey: .variables) }
      if off { try c.encode(true, forKey: .variablesOff) }
    case .value(let value):
      try c.encode(true, forKey: .ok)
      try c.encode(value, forKey: .value)
    case .lines(let lines):
      try c.encode(true, forKey: .ok)
      try c.encode(lines, forKey: .lines)
    case .asks(let asks):
      try c.encode(true, forKey: .ok)
      try c.encode(asks, forKey: .asks)
    case .records(let records):
      try c.encode(true, forKey: .ok)
      try c.encode(records, forKey: .records)
    case .variables(let variables, let off):
      try c.encode(true, forKey: .ok)
      try c.encode(variables, forKey: .variables)
      if off { try c.encode(true, forKey: .off) }
    }
  }
}

public let ISSUE_REPLY_SECONDS: Double = 200
public let PRESENCE_REPLY_SECONDS: Double = 90
public let PLAIN_REPLY_SECONDS: Double = 10
public let VARIABLE_REPLY_SECONDS: Double = 2

public func replyWaitSeconds(_ request: WireRequest) -> Double {
  switch request {
  case .issue: return ISSUE_REPLY_SECONDS
  case .answer, .show, .add, .set, .remove, .projects, .handover, .varAdd, .varSet, .varRemove: return PRESENCE_REPLY_SECONDS
  case .list, .revoke, .journal, .asks, .hello: return PLAIN_REPLY_SECONDS
  case .vars, .variable: return VARIABLE_REPLY_SECONDS
  }
}

public func valueAllowed(_ request: WireRequest, testMode: Bool) -> Bool {
  switch request {
  case .add(_, _, _, _, _, let test), .set(_, _, _, _, let test), .varAdd(_, _, _, let test), .varSet(_, _, _, let test):
    return !testMode || test
  default: return true
  }
}

public func decodeRequest(_ line: Data) throws -> WireRequest {
  guard line.count <= WIRE_LINE_LIMIT else { throw WireError.tooLong }
  return try JSONDecoder().decode(WireRequest.self, from: line)
}

public func wireLine<T: Encodable>(_ value: T) throws -> Data {
  let encoder = JSONEncoder()
  encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
  var data = try encoder.encode(value)
  data.append(0x0A)
  return data
}

private enum MarkKey: String, CodingKey { case test }

public struct MarkedResponse: Encodable {
  let response: WireResponse
  let test: Bool

  public init(_ response: WireResponse, test: Bool) {
    self.response = response
    self.test = test
  }

  public func encode(to encoder: Encoder) throws {
    try response.encode(to: encoder)
    guard test else { return }
    var c = encoder.container(keyedBy: MarkKey.self)
    try c.encode(true, forKey: .test)
  }
}

private struct TestMark: Decodable {
  let test: Bool?
}

public func fromTestIssuer(_ line: Data) -> Bool {
  (try? JSONDecoder().decode(TestMark.self, from: line))?.test == true
}
