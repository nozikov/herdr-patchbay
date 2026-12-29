import XCTest
@testable import SecretsCore

final class TestFolderTests: XCTestCase {
  func testATestFolderMustExistAndBeNoneOfTheRealCandidates() throws {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent("pbs-folder-" + UUID().uuidString).path
    defer { try? FileManager.default.removeItem(atPath: root) }
    let real = root + "/real"
    let other = root + "/other"
    try FileManager.default.createDirectory(atPath: real, withIntermediateDirectories: true)
    try FileManager.default.createDirectory(atPath: other, withIntermediateDirectories: true)
    try FileManager.default.createSymbolicLink(atPath: root + "/link", withDestinationPath: real)
    let candidates = [root + "/absent-candidate", real]
    XCTAssertFalse(isTestFolder(real, realCandidates: candidates))
    XCTAssertFalse(isTestFolder(real + "/", realCandidates: candidates))
    XCTAssertFalse(isTestFolder(root + "/link", realCandidates: candidates))
    XCTAssertFalse(isTestFolder(root + "/missing", realCandidates: candidates))
    XCTAssertTrue(isTestFolder(other, realCandidates: candidates))
    XCTAssertTrue(isTestFolder(real, realCandidates: [root + "/absent-candidate"]))
    XCTAssertTrue(isRealFolder(real, realCandidates: candidates))
    XCTAssertTrue(isRealFolder(root + "/link", realCandidates: candidates))
    XCTAssertFalse(isRealFolder(other, realCandidates: candidates))
    XCTAssertFalse(isRealFolder(root + "/missing", realCandidates: candidates))
    XCTAssertFalse(isRealFolder(root + "/absent-candidate", realCandidates: candidates))
  }
}
