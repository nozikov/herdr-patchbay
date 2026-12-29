import Foundation

public enum Handover: Equatable {
  case records([HandedRecord])
  case refused(Reason)
}

private func handed(_ found: [String: StoredRecord]) -> [HandedRecord] {
  found.keys.sorted().compactMap { name in
    found[name].map { HandedRecord(name: name, value: $0.value, projects: $0.meta.projects, grants: $0.meta.grants) }
  }
}

private func sameNames(_ a: [Variable], _ b: [Variable]) -> Bool {
  a.map(\.name) == b.map(\.name)
}

extension Issuer {
  func handedVariableList(_ kinds: [RecordKind]) -> Result<[Variable], Reason> {
    guard kinds.contains(.variable) else { return .success([]) }
    switch variableList() {
    case .success(let list): return .success(list)
    case .failure(.off): return .success([])
    case .failure(let reason): return .failure(reason)
    }
  }

  func variablesAgain(_ listed: [Variable], kinds: [RecordKind], secrets: [String: StoredRecord]) -> [Variable]? {
    guard kinds.contains(.variable) else { return [] }
    switch try? variables.load(secrets: secrets.mapValues(\.value)) {
    case .valid(let again)?: return sameNames(again, listed) ? again : nil
    case .invalid?: return listed.isEmpty ? [] : nil
    case nil: return nil
    }
  }

  public func handover(lang: String?, asker: String, kinds: [RecordKind] = []) async -> Handover {
    guard let first = try? store.readable() else { return .refused(.store) }
    guard !first.isEmpty else { return .records([]) }
    let listed: [Variable]
    switch handedVariableList(kinds) {
    case .success(let list): listed = list
    case .failure(let reason): return .refused(reason)
    }
    let reason = moveReason(count: first.count, variables: listed.count, asker: asker, lang: lang, home: home)
    guard await presence.confirm(reason) else { return .refused(.cancelled) }
    guard let second = try? store.readable(), Set(second.keys) == Set(first.keys) else { return .refused(.store) }
    guard let again = variablesAgain(listed, kinds: kinds, secrets: second) else { return .refused(.store) }
    return .records(handed(second) + again.map(HandedRecord.init))
  }

  nonisolated public func journalMoved(_ records: [HandedRecord], asker: String) {
    let at = milliseconds(clock.now())
    for record in records {
      let result = record.kind == .variable ? MOVED_VARIABLE : MOVED
      journal(JournalLine(at: at, name: record.name, command: asker, project: nil, machine: machine, result: result, reason: nil))
    }
  }
}

public func handoverReply(_ request: WireRequest, _ requester: Requester, issuer: Issuer) async -> WireResponse {
  guard served(request, on: .handover), case .handover(let lang, let kinds) = request, let asker = requester.program else {
    return .denied
  }
  switch await issuer.handover(lang: lang, asker: asker, kinds: kinds) {
  case .records(let records): return .records(records)
  case .refused(let reason): return .refused(name: nil, reason)
  }
}

public func handoverDelivery(issuer: Issuer) -> Delivery {
  Delivery(recheck: true) { response, requester in
    guard case .records(let records) = response, let asker = requester.program else { return }
    issuer.journalMoved(records, asker: asker)
  }
}
