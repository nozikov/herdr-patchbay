import Foundation
import SecretsCore

struct Verified {
  let names: [String]
  let variables: [String]
  let listed: Bool
}

private func missingFrom(_ names: [String], in held: Set<String>, _ text: String) -> Bool {
  let missing = names.filter { !held.contains($0) }
  missing.forEach { refusal($0, text) }
  return !missing.isEmpty
}

private func unlisted(_ verified: Verified, _ place: StorePlace) -> Int32? {
  let result = talk(.list, data: DataFolder(path: place.paths.data, explicit: place.elsewhere))
  if let code = unreachable(result) { return code }
  guard case .reply(.secrets(let items, let variables, _), _) = result else {
    fail("the issuer did not list its secrets")
    return EX_SOFTWARE
  }
  let readable = Set(items.filter { !$0.unreadable }.map(\.name))
  let secretsMissing = missingFrom(verified.names, in: readable, "not listed as readable")
  let variablesMissing = missingFrom(verified.variables, in: Set(variables.map(\.name)), "not listed as a variable")
  return secretsMissing || variablesMissing ? EX_SOFTWARE : 0
}

private func heldVariables(_ place: StorePlace, secrets: [String: String]) -> Set<String>? {
  guard let book = openBook(place) else { return nil }
  guard case .valid(let list)? = try? book.peek(secrets: secrets) else {
    fail("variables: the list does not verify in this build")
    return nil
  }
  return Set(list.map(\.name))
}

func verify(_ verified: Verified, place: StorePlace) -> Int32 {
  if verified.listed { return unlisted(verified, place) ?? EX_SOFTWARE }
  guard let store = openStore(place) else { return EX_SOFTWARE }
  let readable = (try? store.readable()) ?? [:]
  let missing = verified.names.filter { readable[$0] == nil }
  missing.forEach { refusal($0, "not readable in this build") }
  guard !verified.variables.isEmpty else { return missing.isEmpty ? 0 : EX_SOFTWARE }
  guard let held = heldVariables(place, secrets: readable.mapValues(\.value)) else { return EX_SOFTWARE }
  let variablesMissing = missingFrom(verified.variables, in: held, "not a variable in this build")
  return missing.isEmpty && !variablesMissing ? 0 : EX_SOFTWARE
}
