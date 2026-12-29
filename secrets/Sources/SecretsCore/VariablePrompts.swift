import Foundation

public enum VariableAction {
  case add, change, remove
}

private let VARIABLE_SHOWN_LIMIT = 120
private let VARIABLE_CHANGE_CONTEXT = 20
private let VARIABLE_REST_MINIMUM = 40
private let BACKSLASH: Unicode.Scalar = "\\"
private let LETTER_CATEGORIES: Set<Unicode.GeneralCategory> = [
  .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter,
]

private func wideSpace(_ scalar: Unicode.Scalar) -> Bool {
  !scalar.isASCII && (scalar.properties.isWhitespace || scalar.properties.generalCategory == .spaceSeparator)
}

private func standIn(_ scalar: Unicode.Scalar) -> String {
  if scalar == BACKSLASH { return "\\\\" }
  guard hiddenInShown(scalar) || scalar == ELLIPSIS || wideSpace(scalar) else { return String(scalar) }
  return "\\u{" + String(scalar.value, radix: 16, uppercase: true) + "}"
}

func middleIndices(_ indices: [Int], limit: Int) -> Set<Int> {
  guard indices.count > limit else { return Set(indices) }
  let head = limit / 2
  return Set(indices.prefix(head) + indices.suffix(limit - 1 - head))
}

private func rendered(_ shown: [String], keeping kept: Set<Int>) -> String {
  var text = ""
  var cut = false
  for (index, token) in shown.enumerated() {
    if kept.contains(index) {
      text += token
      cut = false
    } else if !cut {
      text += String(ELLIPSIS)
      cut = true
    }
  }
  return text
}

private func shortened(_ count: Int, hosts: Set<Int>) -> Set<Int> {
  let all = Set(0..<count)
  guard count > VARIABLE_SHOWN_LIMIT else { return all }
  let rest = (0..<count).filter { !hosts.contains($0) }
  return hosts.union(middleIndices(rest, limit: max(VARIABLE_REST_MINIMUM, VARIABLE_SHOWN_LIMIT - hosts.count)))
}

private func changedWindow(_ new: [String], from old: [String], hosts: Set<Int>) -> Set<Int> {
  let head = zip(new, old).prefix { $0 == $1 }.count
  let tailRoom = min(new.count, old.count) - head
  let tail = min(zip(new.reversed(), old.reversed()).prefix { $0 == $1 }.count, tailRoom)
  let start = max(0, head - VARIABLE_CHANGE_CONTEXT)
  let end = max(start, min(new.count, new.count - tail + VARIABLE_CHANGE_CONTEXT))
  let window = (start..<end).filter { !hosts.contains($0) }
  return hosts.union(middleIndices(window, limit: VARIABLE_SHOWN_LIMIT))
}

public func shownVariable(new: String, old: String?) -> String {
  let scalars = Array(new.unicodeScalars)
  let shown = scalars.map(standIn)
  let hosts = hostSpans(scalars)
  guard let old else { return rendered(shown, keeping: shortened(shown.count, hosts: hosts)) }
  return rendered(shown, keeping: changedWindow(shown, from: old.unicodeScalars.map(standIn), hosts: hosts))
}

private func russianCount(_ count: Int) -> String {
  let last = count % 10
  let lastTwo = count % 100
  if (11...14).contains(lastTwo) { return "\(count) знаков" }
  if last == 1 { return "\(count) знак" }
  if (2...4).contains(last) { return "\(count) знака" }
  return "\(count) знаков"
}

private func characters(_ count: Int, ru: Bool) -> String {
  if ru { return russianCount(count) }
  return count == 1 ? "1 character" : "\(count) characters"
}

private func nonASCIINote(_ value: String, ru: Bool) -> String {
  let foreign = value.unicodeScalars.filter { !$0.isASCII }
  guard !foreign.isEmpty else { return "" }
  if foreign.contains(where: { LETTER_CATEGORIES.contains($0.properties.generalCategory) }) {
    return ru ? ". Есть не латинские буквы" : ". Contains non-Latin letters"
  }
  return ru ? ". Есть знаки не из ASCII" : ". Contains non-ASCII signs"
}

private func lead(_ action: VariableAction, _ name: String, ru: Bool) -> String {
  switch action {
  case .add: return ru ? "добавить переменную \(name) со значением " : "add the variable \(name) with the value "
  case .change: return ru ? "сменить переменную \(name) на " : "change the variable \(name) to "
  case .remove: return ru ? "удалить переменную \(name)" : "remove the variable \(name)"
  }
}

public func variableReason(_ action: VariableAction, _ name: String, value: String?, old: String?, lang: String?) -> String {
  let ru = lang == "ru"
  guard action != .remove else { return lead(.remove, name, ru: ru) }
  let given = value ?? ""
  let shown = quote(shownVariable(new: given, old: action == .change ? old : nil), ru: ru)
  let note = nonASCIINote(given, ru: ru)
  return lead(action, name, ru: ru) + shown + " (" + characters(given.unicodeScalars.count, ru: ru) + ")" + note
}

public func droppedListNote(lang: String?) -> String {
  lang == "ru" ? ". Прежний список переменных будет удалён" : ". The previous list of variables will be dropped"
}
