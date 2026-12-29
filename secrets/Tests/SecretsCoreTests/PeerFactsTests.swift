import XCTest
@testable import SecretsCore

private let OWN = Data([1, 1, 1])
private let OTHER = Data([2, 2, 2])
private let THIRD = Data([3, 3, 3])
private let STAGED = "/d/secrets/bin/new/Patchbay.app/Contents/MacOS/patchbay-secret"
private let PLAIN = FileEntry(isLink: false, isRegular: true, ownedByUs: true)

private func program(own: Data? = OWN, file: Data? = OTHER, running: Data? = OTHER, matches: Bool = true) -> ProgramFacts {
  ProgramFacts(ownHash: own, fileHash: file, runningHash: running, runningMatchesFile: matches)
}

private func asker(path: String? = STAGED, entry: FileEntry? = PLAIN, program facts: ProgramFacts = program()) -> StagedAskerFacts {
  StagedAskerFacts(runningPath: path, stagedPath: STAGED, staged: entry, program: facts)
}

final class PeerFactsTests: XCTestCase {
  func testAnotherBuildRunningTheFileItNamesIsAccepted() {
    XCTAssertTrue(runsOtherBuild(program()))
    XCTAssertTrue(stagedAskerAccepted(asker()))
  }

  func testTheSameBuildAsOursIsRefusedEvenAtTheStagedPath() {
    XCTAssertFalse(runsOtherBuild(program(file: OWN, running: OWN)))
    XCTAssertFalse(stagedAskerAccepted(asker(program: program(file: OWN, running: OWN))))
  }

  func testARunningCodeThatDiffersFromTheFileIsRefused() {
    XCTAssertFalse(runsOtherBuild(program(running: THIRD)))
    XCTAssertFalse(runsOtherBuild(program(matches: false)))
    XCTAssertFalse(stagedAskerAccepted(asker(program: program(running: THIRD))))
  }

  func testMissingHashesAreRefused() {
    XCTAssertFalse(runsOtherBuild(program(own: nil)))
    XCTAssertFalse(runsOtherBuild(program(file: nil)))
    XCTAssertFalse(runsOtherBuild(program(running: nil)))
  }

  func testAnAskerAtAnotherPathOrWithNoPathIsRefused() {
    XCTAssertFalse(stagedAskerAccepted(asker(path: "/elsewhere/patchbay-secret")))
    XCTAssertFalse(stagedAskerAccepted(asker(path: "/e/secrets/bin/new/Patchbay.app/Contents/MacOS/patchbay-secret")))
    XCTAssertFalse(stagedAskerAccepted(asker(path: nil)))
  }

  func testAStagedLinkANonRegularFileOrAFileOfSomeoneElseIsRefused() {
    XCTAssertFalse(stagedAskerAccepted(asker(entry: FileEntry(isLink: true, isRegular: false, ownedByUs: true))))
    XCTAssertFalse(stagedAskerAccepted(asker(entry: FileEntry(isLink: true, isRegular: true, ownedByUs: true))))
    XCTAssertFalse(stagedAskerAccepted(asker(entry: FileEntry(isLink: false, isRegular: false, ownedByUs: true))))
    XCTAssertFalse(stagedAskerAccepted(asker(entry: FileEntry(isLink: false, isRegular: true, ownedByUs: false))))
    XCTAssertFalse(stagedAskerAccepted(asker(entry: nil)))
  }
}
