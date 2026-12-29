import XCTest
@testable import SecretsCore

final class VariablePromptsTests: XCTestCase {
  func testMiddleKeepsSixtyAndFiftyNine() {
    let text = String(repeating: "a", count: 60) + String(repeating: "m", count: 100) + String(repeating: "z", count: 59)
    let shown = shownField(text, keep: .middle)
    XCTAssertTrue(shown.cut)
    XCTAssertEqual(shown.text, String(repeating: "a", count: 60) + "\u{2026}" + String(repeating: "z", count: 59))
    XCTAssertEqual(shown.text.unicodeScalars.count, 120)
    XCTAssertEqual(shownField("short", keep: .middle).text, "short")
  }

  func testAddTextShowsValueAndLength() {
    XCTAssertEqual(
      variableReason(.add, "JIRA_URL", value: "https://jira.example", old: nil, lang: "en"),
      "add the variable JIRA_URL with the value \u{201C}https://jira.example\u{201D} (20 characters)")
    XCTAssertEqual(
      variableReason(.add, "JIRA_URL", value: "https://jira.example", old: nil, lang: "ru"),
      "добавить переменную JIRA_URL со значением «https://jira.example» (20 знаков)")
    XCTAssertEqual(
      variableReason(.add, "A", value: "x", old: nil, lang: nil), "add the variable A with the value \u{201C}x\u{201D} (1 character)")
  }

  func testChangeText() {
    XCTAssertEqual(
      variableReason(.change, "A", value: "new", old: "old", lang: "en"), "change the variable A to \u{201C}new\u{201D} (3 characters)")
    XCTAssertEqual(variableReason(.change, "A", value: "new", old: "old", lang: "ru"), "сменить переменную A на «new» (3 знака)")
  }

  func testRemoveText() {
    XCTAssertEqual(variableReason(.remove, "JIRA_URL", value: nil, old: "v", lang: "en"), "remove the variable JIRA_URL")
    XCTAssertEqual(variableReason(.remove, "JIRA_URL", value: nil, old: "v", lang: "ru"), "удалить переменную JIRA_URL")
  }

  func testHiddenCharactersBecomeStandIns() {
    XCTAssertEqual(
      variableReason(.add, "A", value: "x;y", old: nil, lang: nil), "add the variable A with the value \u{201C}x\\u{3B}y\u{201D} (3 characters)")
    XCTAssertEqual(shownVariable(new: "x«y", old: nil), "x\\u{AB}y")
    XCTAssertEqual(shownVariable(new: "x\u{201C}y\u{201D}", old: nil), "x\\u{201C}y\\u{201D}")
    XCTAssertEqual(shownVariable(new: "a\\b", old: nil), "a\\\\b")
    XCTAssertEqual(shownVariable(new: "a\u{2026}b", old: nil), "a\\u{2026}b")
    XCTAssertNotEqual(
      variableReason(.add, "A", value: "x;y", old: nil, lang: nil), variableReason(.add, "A", value: "xy", old: nil, lang: nil))
    XCTAssertNotEqual(shownVariable(new: "a\\u{3B}b", old: nil), shownVariable(new: "a;b", old: nil))
  }

  func testRussianCountForms() {
    let forms = [1: "(1 знак)", 2: "(2 знака)", 3: "(3 знака)", 5: "(5 знаков)", 11: "(11 знаков)", 12: "(12 знаков)", 20: "(20 знаков)", 21: "(21 знак)", 22: "(22 знака)", 111: "(111 знаков)"]
    for (count, form) in forms {
      XCTAssertTrue(
        variableReason(.add, "A", value: String(repeating: "x", count: count), old: nil, lang: "ru").hasSuffix(" " + form), "\(count)")
    }
  }

  func testSchemeAndHostAreNeverCut() {
    let host = "https://" + String(repeating: "h", count: 150) + ".example"
    let value = host + "/" + String(repeating: "p", count: 300)
    let shown = "/" + String(repeating: "p", count: 19) + "\u{2026}" + String(repeating: "p", count: 19)
    XCTAssertEqual(
      variableReason(.add, "U", value: value, old: nil, lang: nil),
      "add the variable U with the value \u{201C}" + host + shown + "\u{201D} (467 characters)")
  }

