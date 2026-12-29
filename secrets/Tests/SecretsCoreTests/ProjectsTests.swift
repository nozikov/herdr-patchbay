import XCTest
@testable import SecretsCore

final class ProjectsTests: XCTestCase {
  let config = Data(
    """
    {"worlds":[
      {"id":"sh","projects":[
        {"id":"patrons","folder":"~/Ashdown/patrons-OPC","repos":["~/Ashdown/patrons-SVC"],
         "worktreeRoots":["~/.herdr/worktrees/patrons-OPC"]},
        {"id":"prints","folder":"~/Ashdown/prints-gateway"}]},
      {"id":"fw","projects":[{"id":"backend","folder":"/data/b"},{"id":"nested","folder":"/data/b/nested/"}]}
    ]}
    """.utf8)
  let home = "/Users/me"

  func project(_ cwd: String, home: String = "/Users/me") -> String? {
    projectOf(cwd: cwd, configJSON: config, home: home)
  }

  func testFolderOfAProjectGivesItsId() {
    XCTAssertEqual(project("/Users/me/Ashdown/patrons-OPC"), "patrons")
    XCTAssertEqual(project("/Users/me/Ashdown/patrons-SVC"), "patrons")
  }

  func testSubfolderGivesItsId() {
    XCTAssertEqual(project("/Users/me/Ashdown/prints-gateway/src/a"), "prints")
  }

  func testWorktreeRootGivesItsId() {
    XCTAssertEqual(project("/Users/me/.herdr/worktrees/patrons-OPC/feat/x"), "patrons")
  }

  func testOutsideEveryProjectIsNil() {
    XCTAssertNil(project("/Users/me/other"))
    XCTAssertNil(project("/Users/me/Ashdown/prints-gateway2"))
    XCTAssertNil(project("/data/bc"))
  }

  func testLongestFolderWins() {
    XCTAssertEqual(project("/data/b/x"), "backend")
    XCTAssertEqual(project("/data/b/nested/x"), "nested")
  }

  func testTildeIsExpandedWithHome() {
    XCTAssertEqual(project("/Users/me/Ashdown/prints-gateway"), "prints")
    XCTAssertNil(project("/Users/me/Ashdown/prints-gateway", home: "/Users/other"))
    XCTAssertEqual(project("/home/z/Ashdown/prints-gateway", home: "/home/z/"), "prints")
  }

  func testOnlyStringsAndArraysOfStringsAreFolders() {
    let odd = Data(#"{"worlds":[{"projects":[{"id":"a","folder":["/x"],"repos":"/y","worktreeRoots":[1,"/z"]}]}]}"#.utf8)
    XCTAssertNil(projectOf(cwd: "/x", configJSON: odd, home: home))
    XCTAssertNil(projectOf(cwd: "/y", configJSON: odd, home: home))
    XCTAssertEqual(projectOf(cwd: "/z", configJSON: odd, home: home), "a")
  }

  func testBrokenConfigIsNil() {
    XCTAssertNil(projectOf(cwd: "/data/b", configJSON: Data("{nope".utf8), home: home))
    XCTAssertNil(projectOf(cwd: "/data/b", configJSON: Data("{}".utf8), home: home))
  }
}
