import Foundation

public final class InboxBoard: AskBoard {
  private let folder: String

  public init(folder: String) {
    self.folder = folder
  }

  private func file(_ id: String) -> String { folder + "/" + id + ".json" }

  public func post(_ ask: Ask) throws {
    try makePrivateFolder(folder)
    let final = file(ask.id)
    let temporary = final + ".tmp"
    try writePrivateFile(temporary, try JSONEncoder().encode(ask))
    guard rename(temporary, final) == 0 else {
      let code = errno
      unlink(temporary)
      throw PrivateFileError(path: final, code: code)
    }
  }

  public func take(_ id: String) {
    unlink(file(id))
  }
}