  func testALongValueWithoutAHostIsMiddleCut() {
    let value = String(repeating: "a", count: 100) + String(repeating: "b", count: 100)
    XCTAssertEqual(
      shownVariable(new: value, old: nil), String(repeating: "a", count: 60) + "\u{2026}" + String(repeating: "b", count: 59))
  }

  func testAChangeShowsTheDifferingSegment() {
    let old = "jdbc:x:" + String(repeating: "a", count: 200) + "OLD" + String(repeating: "b", count: 200)
    let new = "jdbc:x:" + String(repeating: "a", count: 200) + "NEW" + String(repeating: "b", count: 200)
    XCTAssertEqual(
      variableReason(.change, "DB", value: new, old: old, lang: "en"),
      "change the variable DB to \u{201C}\u{2026}aaaaaaaaaaaaaaaaaaaaNEWbbbbbbbbbbbbbbbbbbbb\u{2026}\u{201D} (410 characters)")
  }

  func testAChangeKeepsTheHostWhole() {
    let host = "https://db.example"
    let old = host + "/" + String(repeating: "a", count: 100) + "1"
    let new = host + "/" + String(repeating: "a", count: 100) + "2"
    XCTAssertEqual(shownVariable(new: new, old: old), host + "\u{2026}" + String(repeating: "a", count: 20) + "2")
  }

  func testNonLatinLettersAreSaid() {
    let value = "https://j\u{0456}ra.example"
    XCTAssertTrue(variableReason(.add, "A", value: value, old: nil, lang: "en").hasSuffix(" (20 characters). Contains non-Latin letters"))
    XCTAssertTrue(variableReason(.add, "A", value: value, old: nil, lang: "ru").hasSuffix(" (20 знаков). Есть не латинские буквы"))
    XCTAssertFalse(variableReason(.add, "A", value: "https://jira.example", old: nil, lang: "en").contains("non-Latin"))
  }

  func testWideSpacesBecomeStandIns() {
    XCTAssertNotEqual(shownVariable(new: "a b", old: nil), shownVariable(new: "a\u{A0}b", old: nil))
    XCTAssertEqual(shownVariable(new: "a\u{A0}b", old: nil), "a\\u{A0}b")
    XCTAssertEqual(shownVariable(new: "a\u{2003}b\u{3000}c", old: nil), "a\\u{2003}b\\u{3000}c")
    XCTAssertEqual(shownVariable(new: "a b", old: nil), "a b")
    XCTAssertNotEqual(
      variableReason(.add, "A", value: "a b", old: nil, lang: nil), variableReason(.add, "A", value: "a\u{A0}b", old: nil, lang: nil))
  }

  func testAnyNonASCIIScalarIsSaid() {
    for value in ["a\u{2215}b", "a\u{2010}b", "a\u{2024}b", "a\u{A0}b"] {
      XCTAssertTrue(variableReason(.add, "A", value: value, old: nil, lang: "en").hasSuffix(" characters). Contains non-ASCII signs"), value)
      XCTAssertTrue(variableReason(.add, "A", value: value, old: nil, lang: "ru").hasSuffix(" знака). Есть знаки не из ASCII"), value)
    }
    XCTAssertTrue(variableReason(.add, "A", value: "\u{0456}\u{2215}", old: nil, lang: "en").hasSuffix(". Contains non-Latin letters"))
    XCTAssertFalse(variableReason(.add, "A", value: "a-b/c", old: nil, lang: "en").contains("Contains"))
  }

