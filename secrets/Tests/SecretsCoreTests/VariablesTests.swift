import CryptoKit
import XCTest
@testable import SecretsCore

private let SERVICE = "patchbay-var.00112233aabbccdd"
private let JIRA = Variable(name: "JIRA_URL", value: "https://jira.example", at: 5)
private let MAIL = Variable(name: "MAIL_HOST", value: "smtp.example", at: 7)
private let OLD = ["S": "a"]
private let NEW = ["S": "b"]
private let THIRD = ["T": "c"]

private func lp(_ text: String) -> Data { lp(Data(text.utf8)) }

private func lp(_ bytes: Data) -> Data {
  var count = UInt64(bytes.count).bigEndian
  return Data(bytes: &count, count: 8) + bytes
}

private func bytes(_ key: SymmetricKey?) -> Data? { key?.withUnsafeBytes { Data($0) } }

private func hex(_ data: some Sequence<UInt8>) -> String { data.map { String(format: "%02x", $0) }.joined() }

private func key(_ secrets: [String: String]) throws -> SymmetricKey { try XCTUnwrap(variableKey(secrets)) }

private func mac(_ secrets: [String: String], _ variables: [Variable], seq: UInt64 = 1) throws -> String {
  listDigest(key: try key(secrets), service: SERVICE, seq: seq, variables: variables)
}

private func item(_ variables: [Variable], macs: [String], seq: UInt64 = 1) throws -> VaultRead {
  .data(try encodeList(variables, seq: seq, macs: macs))
}

private func signed(_ variables: [Variable], _ secrets: [String: String], seq: UInt64 = 1) throws -> VaultRead {
  try item(variables, macs: [try mac(secrets, variables, seq: seq)], seq: seq)
}

private func check(_ read: VaultRead, _ secrets: [String: String]) throws -> ListState {
  verifyList([read, .missing], key: try key(secrets), service: SERVICE)
}

private func raw(_ object: [String: Any]) throws -> VaultRead {
  .data(try JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]))
}

final class VariablesTests: XCTestCase {
  func testTheConstantsAreThePlansOwn() {
    XCTAssertEqual(VARIABLE_SERVICE_PREFIX, "patchbay-var")
    XCTAssertEqual(VARIABLE_MARKER, "patchbay-var")
    XCTAssertEqual(ListSlot.a.rawValue, "list-a")
    XCTAssertEqual(ListSlot.b.rawValue, "list-b")
    XCTAssertEqual(ListSlot.a.other, .b)
    XCTAssertEqual(ListSlot.b.other, .a)
    XCTAssertEqual(VARIABLE_RECORD_VERSION, 1)
    XCTAssertEqual(VARIABLE_KEY_LABEL, "patchbay-secret variables key v1")
    XCTAssertEqual(VARIABLE_DIGEST_TAG, "patchbay-secret variables v1")
    XCTAssertEqual(VARIABLE_LIST_MACS, 2)
    XCTAssertEqual(RUN_VARIABLES_NAME, "PATCHBAY_VARIABLES")
    XCTAssertEqual(variableService(codeHashHex: "00112233AABBCCDDEEFF"), SERVICE)
    XCTAssertNil(variableService(codeHashHex: "0011"))
    XCTAssertNil(variableService(codeHashHex: "zz112233aabbccddeeff"))
  }

  func testTheKeyIsHKDFOverTheSortedNamesAndValues() throws {
    let ikm = lp("2") + lp("A") + lp("1") + lp("B") + lp("2")
    let expected = HKDF<SHA256>.deriveKey(
      inputKeyMaterial: SymmetricKey(data: ikm), salt: Data(), info: Data("patchbay-secret variables key v1".utf8),
      outputByteCount: 32)
    var first: [String: String] = [:]
    first["B"] = "2"
    first["A"] = "1"
    var second: [String: String] = [:]
    second["A"] = "1"
    second["B"] = "2"
    XCTAssertEqual(bytes(variableKey(first)), bytes(expected))
    XCTAssertEqual(bytes(variableKey(second)), bytes(expected))
  }

  func testNoSecretGivesNoKey() {
    XCTAssertNil(variableKey([:]))
  }

