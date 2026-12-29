import Foundation
import SecretsCore

private let LEGACY_COMMAND = "adopt --legacy"
private let SHOW_LIMIT_SECONDS: Double = 100

private enum Read<T> {
  case done(T)
  case failed(Int32)
}

private func progress(_ index: Int, _ count: Int, _ name: String) {
  FileHandle.standardError.write(Data("secrets: \(index)/\(count) \(name)\n".utf8))
}

private func firstLine(_ text: String) -> String {
  text.split(separator: "\n", maxSplits: 1).first.map(String.init) ?? ""
}

private func passedOn(_ stderr: String, _ name: String) {
  let line = firstLine(stderr)
  guard !line.isEmpty else { return refusal(name, "refused by the installed program") }
  FileHandle.standardError.write(Data((line + "\n").utf8))
}

private func shown(_ name: String, from: String, place: StorePlace, lang: String) -> Read<String> {
  let args = ["show", name, "--pipe", "--data", place.paths.data, "--lang", lang]
  var result = runChild(from, args, limitSeconds: SHOW_LIMIT_SECONDS)
  defer { result.stdout.resetBytes(in: 0..<result.stdout.count) }
  switch showRead(status: result.status, stdout: result.stdout) {
  case .value(let value):
    return .done(value)
  case .truncated:
    refusal(name, "the installed program's show gave no whole value")
    return .failed(EX_UNAVAILABLE)
  case .refused:
    passedOn(result.stderr, name)
    return .failed(EX_REFUSED)
  case .unreachable:
    refusal(name, "the installed program's show failed (\(result.status)): " + firstLine(result.stderr))
    return .failed(EX_UNAVAILABLE)
  }
}

private func readAll(_ items: [SecretItem], from: String, place: StorePlace, lang: String) -> Read<[HandedRecord]> {
  var records: [HandedRecord] = []
  for (index, item) in items.enumerated() {
    progress(index + 1, items.count, item.name)
    switch shown(item.name, from: from, place: place, lang: lang) {
    case .done(let value): records.append(HandedRecord(name: item.name, value: value, projects: item.projects, grants: []))
    case .failed(let code): return .failed(code)
    }
  }
  return .done(records)
}

private func takenVariables(_ first: LegacyListing, from: String, _ paths: Paths) -> Read<[HandedRecord]> {
  guard !first.variables.isEmpty else { return .done([]) }
  var result = runChild(from, ["vars", "--data", paths.data], limitSeconds: PLAN_LIST_SECONDS)
  defer { result.stdout.resetBytes(in: 0..<result.stdout.count) }
  guard result.status == 0 || result.status == EX_NOPERM, let variables = variablesListing(result.stdout) else {
    fail("the installed program's vars failed (\(result.status)): " + firstLine(result.stderr))
    return .failed(EX_UNAVAILABLE)
  }
  let sorted = first.variables.sorted { $0.name.utf8.lexicographicallyPrecedes($1.name.utf8) }
  guard listed(variables) == sorted else {
    fail("the variables changed during the update; run it again")
    return .failed(EX_SOFTWARE)
  }
  return .done(variables.map(HandedRecord.init))
}

private func listedOnce(_ from: String, _ paths: Paths) -> Read<LegacyListing> {
  switch oldListing(from, paths) {
  case .found(let listing): return .done(listing)
  case .failed(let code): return .failed(code)
  }
}

private func changed(since first: LegacyListing, from: String, _ paths: Paths) -> Int32? {
  switch listedOnce(from, paths) {
  case .failed(let code):
    return code
  case .done(let again):
    guard sameListing(first, again) else {
      fail("the secrets changed during the update; run it again")
      return EX_SOFTWARE
    }
    return nil
  }
}

private func leftOut(_ listing: LegacyListing) {
  let names = listing.unreadable.sorted() + listing.skipped
  guard !names.isEmpty else { return }
  fail(listedNames(names) + ": not taken, left with the installed build")
}

private struct LegacyRun {
  let from: String
  let place: StorePlace
  let lang: String
  let steps: AdoptionSteps
}

private func taken(_ first: LegacyListing, held: [String: StoredRecord], _ run: LegacyRun) -> Int32 {
  let (from, place) = (run.from, run.place)
  let items = first.readable.sorted { $0.name < $1.name }
  let records: [HandedRecord]
  let variables: [HandedRecord]
  switch takenVariables(first, from: from, place.paths) {
  case .done(let read): variables = read
  case .failed(let code): return code
  }
  switch readAll(items, from: from, place: place, lang: run.lang) {
  case .done(let read): records = read
  case .failed(let code): return code
  }
  if let code = changed(since: first, from: from, place.paths) { return code }
  let all = records + variables
  if let refused = acceptable(all) { return refusedAdoption(refused.name, refused.reason) }
  return reported(committed(all, held: held, run.steps), place.paths, command: LEGACY_COMMAND)
}

private func clashes(_ first: LegacyListing, _ store: SecretStore) -> Int32? {
  guard let held = try? store.names() else {
    fail("store: " + NOT_ADOPTED)
    return EX_SOFTWARE
  }
  let clash = clashing(
    secrets: Set(first.readable.map(\.name)), variables: Set(first.variables.map(\.name)), heldSecrets: Set(held), heldVariables: [])
  return clash.map { refusedAdoption($0, .invalid) }
}

func adoptLegacy(from: String, place: StorePlace, lang: String, expect: Expected) -> Int32 {
  let first: LegacyListing
  switch listedOnce(from, place.paths) {
  case .done(let listing): first = listing
  case .failed(let code): return code
  }
  if let code = countsHold(expect, secrets: first.readable.count, variables: first.variables.count) { return code }
  guard !repeatsAName(first) else {
    fail("the installed program's list names a secret twice: " + NOT_ADOPTED)
    return EX_SOFTWARE
  }
  leftOut(first)
  guard let store = openStore(place), let book = openBook(place) else { return EX_SOFTWARE }
  if let code = clashes(first, store) { return code }
  let steps = adoptionSteps(place, lang: lang, store: store, book: book)
  let names = first.readable.map(\.name).sorted()
  switch waitedFor({ await readied(names, variables: first.variables.count, grants: [], steps) }) {
  case .asked(let held): return taken(first, held: held, LegacyRun(from: from, place: place, lang: lang, steps: steps))
  case .finished(let adoption): return reported(adoption, place.paths, command: LEGACY_COMMAND)
  case nil: return EX_SOFTWARE
  }
}
