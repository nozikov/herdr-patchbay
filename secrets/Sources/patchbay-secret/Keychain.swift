import Foundation
import Security
import SecretsCore

let LOGIN_KEYCHAIN_UNDER_HOME = "/Library/Keychains/login.keychain-db"

struct KeychainError: Error {
  let status: OSStatus
}

struct KeychainNotPinnedError: Error {}

private func failed(_ step: String, _ account: String, _ status: OSStatus) -> KeychainError {
  let reason = (SecCopyErrorMessageString(status, nil) as String?) ?? "unknown"
  FileHandle.standardError.write(Data("keychain: \(step) \(account): \(status) \(reason)\n".utf8))
  return KeychainError(status: status)
}

private protocol InteractionSwitch {
  func forbid() -> OSStatus
}

private struct LegacyKeychainInteraction: InteractionSwitch {
  @available(macOS, deprecated: 10.10)
  func forbid() -> OSStatus { SecKeychainSetUserInteractionAllowed(false) }
}

private protocol KeychainFiles {
  func open(_ path: String) -> SecKeychain?
  func path(_ keychain: SecKeychain) -> String?
  func defaultPath() -> String?
  func unlocked(_ keychain: SecKeychain) -> Bool
}

private struct LegacyKeychainFiles: KeychainFiles {
  @available(macOS, deprecated: 10.10)
  func open(_ path: String) -> SecKeychain? {
    var keychain: SecKeychain?
    var status: SecKeychainStatus = 0
    guard SecKeychainOpen(path, &keychain) == errSecSuccess, let keychain,
      SecKeychainGetStatus(keychain, &status) == errSecSuccess
    else { return nil }
    return keychain
  }

  @available(macOS, deprecated: 10.10)
  func path(_ keychain: SecKeychain) -> String? {
    var length = UInt32(MAXPATHLEN)
    var buffer = [CChar](repeating: 0, count: Int(MAXPATHLEN) + 1)
    guard SecKeychainGetPath(keychain, &length, &buffer) == errSecSuccess else { return nil }
    return DiskFiles().realPath(String(cString: buffer))
  }

  @available(macOS, deprecated: 10.10)
  func defaultPath() -> String? {
    var keychain: SecKeychain?
    guard SecKeychainCopyDefault(&keychain) == errSecSuccess, let keychain else { return nil }
    return path(keychain)
  }

  @available(macOS, deprecated: 10.10)
  func unlocked(_ keychain: SecKeychain) -> Bool {
    var status: SecKeychainStatus = 0
    guard SecKeychainGetStatus(keychain, &status) == errSecSuccess else { return false }
    return status & UInt32(kSecUnlockStateStatus) != 0
  }
}

private let files: KeychainFiles = LegacyKeychainFiles()

func forbidKeychainDialogs() -> Bool {
  (LegacyKeychainInteraction() as InteractionSwitch).forbid() == errSecSuccess
}

func loginKeychainPath() -> String? {
  accountHome().map { $0 + LOGIN_KEYCHAIN_UNDER_HOME }
}

final class KeychainShelf: ItemShelf {
  private let login: SecKeychain?
  private let loginPath: String?
  private let marker: String

  init(marker: String) {
    self.marker = marker
    login = loginKeychainPath().flatMap { files.open($0) }
    loginPath = login.flatMap { files.path($0) }
  }

  private func pinned() throws -> SecKeychain {
    guard let login else { throw KeychainNotPinnedError() }
    return login
  }

  private func query(_ service: String, _ account: String? = nil) throws -> [CFString: Any] {
    var query: [CFString: Any] = [
      kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecMatchSearchList: [try pinned()],
    ]
    if let account { query[kSecAttrAccount] = account }
    return query
  }

  private func writable() throws -> SecKeychain {
    let keychain = try pinned()
    guard let loginPath, files.defaultPath() == loginPath else {
      FileHandle.standardError.write(Data("keychain: the default keychain is not the login keychain\n".utf8))
      throw KeychainNotPinnedError()
    }
    return keychain
  }

  private func rows(_ search: [CFString: Any], step: String, _ subject: String) throws -> [[String: Any]] {
    var all = search
    all[kSecReturnAttributes] = true
    all[kSecMatchLimit] = kSecMatchLimitAll
    var result: CFTypeRef?
    let status = SecItemCopyMatching(all as CFDictionary, &result)
    if status == errSecItemNotFound { return [] }
    guard status == errSecSuccess, let rows = result as? [[String: Any]] else { throw failed(step, subject, status) }
    return rows
  }

  func accounts(in service: String) throws -> [String] {
    try rows(try query(service), step: "search", service).compactMap { $0[kSecAttrAccount as String] as? String }
  }

  func marked() throws -> [ItemKey] {
    let search: [CFString: Any] = [
      kSecClass: kSecClassGenericPassword, kSecAttrDescription: marker, kSecMatchSearchList: [try pinned()],
    ]
    return try rows(search, step: "search-marked", marker).compactMap { row in
      guard let service = row[kSecAttrService as String] as? String, let account = row[kSecAttrAccount as String] as? String
      else { return nil }
      return ItemKey(service: service, account: account)
    }
  }

  func read(_ key: ItemKey) throws -> VaultRead {
    var search = try query(key.service, key.account)
    search[kSecReturnData] = true
    search[kSecMatchLimit] = kSecMatchLimitOne
    var result: CFTypeRef?
    let status = SecItemCopyMatching(search as CFDictionary, &result)
    if status == errSecItemNotFound { return .missing }
    guard status == errSecSuccess else {
      guard files.unlocked(try pinned()) else { throw VaultLockedError() }
      return .unreadable
    }
    return (result as? Data).map(VaultRead.data) ?? .unreadable
  }

  func add(_ key: ItemKey, _ data: Data) throws {
    let keychain = try writable()
    let item: [CFString: Any] = [
      kSecClass: kSecClassGenericPassword, kSecAttrService: key.service, kSecAttrAccount: key.account,
      kSecAttrDescription: marker, kSecValueData: data, kSecUseKeychain: keychain,
    ]
    let status = SecItemAdd(item as CFDictionary, nil)
    guard status == errSecSuccess else { throw failed("add", key.account, status) }
  }

  func delete(_ key: ItemKey) throws {
    _ = try writable()
    let status = SecItemDelete(try query(key.service, key.account) as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else { throw failed("delete", key.account, status) }
  }
}

struct NoGenerationError: Error {}

func keychainVault(retired: String) throws -> RecordVault {
  guard let service = ownCodeHashHex().flatMap({ generationService(codeHashHex: $0) }) else { throw NoGenerationError() }
  return GenerationVault(shelf: KeychainShelf(marker: GENERATION_MARKER), current: service, retired: RetiredFile(path: retired))
}
