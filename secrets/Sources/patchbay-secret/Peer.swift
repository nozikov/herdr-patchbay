import Foundation
import SecretsCore
import Security

func auditToken(_ fd: Int32) -> Data? {
  var token = audit_token_t()
  var length = socklen_t(MemoryLayout<audit_token_t>.size)
  let status = withUnsafeMutablePointer(to: &token) { getsockopt(fd, SOL_LOCAL, LOCAL_PEERTOKEN, $0, &length) }
  guard status == 0, Int(length) == MemoryLayout<audit_token_t>.size else { return nil }
  return withUnsafeBytes(of: &token) { Data($0) }
}

private func signingHash(_ code: SecStaticCode) -> Data? {
  var info: CFDictionary?
  let flags = SecCSFlags(rawValue: kSecCSSigningInformation)
  guard SecCodeCopySigningInformation(code, flags, &info) == errSecSuccess,
    let dictionary = info as? [String: Any], let hash = dictionary[kSecCodeInfoUnique as String] as? Data, !hash.isEmpty
  else { return nil }
  return hash
}

private func asStatic(_ code: SecCode) -> SecStaticCode {
  unsafeBitCast(code, to: SecStaticCode.self)
}

func codeHash(_ code: SecCode) -> Data? {
  signingHash(asStatic(code))
}

func staticCodeHash(path: String) -> Data? {
  var code: SecStaticCode?
  guard SecStaticCodeCreateWithPath(URL(fileURLWithPath: path) as CFURL, [], &code) == errSecSuccess, let code else { return nil }
  return signingHash(code)
}

func codePath(_ code: SecCode) -> String? {
  var found: CFURL?
  guard SecCodeCopyPath(asStatic(code), [], &found) == errSecSuccess, let url = found as URL? else { return nil }
  var folder: ObjCBool = false
  guard FileManager.default.fileExists(atPath: url.path, isDirectory: &folder), folder.boolValue else { return url.path }
  return Bundle(url: url)?.executableURL?.path
}

private let ownHash: Data? = {
  var me: SecCode?
  guard SecCodeCopySelf([], &me) == errSecSuccess, let me else { return nil }
  return codeHash(me)
}()

func requirement(_ hash: Data) -> SecRequirement? {
  let hex = hash.map { String(format: "%02x", $0) }.joined()
  var result: SecRequirement?
  guard SecRequirementCreateWithString("cdhash H\"\(hex)\"" as CFString, [], &result) == errSecSuccess else { return nil }
  return result
}

func ownCodeHash() -> Data? {
  ownHash
}

func ownCodeHashKnown() -> Bool {
  ownHash != nil
}

func ownCodeHashHex() -> String? {
  ownHash.map { $0.map { String(format: "%02x", $0) }.joined() }
}

func peerCode(fd: Int32) -> SecCode? {
  guard let token = auditToken(fd) else { return nil }
  var code: SecCode?
  let attributes = [kSecGuestAttributeAudit: token] as CFDictionary
  guard SecCodeCopyGuestWithAttributes(nil, attributes, [], &code) == errSecSuccess else { return nil }
  return code
}

private func peerHas(_ peer: SecCode, hash: Data) -> Bool {
  guard let rule = requirement(hash), SecCodeCheckValidity(peer, [], rule) == errSecSuccess else { return false }
  return codeHash(peer) == hash
}

func peerIsThisProgram(fd: Int32) -> Bool {
  guard let mine = ownHash, let peer = peerCode(fd: fd) else { return false }
  return peerHas(peer, hash: mine)
}

func programFacts(_ peer: SecCode, file path: String) -> ProgramFacts {
  let file = staticCodeHash(path: path)
  let matches = file.flatMap(requirement).map { SecCodeCheckValidity(peer, [], $0) == errSecSuccess } ?? false
  return ProgramFacts(ownHash: ownHash, fileHash: file, runningHash: codeHash(peer), runningMatchesFile: matches)
}

func isOtherBuild(_ path: String) -> Bool {
  guard let mine = ownHash, let theirs = staticCodeHash(path: path) else { return false }
  return theirs != mine
}

func peerIsProgram(fd: Int32, at path: String) -> Bool {
  guard let peer = peerCode(fd: fd) else { return false }
  return runsOtherBuild(programFacts(peer, file: path))
}
