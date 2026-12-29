import XCTest
@testable import SecretsCore

private func procArgs(argc: Int32, exec: String, args: [String], env: [String], padding: Int = 3) -> Data {
  var data = withUnsafeBytes(of: argc) { Data($0) }
  data.append(Data(exec.utf8))
  data.append(Data(repeating: 0, count: padding))
  for item in args + env {
    data.append(Data(item.utf8))
    data.append(0)
  }
  data.append(Data(repeating: 0, count: 4))
  return data
}

final class AncestryTests: XCTestCase {
  func testTheEnvironmentIsReadAfterTheExecPathAndTheArguments() {
    let data = procArgs(
      argc: 2, exec: "/bin/zsh", args: ["zsh", "HC_TERMINAL_ID=not-env"],
      env: ["HOME=/Users/me", "HC_TERMINAL_ID=t7", "EMPTY=", "A=b=c", "HC_TERMINAL_ID=second"])
    XCTAssertEqual(environmentOf(procArgs: data), ["HOME": "/Users/me", "HC_TERMINAL_ID": "t7", "EMPTY": "", "A": "b=c"])
  }

  func testATruncatedOrNonsenseBufferGivesNoEnvironment() {
    XCTAssertNil(environmentOf(procArgs: Data([1, 0])))
    XCTAssertNil(environmentOf(procArgs: withUnsafeBytes(of: Int32(-1)) { Data($0) } + Data("/x\0".utf8)))
    XCTAssertNil(environmentOf(procArgs: withUnsafeBytes(of: Int32(1)) { Data($0) } + Data("/no-end".utf8)))
    XCTAssertNil(environmentOf(procArgs: procArgs(argc: 5, exec: "/x", args: ["x"], env: [], padding: 0).dropLast(4)))
    XCTAssertEqual(environmentOf(procArgs: procArgs(argc: 1, exec: "/x", args: ["x"], env: [])), [:])
  }

  func testTheOutermostAncestorWithATerminalWinsOverAForgedInnerOne() {
    let launcher = ["HC_TERMINAL_ID": "forged"]
    let agent = ["HC_TERMINAL_ID": "forged-too", "PATH": "/x"]
    let pane = ["HC_TERMINAL_ID": "t3"]
    let herdr = ["HOME": "/Users/me"]
    XCTAssertEqual(outermostTerminal([launcher, agent, pane, herdr]), "t3")
    XCTAssertEqual(outermostTerminal([launcher, [:], ["HC_TERMINAL_ID": ""]]), "forged")
    XCTAssertNil(outermostTerminal([herdr, [:]]))
    XCTAssertNil(outermostTerminal([]))
    XCTAssertEqual(ANCESTRY_LIMIT, 32)
  }
}
