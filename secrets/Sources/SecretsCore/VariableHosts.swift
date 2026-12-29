import Foundation

private let SCHEME_MARK = Array("://".unicodeScalars)
private let SCHEME_HOST_ENDS: Set<Unicode.Scalar> = ["/", "?", "#"]
private let AT_MARK: Unicode.Scalar = "@"
private let AT_SKIPPED = Array("//".unicodeScalars)
private let AT_HOST_ENDS: Set<Unicode.Scalar> = ["/", ":"]
private let HOST_KEY = Array("HOST=".unicodeScalars)
private let HOST_KEY_ENDS: Set<Unicode.Scalar> = [")"]
private let LONGEST_HOST_NAME = 255

private func matches(_ scalars: [Unicode.Scalar], _ mark: [Unicode.Scalar], at index: Int, ignoringCase: Bool = false) -> Bool {
  guard index >= 0, index + mark.count <= scalars.count else { return false }
  return zip(scalars[index..<(index + mark.count)], mark).allSatisfy { found, wanted in
    ignoringCase ? String(found).uppercased() == String(wanted) : found == wanted
  }
}

private func nextStops(_ scalars: [Unicode.Scalar], _ stops: Set<Unicode.Scalar>) -> [Int] {
  var next = Array(repeating: scalars.count, count: scalars.count + 1)
  for index in scalars.indices.reversed() {
    next[index] = stops.contains(scalars[index]) ? index : next[index + 1]
  }
  return next
}

private func schemeHost(_ scalars: [Unicode.Scalar]) -> [Range<Int>] {
  guard let mark = scalars.indices.first(where: { matches(scalars, SCHEME_MARK, at: $0) }) else { return [] }
  return [0..<nextStops(scalars, SCHEME_HOST_ENDS)[mark + SCHEME_MARK.count]]
}

private func atHosts(_ scalars: [Unicode.Scalar]) -> [Range<Int>] {
  let ends = nextStops(scalars, AT_HOST_ENDS)
  return scalars.indices.filter { scalars[$0] == AT_MARK }.map { at in
    let host = matches(scalars, AT_SKIPPED, at: at + 1) ? at + 1 + AT_SKIPPED.count : at + 1
    return at..<ends[host]
  }
}

private func keyedHosts(_ scalars: [Unicode.Scalar]) -> [Range<Int>] {
  let ends = nextStops(scalars, HOST_KEY_ENDS)
  return scalars.indices.filter { matches(scalars, HOST_KEY, at: $0, ignoringCase: true) }.map { key in
    key..<ends[key + HOST_KEY.count]
  }
}

private func covered(_ spans: [Range<Int>]) -> [Int] {
  var indices: [Int] = []
  var reached = 0
  for span in spans.sorted(by: { $0.lowerBound < $1.lowerBound }) where span.upperBound > reached {
    indices += max(span.lowerBound, reached)..<span.upperBound
    reached = span.upperBound
  }
  return indices
}

func hostSpans(_ scalars: [Unicode.Scalar]) -> Set<Int> {
  middleIndices(covered(schemeHost(scalars) + atHosts(scalars) + keyedHosts(scalars)), limit: LONGEST_HOST_NAME)
}
