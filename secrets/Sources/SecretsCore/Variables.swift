import CryptoKit
import Foundation

public let VARIABLE_SERVICE_PREFIX = "patchbay-var"
public let VARIABLE_MARKER = "patchbay-var"
public let VARIABLE_RECORD_VERSION = 1
public let VARIABLE_KEY_LABEL = "patchbay-secret variables key v1"
public let VARIABLE_DIGEST_TAG = "patchbay-secret variables v1"
public let VARIABLE_LIST_MACS = 2

private let VARIABLE_KEY_BYTES = 32
private let MAC_HEX_CHARACTERS = 64
private let LOWERCASE_HEX = Set("0123456789abcdef")
private let REFUSED_VALUE_CATEGORIES: Set<Unicode.GeneralCategory> = [
  .control, .format, .lineSeparator, .paragraphSeparator,
]

public struct Variable: Codable, Equatable {
  public let name: String
  public let value: String
  public let at: Int64

  public init(name: String, value: String, at: Int64) {
    self.name = name
    self.value = value
    self.at = at
  }
}

public enum ListState: Equatable {
  case valid([Variable])
  case invalid
}

public enum ListSlot: String, CaseIterable {
  case a = "list-a"
  case b = "list-b"

  public var other: ListSlot { self == .a ? .b : .a }
}

struct ListItem: Codable {
  let macs: [String]
  let seq: UInt64
  let v: Int
  let variables: [Variable]
}

public func variableService(codeHashHex: String) -> String? {
  let hex = codeHashHex.lowercased()
  guard hex.count >= GENERATION_HASH_CHARACTERS, hex.allSatisfy(\.isHexDigit) else { return nil }
  return VARIABLE_SERVICE_PREFIX + "." + hex.prefix(GENERATION_HASH_CHARACTERS)
}

func byteOrder(_ a: String, _ b: String) -> Bool { a.utf8.lexicographicallyPrecedes(b.utf8) }

func sortedByName(_ variables: [Variable]) -> [Variable] { variables.sorted { byteOrder($0.name, $1.name) } }

private func lengthPrefixed(_ text: String) -> Data {
  var count = UInt64(text.utf8.count).bigEndian
  return Data(bytes: &count, count: MemoryLayout<UInt64>.size) + Data(text.utf8)
}

public func variableKey(_ secrets: [String: String]) -> SymmetricKey? {
  guard !secrets.isEmpty else { return nil }
  var material = lengthPrefixed(String(secrets.count))
  for name in secrets.keys.sorted(by: byteOrder) {
    material += lengthPrefixed(name) + lengthPrefixed(secrets[name] ?? "")
  }
  return HKDF<SHA256>.deriveKey(
    inputKeyMaterial: SymmetricKey(data: material), salt: Data(), info: Data(VARIABLE_KEY_LABEL.utf8),
    outputByteCount: VARIABLE_KEY_BYTES)
}

private func digestMessage(service: String, seq: UInt64, variables: [Variable]) -> Data {
  var message = lengthPrefixed(VARIABLE_DIGEST_TAG) + lengthPrefixed(service) + lengthPrefixed(String(seq))
    + lengthPrefixed(String(variables.count))
  for variable in sortedByName(variables) {
    message += lengthPrefixed(variable.name) + lengthPrefixed(String(variable.at)) + lengthPrefixed(variable.value)
  }
  return message
}

public func listDigest(key: SymmetricKey, service: String, seq: UInt64, variables: [Variable]) -> String {
  let message = digestMessage(service: service, seq: seq, variables: variables)
  let code = HMAC<SHA256>.authenticationCode(for: message, using: key)
  return code.map { String(format: "%02x", $0) }.joined()
}

public func encodeList(_ variables: [Variable], seq: UInt64, macs: [String]) throws -> Data {
  let encoder = JSONEncoder()
  encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
  return try encoder.encode(ListItem(macs: macs, seq: seq, v: VARIABLE_RECORD_VERSION, variables: variables))
}

func decodeList(_ data: Data) -> ListItem? { try? JSONDecoder().decode(ListItem.self, from: data) }

private func macBytes(_ hex: String) -> Data? {
  guard hex.count == MAC_HEX_CHARACTERS, hex.allSatisfy(LOWERCASE_HEX.contains) else { return nil }
  var bytes = Data()
  var index = hex.startIndex
  while index < hex.endIndex {
    let next = hex.index(index, offsetBy: 2)
    guard let byte = UInt8(hex[index..<next], radix: 16) else { return nil }
    bytes.append(byte)
    index = next
  }
  return bytes
}

func listRulesHold(_ variables: [Variable]) -> Bool {
  let namesAscending = zip(variables, variables.dropFirst()).allSatisfy { byteOrder($0.name, $1.name) }
  return namesAscending
    && variables.allSatisfy { variableNameAllowed($0.name) && variableValueAllowed($0.value) && $0.at >= 0 }
}

func verifiedItem(_ item: ListItem, key: SymmetricKey, service: String) -> Bool {
  guard item.v == VARIABLE_RECORD_VERSION, item.seq >= 1, (1...VARIABLE_LIST_MACS).contains(item.macs.count),
    listRulesHold(item.variables)
  else { return false }
  let codes = item.macs.map(macBytes)
  guard codes.allSatisfy({ $0 != nil }) else { return false }
  let message = digestMessage(service: service, seq: item.seq, variables: item.variables)
  return codes.compactMap { $0 }.contains { HMAC<SHA256>.isValidAuthenticationCode($0, authenticating: message, using: key) }
}

func verifiedRead(_ read: VaultRead, key: SymmetricKey, service: String) -> ListItem? {
  guard case .data(let data) = read, let item = decodeList(data), verifiedItem(item, key: key, service: service)
  else { return nil }
  return item
}

public func verifyList(_ reads: [VaultRead], key: SymmetricKey?, service: String) -> ListState {
  guard let key else { return reads.allSatisfy { $0 == .missing } ? .valid([]) : .invalid }
  let best = reads.compactMap { verifiedRead($0, key: key, service: service) }.max { $0.seq < $1.seq }
  return best.map { .valid($0.variables) } ?? .invalid
}

public func variableNameAllowed(_ name: String) -> Bool {
  validName(name) && !cannotBeGiven(name)
}

public func variableValueAllowed(_ value: String) -> Bool {
  (1...WIRE_LINE_LIMIT).contains(value.utf8.count)
    && !value.unicodeScalars.contains { REFUSED_VALUE_CATEGORIES.contains($0.properties.generalCategory) }
}
