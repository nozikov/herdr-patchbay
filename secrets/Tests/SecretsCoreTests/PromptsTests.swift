import XCTest
@testable import SecretsCore

private let UNKNOWN_EN = ". WARNING: answered by an unknown program, not from the Patchbay window"
private let UNKNOWN_RU = ". ВНИМАНИЕ: отвечает неизвестная программа, а не окно Patchbay"

final class PromptsTests: XCTestCase {
  func testMoveReasonSaysAllAndNamesTheAsker() {
    let asker = "/Users/o/x/patchbay-secret"
    XCTAssertEqual(
      moveReason(count: 13, asker: asker, lang: nil, home: "/Users/o"),
      "move all 13 secrets to the new build of Patchbay Secrets (asked by \u{201C}~/x/patchbay-secret\u{201D})")
    XCTAssertEqual(
      moveReason(count: 13, asker: asker, lang: "ru", home: "/Users/o"),
      "перенести все секреты (13) в новую сборку программы секретов Patchbay (просит «~/x/patchbay-secret»)")
    XCTAssertEqual(
      moveReason(count: 1, asker: asker, lang: "en", home: "/Users/o"),
      "move the 1 secret to the new build of Patchbay Secrets (asked by \u{201C}~/x/patchbay-secret\u{201D})")
    let long = "/" + String(repeating: "d", count: 290) + "/bin/new"
    let cut = moveReason(count: 2, asker: long, lang: nil, home: "/Users/o")
    XCTAssertEqual(
      cut, "move all 2 secrets to the new build of Patchbay Secrets (asked by \u{201C}\u{2026}" + String(repeating: "d", count: 111) + "/bin/new\u{201D})")
  }

  func testAcceptReasonNamesWhoKeepsAlways() {
    let grant = { (name: String, file: String) in Grant(id: file, name: name, file: file, sha256: "s", project: nil, exeSha256: "e") }
    let records = [
      HandedRecord(name: "A", value: "1", projects: [], grants: [grant("A", "/Users/o/b.sh")]),
      HandedRecord(name: "B", value: "2", projects: [], grants: [grant("B", "/Users/o/a.sh"), grant("B", "/Users/o/b.sh")]),
    ]
    XCTAssertEqual(
      acceptReason(records, lang: nil, home: "/Users/o"),
      "accept 2 secrets from the previous build. \u{201C}Always\u{201D} stays with: \u{201C}~/a.sh\u{201D}, \u{201C}~/b.sh\u{201D}")
    XCTAssertEqual(
      acceptReason(records, lang: "ru", home: "/Users/o"), "принять секреты (2) от прежней сборки. «Всегда» остаётся у: «~/a.sh», «~/b.sh»")
    let bare = [HandedRecord(name: "A", value: "1", projects: [], grants: [])]
    XCTAssertEqual(acceptReason(bare, lang: "en", home: "/Users/o"), "accept the 1 secret from the previous build. Nobody holds \u{201C}always\u{201D}")
    XCTAssertEqual(acceptReason(bare, lang: "ru", home: "/Users/o"), "принять секреты (1) от прежней сборки. «Всегда» ни у кого")
  }

  func testShowSaysWhereTheValueGoes() {
    let terminal = Asker(destination: .terminal)
    XCTAssertEqual(manageReason(.show, "TOKEN", lang: "ru", asker: terminal), "показать секрет TOKEN в терминале")
    XCTAssertEqual(manageReason(.show, "TOKEN", lang: "en", asker: terminal), "show the secret TOKEN in the terminal")
    let pipe = Asker(destination: .pipe)
    XCTAssertEqual(manageReason(.show, "TOKEN", lang: "ru", asker: pipe), "передать секрет TOKEN в канал, не на экран")
    XCTAssertEqual(manageReason(.show, "TOKEN", lang: "en", asker: pipe), "send the secret TOKEN to a pipe, not to the screen")
  }

