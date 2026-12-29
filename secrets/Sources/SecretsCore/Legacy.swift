import Foundation

private let LINE_BREAK: UInt8 = 0x0A

public struct LegacyListing: Equatable {
  public let readable: [SecretItem]
  public let unreadable: [String]
  public let skipped: [String]
  public let variables: [ListedVariable]
  public let variablesOff: Bool

  public init(
    readable: [SecretItem], unreadable: [String], skipped: [String], variables: [ListedVariable] = [], variablesOff: Bool = false
  ) {
    self.readable = readable
    self.unreadable = unreadable
    self.skipped = skipped
    self.variables = variables
    self.variablesOff = variablesOff
  }
}

private func withoutFinalBreak(_ data: Data) -> Data {
  let bytes = Data(data)
  return bytes.last == LINE_BREAK ? bytes.dropLast() : bytes
}

public func legacyListing(_ listStdout: Data) -> LegacyListing? {
  let line = withoutFinalBreak(listStdout)
  guard !line.isEmpty, !line.contains(LINE_BREAK),
    case .secrets(let items, let variables, let off) = try? JSONDecoder().decode(WireResponse.self, from: line)
  else { return nil }
  let named = items.filter { validName($0.name) }
  return LegacyListing(
    readable: named.filter { !$0.unreadable }, unreadable: named.filter(\.unreadable).map(\.name),
    skipped: items.filter { !validName($0.name) }.map(\.name), variables: off ? [] : variables, variablesOff: off)
}

public func variablesListing(_ stdout: Data) -> [Variable]? {
  let line = withoutFinalBreak(stdout)
  guard !line.isEmpty, !line.contains(LINE_BREAK),
    case .variables(let variables, let off) = try? JSONDecoder().decode(WireResponse.self, from: line)
  else { return nil }
  return off ? [] : variables
}

public func listed(_ variables: [Variable]) -> [ListedVariable] {
  sortedByName(variables).map { ListedVariable(name: $0.name, at: $0.at) }
}

public func shownValue(_ stdout: Data) -> String? {
  let value = withoutFinalBreak(stdout)
  guard !value.isEmpty, value.count <= WIRE_LINE_LIMIT else { return nil }
  return String(data: value, encoding: .utf8)
}

public func pipedValue(_ stdout: Data) -> String? {
  guard stdout.last == LINE_BREAK else { return nil }
  return shownValue(stdout)
}

public enum ShowRead: Equatable {
  case value(String)
  case truncated
  case refused
  case unreachable
}

public func showRead(status: Int32, stdout: Data) -> ShowRead {
  switch status {
  case 0: return pipedValue(stdout).map(ShowRead.value) ?? .truncated
  case EX_NOPERM: return .refused
  default: return .unreachable
  }
}

public func repeatsAName(_ listing: LegacyListing) -> Bool {
  let names = listing.readable.map(\.name) + listing.unreadable + listing.skipped
  return Set(names).count != names.count
}

private func scopes(_ listing: LegacyListing) -> [[String]] {
  listing.readable.map { [$0.name] + $0.projects }.sorted { $0.lexicographicallyPrecedes($1) }
}

private func timed(_ variables: [ListedVariable]) -> [ListedVariable] {
  variables.sorted { byteOrder($0.name, $1.name) }
}

public func sameListing(_ a: LegacyListing, _ b: LegacyListing) -> Bool {
  scopes(a) == scopes(b) && a.unreadable.sorted() == b.unreadable.sorted() && a.skipped.sorted() == b.skipped.sorted()
    && timed(a.variables) == timed(b.variables) && a.variablesOff == b.variablesOff
}
