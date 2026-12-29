import XCTest
@testable import SecretsCore

private func roundTrip<T: Codable & Equatable>(_ value: T, file: StaticString = #filePath, line: UInt = #line) throws {
  let data = try wireLine(value)
  XCTAssertEqual(data.last, 0x0A, file: file, line: line)
  XCTAssertEqual(data.filter { $0 == 0x0A }.count, 1, file: file, line: line)
  XCTAssertEqual(try JSONDecoder().decode(T.self, from: data.dropLast()), value, file: file, line: line)
}

private func json(_ value: some Encodable) throws -> [String: Any] {
  try JSONSerialization.jsonObject(with: try wireLine(value)) as? [String: Any] ?? [:]
}

final class WireTests: XCTestCase {
  let requests: [WireRequest] = [
    .issue(IssueRequest(names: ["TOKEN", "KEY"], argv: ["tool", "a b"], cwd: "/p", path: "/usr/bin", lang: "ru")),
    .issue(IssueRequest(names: ["TOKEN"], argv: ["tool"], cwd: "/p", path: "/usr/bin", lang: nil)),
    .answer(ask: "abc", choice: .once),
    .answer(ask: "abc", choice: .always),
    .answer(ask: "abc", choice: .no),
    .list,
    .add(name: "TOKEN", value: "v\u{1}\n\"x", projects: ["a", "b"], lang: "ru"),
    .set(name: "TOKEN", value: "v", lang: nil),
    .add(name: "TOKEN", value: "v", projects: [], lang: nil, source: "stdin", test: true),
    .set(name: "TOKEN", value: "v", lang: nil, test: true),
    .show(name: "TOKEN", lang: "en"),
    .remove(name: "TOKEN", lang: "ru"),
    .projects(name: "TOKEN", projects: [], lang: nil),
    .revoke(grant: "g1"),
    .journal(limit: 200),
    .hello,
  ]

  let responses: [WireResponse] = [
    .ok(true),
    .ok(false),
    .values(exe: "/usr/bin/tool", ["TOKEN": "v"]),
    .refused(name: "TOKEN", .denied),
    .refused(name: "TOKEN", .timeout),
    .refused(name: "TOKEN", .unknown),
    .refused(name: "TOKEN", .outOfScope),
    .refused(name: "TOKEN", .noUi),
    .refused(name: nil, .answered),
    .denied,
    .notFound(command: "nope"),
    .secrets([
      SecretItem(name: "TOKEN", projects: ["a"], grants: [GrantItem(id: "g1", file: "/x", project: nil)], lastGiven: 5),
      SecretItem(name: "KEY", projects: [], grants: [], lastGiven: nil),
      SecretItem(name: "GONE", projects: [], grants: [], lastGiven: nil, unreadable: true),
    ]),
    .secrets([]),
    .value("v"),
    .lines([JournalLine(at: 1, name: "TOKEN", command: "tool", project: "a", machine: "mac", result: "given", reason: nil)]),
  ]