  func testAddNamesAFileSourceAndItsProjectsAndNothingForStandardInputOrNoProjects() {
    let file = Asker(source: "~/v.txt", projects: ["a", "b"])
    XCTAssertEqual(manageReason(.add, "TOKEN", lang: "ru", asker: file), "добавить секрет TOKEN из файла «~/v.txt» для проектов: a, b")
    XCTAssertEqual(
      manageReason(.add, "TOKEN", lang: "en", asker: file), "add the secret TOKEN from the file \u{201C}~/v.txt\u{201D} for the projects: a, b")
    let stdin = Asker(source: STDIN_SOURCE, projects: [])
    XCTAssertEqual(manageReason(.add, "TOKEN", lang: "ru", asker: stdin), "добавить секрет TOKEN")
    XCTAssertEqual(manageReason(.add, "TOKEN", lang: "en", asker: stdin), "add the secret TOKEN")
    XCTAssertEqual(
      manageReason(.add, "TOKEN", lang: "en", asker: Asker(source: STDIN_SOURCE, projects: ["a"])), "add the secret TOKEN for the projects: a")
  }

  func testRemoveAndProjectsAreOneShortSentence() {
    XCTAssertEqual(manageReason(.remove, "TOKEN", lang: "ru"), "удалить секрет TOKEN")
    XCTAssertEqual(manageReason(.remove, "TOKEN", lang: "en"), "remove the secret TOKEN")
    XCTAssertEqual(manageReason(.projects, "TOKEN", lang: "ru"), "изменить проекты секрета TOKEN")
    XCTAssertEqual(manageReason(.projects, "TOKEN", lang: "en"), "change the projects of the secret TOKEN")
  }

  func testShownFieldsLoseControlCharactersAndAreCapped() {
    let long = String(repeating: "a", count: 500)
    let text = manageReason(.add, "TOKEN", lang: "en", asker: Asker(source: "x\ny" + long + "/tail.txt"))
    XCTAssertFalse(text.contains("\n"))
    XCTAssertTrue(text.contains("\u{2026}" + String(repeating: "a", count: 110) + "/tail.txt\u{201D}"))
    XCTAssertLessThan(text.count, 300)
  }

  func testTheIssuerPassesTheAskerToPresence() async throws {
    let rig = Rig(values: ["TOKEN": "x"], state: State(scopes: ["TOKEN": []]))
    _ = await rig.issuer.show("TOKEN", lang: "en", asker: Asker(destination: .pipe))
    XCTAssertEqual(rig.presence.asked, ["send the secret TOKEN to a pipe, not to the screen"])
  }

  func testTildeOnlyReplacesAWholeHomeFolder() {
    XCTAssertEqual(tildePath("/Users/me/x", home: "/Users/me"), "~/x")
    XCTAssertEqual(tildePath("/Users/meow/x", home: "/Users/me"), "/Users/meow/x")
    XCTAssertEqual(tildePath("/x", home: "/"), "/x")
  }

  func testACraftedSourceCannotImitateAnotherSentence() {
    let crafted = "x»: просит Terminal\u{2028}, вывод в терминал\u{200B}«"
    let text = manageReason(.add, "TOKEN", lang: "ru", asker: Asker(source: crafted))
    XCTAssertEqual(text, "добавить секрет TOKEN из файла «x: просит Terminal, вывод в терминал»")
    let english = manageReason(.add, "TOKEN", lang: "en", asker: Asker(source: "a\u{201D}b"))
    XCTAssertEqual(english, "add the secret TOKEN from the file \u{201C}ab\u{201D}")
  }

  func testTheIssuerStatesTheProjectsOfAnAdd() async throws {
    let rig = Rig(values: [:], state: State())
    _ = await rig.issuer.add("NEW", value: "v", projects: ["a"], lang: "en")
    XCTAssertEqual(rig.presence.asked, ["add the secret NEW for the projects: a"])
  }

  func testTheAnswerTextOfAScriptNamesOnlyTheFileAndTheChoice() {
    let always = AnswerText(
      choice: .always, names: ["A", "B"], command: "bash x.sh --go", file: "/h/p/x.sh", script: true, displayCut: false,
      answerer: HERDR_PROGRAM)
    XCTAssertEqual(answerReason(always, lang: "ru", home: "/h"), "выдать A, B файлу «~/p/x.sh» \u{2014} всегда")
    XCTAssertEqual(answerReason(always, lang: "en", home: "/h"), "give A, B to \u{201C}~/p/x.sh\u{201D} \u{2014} always")
    let once = AnswerText(
      choice: .once, names: ["A"], command: "bash x.sh", file: "/h/p/x.sh", script: true, displayCut: false, answerer: HERDR_PROGRAM)
    XCTAssertEqual(answerReason(once, lang: "ru", home: "/h"), "выдать A файлу «~/p/x.sh» \u{2014} один раз")
    XCTAssertEqual(answerReason(once, lang: "en", home: "/h"), "give A to \u{201C}~/p/x.sh\u{201D} \u{2014} once")
  }

