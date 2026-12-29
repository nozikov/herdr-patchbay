import Foundation
import SecretsCore

let PLAN_LIST_SECONDS: Double = 15
private let ADOPT_COMMAND = "adopt"
let NOT_ADOPTED = "NOT adopted"

struct Expected {
  let secrets: Int?
  let variables: Int?
}

private enum AdoptMode {
  case handover(from: String, expect: Expected)
  case plan(from: String)
  case legacy(from: String, expect: Expected)
  case verify(Verified)
}

private struct AdoptOptions {
  let place: StorePlace
  let lang: String
  let mode: AdoptMode
}

private func nameList(_ text: String?, variables: String?) throws -> [String] {
  guard let text else {
    guard variables != nil else { throw UsageError(message: "--verify needs --names A,B,… or --variables A,B,…") }
    return []
  }
  let names = text.split(separator: ",", omittingEmptySubsequences: false).map(String.init)
  guard !names.isEmpty, names.allSatisfy(validName) else { throw UsageError(message: "--names lists secret names, comma separated") }
  return names
}

private func variableList(_ text: String?) throws -> [String] {
  guard let text else { return [] }
  let names = text.split(separator: ",", omittingEmptySubsequences: false).map(String.init)
  guard !names.isEmpty, names.allSatisfy(variableNameAllowed) else {
    throw UsageError(message: "--variables lists variable names, comma separated")
  }
  return names
}

private func previousProgram(_ from: String?, _ paths: Paths) throws -> String {
  guard let from else { throw UsageError(message: "adopt needs --from <the installed program>") }
  let installed = resolved(paths.data).map { Paths(data: $0).installedProgram }
  guard !isLink(from), ownedRegularFile(from), let real = resolved(from), real == installed else {
    throw UsageError(message: "--from is the installed program \(paths.installedProgram), a file of yours and not a link")
  }
  guard isOtherBuild(from) else { throw UsageError(message: "--from is this very build: there is nothing to adopt") }
  return from
}

private func expectedCount(_ text: String?, _ option: String = "expect", _ what: String = "readable secrets") throws -> Int? {
  guard let text else { return nil }
  guard let count = Int(text), count >= 0, String(count) == text else {
    throw UsageError(message: "--\(option) is the planned count of \(what)")
  }
  return count
}

private func adoptOptions(_ args: [String]) throws -> AdoptOptions {
  let parsed = try parse(
    args, values: ["from", "data", "lang", "store", "presence", "names", "expect", "expect-variables", "variables"],
    switches: ["plan", "verify", "legacy", "listed"])
  guard parsed.positional.isEmpty else { throw UsageError(message: "adopt takes no arguments") }
  let place = try StorePlace(parsed.values)
  let lang = try language(parsed)
  let switches = parsed.switches
  guard switches.intersection(["plan", "verify", "legacy"]).count <= 1 else {
    throw UsageError(message: "give one of --plan, --verify and --legacy")
  }
  let expect = Expected(
    secrets: try expectedCount(parsed.values["expect"]),
    variables: try expectedCount(parsed.values["expect-variables"], "expect-variables", "variables"))
  guard expect.secrets == nil && expect.variables == nil || switches.isDisjoint(with: ["plan", "verify"]) else {
    throw UsageError(message: "--expect goes with adopt and adopt --legacy")
  }
  if switches.contains("verify") {
    let variables = parsed.values["variables"]
    let verified = Verified(
      names: try nameList(parsed.values["names"], variables: variables), variables: try variableList(variables),
      listed: switches.contains("listed"))
    return AdoptOptions(place: place, lang: lang, mode: .verify(verified))
  }
  guard !switches.contains("listed"), parsed.values["names"] == nil, parsed.values["variables"] == nil else {
    throw UsageError(message: "--listed, --names and --variables go with --verify")
  }
  let from = try previousProgram(parsed.values["from"], place.paths)
  if switches.contains("legacy") { return AdoptOptions(place: place, lang: lang, mode: .legacy(from: from, expect: expect)) }
  return AdoptOptions(place: place, lang: lang, mode: switches.contains("plan") ? .plan(from: from) : .handover(from: from, expect: expect))
}

final class Outcome<T>: @unchecked Sendable {
  var value: T?
}

func waitedFor<T>(_ body: @escaping () async -> T) -> T? {
  let done = DispatchSemaphore(value: 0)
  let outcome = Outcome<T>()
  Task {
    outcome.value = await body()
    done.signal()
  }
  done.wait()
  return outcome.value
}

private func isSocketNotLink(_ path: String) -> Bool {
  var info = stat()
  return lstat(path, &info) == 0 && info.st_mode & S_IFMT == S_IFSOCK
}

