import Foundation

private enum Outcome {
  case give
  case refuse(Reason)
}

private enum Evaluation {
  case give
  case ask(names: [String], changed: Bool, allowAlways: Bool)
  case refuse(name: String, Reason)
}

private struct Pending {
  let continuation: CheckedContinuation<Outcome, Never>
  let names: [String]
  let who: CommandIdentity
  let project: String?
  let allowAlways: Bool
  let lang: String?
  let ask: Ask
  let order: Int
  var timer: Task<Void, Never>?
}

private func askId() -> String {
  (0..<16).map { _ in String(format: "%02x", UInt8.random(in: .min ... .max)) }.joined()
}

private func unique(_ names: [String]) -> [String] {
  var seen: Set<String> = []
  return names.filter { seen.insert($0).inserted }
}

private func dropping(_ name: String, from state: State) -> State {
  var next = state
  next.scopes[name] = nil
  next.grants.removeAll { $0.name == name }
  return next
}

public actor Issuer {
  let store: SecretStore
  let presence: Presence
  private let board: AskBoard
  let clock: Clock
  private let files: Files
  let journal: (JournalLine) -> Void
  private let config: () -> Data
  let home: String
  let machine: String
  private let answerWait: Double
  let variables: VariableBook
  let publish: ([Variable]) -> Void
  private var pending: [String: Pending] = [:]
  private var asked = 0
  private var polledAt: Date?

  public init(
    store: SecretStore, presence: Presence, board: AskBoard, clock: Clock, files: Files,
    journal: @escaping (JournalLine) -> Void, config: @escaping () -> Data, home: String, machine: String,
    answerWait: Double = ANSWER_WAIT_SECONDS, variables: VariableBook, publish: @escaping ([Variable]) -> Void = { _ in }
  ) {
    self.store = store
    self.presence = presence
    self.board = board
    self.clock = clock
    self.files = files
    self.journal = journal
    self.config = config
    self.home = home
    self.machine = machine
    self.answerWait = answerWait
    self.variables = variables
    self.publish = publish
  }

  init(
    store: SecretStore, presence: Presence, board: AskBoard, clock: Clock, files: Files,
    journal: @escaping (JournalLine) -> Void, config: @escaping () -> Data, home: String, machine: String,
    answerWait: Double = ANSWER_WAIT_SECONDS
  ) {
    self.init(
      store: store, presence: presence, board: board, clock: clock, files: files, journal: journal, config: config, home: home,
      machine: machine, answerWait: answerWait, variables: VariableBook(vault: MemoryListVault(), service: "patchbay-var.test"))
  }

  public func issue(_ r: IssueRequest, terminal: String? = nil) async -> IssueResult {
    let names = unique(r.names)
    guard let first = names.first else { return .refused(name: "", .unknown) }
    if let invalid = names.first(where: { !validName($0) }) { return .refused(name: invalid, .unknown) }
    let project = projectOf(cwd: r.cwd, configJSON: config(), home: home)
    let who: CommandIdentity
    do {
      who = try identify(argv: r.argv, cwd: r.cwd, path: r.path, files: files)
    } catch {
      let command = r.argv.first ?? ""
      record(names, command: command, project: project, .unknown)
      guard case IdentityError.notFound = error else { return .refused(name: first, .unknown) }
      return .notFound(command)
    }
    switch evaluate(names, who: who, project: project, approved: []) {
    case .give:
      return give(names, who: who, project: project)
    case .refuse(let name, let reason):
      return refuse(names, who: who, project: project, name: name, reason)
    case .ask(let asked, let changed, let allowAlways):
      let ask = Ask(
        id: askId(), at: milliseconds(clock.now()), names: asked, command: who.display, file: who.file,
        changed: changed, allowAlways: allowAlways, project: project, machine: machine, terminal: terminal,
        interpreter: who.interpreter)
      let entry = (names: asked, who: who, project: project, allowAlways: allowAlways, lang: r.lang)
      switch await wait(ask, entry) {
      case .refuse(let reason):
        return refuse(names, who: who, project: project, name: asked.first ?? first, reason)
      case .give:
        return afterAnswer(names, asked: asked, who: who, project: project)
      }
    }
  }

  public func answer(ask id: String, _ choice: Choice, answerer: String? = nil) async -> Bool {
    await respond(ask: id, choice, answerer: answerer) == .done
  }

  public func respond(ask id: String, _ choice: Choice, answerer: String? = nil) async -> AnswerResult {
    guard let entry = claim(id) else { return .gone }
    guard choice != .no else {
      entry.continuation.resume(returning: .refuse(.denied))
      return .done
    }
    let always = choice == .always && entry.allowAlways
    let text = AnswerText(
      choice: always ? .always : .once, names: entry.names, command: entry.who.display, file: entry.who.file,
      script: entry.who.interpreter != nil && !entry.who.general, displayCut: entry.who.displayCut, changed: entry.ask.changed, answerer: answerer)
    guard await presence.confirm(answerReason(text, lang: entry.lang, home: home)) else {
      entry.continuation.resume(returning: .refuse(.denied))
      return .failed
    }
    guard !always || writeGrants(entry) else {
      entry.continuation.resume(returning: .refuse(.unknown))
      return .failed
    }
    entry.continuation.resume(returning: .give)
    return .done
  }

  public func add(_ name: String, value: String, projects: [String], lang: String? = nil, asker: Asker = Asker()) async -> Bool {
    await tryAdd(name, value: value, projects: projects, lang: lang, asker: asker) == .done
  }

  public func add(
    _ name: String, valueFrom take: () -> String?, projects: [String], lang: String? = nil, asker: Asker = Asker()
  ) async -> Bool {
    await tryAdd(name, valueFrom: take, projects: projects, lang: lang, asker: asker) == .done
  }

  public func tryAdd(_ name: String, value: String, projects: [String], lang: String? = nil, asker: Asker = Asker()) async -> Managed {
    await tryAdd(name, valueFrom: { value }, projects: projects, lang: lang, asker: asker)
  }

  public func tryAdd(
    _ name: String, valueFrom take: () -> String?, projects: [String], lang: String? = nil, asker: Asker = Asker()
  ) async -> Managed {
    var scoped = asker
    scoped.projects = projects
    if let refusal = notAddable(name) { return .refused(refusal) }
    guard let value = take() else { return .refused(.invalid) }
    guard await confirmed(.add, name, lang, scoped) else { return .refused(.cancelled) }
    guard let before = readableSecrets() else { return .refused(.store) }
    if let refusal = reverified(before) ?? notAddable(name) { return .refused(refusal) }
    return resigned(before, changing(before, name, to: value)) { try store.put(name, value, projects: projects, grants: []) }
  }

  public func set(_ name: String, value: String, lang: String? = nil, asker: Asker = Asker()) async -> Bool {
    await trySet(name, value: value, lang: lang, asker: asker) == .done
  }

  public func set(_ name: String, valueFrom take: () -> String?, lang: String? = nil, asker: Asker = Asker()) async -> Bool {
    await trySet(name, valueFrom: take, lang: lang, asker: asker) == .done
  }

  public func trySet(_ name: String, value: String, lang: String? = nil, asker: Asker = Asker()) async -> Managed {
    await trySet(name, valueFrom: { value }, lang: lang, asker: asker)
  }

  public func trySet(_ name: String, valueFrom take: () -> String?, lang: String? = nil, asker: Asker = Asker()) async -> Managed {
    let before: SecretMeta
    switch changeable(name) {
    case .failure(let refusal): return .refused(refusal)
    case .success(let meta): before = meta
    }
    guard let value = take() else { return .refused(.invalid) }
    var told = asker
    told.keeps = keptFiles(before.grants)
    guard await confirmed(.change, name, lang, told) else { return .refused(.cancelled) }
    switch changeable(name) {
    case .failure(let refusal): return .refused(refusal)
    case .success(let meta) where meta != before: return .refused(.store)
    case .success:
      guard let secrets = readableSecrets() else { return .refused(.store) }
      return resigned(secrets, changing(secrets, name, to: value)) {
        try store.put(name, value, projects: before.projects, grants: before.grants)
      }
    }
  }

  private func changeable(_ name: String) -> Result<SecretMeta, Reason> {
    if let refusal = notReadable(name) { return .failure(refusal) }
    guard let meta = meta(name) else { return .failure(.store) }
    guard !meta.grants.contains(where: neverWritten) else { return .failure(.planted) }
    return .success(meta)
  }

  private func meta(_ name: String) -> SecretMeta? {
    (try? store.state()).flatMap { metaOf($0, name) }
  }

  private func keptFiles(_ grants: [Grant]) -> [String] {
    Set(grants.map { tildePath($0.file, home: home) }).sorted()
  }

  public func show(_ name: String, lang: String? = nil, asker: Asker = Asker()) async -> String? {
    guard case .value(let value) = await tryShow(name, lang: lang, asker: asker) else { return nil }
    return value
  }

  public func tryShow(_ name: String, lang: String? = nil, asker: Asker = Asker()) async -> Shown {
    if let refusal = notReadable(name) { return .refused(refusal) }
    guard await confirmed(.show, name, lang, asker) else { return .refused(.cancelled) }
    if let refusal = notReadable(name) { return .refused(refusal) }
    do {
      return try store.value(name).map(Shown.value) ?? .refused(.unknown)
    } catch {
      return .refused(.store)
    }
  }

  public func remove(_ name: String, lang: String? = nil, asker: Asker = Asker()) async -> Bool {
    await tryRemove(name, lang: lang, asker: asker) == .done
  }

  public func tryRemove(_ name: String, lang: String? = nil, asker: Asker = Asker()) async -> Managed {
    if let refusal = absent(name) ?? lastSecret(name) { return .refused(refusal) }
    guard await confirmed(.remove, name, lang, asker) else { return .refused(.cancelled) }
    if let refusal = absent(name) { return .refused(refusal) }
    guard let state = try? store.state(), let before = readableSecrets() else { return .refused(.store) }
    return resigned(before, changing(before, name, to: nil)) {
      _ = try store.save(dropping(name, from: state))
      try store.remove(name)
    }
  }

  public func projects(_ name: String, _ projects: [String], lang: String? = nil, asker: Asker = Asker()) async -> Bool {
    await tryProjects(name, projects, lang: lang, asker: asker) == .done
  }

  public func tryProjects(_ name: String, _ projects: [String], lang: String? = nil, asker: Asker = Asker()) async -> Managed {
    if let refusal = notReadable(name) { return .refused(refusal) }
    guard await confirmed(.projects, name, lang, asker) else { return .refused(.cancelled) }
    if let refusal = notReadable(name) { return .refused(refusal) }
    guard var state = try? store.state() else { return .refused(.store) }
    guard state.scopes[name] != projects else { return .done }
    state.scopes[name] = projects
    return wrote([name], state) ? .done : .refused(.store)
  }

  public func pendingAsks() -> [Ask] {
    polledAt = clock.now()
    return pending.values.sorted { $0.order < $1.order }.map(\.ask)
  }

  private func windowPolledRecently() -> Bool {
    guard let polledAt else { return false }
    return clock.now().timeIntervalSince(polledAt) <= ASKS_POLL_FRESH_SECONDS
  }

  public func revoke(grant id: String) -> Bool {
    tryRevoke(grant: id) == .done
  }

  public func tryRevoke(grant id: String) -> Managed {
    guard var state = try? store.state() else { return .refused(.store) }
    guard let revoked = state.grants.first(where: { $0.id == id }) else { return .refused(.unknown) }
    state.grants.removeAll { $0.id == id || sameCommand($0, revoked) }
    return wrote([revoked.name], state) ? .done : .refused(.store)
  }

  private func wrote(_ names: Set<String>, _ state: State) -> Bool {
    guard let written = try? store.save(state) else { return false }
    return names.isSubset(of: written)
  }

  public func list() -> [SecretRow]? {
    guard let names = try? store.names(), let state = try? store.state(), let unreadable = try? store.unreadableNames()
    else { return nil }
    return names.sorted().map { name in
      unreadable.contains(name)
        ? SecretRow(name: name, projects: [], grants: [], unreadable: true)
        : SecretRow(name: name, projects: state.scopes[name] ?? [], grants: state.grants.filter { $0.name == name })
    }
  }

  private func evaluate(_ names: [String], who: CommandIdentity, project: String?, approved: Set<String>) -> Evaluation {
    guard let stored = try? Set(store.names()), let state = try? store.state() else {
      return .refuse(name: names[0], .unknown)
    }
    var asked: [String] = []
    var changed = false
    var allowAlways = true
    for name in names {
      switch decide(name: name, who: who, project: project, state: state, exists: stored.contains(name)) {
      case .give:
        continue
      case .refuse(let reason):
        return .refuse(name: name, reason)
      case .ask(let isChanged, let canAlways) where !approved.contains(name):
        asked.append(name)
        changed = changed || isChanged
        allowAlways = allowAlways && canAlways
      case .ask:
        continue
      }
    }
    return asked.isEmpty ? .give : .ask(names: asked, changed: changed, allowAlways: allowAlways)
  }

  private func afterAnswer(_ names: [String], asked: [String], who: CommandIdentity, project: String?) -> IssueResult {
    switch evaluate(names, who: who, project: project, approved: Set(asked)) {
    case .give:
      return give(names, who: who, project: project)
    case .refuse(let name, let reason):
      return refuse(names, who: who, project: project, name: name, reason)
    case .ask(let again, _, _):
      return refuse(names, who: who, project: project, name: again[0], .denied)
    }
  }

  private func give(_ names: [String], who: CommandIdentity, project: String?) -> IssueResult {
    guard let variables = givenVariables() else { return refuse(names, who: who, project: project, name: names[0], .store) }
    var values: [String: String] = [:]
    for name in names {
      guard let value = (try? store.value(name)) ?? nil else {
        return refuse(names, who: who, project: project, name: name, .unknown)
      }
      values[name] = value
    }
    record(names, command: who.display, project: project, nil)
    return .values(exe: who.exe, values, argv: who.launch, variables: variables)
  }

  private func refuse(_ names: [String], who: CommandIdentity, project: String?, name: String, _ reason: Reason) -> IssueResult {
    record(names, command: who.display, project: project, reason)
    return .refused(name: name, reason)
  }

  private func record(_ names: [String], command: String, project: String?, _ reason: Reason?) {
    let at = milliseconds(clock.now())
    for name in names {
      journal(
        JournalLine(
          at: at, name: name, command: command, project: project, machine: machine,
          result: reason == nil ? GIVEN : DENIED, reason: reason?.rawValue))
    }
  }

  private func wait(
    _ ask: Ask, _ entry: (names: [String], who: CommandIdentity, project: String?, allowAlways: Bool, lang: String?)
  ) async -> Outcome {
    await withCheckedContinuation { continuation in
      guard windowPolledRecently() else {
        continuation.resume(returning: .refuse(.noUi))
        return
      }
      do {
        try board.post(ask)
      } catch {
        continuation.resume(returning: .refuse(.noUi))
        return
      }
      let id = ask.id
      let clock = clock
      let seconds = answerWait
      asked += 1
      pending[id] = Pending(
        continuation: continuation, names: entry.names, who: entry.who, project: entry.project,
        allowAlways: entry.allowAlways, lang: entry.lang, ask: ask, order: asked, timer: nil)
      pending[id]?.timer = Task {
        await clock.sleep(seconds: seconds)
        if !Task.isCancelled { self.expire(id) }
      }
    }
  }

  private func claim(_ id: String) -> Pending? {
    guard let entry = pending.removeValue(forKey: id) else { return nil }
    entry.timer?.cancel()
    board.take(id)
    return entry
  }

  private func expire(_ id: String) {
    claim(id)?.continuation.resume(returning: .refuse(.timeout))
  }

  private func writeGrants(_ entry: Pending) -> Bool {
    guard let stored = try? Set(store.names()), var state = try? store.state() else { return false }
    var granted: Set<String> = []
    for name in entry.names where stillAsked(name, entry, state: state, stored: stored) {
      state = granting(state, name: name, who: entry.who, project: entry.project)
      granted.insert(name)
    }
    return wrote(granted, state)
  }

  private func stillAsked(_ name: String, _ entry: Pending, state: State, stored: Set<String>) -> Bool {
    let verdict = decide(name: name, who: entry.who, project: entry.project, state: state, exists: stored.contains(name))
    guard case .ask = verdict else { return false }
    return true
  }

  func absent(_ name: String) -> Reason? {
    guard validName(name) else { return .invalid }
    guard let names = try? store.names() else { return .store }
    return names.contains(name) ? nil : .unknown
  }

  private func notAddable(_ name: String) -> Reason? {
    switch absent(name) {
    case .unknown?: return listedVariable(name)
    case let refusal?: return refusal
    case nil:
      guard let locked = unreadableNames() else { return .store }
      return locked.contains(name) ? listedVariable(name) : .exists
    }
  }

  func notReadable(_ name: String) -> Reason? {
    if let refusal = absent(name) { return refusal }
    guard let locked = unreadableNames() else { return .store }
    return locked.contains(name) ? .unreadable : nil
  }

  func unreadableNames() -> Set<String>? {
    try? store.unreadableNames()
  }

  func readableSecrets() -> [String: String]? {
    (try? store.readable())?.mapValues(\.value)
  }

  public func unreadable(_ name: String) -> Bool {
    guard validName(name), let names = try? store.unreadableNames() else { return false }
    return names.contains(name)
  }

  private func confirmed(_ action: ManageAction, _ name: String, _ lang: String?, _ asker: Asker) async -> Bool {
    await presence.confirm(manageReason(action, name, lang: lang, asker: asker))
  }
}
