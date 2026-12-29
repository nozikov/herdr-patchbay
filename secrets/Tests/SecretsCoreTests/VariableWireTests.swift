import XCTest
@testable import SecretsCore

private func text(_ value: some Encodable) throws -> String {
  String(decoding: try wireLine(value), as: UTF8.self)
}

final class VariableWireTests: XCTestCase {
  func testVariableRequestsRoundTripAsExactJSON() throws {
    let lines: [(WireRequest, String)] = [
      (.vars, #"{"op":"vars"}"#),
      (.variable(name: "A"), #"{"name":"A","op":"var"}"#),
      (.varAdd(name: "A", value: "v", lang: "ru"), #"{"lang":"ru","name":"A","op":"var-add","value":"v"}"#),
      (.varAdd(name: "A", value: "v", lang: "en", test: true), #"{"lang":"en","name":"A","op":"var-add","test":true,"value":"v"}"#),
      (.varSet(name: "A", value: "w", lang: "ru"), #"{"lang":"ru","name":"A","op":"var-set","value":"w"}"#),
      (.varSet(name: "A", value: "w", lang: nil, test: true), #"{"name":"A","op":"var-set","test":true,"value":"w"}"#),
      (.varRemove(name: "A", lang: "ru"), #"{"lang":"ru","name":"A","op":"var-remove"}"#),
      (.varRemove(name: "A", lang: nil), #"{"name":"A","op":"var-remove"}"#),
    ]
    for (request, line) in lines {
      XCTAssertEqual(try text(request), line + "\n")
      XCTAssertEqual(try decodeRequest(Data(line.utf8)), request)
    }
  }

  func testVarsReplyRoundTripsWithAndWithoutOff() throws {
    let variables = [Variable(name: "A", value: "v", at: 5)]
    let plain = WireResponse.variables(variables, off: false)
    XCTAssertEqual(try text(plain), #"{"ok":true,"variables":[{"at":5,"name":"A","value":"v"}]}"# + "\n")
    let off = WireResponse.variables([], off: true)
    XCTAssertEqual(try text(off), #"{"off":true,"ok":true,"variables":[]}"# + "\n")
    for response in [plain, off, .variables([], off: false)] {
      XCTAssertEqual(try JSONDecoder().decode(WireResponse.self, from: try wireLine(response)), response)
    }
    XCTAssertEqual(try JSONDecoder().decode(WireResponse.self, from: Data(#"{"ok":true,"secrets":[]}"#.utf8)), .secrets([]))
    XCTAssertEqual(try JSONDecoder().decode(WireResponse.self, from: Data(#"{"ok":true,"value":"v"}"#.utf8)), .value("v"))
  }

  func testTheNewReasonsRoundTrip() throws {
    for (reason, word) in [(Reason.off, "off"), (.noSecret, "no-secret"), (.lastSecret, "last-secret")] {
      let response = WireResponse.refused(name: "A", reason)
      XCTAssertEqual(try text(response), #"{"name":"A","ok":false,"reason":"\#(word)"}"# + "\n")
      XCTAssertEqual(try JSONDecoder().decode(WireResponse.self, from: try wireLine(response)), response)
    }
  }

  func testVariableReadsWaitHalfASecondAndChangesWaitForPresence() {
    XCTAssertEqual(VARIABLE_REPLY_SECONDS, 2)
    XCTAssertEqual(replyWaitSeconds(.vars), VARIABLE_REPLY_SECONDS)
    XCTAssertEqual(replyWaitSeconds(.variable(name: "A")), VARIABLE_REPLY_SECONDS)
    XCTAssertEqual(replyWaitSeconds(.varAdd(name: "A", value: "v", lang: nil)), PRESENCE_REPLY_SECONDS)
    XCTAssertEqual(replyWaitSeconds(.varSet(name: "A", value: "v", lang: nil)), PRESENCE_REPLY_SECONDS)
    XCTAssertEqual(replyWaitSeconds(.varRemove(name: "A", lang: nil)), PRESENCE_REPLY_SECONDS)
  }

  func testATestIssuerRefusesAnUnmarkedVariableValue() {
    XCTAssertFalse(valueAllowed(.varAdd(name: "A", value: "v", lang: nil), testMode: true))
    XCTAssertFalse(valueAllowed(.varSet(name: "A", value: "v", lang: nil), testMode: true))
    XCTAssertTrue(valueAllowed(.varAdd(name: "A", value: "v", lang: nil, test: true), testMode: true))
    XCTAssertTrue(valueAllowed(.varSet(name: "A", value: "v", lang: nil, test: true), testMode: true))
    XCTAssertTrue(valueAllowed(.varAdd(name: "A", value: "v", lang: nil), testMode: false))
    XCTAssertTrue(valueAllowed(.vars, testMode: true))
    XCTAssertTrue(valueAllowed(.varRemove(name: "A", lang: nil), testMode: true))
  }
}
