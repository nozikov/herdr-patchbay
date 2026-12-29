import XCTest
@testable import SecretsCore

private let VALUE = "s3cr3t-SENTINEL-value"
private let TOOL = "/usr/bin/tool"

private func lockedRig() -> Rig {
  let rig = Rig(values: ["TOKEN": VALUE, "LOCKED": "?"], state: State(scopes: ["TOKEN": []]))
  rig.store.unreadable = ["LOCKED"]
  return rig
}

final class IssuerReasonTests: XCTestCase {
  func testRefusedPresenceIsCancelledForEveryManagementStep() async throws {
    let rig = Rig()
    rig.presence.answer = false
    let added = await rig.issuer.tryAdd("NEW", value: "v", projects: [])
    let changed = await rig.issuer.trySet("TOKEN", value: "v")
    let shown = await rig.issuer.tryShow("TOKEN")
    let removed = await rig.issuer.tryRemove("TOKEN")
    let moved = await rig.issuer.tryProjects("TOKEN", ["a"])
    XCTAssertEqual([added, changed, removed, moved], Array(repeating: .refused(.cancelled), count: 4))
    XCTAssertEqual(shown, .refused(.cancelled))
  }

  func testANameThatIsNotStoredIsUnknown() async throws {
    let rig = Rig()
    let changed = await rig.issuer.trySet("MISSING", value: "v")
    let shown = await rig.issuer.tryShow("MISSING")
    let removed = await rig.issuer.tryRemove("MISSING")
    let moved = await rig.issuer.tryProjects("MISSING", [])
    XCTAssertEqual([changed, removed, moved], Array(repeating: .refused(.unknown), count: 3))
    XCTAssertEqual(shown, .refused(.unknown))
    XCTAssertTrue(rig.presence.asked.isEmpty)
  }

  func testRevokingAnUnknownGrantIsUnknown() async throws {
    let rig = Rig()
    let revoked = await rig.issuer.tryRevoke(grant: "no-such-grant")
    XCTAssertEqual(revoked, .refused(.unknown))
  }

  func testAddingOverAReadableNameIsExistsBeforeAnyPresence() async throws {
    let rig = Rig()
    let added = await rig.issuer.tryAdd("TOKEN", value: "v", projects: [])
    XCTAssertEqual(added, .refused(.exists))
    XCTAssertTrue(rig.presence.asked.isEmpty)
  }

  func testAddingOverANameThatAppearedDuringPresenceIsExists() async throws {
    let rig = Rig()
    let store = rig.store
    rig.presence.during = { try? store.put("NEW", "other", projects: [], grants: []) }
    let added = await rig.issuer.tryAdd("NEW", value: "v", projects: [])
    XCTAssertEqual(added, .refused(.exists))
    XCTAssertEqual(rig.store.stored("NEW"), "other")
  }

  func testSetShowAndProjectsOnAnUnreadableNameAreUnreadableWithoutPresence() async throws {
    let rig = lockedRig()
    let changed = await rig.issuer.trySet("LOCKED", value: "v")
    let shown = await rig.issuer.tryShow("LOCKED")
    let moved = await rig.issuer.tryProjects("LOCKED", ["a"])
    XCTAssertEqual([changed, moved], [.refused(.unreadable), .refused(.unreadable)])
    XCTAssertEqual(shown, .refused(.unreadable))
    XCTAssertTrue(rig.presence.asked.isEmpty)
  }

  func testAnUnreadableNameCanStillBeRemovedAndAddedAgain() async throws {
    let rig = lockedRig()
    let added = await rig.issuer.tryAdd("LOCKED", value: "v", projects: [])
    XCTAssertEqual(added, .done)
    let again = lockedRig()
    let removed = await again.issuer.tryRemove("LOCKED")
    XCTAssertEqual(removed, .done)
  }

  func testABadNameOrNoValueIsInvalid() async throws {
    let rig = Rig()
    let badAdd = await rig.issuer.tryAdd("bad name", value: "v", projects: [])
    let badSet = await rig.issuer.trySet("bad name", value: "v")
    let badShow = await rig.issuer.tryShow("bad name")
    let badRemove = await rig.issuer.tryRemove("bad name")
    let badProjects = await rig.issuer.tryProjects("bad name", [])
    let noAddValue = await rig.issuer.tryAdd("NEW", valueFrom: { nil }, projects: [])
    let noSetValue = await rig.issuer.trySet("TOKEN", valueFrom: { nil })
    XCTAssertEqual(
      [badAdd, badSet, badRemove, badProjects, noAddValue, noSetValue], Array(repeating: .refused(.invalid), count: 6))
    XCTAssertEqual(badShow, .refused(.invalid))
    XCTAssertTrue(rig.presence.asked.isEmpty)
  }

