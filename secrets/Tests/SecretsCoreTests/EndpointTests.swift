import XCTest
@testable import SecretsCore

private let ISSUER_REQUESTS: [WireRequest] = [
  .issue(IssueRequest(names: ["TOKEN"], argv: ["tool"], cwd: "/p", path: "/usr/bin", lang: nil)),
  .answer(ask: "abc", choice: .once),
  .list,
  .add(name: "TOKEN", value: "v", projects: [], lang: nil),
  .set(name: "TOKEN", value: "v", lang: nil),
  .show(name: "TOKEN", lang: "en", destination: .pipe),
  .remove(name: "TOKEN", lang: nil),
  .projects(name: "TOKEN", projects: ["a"], lang: nil),
  .revoke(grant: "g1"),
  .journal(limit: 10),
  .asks,
  .hello,
  .vars,
  .variable(name: "TOKEN"),
  .varAdd(name: "TOKEN", value: "v", lang: nil),
  .varSet(name: "TOKEN", value: "v", lang: nil, test: true),
  .varRemove(name: "TOKEN", lang: "ru"),
]

final class EndpointTests: XCTestCase {
  func testTheIssuerSocketServesEveryRequestButTheHandover() {
    for request in ISSUER_REQUESTS { XCTAssertTrue(served(request, on: .issuer), "\(request)") }
    XCTAssertFalse(served(.handover(lang: "ru"), on: .issuer))
    XCTAssertFalse(served(.handover(lang: nil), on: .issuer))
  }

  func testTheHandoverSocketServesOnlyTheHandover() {
    for request in ISSUER_REQUESTS { XCTAssertFalse(served(request, on: .handover), "\(request)") }
    XCTAssertTrue(served(.handover(lang: "ru"), on: .handover))
    XCTAssertTrue(served(.handover(lang: nil), on: .handover))
  }

  func testAPlannedCountThatStillHoldsSaysNothingAndAChangedOneNamesBothCounts() {
    XCTAssertNil(plannedCountChanged(planned: nil, now: 3))
    XCTAssertNil(plannedCountChanged(planned: 13, now: 13))
    XCTAssertNil(plannedCountChanged(planned: 0, now: 0))
    XCTAssertEqual(
      plannedCountChanged(planned: 13, now: 12),
      "the installed program's readable secrets changed between the plan and the move (13 planned, 12 now): NOT adopted; run the update again")
    XCTAssertEqual(
      plannedCountChanged(planned: 2, now: 0),
      "the installed program's readable secrets changed between the plan and the move (2 planned, 0 now): NOT adopted; run the update again")
  }
}
