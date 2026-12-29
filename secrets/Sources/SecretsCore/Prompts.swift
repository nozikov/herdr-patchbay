import Foundation

public let STDIN_SOURCE = "stdin"
private let SHOWN_FIELD_LIMIT = 120
let SHOWN_COMMAND_LIMIT = 160

public enum Destination: String, Codable {
  case terminal, pipe
}

public struct Asker: Equatable {
  public var source: String?
  public var destination: Destination?
  public var projects: [String]?
  public var keeps: [String]?
  public var parent: String?
  public var terminal: String?

  public init(
    source: String? = nil, destination: Destination? = nil, projects: [String]? = nil, keeps: [String]? = nil,
    parent: String? = nil, terminal: String? = nil
  ) {
    self.parent = parent
    self.terminal = terminal
    self.keeps = keeps
    self.source = source
    self.destination = destination
    self.projects = projects
  }
}

enum ManageAction {
  case add, change, show, remove, projects
}

private let HIDDEN_CATEGORIES: Set<Unicode.GeneralCategory> = [
  .control, .format, .lineSeparator, .paragraphSeparator, .initialPunctuation, .finalPunctuation,
]
private let HIDDEN_SCALARS: Set<Unicode.Scalar> = [";"]
let ELLIPSIS: Unicode.Scalar = "\u{2026}"

enum Keep {
  case head, tail, middle
}

func hiddenInShown(_ scalar: Unicode.Scalar) -> Bool {
  HIDDEN_CATEGORIES.contains(scalar.properties.generalCategory) || HIDDEN_SCALARS.contains(scalar)
}

func keptMiddle<T>(_ items: [T], limit: Int, gap: T) -> [T] {
  guard items.count > limit else { return items }
  let head = limit / 2
  return Array(items.prefix(head)) + [gap] + Array(items.suffix(limit - 1 - head))
}

func shownField(_ text: String, keep: Keep = .head, limit: Int = SHOWN_FIELD_LIMIT) -> (text: String, cut: Bool) {
  let kept = text.unicodeScalars.filter { !hiddenInShown($0) }
  let cut = kept.count > limit
  var scalars = String.UnicodeScalarView()
  switch (cut, keep) {
  case (false, _): scalars.append(contentsOf: kept)
  case (true, .head): scalars.append(contentsOf: Array(kept.prefix(limit - 1)) + [ELLIPSIS])
  case (true, .tail): scalars.append(contentsOf: [ELLIPSIS] + kept.suffix(limit - 1))
  case (true, .middle): scalars.append(contentsOf: keptMiddle(Array(kept), limit: limit, gap: ELLIPSIS))
  }
  return (String(scalars), cut)
}

func shownCommand(_ text: String) -> String {
  shownField(text, limit: SHOWN_COMMAND_LIMIT).text
}

private func shown(_ text: String) -> String {
  shownField(text).text
}

private func shownPath(_ text: String) -> String {
  shownField(text, keep: .tail).text
}

public func tildePath(_ path: String, home: String) -> String {
  guard home.count > 1, path.hasPrefix(home + "/") else { return path }
  return "~" + path.dropFirst(home.count)
}

func quote(_ text: String, ru: Bool) -> String {
  ru ? "«\(text)»" : "\u{201C}\(text)\u{201D}"
}

private func action(_ action: ManageAction, _ name: String, ru: Bool) -> String {
  switch action {
  case .add: return ru ? "добавить секрет \(name)" : "add the secret \(name)"
  case .change: return ru ? "сменить секрет \(name)" : "change the secret \(name)"
  case .show: return ru ? "показать секрет \(name)" : "show the secret \(name)"
  case .remove: return ru ? "удалить секрет \(name)" : "remove the secret \(name)"
  case .projects: return ru ? "изменить проекты секрета \(name)" : "change the projects of the secret \(name)"
  }
}

public func showAsker(_ destination: Destination?, _ requester: Requester) -> Asker {
  Asker(destination: destination, parent: requester.parent, terminal: requester.terminal)
}

private func forSettings(_ asker: Asker) -> Bool {
  asker.destination == .pipe && asker.parent == HERDR_PROGRAM && asker.terminal == nil
}