  func testTheKeyChangesWithAnyNameOrValue() {
    let base = bytes(variableKey(["A": "1", "B": "2"]))
    XCTAssertNotEqual(bytes(variableKey(["A": "1", "C": "2"])), base)
    XCTAssertNotEqual(bytes(variableKey(["A": "1", "B": "3"])), base)
    XCTAssertNotEqual(bytes(variableKey(["A": "1"])), base)
    XCTAssertNotEqual(bytes(variableKey(["AB": "C"])), bytes(variableKey(["A": "BC"])))
  }

  func testTheDigestCoversTagServiceCountNamesTimesAndValues() throws {
    let secret = try key(OLD)
    let message =
      lp("patchbay-secret variables v1") + lp(SERVICE) + lp("3") + lp("2") + lp(JIRA.name) + lp("5") + lp(JIRA.value)
      + lp(MAIL.name) + lp("7") + lp(MAIL.value)
    let expected = hex(HMAC<SHA256>.authenticationCode(for: message, using: secret))
    XCTAssertEqual(listDigest(key: secret, service: SERVICE, seq: 3, variables: [JIRA, MAIL]), expected)
    XCTAssertEqual(listDigest(key: secret, service: SERVICE, seq: 3, variables: [MAIL, JIRA]), expected)
    XCTAssertNotEqual(listDigest(key: secret, service: SERVICE + "0", seq: 3, variables: [JIRA, MAIL]), expected)
    XCTAssertNotEqual(listDigest(key: secret, service: SERVICE, seq: 4, variables: [JIRA, MAIL]), expected)
    XCTAssertNotEqual(listDigest(key: secret, service: SERVICE, seq: 3, variables: [JIRA]), expected)
  }

  func testAValidListIsValid() throws {
    XCTAssertEqual(try check(try signed([JIRA, MAIL], OLD), OLD), .valid([JIRA, MAIL]))
    XCTAssertEqual(try check(try signed([], OLD), OLD), .valid([]))
  }

