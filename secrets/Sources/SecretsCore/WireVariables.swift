import Foundation

extension WireRequest {
  static func variableRequest(_ op: String, _ c: KeyedDecodingContainer<RequestKey>) throws -> WireRequest {
    let lang = try c.decodeIfPresent(String.self, forKey: .lang)
    let marked = try c.decodeIfPresent(Bool.self, forKey: .test) ?? false
    func text(_ key: RequestKey) throws -> String { try c.decode(String.self, forKey: key) }
    switch op {
    case "vars": return .vars
    case "var": return .variable(name: try text(.name))
    case "var-add": return .varAdd(name: try text(.name), value: try text(.value), lang: lang, test: marked)
    case "var-set": return .varSet(name: try text(.name), value: try text(.value), lang: lang, test: marked)
    case "var-remove": return .varRemove(name: try text(.name), lang: lang)
    default: throw WireError.unknownOp(op)
    }
  }

  func encodeVariable(_ c: inout KeyedEncodingContainer<RequestKey>) throws {
    switch self {
    case .vars:
      try c.encode("vars", forKey: .op)
    case .variable(let name):
      try c.encode("var", forKey: .op)
      try c.encode(name, forKey: .name)
    case .varAdd(let name, let value, let lang, let test):
      try encodeValue(&c, op: "var-add", name: name, value: value, lang: lang, test: test)
    case .varSet(let name, let value, let lang, let test):
      try encodeValue(&c, op: "var-set", name: name, value: value, lang: lang, test: test)
    case .varRemove(let name, let lang):
      try c.encode("var-remove", forKey: .op)
      try c.encode(name, forKey: .name)
      try c.encodeIfPresent(lang, forKey: .lang)
    default:
      throw WireError.unknownOp("")
    }
  }

  private func encodeValue(
    _ c: inout KeyedEncodingContainer<RequestKey>, op: String, name: String, value: String, lang: String?, test: Bool
  ) throws {
    try c.encode(op, forKey: .op)
    try c.encode(name, forKey: .name)
    try c.encode(value, forKey: .value)
    try c.encodeIfPresent(lang, forKey: .lang)
    if test { try c.encode(true, forKey: .test) }
  }
}
