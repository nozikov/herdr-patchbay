import XCTest
@testable import SecretsCore

private func bytes(_ text: String) -> Data { Data(text.utf8) }

private func item(_ name: String, projects: [String] = [], grants: [GrantItem] = [], lastGiven: Double? = nil, unreadable: Bool = false)
  -> SecretItem
{
  SecretItem(name: name, projects: projects, grants: grants, lastGiven: lastGiven, unreadable: unreadable)
}

final class LegacyTests: XCTestCase {
  func testLegacyListingSplitsReadableUnreadableAndSkipped() throws {
    let line = try wireLine(
      WireResponse.secrets([
        item("TOKEN", projects: ["a"], grants: [GrantItem(id: "g", file: "/f", project: "a")], lastGiven: 5),
        item("GONE", unreadable: true),
        item("bad-name"),
        item("bad-locked", unreadable: true),
        item("KEY"),
      ]))
    let listing = legacyListing(line)
    XCTAssertEqual(listing?.readable.map(\.name), ["TOKEN", "KEY"])
    XCTAssertEqual(listing?.readable.first?.projects, ["a"])
    XCTAssertEqual(listing?.unreadable, ["GONE"])
    XCTAssertEqual(listing?.skipped, ["bad-name", "bad-locked"])
    let marked = try wireLine(MarkedResponse(.secrets([item("TOKEN")]), test: true))
    XCTAssertEqual(legacyListing(marked)?.readable.map(\.name), ["TOKEN"])
    XCTAssertEqual(legacyListing(line.dropLast())?.readable.count, 2)
    XCTAssertEqual(legacyListing(bytes(#"{"ok":true,"secrets":[]}"# + "\n")), LegacyListing(readable: [], unreadable: [], skipped: []))
  }

  func testLegacyListingRefusesAnythingButOneSecretsLine() throws {
    let line = try wireLine(WireResponse.secrets([item("TOKEN")]))
    XCTAssertNil(legacyListing(Data()))
    XCTAssertNil(legacyListing(line + line))
    XCTAssertNil(legacyListing(line + bytes("\n")))
    XCTAssertNil(legacyListing(bytes("\n") + line))
    XCTAssertNil(legacyListing(bytes(#"{"ok":false,"reason":"denied"}"# + "\n")))
    XCTAssertNil(legacyListing(bytes(#"{"ok":true}"# + "\n")))
    XCTAssertNil(legacyListing(bytes(#"{"ok":true,"value":"x"}"# + "\n")))
    XCTAssertNil(legacyListing(bytes(#"{"ok":true,"exe":"/x","values":{},"secrets":[]}"# + "\n")))
    XCTAssertNil(legacyListing(bytes("not json\n")))
    XCTAssertNil(legacyListing(bytes(#"{"ok":true,"secrets":[{"name":"A"}]}"# + "\n")))
  }

  func testShownValueDropsExactlyOneNewline() {
    XCTAssertEqual(shownValue(bytes("a\n\n")), "a\n")
    XCTAssertEqual(shownValue(bytes("a\r\n")), "a\r")
    XCTAssertEqual(shownValue(bytes("a\n")), "a")
    XCTAssertEqual(shownValue(bytes("a")), "a")
    XCTAssertNil(shownValue(bytes("")))
    XCTAssertNil(shownValue(bytes("\n")))
    XCTAssertNil(shownValue(Data([0x61, 0xFF, 0x0A])))
    XCTAssertEqual(shownValue(bytes(String(repeating: "x", count: WIRE_LINE_LIMIT) + "\n"))?.utf8.count, WIRE_LINE_LIMIT)
    XCTAssertNil(shownValue(bytes(String(repeating: "x", count: WIRE_LINE_LIMIT + 1) + "\n")))
  }

  func testSameListingIgnoresGrantsAndLastGivenButNotProjects() {
    let before = LegacyListing(readable: [item("A", projects: ["a"]), item("B")], unreadable: ["C"], skipped: ["d"])
    let regranted = LegacyListing(
      readable: [item("A", projects: ["a"], grants: [GrantItem(id: "g", file: "/f", project: nil)], lastGiven: 9), item("B", lastGiven: 1)],
      unreadable: ["C"], skipped: ["d"])
    XCTAssertTrue(sameListing(before, regranted))
    XCTAssertTrue(sameListing(before, LegacyListing(readable: [item("B"), item("A", projects: ["a"])], unreadable: ["C"], skipped: ["d"])))
    XCTAssertFalse(sameListing(before, LegacyListing(readable: [item("A", projects: ["b"]), item("B")], unreadable: ["C"], skipped: ["d"])))
    XCTAssertFalse(sameListing(before, LegacyListing(readable: [item("A", projects: ["a"])], unreadable: ["C"], skipped: ["d"])))
    XCTAssertFalse(sameListing(before, LegacyListing(readable: [item("A", projects: ["a"]), item("B")], unreadable: [], skipped: ["d"])))
    XCTAssertFalse(sameListing(before, LegacyListing(readable: [item("A", projects: ["a"]), item("E")], unreadable: ["C"], skipped: ["d"])))
    XCTAssertFalse(sameListing(before, LegacyListing(readable: [item("A", projects: ["a"]), item("B")], unreadable: ["C"], skipped: [])))
  }

  func testAPipedValueNeedsTheFinalNewlineTheInstalledShowAlwaysWrites() {
    XCTAssertEqual(pipedValue(bytes("a\n")), "a")
    XCTAssertEqual(pipedValue(bytes("a\n\n")), "a\n")
    XCTAssertNil(pipedValue(bytes("a")))
    XCTAssertNil(pipedValue(bytes("a\nb")))
    XCTAssertNil(pipedValue(bytes("")))
    XCTAssertNil(pipedValue(bytes("\n")))
    XCTAssertNil(pipedValue(Data([0x61, 0xFF, 0x0A])))
  }

  func testAListingNamingOneSecretTwiceIsCaughtAcrossReadableUnreadableAndSkipped() {
    XCTAssertFalse(repeatsAName(LegacyListing(readable: [item("A"), item("B")], unreadable: ["C"], skipped: ["d"])))
    XCTAssertTrue(repeatsAName(LegacyListing(readable: [item("A"), item("A")], unreadable: [], skipped: [])))
    XCTAssertTrue(repeatsAName(LegacyListing(readable: [item("A")], unreadable: ["A"], skipped: [])))
    XCTAssertTrue(repeatsAName(LegacyListing(readable: [], unreadable: ["C", "C"], skipped: [])))
    XCTAssertTrue(repeatsAName(LegacyListing(readable: [], unreadable: [], skipped: ["d", "d"])))
  }

  func testAShowReadIsAValueOnlyWithStatusZeroAndTheFinalNewlineAndOtherwiseSaysWhy() {
    XCTAssertEqual(showRead(status: 0, stdout: bytes("v\n")), .value("v"))
    XCTAssertEqual(showRead(status: 0, stdout: bytes("v\n\n")), .value("v\n"))
    XCTAssertEqual(showRead(status: 0, stdout: bytes("v")), .truncated)
    XCTAssertEqual(showRead(status: 0, stdout: bytes("")), .truncated)
    XCTAssertEqual(showRead(status: 0, stdout: Data([0x61, 0xFF, 0x0A])), .truncated)
    XCTAssertEqual(showRead(status: 0, stdout: bytes(String(repeating: "x", count: WIRE_LINE_LIMIT + 1) + "\n")), .truncated)
    XCTAssertEqual(showRead(status: 77, stdout: bytes("v\n")), .refused)
    XCTAssertEqual(showRead(status: 69, stdout: bytes("v\n")), .unreachable)
    XCTAssertEqual(showRead(status: 64, stdout: Data()), .unreachable)
  }
}