  func testHandoverRequestAndRecordsReplyRoundTrip() throws {
    let request = try wireLine(WireRequest.handover(lang: "ru"))
    XCTAssertEqual(String(decoding: request, as: UTF8.self), "{\"lang\":\"ru\",\"op\":\"handover\"}\n")
    XCTAssertEqual(try decodeRequest(request.dropLast()), .handover(lang: "ru"))
    XCTAssertEqual(try decodeRequest(Data(#"{"op":"handover"}"#.utf8)), .handover(lang: nil))
    let full = Grant(
      id: "g", name: "TOKEN", file: "/x.sh", sha256: "s", project: "a", exeSha256: "e", argvSha256: "v", display: "x.sh run")
    let reply = WireResponse.records([
      HandedRecord(name: "TOKEN", value: "v\n\"x", projects: ["a", "b"], grants: [full]),
      HandedRecord(name: "KEY", value: "k", projects: [], grants: []),
    ])
    try roundTrip(reply)
    try roundTrip(WireResponse.records([]))
    let shape = try json(reply)
    XCTAssertEqual(shape["ok"] as? Bool, true)
    let first = (shape["records"] as? [[String: Any]])?.first ?? [:]
    XCTAssertEqual(Set(first.keys), ["name", "value", "projects", "grants"])
  }

  func testHandoverWaitsAsLongAsAPresenceOp() {
    XCTAssertEqual(replyWaitSeconds(.handover(lang: nil)), PRESENCE_REPLY_SECONDS)
    XCTAssertTrue(valueAllowed(.handover(lang: nil), testMode: true))
  }

  func testEveryRequestRoundTrips() throws {
    for request in requests { try roundTrip(request) }
  }

  func testEveryResponseRoundTrips() throws {
    for response in responses { try roundTrip(response) }
  }

  func testRequestsDecodeFromTheDocumentedLines() throws {
    let issue = #"{"op":"issue","names":["TOKEN"],"argv":["tool"],"cwd":"/p","path":"/bin","terminal":null,"lang":"ru"}"#
    XCTAssertEqual(
      try decodeRequest(Data(issue.utf8)),
      .issue(IssueRequest(names: ["TOKEN"], argv: ["tool"], cwd: "/p", path: "/bin", lang: "ru")))
    XCTAssertEqual(try decodeRequest(Data(#"{"op":"list","lang":"ru"}"#.utf8)), .list)
    XCTAssertEqual(try decodeRequest(Data(#"{"op":"journal"}"#.utf8)), .journal(limit: JOURNAL_DEFAULT_LIMIT))
    XCTAssertEqual(
      try decodeRequest(Data(#"{"op":"answer","ask":"x","choice":"always","lang":"en"}"#.utf8)),
      .answer(ask: "x", choice: .always))
  }

  func testResponsesHaveTheDocumentedShape() throws {
    XCTAssertEqual(String(decoding: try wireLine(WireResponse.denied), as: UTF8.self), "{\"ok\":false,\"reason\":\"denied\"}\n")
    XCTAssertEqual(String(decoding: try wireLine(WireResponse.secrets([])), as: UTF8.self), "{\"ok\":true,\"secrets\":[]}\n")
    let row = try json(WireResponse.secrets([SecretItem(name: "K", projects: [], grants: [GrantItem(id: "g", file: "/f", project: nil)], lastGiven: nil)]))
    let item = (row["secrets"] as? [[String: Any]])?.first ?? [:]
    XCTAssertTrue(item["lastGiven"] is NSNull)
    XCTAssertTrue(((item["grants"] as? [[String: Any]])?.first?["project"]) is NSNull)
    XCTAssertEqual(item["unreadable"] as? Bool, false)
    XCTAssertEqual(Set(((item["grants"] as? [[String: Any]])?.first ?? [:]).keys), ["id", "file", "project"])
    let issued = try json(WireRequest.issue(IssueRequest(names: [], argv: [], cwd: "/", path: "", lang: nil)))
    XCTAssertNil(issued["terminal"])
  }

  func testIssueResultsBecomeResponses() {
    XCTAssertEqual(WireResponse(.values(exe: "/t", ["A": "v"])), .values(exe: "/t", ["A": "v"]))
    XCTAssertEqual(
      WireResponse(.values(exe: "/t", ["A": "v"], variables: ["V": "w"])), .values(exe: "/t", ["A": "v"], variables: ["V": "w"]))
    XCTAssertEqual(WireResponse(.refused(name: "A", .timeout)), .refused(name: "A", .timeout))
    XCTAssertEqual(WireResponse(.notFound("nope")), .notFound(command: "nope"))
  }

  func testTheIssueReplyCarriesVarsAndAlwaysSaysThem() throws {
    let given = WireResponse.values(exe: "/t", ["A": "s"], variables: ["V": "w"])
    let line = try wireLine(given)
    XCTAssertEqual(String(decoding: line, as: UTF8.self), "{\"exe\":\"/t\",\"ok\":true,\"values\":{\"A\":\"s\"},\"vars\":{\"V\":\"w\"}}\n")
    XCTAssertEqual(try JSONDecoder().decode(WireResponse.self, from: line.dropLast()), given)
    let none = try wireLine(WireResponse.values(exe: "/t", ["A": "s"]))
    XCTAssertEqual(String(decoding: none, as: UTF8.self), "{\"exe\":\"/t\",\"ok\":true,\"values\":{\"A\":\"s\"},\"vars\":{}}\n")
  }

  func testUnknownOpIsAnErrorNotACrash() {
    XCTAssertThrowsError(try decodeRequest(Data(#"{"op":"steal","name":"TOKEN"}"#.utf8))) {
      XCTAssertEqual($0 as? WireError, .unknownOp("steal"))
    }
    XCTAssertThrowsError(try decodeRequest(Data(#"{"name":"TOKEN"}"#.utf8)))
    XCTAssertThrowsError(try decodeRequest(Data("not json".utf8)))
    XCTAssertThrowsError(try decodeRequest(Data(#"{"op":"answer","ask":"x","choice":"maybe"}"#.utf8)))
  }

  func testALineOver64KiBIsRejected() throws {
    let padding = String(repeating: "x", count: WIRE_LINE_LIMIT)
    let line = Data(#"{"op":"show","name":"\#(padding)"}"#.utf8)
    XCTAssertThrowsError(try decodeRequest(line)) { XCTAssertEqual($0 as? WireError, .tooLong) }
    XCTAssertEqual(WIRE_LINE_LIMIT, 65536)
    let fits = Data(#"{"op":"show","name":"\#(String(repeating: "x", count: WIRE_LINE_LIMIT - 40))"}"#.utf8)
    XCTAssertNoThrow(try decodeRequest(fits))
  }

  func testATestIssuerMarksEveryResponse() throws {
    let marked = try wireLine(MarkedResponse(.value("v"), test: true)).dropLast()
    let json = try JSONSerialization.jsonObject(with: marked) as? [String: Any]
    XCTAssertEqual(json?["test"] as? Bool, true)
    XCTAssertEqual(try JSONDecoder().decode(WireResponse.self, from: marked), .value("v"))
    XCTAssertTrue(fromTestIssuer(marked))
    XCTAssertFalse(fromTestIssuer(try wireLine(MarkedResponse(.value("v"), test: false)).dropLast()))
    XCTAssertFalse(fromTestIssuer(try wireLine(WireResponse.ok(true)).dropLast()))
  }

  func testAValueTravelsInsideTheRequestAndHelloIsItsOwnOp() throws {
    XCTAssertEqual(
      try decodeRequest(Data(#"{"op":"add","name":"TOKEN","value":"v","projects":[],"source":"stdin"}"#.utf8)),
      .add(name: "TOKEN", value: "v", projects: [], lang: nil, source: "stdin"))
    XCTAssertThrowsError(try decodeRequest(Data(#"{"op":"set","name":"TOKEN","valueFile":"v1"}"#.utf8)))
    XCTAssertEqual(try decodeRequest(Data(#"{"op":"hello"}"#.utf8)), .hello)
    XCTAssertEqual(try json(WireRequest.hello).keys.sorted(), ["op"])
    XCTAssertNil(try json(WireRequest.set(name: "T", value: "v", lang: nil))["test"])
    XCTAssertEqual(try json(WireRequest.set(name: "T", value: "v", lang: nil, test: true))["test"] as? Bool, true)
    XCTAssertTrue(valueAllowed(.set(name: "T", value: "v", lang: nil), testMode: false))
    XCTAssertFalse(valueAllowed(.set(name: "T", value: "v", lang: nil), testMode: true))
    XCTAssertTrue(valueAllowed(.add(name: "T", value: "v", projects: [], lang: nil, test: true), testMode: true))
    XCTAssertTrue(valueAllowed(.list, testMode: true))
  }

  func testTheAsksOpAndItsAnswerRoundTrip() throws {
    XCTAssertEqual(try decodeRequest(Data(#"{"op":"asks"}"#.utf8)), .asks)
    XCTAssertEqual(try decodeRequest(try wireLine(WireRequest.asks).dropLast()), .asks)
    let ask = Ask(
      id: "a1", at: 1, names: ["TOKEN"], command: "node x.js", file: "/p/x.js", changed: false, allowAlways: true,
      project: nil, machine: "mac", terminal: "t1")
    let line = try wireLine(WireResponse.asks([ask])).dropLast()
    XCTAssertEqual(try JSONDecoder().decode(WireResponse.self, from: line), .asks([ask]))
    let script = Ask(
      id: "a2", at: 1, names: ["TOKEN"], command: "node x.js", file: "/p/x.js", changed: false, allowAlways: true,
      project: nil, machine: "mac", terminal: nil, interpreter: "/usr/bin/node")
    let scriptLine = try wireLine(WireResponse.asks([script])).dropLast()
    XCTAssertEqual(try JSONDecoder().decode(WireResponse.self, from: scriptLine), .asks([script]))
    let scriptJSON = try JSONSerialization.jsonObject(with: scriptLine) as? [String: Any]
    XCTAssertEqual((scriptJSON?["asks"] as? [[String: Any]])?.first?["interpreter"] as? String, "/usr/bin/node")
    let json = try JSONSerialization.jsonObject(with: line) as? [String: Any]
    XCTAssertEqual(json?["ok"] as? Bool, true)
    XCTAssertEqual((json?["asks"] as? [[String: Any]])?.first?["id"] as? String, "a1")
    XCTAssertEqual(try JSONDecoder().decode(WireResponse.self, from: try wireLine(WireResponse.asks([])).dropLast()), .asks([]))
  }
}