private func shownTo(_ destination: Destination, _ name: String, settings: Bool, ru: Bool) -> String {
  if settings {
    return ru ? "показать секрет \(name) в настройках Patchbay" : "show the secret \(name) in the Patchbay settings"
  }
  switch destination {
  case .terminal: return ru ? "показать секрет \(name) в терминале" : "show the secret \(name) in the terminal"
  case .pipe: return ru ? "передать секрет \(name) в канал, не на экран" : "send the secret \(name) to a pipe, not to the screen"
  }
}

private func from(_ source: String, ru: Bool) -> String {
  guard source != STDIN_SOURCE else { return "" }
  return (ru ? " из файла " : " from the file ") + quote(shownPath(source), ru: ru)
}

private func scope(_ projects: [String], ru: Bool) -> String {
  guard !projects.isEmpty else { return "" }
  let list = projects.map(shown).joined(separator: ", ")
  return ru ? " для проектов: \(list)" : " for the projects: \(list)"
}

func manageReason(_ kind: ManageAction, _ name: String, lang: String?, asker: Asker = Asker()) -> String {
  let ru = lang == "ru"
  if kind == .show, let destination = asker.destination { return shownTo(destination, name, settings: forSettings(asker), ru: ru) }
  var text = action(kind, name, ru: ru)
  if kind == .add || kind == .change, let source = asker.source { text += from(source, ru: ru) }
  if kind == .add { text += scope(asker.projects ?? [], ru: ru) }
  if kind == .change, let keeps = asker.keeps { text += kept(keeps, ru: ru) }
  return text
}

private let KEPT_SHOWN = 6

private func capped(_ items: [String], total: Int, ru: Bool) -> String {
  let shown = items.prefix(KEPT_SHOWN)
  let more = total - shown.count
  let tail = more > 0 ? (ru ? " и ещё \(more)" : " and \(more) more") : ""
  return shown.joined(separator: ", ") + tail
}

func kept(_ files: [String], ru: Bool) -> String {
  guard !files.isEmpty else { return ru ? ". «Всегда» ни у кого" : ". Nobody holds \u{201C}always\u{201D}" }
  let list = capped(files.map { quote(shownPath($0), ru: ru) }, total: files.count, ru: ru)
  return ru ? ". «Всегда» остаётся у: \(list)" : ". \u{201C}Always\u{201D} stays with: \(list)"
}

private func notAccepted(_ count: Int, ru: Bool) -> String {
  ru ? "\(count) с недопустимыми именами" : "\(count) with names this build does not accept"
}

private func named(_ names: [String], ru: Bool) -> String {
  let valid = names.filter(validName).sorted()
  let invalid = names.count - valid.count
  let parts = (valid.isEmpty ? [] : [capped(valid, total: valid.count, ru: ru)]) + (invalid > 0 ? [notAccepted(invalid, ru: ru)] : [])
  return parts.joined(separator: ru ? ", а также " : ", plus ")
}

private func alreadyHeld(_ names: [String], ru: Bool) -> String {
  guard !names.isEmpty else { return "" }
  let list = named(names, ru: ru)
  return ru ? ". Уже есть у новой сборки и останутся: \(list)" : ". Already in this build and kept: \(list)"
}

private func grantFiles(_ grants: [Grant], home: String) -> [String] {
  Set(grants.map { tildePath($0.file, home: home) }).sorted()
}

private func variablesWord(_ count: Int) -> String {
  count == 1 ? "1 variable" : "\(count) variables"
}

public func moveReason(count: Int, variables: Int = 0, asker: String, lang: String?, home: String) -> String {
  let ru = lang == "ru"
  let path = quote(shownPath(tildePath(asker, home: home)), ru: ru)
  if ru {
    let what = variables > 0 ? "все секреты (\(count)) и переменные (\(variables))" : "все секреты (\(count))"
    return "перенести \(what) в новую сборку программы секретов Patchbay (просит \(path))"
  }
  let secrets = count == 1 ? "the 1 secret" : "all \(count) secrets"
  let what = variables > 0 ? secrets + " and " + variablesWord(variables) : secrets
  return "move \(what) to the new build of Patchbay Secrets (asked by \(path))"
}

public func keepReason(_ held: [String: StoredRecord], lang: String?, home: String) -> String {
  let ru = lang == "ru"
  let count = held.count
  let what =
    ru
    ? (count == 1 ? "оставить запись, которая уже есть" : "оставить записи (\(count)), которые уже есть") + " у новой сборки: "
    : (count == 1 ? "keep the 1 record" : "keep \(count) records") + " this build already holds: "
  let files = grantFiles(held.values.flatMap(\.meta.grants), home: home)
  return what + named(Array(held.keys), ru: ru) + kept(files, ru: ru)
}

