import Foundation

func changing(_ secrets: [String: String], _ name: String, to value: String?) -> [String: String] {
  var next = secrets
  next[name] = value
  return next
}

extension Issuer {
  func reverified(_ secrets: [String: String]) -> Reason? {
    (try? variables.load(secrets: secrets)) == nil ? .store : nil
  }

  func listedVariable(_ name: String) -> Reason? {
    switch variableList() {
    case .success(let list): return list.contains { $0.name == name } ? .exists : nil
    case .failure(.off): return nil
    case .failure(let reason): return reason
    }
  }

  func lastSecret(_ name: String) -> Reason? {
    guard let secrets = readableSecrets() else { return .store }
    guard secrets.keys.allSatisfy({ $0 == name }), case .success(let list) = variableList(), !list.isEmpty else { return nil }
    return .lastSecret
  }

  func givenVariables() -> [String: String]? {
    switch variableList() {
    case .success(let list): return Dictionary(list.map { ($0.name, $0.value) }, uniquingKeysWith: { first, _ in first })
    case .failure(.off): return [:]
    case .failure: return nil
    }
  }

  func resigned(_ before: [String: String], _ after: [String: String], _ write: () throws -> Void) -> Managed {
    do {
      switch try variables.load(secrets: before) {
      case .invalid: try write()
      case .valid: try variables.changingSecrets(from: before, to: after, write)
      }
    } catch is LastSecretError {
      return .refused(.lastSecret)
    } catch {
      return .refused(.store)
    }
    publishVariables()
    return .done
  }
}
