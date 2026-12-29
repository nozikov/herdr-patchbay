import Foundation

private let SCRIPT_TEMPORARY_SUFFIX = ".tmp"
private let SINGLE_QUOTE = "'"
private let QUOTE_INSIDE_SINGLE_QUOTES = "'\\''"

private func exportLine(_ variable: Variable) -> String {
  let quoted = variable.value.replacingOccurrences(of: SINGLE_QUOTE, with: QUOTE_INSIDE_SINGLE_QUOTES)
  return "export \(variable.name)='\(quoted)'\n"
}

public func variablesScript(_ variables: [Variable]) -> Data {
  let given = sortedByName(variables).filter { variableNameAllowed($0.name) && variableValueAllowed($0.value) }
  return Data(given.map(exportLine).joined().utf8)
}

public func writeVariablesScript(_ data: Data, to path: String) throws {
  let temporary = path + SCRIPT_TEMPORARY_SUFFIX
  unlink(temporary)
  let fd = open(temporary, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, PRIVATE_FILE_MODE)
  guard fd >= 0 else { throw PrivateFileError(path: temporary, code: errno) }
  let written = fchmod(fd, PRIVATE_FILE_MODE) == 0 && writeAll(fd, data) && fsync(fd) == 0
  let writeCode = errno
  let closed = close(fd) == 0
  let closeCode = errno
  let renamed = written && closed && rename(temporary, path) == 0
  guard renamed else {
    let code = !written ? writeCode : !closed ? closeCode : errno
    unlink(temporary)
    throw PrivateFileError(path: temporary, code: code)
  }
}
