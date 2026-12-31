import ExpoModulesCore
import UIKit

/// The time iOS gives an app put away (about half a minute, `beginBackgroundTask`): asked for the moment it is put away and each time iOS
/// wakes it because its uploads ended; given back by JavaScript (`rest`) when nothing is left to do, or by itself when it is over — an app
/// that does not is killed. No package of Expo's has this.
final class TimeGiven {
  static let shared = TimeGiven()
  /// Less than iOS gives: what is late goes to iOS's own upload before that.
  private static let most: TimeInterval = 28
  private let lock = NSLock()
  private var until: Date?
  private var task = UIBackgroundTaskIdentifier.invalid

  /// Seconds left; none asked for — 0.
  var left: Double {
    lock.lock()
    defer { lock.unlock() }
    return max(0, until?.timeIntervalSinceNow ?? 0)
  }

  private func set(_ date: Date?) {
    lock.lock()
    until = date
    lock.unlock()
  }

  @MainActor func hold() {
    let before = task
    task = UIApplication.shared.beginBackgroundTask(withName: "sync") { [weak self] in
      MainActor.assumeIsolated { self?.rest() }
    }
    if before != .invalid { UIApplication.shared.endBackgroundTask(before) }
    set(task == .invalid ? nil : Date(timeIntervalSinceNow: min(Self.most, UIApplication.shared.backgroundTimeRemaining - 2)))
  }

  @MainActor func rest() {
    set(nil)
    guard task != .invalid else { return }
    let ended = task
    task = .invalid
    UIApplication.shared.endBackgroundTask(ended)
  }
}

public class BackgroundTimeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BackgroundTime")

    OnAppEntersBackground {
      MainActor.assumeIsolated { TimeGiven.shared.hold() }
    }
    OnAppEntersForeground {
      MainActor.assumeIsolated { TimeGiven.shared.rest() }
    }
    Function("left") { () -> Double in
      TimeGiven.shared.left
    }
    Function("rest") {
      DispatchQueue.main.async {

        MainActor.assumeIsolated { TimeGiven.shared.rest() }
      }
    }
  }
}

/// Woken by iOS: the uploads given to it have ended. Without time of its own the app would be stopped again before it told its database.
public class BackgroundTimeWake: ExpoAppDelegateSubscriber {
  public func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String, completionHandler: @escaping () -> Void) {
    MainActor.assumeIsolated { TimeGiven.shared.hold() }
    completionHandler()
  }
}