  func testAHostAfterAtIsNeverCut() {
    let jdbc = "jdbc:oracle:thin:@db.example.test:1521/"
    let value = jdbc + String(repeating: "s", count: 200)
    XCTAssertEqual(
      variableReason(.add, "DB", value: value, old: nil, lang: nil),
      "add the variable DB with the value \u{201C}" + jdbc + String(repeating: "s", count: 29) + "\u{2026}"
        + String(repeating: "s", count: 51) + "\u{201D} (239 characters)")
    let changed = shownVariable(new: value + "t", old: value + "u")
    XCTAssertEqual(changed, "\u{2026}@db.example.test\u{2026}" + String(repeating: "s", count: 20) + "t")
    let slashed = "user@//db.example.test:1521/" + String(repeating: "s", count: 200)
    XCTAssertTrue(shownVariable(new: slashed, old: nil).contains("@//db.example.test"))
    XCTAssertTrue(shownVariable(new: slashed + "t", old: slashed + "u").contains("\u{2026}@//db.example.test\u{2026}"))
    XCTAssertEqual(
      shownVariable(new: "jdbc:oracle:thin:@db.example.test:1522/svc", old: "jdbc:oracle:thin:@db.example.test:1521/svc"),
      "\u{2026}@db.example.test:1522/svc")
  }

  func testEveryHostKeyIsNeverCut() {
    let tns =
      "(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=db1.example.test)(PORT=1521))(ADDRESS=(PROTOCOL=TCP)(host=db2.example.test)(PORT=1521))"
      + "(CONNECT_DATA=(SERVICE_NAME=" + String(repeating: "x", count: 150) + ")))"
    let added = shownVariable(new: tns, old: nil)
    XCTAssertTrue(added.contains("HOST=db1.example.test"), added)
    XCTAssertTrue(added.contains("host=db2.example.test"), added)
    XCTAssertTrue(added.contains("\u{2026}"))
    XCTAssertLessThan(added.unicodeScalars.count, tns.unicodeScalars.count)
    let changed = shownVariable(new: tns + "y", old: tns + "z")
    XCTAssertTrue(changed.contains("HOST=db1.example.test"), changed)
    XCTAssertTrue(changed.contains("host=db2.example.test"), changed)
    XCTAssertTrue(changed.hasSuffix(")))y"), changed)
  }

  func testAHostWithNoEndIsCappedAndMiddleCut() {
    for value in ["user@" + String(repeating: "h", count: 1000), "(HOST=" + String(repeating: "h", count: 1000)] {
      let shown = shownVariable(new: value, old: nil)
      XCTAssertTrue(shown.hasPrefix(String(value.prefix(100))), String(value.prefix(8)))
      XCTAssertTrue(shown.contains("\u{2026}"), String(value.prefix(8)))
      XCTAssertLessThanOrEqual(shown.unicodeScalars.count, 300, String(value.prefix(8)))
      XCTAssertLessThanOrEqual(shownVariable(new: value + "x", old: value + "y").unicodeScalars.count, 300)
    }
  }

  func testManyHostMarksCannotTurnShorteningOff() {
    for mark in ["@", "HOST=", "a://"] {
      let value = String(repeating: "h" + mark, count: 2000)
      XCTAssertLessThanOrEqual(shownVariable(new: value, old: nil).unicodeScalars.count, 300, mark)
      XCTAssertLessThanOrEqual(shownVariable(new: value + "x", old: value + "y").unicodeScalars.count, 300, mark)
    }
  }

  func testManySeparateHostsAreCappedTogether() {
    let everyKeptHostScalarThenACut = 2 * 255 + 120
    for value in [String(repeating: "(HOST=x)", count: 2000), String(repeating: "@x/", count: 2000)] {
      let shown = shownVariable(new: value, old: nil).unicodeScalars.count
      XCTAssertLessThanOrEqual(shown, everyKeptHostScalarThenACut, String(value.prefix(8)))
      XCTAssertLessThanOrEqual(shownVariable(new: value + "x", old: value + "y").unicodeScalars.count, everyKeptHostScalarThenACut)
    }
  }

  func testAHostUpToTheCapIsStillWhole() {
    let host = "user@" + String(repeating: "h", count: 250)
    let value = host + "/" + String(repeating: "p", count: 300)
    XCTAssertTrue(shownVariable(new: value, old: nil).hasPrefix(host + "/"))
  }
}
