import Foundation

public enum SocketKind {
  case issuer, handover
}

public func served(_ request: WireRequest, on socket: SocketKind) -> Bool {
  switch request {
  case .issue, .answer, .list, .add, .set, .show, .remove, .projects, .revoke, .journal, .asks, .hello:
    return socket == .issuer
  case .vars, .variable, .varAdd, .varSet, .varRemove:
    return socket == .issuer
  case .handover:
    return socket == .handover
  }
}

public func plannedCountChanged(planned: Int?, now: Int) -> String? {
  guard let planned, planned != now else { return nil }
  return "the installed program's readable secrets changed between the plan and the move (\(planned) planned, \(now) now): NOT adopted; run the update again"
}

public let VARIABLES_WITHOUT_SECRET = "variables: the installed program lists variables without a readable secret"

public func plannedVariablesChanged(planned: Int?, now: Int) -> String? {
  guard let planned, planned != now else { return nil }
  return "the installed program's variables changed between the plan and the move (\(planned) planned, \(now) now): NOT adopted; run the update again"
}
