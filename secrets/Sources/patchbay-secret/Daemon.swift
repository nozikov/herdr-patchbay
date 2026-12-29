import Foundation
import SecretsCore

let JOURNAL_MAX_LINES = 10_000

struct DaemonOptions {
  let paths: Paths
  let store: StoreKind
  let presence: PresenceKind
  let answerWait: Double
  let config: String

  init(_ args: [String]) throws {
    let options = try flags(args, allowed: ["data", "store", "presence", "answer-wait", "config"])
    let place = try StorePlace(options)
    let wait = options["answer-wait"].map { Double($0) } ?? ANSWER_WAIT_SECONDS
    guard let wait, wait > 0, wait.isFinite else { throw UsageError(message: "--answer-wait is a number of seconds") }
    if options["config"] != nil || options["answer-wait"] != nil, !place.store.isTest {
      throw UsageError(message: "--config and --answer-wait need a test store (--store memory or file:<path>)")
    }
    paths = place.paths
    store = place.store
    presence = place.presence
    answerWait = wait
    config = options["config"] ?? paths.config
  }
}

func machineName() -> String {
  var buffer = [CChar](repeating: 0, count: 256)
  guard gethostname(&buffer, buffer.count) == 0 else { return "mac" }
  let name = String(cString: buffer)
  return name.hasSuffix(".local") ? String(name.dropLast(".local".count)) : name
}

private func reply(_ managed: Managed, _ name: String?) -> WireResponse {
  switch managed {
  case .done: return .ok(true)
  case .refused(let reason): return .refused(name: name, reason)
  }
}

private func listReply(_ issuer: Issuer, _ journal: JournalFile) async -> WireResponse {
  guard let rows = await issuer.list() else { return .ok(false) }
  let given = journal.lastGiven()
  let items = rows.map { SecretItem($0, lastGiven: given[$0.name]) }
  switch await issuer.variableList() {
  case .success(let variables): return .secrets(items, variables: SecretsCore.listed(variables))
  case .failure(.off): return .secrets(items, variablesOff: true)
  case .failure: return .ok(false)
  }
}

private func serving(
  _ issuer: Issuer, _ journal: JournalFile
) -> (WireRequest, Requester) async -> WireResponse {
  { request, requester in
    guard served(request, on: .issuer) else { return .denied }
    let parent = requester.parent
    switch request {
    case .issue(let r):
      return WireResponse(await issuer.issue(r, terminal: requester.terminal))
    case .answer(let ask, let choice):
      switch await issuer.respond(ask: ask, choice, answerer: parent) {
      case .done: return .ok(true)
      case .failed: return .ok(false)
      case .gone: return .refused(name: nil, .answered)
      }
    case .list:
      return await listReply(issuer, journal)
    case .add(let name, let value, let projects, let lang, let source, _):
      let asker = Asker(source: source)
      return reply(await issuer.tryAdd(name, value: value, projects: projects, lang: lang, asker: asker), name)
    case .set(let name, let value, let lang, let source, _):
      return reply(await issuer.trySet(name, value: value, lang: lang, asker: Asker(source: source)), name)
    case .show(let name, let lang, let destination, _):
      let asker = showAsker(destination, requester)
      switch await issuer.tryShow(name, lang: lang, asker: asker) {
      case .value(let value): return .value(value)
      case .refused(let reason): return .refused(name: name, reason)
      }
    case .remove(let name, let lang):
      return reply(await issuer.tryRemove(name, lang: lang, asker: Asker()), name)
    case .projects(let name, let projects, let lang):
      return reply(await issuer.tryProjects(name, projects, lang: lang, asker: Asker()), name)
    case .revoke(let grant):
      return reply(await issuer.tryRevoke(grant: grant), nil)
    case .journal(let limit):
      return .lines(journal.last(min(max(limit, 0), JOURNAL_MAX_LINES)))
    case .asks:
      return .asks(await issuer.pendingAsks())
    case .hello:
      return .ok(true)
    case .handover:
      return .denied
    case .vars, .variable, .varAdd, .varSet, .varRemove:
      return await variableReply(request, requester, issuer: issuer) ?? .denied
    }
  }
}