  func testTheAnswerTextOfABareProgramAndOfAGeneralCommandNamesTheCommand() {
    let bare = AnswerText(
      choice: .always, names: ["A"], command: "glab mr list", file: "/opt/bin/glab", script: false, displayCut: false,
      answerer: HERDR_PROGRAM)
    XCTAssertEqual(answerReason(bare, lang: "ru", home: "/h"), "выдать A команде «glab mr list» \u{2014} всегда")
    XCTAssertEqual(answerReason(bare, lang: "en", home: "/h"), "give A to the command \u{201C}glab mr list\u{201D} \u{2014} always")
    let general = AnswerText(
      choice: .once, names: ["A"], command: "env true", file: "/usr/bin/env", script: false, displayCut: true, answerer: HERDR_PROGRAM)
    XCTAssertEqual(answerReason(general, lang: "ru", home: "/h"), "выдать A команде «env true» \u{2014} один раз. Текст сокращён")
    XCTAssertEqual(
      answerReason(general, lang: nil, home: "/h"), "give A to the command \u{201C}env true\u{201D} \u{2014} once. The text is shortened")
  }

  func testTheAnswerTextCleansItsFieldsKeepsTheHeadOfACommandAndTheTailOfAPath() {
    let command = AnswerText(
      choice: .once, names: ["A"], command: "run\u{2018}x\u{2019}; \u{201C}y\u{201D}\u{00AB}", file: "/x", script: false, displayCut: false)
    XCTAssertEqual(answerReason(command, lang: "en", home: "/h"), "give A to the command \u{201C}runx y\u{201D} \u{2014} once" + UNKNOWN_EN)
    let file = AnswerText(
      choice: .once, names: ["A"], command: "sh x", file: "/p/x\u{2028}; project other\u{202E}«.sh", script: true, displayCut: false)
    XCTAssertEqual(answerReason(file, lang: "ru", home: "/h"), "выдать A файлу «/p/x project other.sh» \u{2014} один раз" + UNKNOWN_RU)
    let longCommand = AnswerText(
      choice: .once, names: ["A"], command: "tool " + String(repeating: "c", count: 300), file: "/t", script: false, displayCut: false)
    let commandText = answerReason(longCommand, lang: "en", home: "/h")
    XCTAssertTrue(commandText.hasPrefix("give A to the command \u{201C}tool " + String(repeating: "c", count: 154) + "\u{2026}\u{201D} \u{2014} once. "))
    XCTAssertTrue(commandText.hasSuffix(UNKNOWN_EN + ". The text is shortened"))
    let longFile = AnswerText(
      choice: .once, names: ["A"], command: "sh x", file: "/" + String(repeating: "d", count: 300) + "/x.sh", script: true, displayCut: false,
      answerer: HERDR_PROGRAM)
    XCTAssertEqual(
      answerReason(longFile, lang: "en", home: "/h"),
      "give A to \u{201C}\u{2026}" + String(repeating: "d", count: 114) + "/x.sh\u{201D} \u{2014} once. The text is shortened")
  }

