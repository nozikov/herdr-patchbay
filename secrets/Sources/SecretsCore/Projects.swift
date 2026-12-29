import Foundation

private struct ProjectFolders {
  let id: String
  let folders: [String]
}

private func expanded(_ items: [String], home: String) -> [String] {
  let base = home.count > 1 ? home.replacingOccurrences(of: "/+$", with: "", options: .regularExpression) : home
  return items.compactMap { item -> String? in
    var text = item
    if text == "~" { text = base } else if text.hasPrefix("~/") { text = base + text.dropFirst() }
    let trimmed = text.replacingOccurrences(of: "/+$", with: "", options: .regularExpression)
    return trimmed.isEmpty ? nil : trimmed
  }
}

private func strings(_ value: Any?) -> [String] {
  (value as? [Any])?.compactMap { $0 as? String } ?? []
}

private func projectFolders(_ configJSON: Data, home: String) -> [ProjectFolders] {
  guard let root = try? JSONSerialization.jsonObject(with: configJSON) as? [String: Any],
    let worlds = root["worlds"] as? [[String: Any]]
  else { return [] }
  return worlds.flatMap { world -> [ProjectFolders] in
    ((world["projects"] as? [[String: Any]]) ?? []).compactMap { project in
      guard let id = project["id"] as? String, !id.isEmpty else { return nil }
      let folders =
        expanded((project["folder"] as? String).map { [$0] } ?? [], home: home)
        + expanded(strings(project["repos"]), home: home)
        + expanded(strings(project["worktreeRoots"]), home: home)
      return ProjectFolders(id: id, folders: folders)
    }
  }
}

private func contains(_ folder: String, _ path: String) -> Bool {
  path == folder || path.hasPrefix(folder + "/")
}

public func projectOf(cwd: String, configJSON: Data, home: String) -> String? {
  var best: (id: String, length: Int)?
  for project in projectFolders(configJSON, home: home) {
    for folder in project.folders where contains(folder, cwd) && folder.count > (best?.length ?? -1) {
      best = (project.id, folder.count)
    }
  }
  return best?.id
}