  func testTheItemIsTheSortedCanonicalJSON() throws {
    let text = String(decoding: try encodeList([JIRA], seq: 1, macs: ["ab"]), as: UTF8.self)
    XCTAssertEqual(text, #"{"macs":["ab"],"seq":1,"v":1,"variables":[{"at":5,"name":"JIRA_URL","value":"https://jira.example"}]}"#)
  }

  func testAMissingItemIsEmptyOnlyWithoutASecret() throws {
    XCTAssertEqual(verifyList([.missing, .missing], key: nil, service: SERVICE), .valid([]))
    XCTAssertEqual(verifyList([.missing, try signed([], OLD)], key: nil, service: SERVICE), .invalid)
  }

  func testAMissingItemWithASecretIsInvalid() throws {
    XCTAssertEqual(try check(.missing, OLD), .invalid)
    XCTAssertEqual(verifyList([.missing, .missing], key: try key(OLD), service: SERVICE), .invalid)
  }

  func testAPresentListWithoutAKeyIsInvalid() throws {
    XCTAssertEqual(verifyList([try signed([JIRA], OLD), .missing], key: nil, service: SERVICE), .invalid)
    XCTAssertEqual(verifyList([.missing, try signed([], OLD)], key: nil, service: SERVICE), .invalid)
  }

  func testEitherOfTwoDigestsValidates() throws {
    let both = try item([JIRA], macs: [try mac(OLD, [JIRA]), try mac(NEW, [JIRA])])
    XCTAssertEqual(try check(both, OLD), .valid([JIRA]))
    XCTAssertEqual(try check(both, NEW), .valid([JIRA]))
    XCTAssertEqual(try check(both, THIRD), .invalid)
  }

  func testThreeMacsOrBadHexIsInvalid() throws {
    let good = try mac(OLD, [JIRA])
    XCTAssertEqual(try check(try item([JIRA], macs: [good, good, good]), OLD), .invalid)
    XCTAssertEqual(try check(try item([JIRA], macs: [good.uppercased()]), OLD), .invalid)
    XCTAssertEqual(try check(try item([JIRA], macs: [String(good.dropLast())]), OLD), .invalid)
    XCTAssertEqual(try check(try item([JIRA], macs: []), OLD), .invalid)
  }

  func testAListOverwrittenFromOutsideIsInvalid() throws {
    let macs = [try mac(OLD, [JIRA, MAIL])]
    let changed = Variable(name: JIRA.name, value: "https://evil.example", at: JIRA.at)
    let later = Variable(name: JIRA.name, value: JIRA.value, at: 6)
    XCTAssertEqual(try check(try item([changed, MAIL], macs: macs), OLD), .invalid)
    XCTAssertEqual(try check(try item([later, MAIL], macs: macs), OLD), .invalid)
    XCTAssertEqual(try check(try item([JIRA], macs: macs), OLD), .invalid)
    XCTAssertEqual(try check(try item([MAIL, JIRA], macs: macs), OLD), .invalid)
  }

  func testAListSignedUnderAnotherSecretSetIsInvalid() throws {
    XCTAssertEqual(try check(try signed([JIRA], THIRD), OLD), .invalid)
    XCTAssertEqual(try check(try signed([], THIRD), OLD), .invalid)
  }

  func testABadVersionNameOrValueIsInvalid() throws {
    let entry: [String: Any] = ["at": JIRA.at, "name": JIRA.name, "value": JIRA.value]
    XCTAssertEqual(try check(try raw(["macs": [try mac(OLD, [JIRA])], "seq": 1, "v": 1, "variables": [entry]]), OLD), .valid([JIRA]))
    XCTAssertEqual(try check(try raw(["macs": [try mac(OLD, [JIRA])], "seq": 1, "v": 2, "variables": [entry]]), OLD), .invalid)
    let path = Variable(name: "PATH", value: "/bin", at: 1)
    XCTAssertEqual(try check(try signed([path], OLD), OLD), .invalid)
    let line = Variable(name: "LINE", value: "a\nb", at: 1)
    XCTAssertEqual(try check(try signed([line], OLD), OLD), .invalid)
    let twice = [JIRA, Variable(name: JIRA.name, value: "other", at: 9)]
    XCTAssertEqual(try check(try signed(twice, OLD), OLD), .invalid)
    let early = Variable(name: "EARLY", value: "x", at: -1)
    XCTAssertEqual(try check(try signed([early], OLD), OLD), .invalid)
    XCTAssertEqual(try check(try signed([JIRA], OLD, seq: 0), OLD), .invalid)
    XCTAssertEqual(try check(try item([JIRA], macs: [try mac(OLD, [JIRA], seq: 1)], seq: 2), OLD), .invalid)
    XCTAssertEqual(try check(.data(Data("not json".utf8)), OLD), .invalid)
    XCTAssertEqual(try check(.unreadable, OLD), .invalid)
  }

  func testTheHigherSeqWinsRegardlessOfSlot() throws {
    let older = try signed([JIRA], OLD, seq: 2)
    let newer = try signed([MAIL], OLD, seq: 3)
    XCTAssertEqual(verifyList([older, newer], key: try key(OLD), service: SERVICE), .valid([MAIL]))
    XCTAssertEqual(verifyList([newer, older], key: try key(OLD), service: SERVICE), .valid([MAIL]))
  }

  func testANonVerifyingSpareBesideAValidListIsIgnored() throws {
    let good = try signed([JIRA], OLD, seq: 2)
    let forged = try item([MAIL], macs: [try mac(THIRD, [MAIL], seq: 9)], seq: 9)
    XCTAssertEqual(verifyList([forged, good], key: try key(OLD), service: SERVICE), .valid([JIRA]))
    XCTAssertEqual(verifyList([good, .unreadable], key: try key(OLD), service: SERVICE), .valid([JIRA]))
  }

  func testVariableNameAllowedRefusesForbiddenNames() {
    for name in ["PATH", "HOME", "PYTHONNOUSERSITE", "NODE_OPTIONS", "DYLD_X", "PATCHBAY_VARIABLES", "lower", ""] {
      XCTAssertFalse(variableNameAllowed(name), name)
    }
    XCTAssertTrue(variableNameAllowed("JIRA_URL"))
  }

  func testVariableValueAllowed() {
    XCTAssertTrue(variableValueAllowed("it's $x `y` \\"))
    XCTAssertTrue(variableValueAllowed("Привет"))
    XCTAssertTrue(variableValueAllowed(String(repeating: "a", count: WIRE_LINE_LIMIT)))
    let refused = ["", "a\nb", "a\rb", "a\tb", "a\u{0}b", "a\u{200B}b", "a\u{202E}b", "a\u{2028}b", "a\u{2029}b"]
    for value in refused { XCTAssertFalse(variableValueAllowed(value), value.debugDescription) }
    XCTAssertFalse(variableValueAllowed(String(repeating: "a", count: WIRE_LINE_LIMIT + 1)))
  }
}