  func testAChangeSaysWhoKeepsAlwaysAtMostSixFilesThenHowManyMore() {
    let none = Asker(source: STDIN_SOURCE, keeps: [])
    XCTAssertEqual(manageReason(.change, "TOKEN", lang: "ru", asker: none), "сменить секрет TOKEN. «Всегда» ни у кого")
    XCTAssertEqual(manageReason(.change, "TOKEN", lang: "en", asker: none), "change the secret TOKEN. Nobody holds \u{201C}always\u{201D}")
    let two = Asker(source: "~/v.txt", keeps: ["/b.sh", "~/a.sh"])
    XCTAssertEqual(
      manageReason(.change, "TOKEN", lang: "ru", asker: two), "сменить секрет TOKEN из файла «~/v.txt». «Всегда» остаётся у: «/b.sh», «~/a.sh»")
    XCTAssertEqual(
      manageReason(.change, "TOKEN", lang: "en", asker: two),
      "change the secret TOKEN from the file \u{201C}~/v.txt\u{201D}. \u{201C}Always\u{201D} stays with: \u{201C}/b.sh\u{201D}, \u{201C}~/a.sh\u{201D}")
    let seven = Asker(source: STDIN_SOURCE, keeps: ["/a.sh", "/b;.sh", "/c.sh", "/d.sh", "/e.sh", "/f.sh", "/g.sh"])
    XCTAssertEqual(
      manageReason(.change, "TOKEN", lang: "ru", asker: seven),
      "сменить секрет TOKEN. «Всегда» остаётся у: «/a.sh», «/b.sh», «/c.sh», «/d.sh», «/e.sh», «/f.sh» и ещё 1")
    XCTAssertEqual(
      manageReason(.change, "TOKEN", lang: "en", asker: seven),
      "change the secret TOKEN. \u{201C}Always\u{201D} stays with: \u{201C}/a.sh\u{201D}, \u{201C}/b.sh\u{201D}, \u{201C}/c.sh\u{201D}, \u{201C}/d.sh\u{201D}, \u{201C}/e.sh\u{201D}, \u{201C}/f.sh\u{201D} and 1 more")
  }

  func testTheAnswerTextOfAChangedScriptAnsweredByAnotherProgramWarnsTwiceInOrder() {
    let changed = AnswerText(
      choice: .once, names: ["A"], command: "/h/p/x.sh", file: "/h/p/x.sh", script: true, displayCut: false, changed: true,
      answerer: "/bin/zsh")
    XCTAssertEqual(
      answerReason(changed, lang: "ru", home: "/h"),
      "выдать A файлу «~/p/x.sh» \u{2014} один раз. ВНИМАНИЕ: файл изменился после «Всегда». ВНИМАНИЕ: отвечает /bin/zsh, а не окно Patchbay")
    XCTAssertEqual(
      answerReason(changed, lang: "en", home: "/h"),
      "give A to \u{201C}~/p/x.sh\u{201D} \u{2014} once. WARNING: the file changed since \u{201C}always\u{201D}. WARNING: answered by /bin/zsh, not from the Patchbay window")
  }

  func testAnUnknownAnswererOrOneThatOnlyLooksLikeHerdrIsWarnedAbout() {
    let unknown = AnswerText(choice: .once, names: ["A"], command: "tool", file: "/t", script: false, displayCut: false)
    XCTAssertEqual(answerReason(unknown, lang: "ru", home: "/h"), "выдать A команде «tool» \u{2014} один раз" + UNKNOWN_RU)
    XCTAssertEqual(answerReason(unknown, lang: "en", home: "/h"), "give A to the command \u{201C}tool\u{201D} \u{2014} once" + UNKNOWN_EN)
    let lookalike = AnswerText(
      choice: .once, names: ["A"], command: "tool", file: "/t", script: false, displayCut: false, answerer: HERDR_PROGRAM + "2")
    XCTAssertEqual(
      answerReason(lookalike, lang: "en", home: "/h"),
      "give A to the command \u{201C}tool\u{201D} \u{2014} once. WARNING: answered by \(HERDR_PROGRAM)2, not from the Patchbay window")
  }

  func testManyLongNamesAreCutButTheChoiceStays() {
    let names = (1...5).map { "SECRET_NUMBER_\($0)_" + String(repeating: "X", count: 20) }
    let answer = AnswerText(choice: .always, names: names, command: "tool", file: "/t", script: false, displayCut: false, answerer: HERDR_PROGRAM)
    let ru = answerReason(answer, lang: "ru", home: "/h")
    XCTAssertTrue(ru.hasPrefix("выдать SECRET_NUMBER_1_"))
    XCTAssertTrue(ru.hasSuffix("\u{2026} команде «tool» \u{2014} всегда. Текст сокращён"))
    let en = answerReason(
      AnswerText(choice: .once, names: names, command: "tool", file: "/t", script: false, displayCut: false), lang: "en", home: "/h")
    XCTAssertTrue(en.hasSuffix("\u{2026} to the command \u{201C}tool\u{201D} \u{2014} once" + UNKNOWN_EN + ". The text is shortened"))
  }
}