enum OldListing {
  case found(LegacyListing)
  case failed(Int32)
}

func oldListing(_ from: String, _ paths: Paths) -> OldListing {
  let listed = runChild(from, ["list", "--data", paths.data], limitSeconds: PLAN_LIST_SECONDS)
  guard listed.status == 0 else {
    fail("the installed program's list failed (\(listed.status)): " + listed.stderr.trimmingCharacters(in: .whitespacesAndNewlines))
    return .failed(EX_UNAVAILABLE)
  }
  guard let found = legacyListing(listed.stdout) else {
    fail("the installed program's list has a shape this build does not know")
    return .failed(EX_SOFTWARE)
  }
  return .found(found)
}

func countHolds(_ planned: Int?, now: Int) -> Int32? {
  guard let message = plannedCountChanged(planned: planned, now: now) else { return nil }
  fail(message)
  return EX_SOFTWARE
}

func variableCountHolds(_ planned: Int?, now: Int) -> Int32? {
  guard let message = plannedVariablesChanged(planned: planned, now: now) else { return nil }
  fail(message)
  return EX_SOFTWARE
}

func countsHold(_ expect: Expected, secrets: Int, variables: Int) -> Int32? {
  if variables > 0, secrets == 0 {
    fail(VARIABLES_WITHOUT_SECRET)
    return EX_SOFTWARE
  }
  return countHolds(expect.secrets, now: secrets) ?? variableCountHolds(expect.variables, now: variables)
}

private func listedCountHolds(_ expect: Expected, from: String, _ paths: Paths) -> Int32? {
  guard expect.secrets != nil || expect.variables != nil else { return nil }
  switch oldListing(from, paths) {
  case .found(let listing): return countsHold(expect, secrets: listing.readable.count, variables: listing.variables.count)
  case .failed(let code): return code
  }
}

private func plan(_ options: AdoptOptions, from: String) -> Int32 {
  let paths = options.place.paths
  let found: LegacyListing
  switch oldListing(from, paths) {
  case .found(let listing): found = listing
  case .failed(let code): return code
  }
  let kind = isSocketNotLink(paths.handoverSocket) ? "handover" : "legacy"
  let counted = found.variables.isEmpty && !found.variablesOff ? "" : " \(found.variables.count)"
  print("\(found.readable.count) \(found.unreadable.count + found.skipped.count) \(kind)" + counted + (found.variablesOff ? " off" : ""))
  return 0
}

func openStore(_ place: StorePlace) -> SecretStore? {
  if place.store == .keychain, !forbidKeychainDialogs() {
    fail("cannot turn keychain dialogs off")
    return nil
  }
  guard let store = try? secretStore(place.store, place.paths) else {
    fail("this program has no code hash to name its keychain items by")
    return nil
  }
  return store
}

private enum Taken {
  case records([HandedRecord])
  case failed(Int32)
}

private func unavailable(_ text: String) -> Taken {
  fail(text)
  return .failed(EX_UNAVAILABLE)
}

private func handedReply(_ fd: Int32, _ options: AdoptOptions) -> Taken {
  guard let line = try? wireLine(WireRequest.handover(lang: options.lang, kinds: [.secret, .variable])) else { return unavailable("cannot write the request") }
  _ = writeAll(fd, line)
  setReadTimeout(fd, PRESENCE_REPLY_SECONDS)
  var reader = LineReader(fd: fd, limit: REPLY_LINE_LIMIT)
  let read = reader.next()
  if read == .timedOut { return unavailable("the installed program did not answer in time") }
  guard case .line(let reply) = read, let response = try? JSONDecoder().decode(WireResponse.self, from: reply) else {
    return unavailable("the installed program gave no answer")
  }
  guard options.place.elsewhere || !fromTestIssuer(reply) else { return unavailable("the installed program runs in test mode") }
  switch response {
  case .records(let records):
    return .records(records)
  case .refused(_, let reason) where reason == .store:
    fail("handover: " + reason.rawValue)
    return .failed(EX_SOFTWARE)
  case .refused(_, let reason) where reason == .cancelled || reason == .denied:
    fail("handover: " + reason.rawValue)
    return .failed(EX_REFUSED)
  default:
    return unavailable("the installed program gave no answer")
  }
}

private func missingHandover(_ paths: Paths) -> String {
  guard isSocketNotLink(paths.socket) else { return "the installed program is not running" }
  return "the handover is not available: the installed program offers no handover socket"
}

