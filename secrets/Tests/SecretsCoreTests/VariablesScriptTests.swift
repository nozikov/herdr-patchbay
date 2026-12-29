import XCTest
@testable import SecretsCore

private func folder() throws -> String {
  let url = FileManager.default.temporaryDirectory.appendingPathComponent("pbs-vars-" + UUID().uuidString)
  try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
  return url.path
}

private func text(_ data: Data) -> String { String(decoding: data, as: UTF8.self) }

final class VariablesScriptTests: XCTestCase {
  func testTheScriptQuotesEveryValueInSingleQuotes() {
    let script = variablesScript([
      Variable(name: "B", value: "$HOME `x` \\", at: 2), Variable(name: "A", value: "it's", at: 1),
    ])
    XCTAssertEqual(text(script), #"export A='it'\''s'"# + "\n" + #"export B='$HOME `x` \'"# + "\n")
  }

  func testTheScriptIsEmptyWithoutVariables() {
    XCTAssertEqual(variablesScript([]), Data())
  }

  func testTheScriptLeavesOutForbiddenNamesAndBadValues() {
    let script = variablesScript([
      Variable(name: "PATH", value: "/evil", at: 1), Variable(name: "LINE", value: "a\nb", at: 1),
      Variable(name: "PATCHBAY_VARIABLES", value: "A", at: 1), Variable(name: "OK", value: "fine", at: 1),
    ])
    XCTAssertEqual(text(script), "export OK='fine'\n")
  }

  func testTheScriptIsReplacedByRenameWithMode0600AndNoTemporaryLeft() throws {
    let path = try folder() + "/vars.sh"
    let old = Data("export A='old'\n".utf8)
    try writeVariablesScript(old, to: path)
    let reader = open(path, O_RDONLY)
    XCTAssertGreaterThanOrEqual(reader, 0)
    defer { close(reader) }
    var before = stat()
    XCTAssertEqual(fstat(reader, &before), 0)
    FileManager.default.createFile(atPath: path + ".tmp", contents: Data("stale".utf8))
    let new = Data("export A='new'\nexport B='two'\n".utf8)
    try writeVariablesScript(new, to: path)
    var buffer = [UInt8](repeating: 0, count: 64)
    let count = read(reader, &buffer, buffer.count)
    XCTAssertEqual(Data(buffer.prefix(max(count, 0))), old)
    var after = stat()
    XCTAssertEqual(stat(path, &after), 0)
    XCTAssertNotEqual(after.st_ino, before.st_ino)
    XCTAssertEqual(after.st_mode & 0o777, 0o600)
    XCTAssertEqual(FileManager.default.contents(atPath: path), new)
    XCTAssertFalse(FileManager.default.fileExists(atPath: path + ".tmp"))
  }

  func testASixtyKilobyteValueIsWrittenWhole() throws {
    let path = try folder() + "/vars.sh"
    let value = String(repeating: "x", count: 60 * 1024)
    let script = variablesScript([Variable(name: "BIG", value: value, at: 1)])
    try writeVariablesScript(script, to: path)
    XCTAssertEqual(FileManager.default.contents(atPath: path), Data("export BIG='\(value)'\n".utf8))
  }
}