private func sweep(_ folder: String) {
  for name in (try? FileManager.default.contentsOfDirectory(atPath: folder)) ?? [] {
    unlink(folder + "/" + name)
  }
}

private func dropLegacyIncoming(_ folder: String) {
  sweep(folder)
  rmdir(folder)
}

private func handoverEndpoint(_ paths: Paths, _ issuer: Issuer) -> [Endpoint] {
  guard unixAddress(paths.handoverSocket) != nil else {
    fail("no handover on update: the socket path is too long: \(paths.handoverSocket)")
    return []
  }
  return [
    Endpoint(
      path: paths.handoverSocket, isGenuine: { handoverAsker($0, paths: paths) != nil },
      requesterOf: { handoverRequester($0, paths: paths) }, handle: { await handoverReply($0, $1, issuer: issuer) },
      delivery: handoverDelivery(issuer: issuer))
  ]
}

private func publishScript(_ variables: [Variable], to path: String) {
  do {
    try writeVariablesScript(variablesScript(variables), to: path)
  } catch let error as PrivateFileError {
    fail("variables: cannot write vars.sh: \(String(cString: strerror(error.code)))")
  } catch {
    fail("variables: cannot write vars.sh")
  }
}

private func startVariables(_ issuer: Issuer, service: String) {
  let state = waitedFor { await issuer.loadVariables() } ?? nil
  if state == .invalid {
    fail("variables: the list in \(service) does not match the secrets; " + VARIABLES_OFF_ADVICE_EN)
    fail("variables: vars.sh left as it was (the list is switched off)")
  }
  _ = waitedFor { await issuer.publishVariables() }
}

private func startDaemon(_ options: DaemonOptions) throws -> Never {
  guard unixAddress(options.paths.socket) != nil else { throw ServerError(message: "socket path too long: \(options.paths.socket)") }
  guard ownCodeHashKnown() else { throw ServerError(message: "this program has no code signature to check peers against") }
  if options.store == .keychain, !forbidKeychainDialogs() {
    throw ServerError(message: "cannot turn keychain dialogs off")
  }
  let paths = options.paths
  try makePrivateFolder(paths.secrets)
  try makePrivateFolder(paths.asks)
  let journal = JournalFile(path: paths.journal)
  let store: SecretStore
  let book: VariableBook
  do {
    (store, book) = try stores(options.store, paths)
  } catch {
    throw ServerError(message: "this program has no code hash to name its keychain items by")
  }
  let configPath = options.config
  let issuer = Issuer(
    store: store, presence: presence(options.presence, folder: paths.data), board: InboxBoard(folder: paths.asks),
    clock: SystemClock(), files: DiskFiles(), journal: { journal.append($0) },
    config: { FileManager.default.contents(atPath: configPath) ?? Data() }, home: accountHome() ?? homeFolder(), machine: machineName(),
    answerWait: options.answerWait, variables: book, publish: { publishScript($0, to: paths.varsScript) })
  let testMode = options.store.isTest || options.presence != .system
  let main = Endpoint(path: paths.socket, isGenuine: peerIsThisProgram, requesterOf: requester, handle: serving(issuer, journal))
  let server = Server(endpoints: [main] + handoverEndpoint(paths, issuer), testMode: testMode)
  try server.run {
    sweep(paths.asks)
    dropLegacyIncoming(paths.legacyIncoming)
    startVariables(issuer, service: book.service)
  }
}

func runDaemon(_ args: [String]) -> Int32 {
  do {
    try startDaemon(try DaemonOptions(args))
  } catch let error as UsageError {
    fail(error.message)
    return EX_USAGE
  } catch let error as ServerError {
    fail(error.message)
    return EX_UNAVAILABLE
  } catch let error as PrivateFileError {
    fail("cannot prepare \(error.path): \(String(cString: strerror(error.code)))")
    return EX_CANTCREAT
  } catch {
    fail("cannot start")
    return EX_SOFTWARE
  }
}