private func taken(_ options: AdoptOptions, from: String) -> Taken {
  let socket = options.place.paths.handoverSocket
  guard !isLink(socket) else { return unavailable("the handover socket is a symbolic link") }
  guard let fd = connectTo(socket) else { return unavailable(missingHandover(options.place.paths)) }
  defer { close(fd) }
  guard peerIsProgram(fd: fd, at: from) else { return unavailable("the program on the handover socket is not \(from)") }
  return handedReply(fd, options)
}

func journalAdopt(_ names: [String], result: String, command: String, _ paths: Paths) {
  let journal = JournalFile(path: paths.journal)
  let at = milliseconds(Date())
  let machine = machineName()
  for name in names {
    journal.append(JournalLine(at: at, name: name, command: command, project: nil, machine: machine, result: result, reason: nil))
  }
}

private func leftBehind(_ left: [String]) {
  let notes = left.filter { $0 == VARIABLES_NOT_RESTORED || $0 == VARIABLES_DROPPED }
  let names = left.filter { !notes.contains($0) }
  if !names.isEmpty { fail("could not take back from this build's store: " + names.joined(separator: ",")) }
  notes.forEach(fail)
}

private let PLANTED_ADVICE =
  "a record holds an \"Always\" the issuer never wrote: revoke that secret's \"Always\" on the settings page of Patchbay (or patchbay-secret revoke ID) and run the update again"

func refusedAdoption(_ name: String?, _ reason: Reason) -> Int32 {
  refusal(name, reason.rawValue)
  if reason == .planted { fail(PLANTED_ADVICE) }
  return EX_REFUSED
}

func reported(_ adoption: Adoption, _ paths: Paths, command: String = ADOPT_COMMAND) -> Int32 {
  switch adoption {
  case .adopted(let names, let kept, let variables):
    journalAdopt(names, result: ADOPTED, command: command, paths)
    journalAdopt(variables, result: ADOPTED_VARIABLE, command: command, paths)
    print(names.joined(separator: ","))
    if !variables.isEmpty { print("variables: " + variables.joined(separator: ",")) }
    if let line = keptLine(kept) { print(line) }
    return 0
  case .refused(let name, let reason):
    return refusedAdoption(name, reason)
  case .notStored(let left):
    fail("store: " + NOT_ADOPTED)
    leftBehind(left)
    return EX_SOFTWARE
  case .mismatched(let names, let left):
    fail(listedNames(names) + ": read back differs: " + NOT_ADOPTED)
    leftBehind(left)
    return EX_SOFTWARE
  case .unsigned(let left):
    fail("variables: the list does not read back valid in this build: " + NOT_ADOPTED)
    leftBehind(left)
    return EX_SOFTWARE
  }
}

func adoptionSteps(_ place: StorePlace, lang: String, store: SecretStore, book: VariableBook) -> AdoptionSteps {
  AdoptionSteps(
    presence: presence(place.presence, folder: place.paths.data), lang: lang, home: accountHome() ?? homeFolder(),
    store: store, reread: { place.store == .memory ? store : try? secretStore(place.store, place.paths) },
    variables: book, rereadVariables: { place.store == .memory ? book : try? variableBook(place.store) })
}

func openBook(_ place: StorePlace) -> VariableBook? {
  guard let book = try? variableBook(place.store) else {
    fail("this program has no code hash to name its keychain items by")
    return nil
  }
  return book
}

private func handover(_ options: AdoptOptions, from: String, expect: Expected) -> Int32 {
  let place = options.place
  if let code = listedCountHolds(expect, from: from, place.paths) { return code }
  guard let store = openStore(place), let book = openBook(place) else { return EX_SOFTWARE }
  let records: [HandedRecord]
  switch taken(options, from: from) {
  case .records(let handed): records = handed
  case .failed(let code): return code
  }
  if let refused = acceptable(records) { return refusedAdoption(refused.name, refused.reason) }
  if let code = countsHold(expect, secrets: handedSecrets(records).count, variables: handedVariables(records).count) {
    return code
  }
  let steps = adoptionSteps(place, lang: options.lang, store: store, book: book)
  guard let adoption = waitedFor({ await adopt(records, steps) }) else { return EX_SOFTWARE }
  return reported(adoption, place.paths)
}

func runAdopt(_ args: [String]) -> Int32 {
  usageGuarded {
    let options = try adoptOptions(args)
    switch options.mode {
    case .plan(let from): return plan(options, from: from)
    case .verify(let verified): return verify(verified, place: options.place)
    case .handover(let from, let expect): return handover(options, from: from, expect: expect)
    case .legacy(let from, let expect): return adoptLegacy(from: from, place: options.place, lang: options.lang, expect: expect)
    }
  }
}
