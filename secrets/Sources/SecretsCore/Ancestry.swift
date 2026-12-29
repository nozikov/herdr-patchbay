import Foundation

public let TERMINAL_VARIABLE = "HC_TERMINAL_ID"
public let ANCESTRY_LIMIT = 32
private let ARGC_BYTES = MemoryLayout<Int32>.size
private let NUL: UInt8 = 0

private func stringEnd(_ bytes: [UInt8], from start: Int) -> Int? {
  bytes[start...].firstIndex(of: NUL)
}

public func environmentOf(procArgs data: Data) -> [String: String]? {
  let bytes = [UInt8](data)
  guard bytes.count >= ARGC_BYTES else { return nil }
  let argc = bytes.prefix(ARGC_BYTES).withUnsafeBytes { $0.loadUnaligned(as: Int32.self) }
  guard argc >= 0, var index = stringEnd(bytes, from: ARGC_BYTES) else { return nil }
  while index < bytes.count, bytes[index] == NUL { index += 1 }
  for _ in 0..<argc {
    guard index < bytes.count, let end = stringEnd(bytes, from: index) else { return nil }
    index = end + 1
  }
  var environment: [String: String] = [:]
  while index < bytes.count, let end = stringEnd(bytes, from: index), end > index {
    let entry = String(decoding: bytes[index..<end], as: UTF8.self)
    if let equals = entry.firstIndex(of: "="), environment[String(entry[..<equals])] == nil {
      environment[String(entry[..<equals])] = String(entry[entry.index(after: equals)...])
    }
    index = end + 1
  }
  return environment
}

public func outermostTerminal(_ innerToOuter: [[String: String]]) -> String? {
  innerToOuter.last { !($0[TERMINAL_VARIABLE] ?? "").isEmpty }?[TERMINAL_VARIABLE]
}
