import Foundation
import SecretsCore

private let FILE_STORE_PREFIX = "file:"

enum StoreKind: Equatable {
  case keychain, memory
  case file(String)

  init(_ text: String) throws {
    switch text {
    case "keychain": self = .keychain
    case "memory": self = .memory
    case let path where path.hasPrefix(FILE_STORE_PREFIX) && path.count > FILE_STORE_PREFIX.count:
      self = .file(String(path.dropFirst(FILE_STORE_PREFIX.count)))
    default: throw UsageError(message: "--store is keychain, memory or file:<path>")
    }
  }

  var isTest: Bool { self != .keychain }

  var flag: String {
    switch self {
    case .keychain: return "keychain"
    case .memory: return "memory"
    case .file(let path): return FILE_STORE_PREFIX + path
    }
  }
}

enum PresenceKind: String {
  case system, yes, no, wait
}

struct StorePlace {
  let paths: Paths
  let store: StoreKind
  let presence: PresenceKind
  let elsewhere: Bool

  init(_ values: [String: String]) throws {
    store = try StoreKind(values["store"] ?? StoreKind.keychain.flag)
    guard let presence = PresenceKind(rawValue: values["presence"] ?? PresenceKind.system.rawValue) else {
      throw UsageError(message: "--presence is system, yes, no or wait")
    }
    let real = defaultData()
    let data = values["data"] ?? real
    elsewhere = values["data"] != nil && isTestFolder(data)
    if store.isTest || presence != .system, !elsewhere {
      throw UsageError(message: "a test store and --presence yes|no|wait need an existing --data folder of yours other than \(real)")
    }
    guard presence == .system || store.isTest else {
      throw UsageError(message: "--presence yes|no|wait needs a test store (--store memory or file:<path>)")
    }
    if !store.isTest { try keychainFolder(data, named: values["data"] != nil) }
    paths = Paths(data: data)
    self.presence = presence
  }
}

private func keychainFolder(_ data: String, named: Bool) throws {
  let account = accountData() ?? "~/.config/herdr-app/data/patchbay"
  if !named, let custom = customAppHome(), !isAccountDataFolder(data) {
    throw UsageError(
      message: "the keychain store needs the real data folder \(account): a custom HERDR_APP_HOME (\(custom)) is not supported")
  }
  guard isAccountDataFolder(data) else {
    throw UsageError(message: "the keychain store needs the real data folder \(account); another data folder needs a test store")
  }
}

func vault(_ kind: StoreKind, _ paths: Paths) throws -> RecordVault? {
  switch kind {
  case .keychain: return try keychainVault(retired: paths.retired)
  case .file(let path): return FileVault(path: path)
  case .memory: return nil
  }
}

func secretStore(_ kind: StoreKind, _ paths: Paths) throws -> SecretStore {
  try vault(kind, paths).map { RecordStore(vault: $0) } ?? MemoryStore()
}

let FILE_VARIABLE_SERVICE = "patchbay-var.file"
let MEMORY_VARIABLE_SERVICE = "patchbay-var.memory"

func variableBook(_ kind: StoreKind) throws -> VariableBook {
  switch kind {
  case .keychain:
    guard let service = ownCodeHashHex().flatMap({ variableService(codeHashHex: $0) }) else { throw NoGenerationError() }
    return VariableBook(vault: ShelfListVault(shelf: KeychainShelf(marker: VARIABLE_MARKER), service: service), service: service)
  case .file(let path):
    return VariableBook(vault: FileListVault(path: path), service: FILE_VARIABLE_SERVICE)
  case .memory:
    return VariableBook(vault: MemoryListVault(), service: MEMORY_VARIABLE_SERVICE)
  }
}

func stores(_ kind: StoreKind, _ paths: Paths) throws -> (SecretStore, VariableBook) {
  (try secretStore(kind, paths), try variableBook(kind))
}

func presence(_ kind: PresenceKind, folder: String) -> Presence {
  switch kind {
  case .system: return SystemPresence()
  case .yes: return FixedPresence(answer: true)
  case .no: return FixedPresence(answer: false)
  case .wait: return WaitingPresence(folder: folder)
  }
}
