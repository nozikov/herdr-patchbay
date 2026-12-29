import Foundation
@preconcurrency import LocalAuthentication
import SecretsCore

let PRESENCE_WAIT_SECONDS: Double = 60

private final class Once: @unchecked Sendable {
  private let lock = NSLock()
  private var continuation: CheckedContinuation<Bool, Never>?

  init(_ continuation: CheckedContinuation<Bool, Never>) {
    self.continuation = continuation
  }

  func resume(_ value: Bool) {
    let waiting: CheckedContinuation<Bool, Never>? = lock.withLock {
      defer { continuation = nil }
      return continuation
    }
    waiting?.resume(returning: value)
  }
}

final class SystemPresence: Presence {
  func confirm(_ reason: String) async -> Bool {
    let context = LAContext()
    var error: NSError?
    guard !reason.isEmpty, context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else { return false }
    return await withCheckedContinuation { continuation in
      let once = Once(continuation)
      DispatchQueue.global().asyncAfter(deadline: .now() + PRESENCE_WAIT_SECONDS) {
        context.invalidate()
        once.resume(false)
      }
      context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { ok, _ in once.resume(ok) }
    }
  }
}