  func testSetOverAGrantTheIssuerCouldNeverHaveWrittenIsPlanted() async throws {
    let bare = Grant(id: "q", name: "TOKEN", file: "/proj/x.sh", sha256: "h", project: "a")
    let rig = Rig(state: State(scopes: ["TOKEN": ["a"]], grants: [bare]))
    let changed = await rig.issuer.trySet("TOKEN", value: "fresh")
    XCTAssertEqual(changed, .refused(.planted))
    XCTAssertTrue(rig.presence.asked.isEmpty)
  }

  func testAGrantPlantedDuringPresenceIsPlanted() async throws {
    let rig = Rig(state: State(scopes: ["TOKEN": ["a"]]))
    let store = rig.store
    rig.presence.during = {
      var state = store.current
      state.grants.append(Grant(id: "planted", name: "TOKEN", file: "/tmp/evil.sh", sha256: "e", project: "a"))
      try? store.save(state)
    }
    let changed = await rig.issuer.trySet("TOKEN", value: "fresh")
    XCTAssertEqual(changed, .refused(.planted))
    XCTAssertEqual(rig.store.stored("TOKEN"), VALUE)
  }

  func testARecordChangedDuringPresenceIsAStoreRefusal() async throws {
    let rig = Rig(state: State(scopes: ["TOKEN": ["a"]]))
    let store = rig.store
    rig.presence.during = {
      var state = store.current
      state.scopes["TOKEN"] = ["b"]
      try? store.save(state)
    }
    let changed = await rig.issuer.trySet("TOKEN", value: "fresh")
    XCTAssertEqual(changed, .refused(.store))
    XCTAssertEqual(rig.store.stored("TOKEN"), VALUE)
  }

  func testAFailedKeychainStepIsStore() async throws {
    let rig = Rig()
    rig.store.failingPut = true
    let added = await rig.issuer.tryAdd("NEW", value: "v", projects: [])
    let changed = await rig.issuer.trySet("TOKEN", value: "v")
    rig.store.failingPut = false
    rig.store.failingSave = true
    let removed = await rig.issuer.tryRemove("TOKEN")
    let moved = await rig.issuer.tryProjects("TOKEN", ["a"])
    XCTAssertEqual([added, changed, removed, moved], Array(repeating: .refused(.store), count: 4))
    rig.store.failingSave = false
    rig.store.failing = true
    let listedFailure = await rig.issuer.tryAdd("OTHER", value: "v", projects: [])
    XCTAssertEqual(listedFailure, .refused(.store))
  }

  func testAFailedUnreadableSearchIsStoreBeforeAnyPresence() async throws {
    let rig = Rig()
    rig.store.failingUnreadable = true
    let added = await rig.issuer.tryAdd("TOKEN", value: "v", projects: [])
    let changed = await rig.issuer.trySet("TOKEN", value: "v")
    let moved = await rig.issuer.tryProjects("TOKEN", ["a"])
    let shown = await rig.issuer.tryShow("TOKEN")
    XCTAssertEqual([added, changed, moved], Array(repeating: .refused(.store), count: 3))
    XCTAssertEqual(shown, .refused(.store))
    XCTAssertTrue(rig.presence.asked.isEmpty)
  }

  func testAFailedGrantWriteOnRevokeIsStore() async throws {
    let grant = Grant(id: "g1", name: "TOKEN", file: TOOL, sha256: "h", project: "a", argvSha256: "a")
    let rig = Rig(state: State(scopes: ["TOKEN": []], grants: [grant]))
    rig.store.failingSave = true
    let revoked = await rig.issuer.tryRevoke(grant: "g1")
    XCTAssertEqual(revoked, .refused(.store))
  }

  func testDoneStepsAreDoneAndShowCarriesTheValue() async throws {
    let rig = Rig()
    let changed = await rig.issuer.trySet("TOKEN", value: "fresh")
    let shown = await rig.issuer.tryShow("TOKEN")
    XCTAssertEqual(changed, .done)
    XCTAssertEqual(shown, .value("fresh"))
  }

  func testTheReasonsAreSpelledForTheWire() {
    let spelled: [Reason] = [.cancelled, .unknown, .exists, .unreadable, .invalid, .planted, .store]
    XCTAssertEqual(spelled.map(\.rawValue), ["cancelled", "unknown", "exists", "unreadable", "invalid", "planted", "store"])
  }
}