public func acceptReason(_ records: [HandedRecord], kept held: [String: StoredRecord] = [:], lang: String?, home: String) -> String {
  acceptReason(
    count: handedSecrets(records).count, variables: handedVariables(records).count, grants: records.flatMap(\.grants), kept: held,
    lang: lang, home: home)
}

private func accepted(_ count: Int, variables: Int, ru: Bool) -> String {
  if ru {
    let what = variables > 0 ? "секреты (\(count)) и переменные (\(variables))" : "секреты (\(count))"
    return "принять \(what) от прежней сборки"
  }
  let secrets = count == 1 ? "the 1 secret" : "\(count) secrets"
  return "accept " + (variables > 0 ? secrets + " and " + variablesWord(variables) : secrets) + " from the previous build"
}

public func acceptReason(
  count: Int, variables: Int = 0, grants: [Grant], kept held: [String: StoredRecord] = [:], lang: String?, home: String
) -> String {
  let ru = lang == "ru"
  let files = grantFiles(grants + held.values.flatMap(\.meta.grants), home: home)
  return accepted(count, variables: variables, ru: ru) + kept(files, ru: ru) + alreadyHeld(Array(held.keys), ru: ru)
}

public let HERDR_PROGRAM = "/Applications/Herdr.app/Contents/MacOS/Herdr"

public struct AnswerText {
  public let choice: Choice
  public let names: [String]
  public let command: String
  public let file: String
  public let script: Bool
  public let displayCut: Bool
  public let changed: Bool
  public let answerer: String?

  public init(
    choice: Choice, names: [String], command: String, file: String, script: Bool, displayCut: Bool,
    changed: Bool = false, answerer: String? = nil
  ) {
    self.changed = changed
    self.answerer = answerer
    self.choice = choice
    self.names = names
    self.command = command
    self.file = file
    self.script = script
    self.displayCut = displayCut
  }
}

private struct Sentence {
  let ru: Bool
  var cut = false

  mutating func field(_ value: String, keep: Keep = .head, limit: Int = SHOWN_FIELD_LIMIT) -> String {
    let cleaned = shownField(value, keep: keep, limit: limit)
    cut = cut || cleaned.cut
    return cleaned.text
  }
}

private func recipient(_ answer: AnswerText, _ sentence: inout Sentence, home: String) -> String {
  let ru = sentence.ru
  guard answer.script else {
    let command = sentence.field(answer.command, limit: SHOWN_COMMAND_LIMIT)
    return (ru ? "команде " : "to the command ") + quote(command, ru: ru)
  }
  let file = sentence.field(tildePath(answer.file, home: home), keep: .tail)
  return (ru ? "файлу " : "to ") + quote(file, ru: ru)
}

private func answeredElsewhere(_ answerer: String?, _ sentence: inout Sentence) -> String? {
  guard answerer != HERDR_PROGRAM else { return nil }
  let ru = sentence.ru
  let who = answerer.map { sentence.field($0, keep: .tail) } ?? (ru ? "неизвестная программа" : "an unknown program")
  return ru ? "ВНИМАНИЕ: отвечает \(who), а не окно Patchbay" : "WARNING: answered by \(who), not from the Patchbay window"
}

func answerReason(_ answer: AnswerText, lang: String?, home: String) -> String {
  let ru = lang == "ru"
  var sentence = Sentence(ru: ru)
  let names = sentence.field(answer.names.joined(separator: ", "))
  let once = answer.choice == .once
  let choice = ru ? (once ? "один раз" : "всегда") : (once ? "once" : "always")
  var parts = [(ru ? "выдать " : "give ") + names + " " + recipient(answer, &sentence, home: home) + " \u{2014} " + choice]
  if answer.changed { parts.append(ru ? "ВНИМАНИЕ: файл изменился после «Всегда»" : "WARNING: the file changed since \u{201C}always\u{201D}") }
  if let warning = answeredElsewhere(answer.answerer, &sentence) { parts.append(warning) }
  if sentence.cut || answer.displayCut { parts.append(ru ? "Текст сокращён" : "The text is shortened") }
  return parts.joined(separator: ". ")
}
